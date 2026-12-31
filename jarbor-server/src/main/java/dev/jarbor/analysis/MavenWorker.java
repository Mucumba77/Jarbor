package dev.jarbor.analysis;

import java.io.*;
import java.util.*;
import org.apache.maven.model.*;
import org.apache.maven.model.building.*;
import org.apache.maven.model.resolution.ModelResolver;
import org.apache.maven.repository.internal.ArtifactDescriptorReaderDelegate;
import org.apache.maven.repository.internal.MavenRepositorySystemUtils;
import org.eclipse.aether.*;
import org.eclipse.aether.artifact.Artifact;
import org.eclipse.aether.artifact.DefaultArtifact;
import org.eclipse.aether.collection.CollectRequest;
import org.eclipse.aether.graph.DependencyNode;
import org.eclipse.aether.internal.impl.DefaultRemoteRepositoryManager;
import org.eclipse.aether.internal.impl.collect.df.DfDependencyCollector;
import org.eclipse.aether.resolution.*;
import org.eclipse.aether.util.filter.DependencyFilterUtils;
import org.eclipse.aether.util.graph.manager.DependencyManagerUtils;
import org.eclipse.aether.util.graph.transformer.ConflictResolver;
import org.eclipse.aether.util.version.GenericVersionScheme;
import org.eclipse.aether.version.*;
import static dev.jarbor.analysis.MavenResolution.*;

/** One isolated Maven model/graph calculation. No plugins, file models, transports or Maven settings. */
public final class MavenWorker implements ModelResolver {
    private static final DataInputStream IN=new DataInputStream(new BufferedInputStream(System.in));
    private static final DataOutputStream OUT=new DataOutputStream(new BufferedOutputStream(System.out));
    private final Input input;
    private final Map<Lookup,Document> models=new LinkedHashMap<>();
    private final Set<String> profiles=new LinkedHashSet<>();
    private final Set<String> knownProfiles=new HashSet<>();
    private final Map<Lookup,List<String>> versions=new HashMap<>();
    private static final GenericVersionScheme SCHEME=new GenericVersionScheme();
    private final ModelBuilder builder=new DefaultModelBuilderFactory().newInstance();
    private final DefaultRepositorySystemSession session=MavenRepositorySystemUtils.newSession();
    private static final class Failure extends RuntimeException {
        Failure(String reason){super(reason);}
    }
    private MavenWorker(Input input){
        this.input=input;
        var p=input.project().pom();
        models.put(key(p),input.project());
        session.setOffline(true).setIgnoreArtifactDescriptorRepositories(true)
                .setConfigProperty(ConflictResolver.CONFIG_PROP_VERBOSE,
                        input.target()==null?ConflictResolver.Verbosity.FULL:ConflictResolver.Verbosity.STANDARD)
                .setConfigProperty(DependencyManagerUtils.CONFIG_PROP_VERBOSE,true);
    }
    public static void main(String[] args)throws IOException{
        System.setOut(new PrintStream(OutputStream.nullOutputStream()));
        Report report;
        try{
            report=new MavenWorker(receive(IN,Input.class)).resolve();
        }catch(Failure e){
            report=Report.failed(e.getMessage());
        }catch(Exception|StackOverflowError e){
            report=Report.failed("Maven konnte das effektive Projektmodell oder die Versionskonflikte nicht auflösen.");
        }
        send(OUT,new Message(null,report));
    }

    private static Lookup key(Pom p){return new Lookup(p.groupId(),p.artifactId(),p.version());}
    private static Lookup key(Artifact a){return new Lookup(a.getGroupId(),a.getArtifactId(),a.getVersion());}
    private static String label(Lookup key){
        String text=key.groupId()+":"+key.artifactId()+":"+key.version();
        return text.length()<=300&&!text.chars().anyMatch(Character::isISOControl)?text:"POM";
    }
    private static Reply query(Lookup key){
        try{
            send(OUT,new Message(key,null));
            var reply=receive(IN,Reply.class);
            if(reply.error()!=null)throw new Failure(reply.error()+" · "+label(key));
            return reply;
        }catch(IOException e){throw new Failure("POM-Abfrage fehlgeschlagen.");}
    }

    private static void validate(Document doc){
        var root=PomModel.document(doc.bytes());
        // Maven builds parents and imported BOMs internally. Check their declared identity too.
        var parent=PomModel.child(root,"parent");
        var pom=doc.pom();
        for(var field:Map.of("groupId",pom.groupId(),"artifactId",pom.artifactId(),"version",pom.version()).entrySet()){
            String value=PomModel.raw(root,field.getKey());
            if(value.isBlank()&&!field.getKey().equals("artifactId"))value=PomModel.raw(parent,field.getKey());
            if(!value.contains("${")&&!value.equals(field.getValue()))
                throw new Failure("POM und Ablagekoordinaten weichen ab · "+label(key(pom)));
        }
        // Never allow Maven to probe paths on the host. Relative parents are disabled independently
        // by providing plain in-memory ModelSources (no ModelSource2 or project directory).
        if(root.getElementsByTagNameNS("*","systemPath").getLength()>0)
            throw new Failure("Lokale Systempfade werden nicht ausgewertet.");
        var activations=root.getElementsByTagNameNS("*","activation");
        for(int i=0;i<activations.getLength();i++){
            var element=(org.w3c.dom.Element)activations.item(i);
            if(element.getElementsByTagNameNS("*","file").getLength()>0)
                throw new Failure("Dateibasierte Profilaktivierung benötigt eine lokale Build-Umgebung.");
        }
    }

    private ModelSource source(Lookup key){
        var doc=models.computeIfAbsent(key,k->{
            var next=query(k).document();
            validate(next);
            return next;
        });
        return new ModelSource(){
            public String getLocation(){return label(key);}
            public InputStream getInputStream(){return new ByteArrayInputStream(doc.bytes());}
        };
    }

    private List<Version> candidates(Lookup key,VersionConstraint constraint){
        if(constraint.getRange()==null)return List.of(constraint.getVersion());
        var available=versions.computeIfAbsent(new Lookup(key.groupId(),key.artifactId(),null),k->query(k).versions());
        var matches=new ArrayList<Version>();
        for(String text:available){
            try{
                var version=SCHEME.parseVersion(text);
                if(constraint.containsVersion(version))matches.add(version);
            }catch(InvalidVersionSpecificationException ignored){}
        }
        if(matches.isEmpty())throw new Failure("Keine lesbare POM im Versionsbereich · "+label(key));
        matches.sort(Comparator.naturalOrder());
        return matches;
    }
    private VersionRangeResult range(RepositorySystemSession ignored,VersionRangeRequest req){
        var a=req.getArtifact();
        var key=new Lookup(a.getGroupId(),a.getArtifactId(),a.getVersion());
        try{
            var vc=SCHEME.parseVersionConstraint(a.getVersion());
            return new VersionRangeResult(req).setVersionConstraint(vc).setVersions(candidates(key,vc));
        }catch(InvalidVersionSpecificationException e){throw new Failure("Ungültiger Versionsbereich · "+label(key));}
    }
    private String version(String group,String artifact,String expression){
        if(expression==null||expression.isBlank()||expression.contains("${"))
            throw new Failure("Versionsangabe nicht auflösbar · "+label(new Lookup(group,artifact,expression)));
        try{
            return candidates(new Lookup(group,artifact,expression),SCHEME.parseVersionConstraint(expression)).getLast().toString();
        }catch(InvalidVersionSpecificationException e){throw new Failure("Ungültiger Versionsbereich.");}
    }
    public ModelSource resolveModel(String group,String artifact,String v){
        return source(new Lookup(group,artifact,version(group,artifact,v)));
    }
    public ModelSource resolveModel(Parent p){
        p.setVersion(version(p.getGroupId(),p.getArtifactId(),p.getVersion()));
        return source(new Lookup(p.getGroupId(),p.getArtifactId(),p.getVersion()));
    }
    public ModelSource resolveModel(Dependency d){
        return resolveModel(d.getGroupId(),d.getArtifactId(),d.getVersion());
    }
    public void addRepository(Repository r){}
    public void addRepository(Repository r,boolean replace){}
    public ModelResolver newCopy(){return this;}

    private Model effective(Lookup key,boolean root){
        var user=new Properties();
        var environment=new Properties();
        for(String name:List.of("java.version","os.name","os.arch","os.version"))
            environment.setProperty(name,System.getProperty(name,""));
        (root?user:environment).putAll(input.properties());
        var req=new DefaultModelBuildingRequest().setModelSource(source(key)).setModelResolver(this)
                .setValidationLevel(ModelBuildingRequest.VALIDATION_LEVEL_MINIMAL)
                .setSystemProperties(environment).setUserProperties(user).setProcessPlugins(false);
        if(root){
            req.setActiveProfileIds(input.profiles().stream().filter(id->!id.startsWith("!")).toList());
            req.setInactiveProfileIds(input.profiles().stream().filter(id->id.startsWith("!")).map(id->id.substring(1)).toList());
        }
        try{
            var built=builder.build(req);
            if(root)for(String id:built.getModelIds()){
                built.getActivePomProfiles(id).forEach(p->profiles.add(p.getId()));
                var raw=built.getRawModel(id);
                if(raw!=null)raw.getProfiles().forEach(p->knownProfiles.add(p.getId()));
            }
            var m=built.getEffectiveModel();
            if(!key(models.get(key).pom()).equals(new Lookup(m.getGroupId(),m.getArtifactId(),m.getVersion())))
                throw new Failure("POM und Ablagekoordinaten weichen ab · "+label(key));
            m.setRepositories(List.of());
            return m;
        }catch(ModelBuildingException e){
            throw new Failure("Ungültiges oder unvollständiges Maven-Modell · "+label(key));
        }
    }

    private ArtifactDescriptorResult describe(RepositorySystemSession s,ArtifactDescriptorRequest request){
        var result=new ArtifactDescriptorResult(request);
        Artifact a=request.getArtifact();
        var model=effective(key(a),false);
        var dm=model.getDistributionManagement();
        if(dm!=null&&dm.getRelocation()!=null){
            var relocation=dm.getRelocation();
            var next=new DefaultArtifact(Objects.requireNonNullElse(relocation.getGroupId(),a.getGroupId()),
                    Objects.requireNonNullElse(relocation.getArtifactId(),a.getArtifactId()),a.getClassifier(),a.getExtension(),
                    Objects.requireNonNullElse(relocation.getVersion(),a.getVersion()),a.getProperties(),a.getFile());
            if(!key(a).equals(key(next)))return result.addRelocation(a).setArtifact(next);
        }
        new ArtifactDescriptorReaderDelegate().populateResult(s,result,model);
        return result;
    }

    private Report resolve()throws Exception{
        validate(input.project());
        var p=input.project().pom();
        var root=effective(key(p),true);
        for(String id:input.profiles()){
            if(!knownProfiles.contains(id.replace("!","")))throw new Failure("Profil im Ausgangsprojekt nicht gefunden · "+id);
        }
        var artifact=new DefaultArtifact(p.groupId(),p.artifactId(),"pom",p.version());
        var descriptor=new ArtifactDescriptorResult(new ArtifactDescriptorRequest().setArtifact(artifact));
        new ArtifactDescriptorReaderDelegate().populateResult(session,descriptor,root);
        var req=new CollectRequest().setRootArtifact(artifact).setDependencies(descriptor.getDependencies())
                .setManagedDependencies(descriptor.getManagedDependencies()).setRequestContext("project");
        var collector=new DfDependencyCollector(new DefaultRemoteRepositoryManager(),this::describe,this::range);
        var resolved=collector.collectDependencies(session,req).getRoot();
        if(input.target()==null)
            return Report.graph(DependencyGraph.project(resolved,input.scope(),List.copyOf(profiles),
                    a->models.get(key(a)).pom()));
        return report(resolved);
    }

    private boolean matches(Artifact a){
        var target=input.target();
        return target.groupId().equals(a.getGroupId())&&target.artifactId().equals(a.getArtifactId())
                &&target.extension().equals(a.getExtension())&&target.classifier().equals(a.getClassifier());
    }

    private Report report(DependencyNode root){
        var filter=DependencyFilterUtils.classpathFilter(input.scope());
        var omitted=new LinkedHashSet<String>();
        var graph=new ArrayList<Selected>();
        var parent=new IdentityHashMap<DependencyNode,DependencyNode>();
        var queue=new ArrayDeque<DependencyNode>();
        DependencyNode winner=null;
        queue.add(root);
        while(!queue.isEmpty()){
            var previous=queue.remove();
            for(var node:previous.getChildren()){
                if(parent.putIfAbsent(node,previous)!=null)continue;
                if(parent.size()>20000)throw new Failure("Der Abhängigkeitsgraph ist zu groß.");
                var a=node.getArtifact();
                if(matches(a)){
                    String before=DependencyManagerUtils.getPremanagedVersion(node);
                    if(before!=null)omitted.add(before);
                }
                if(node.getData().containsKey(ConflictResolver.NODE_DATA_WINNER)){
                    if(matches(a))omitted.add(a.getVersion());
                    continue;
                }
                queue.add(node);
                if(!input.scope().equals("all")&&!filter.accept(node,List.of()))continue;
                var d=node.getDependency();
                graph.add(new Selected(a.getGroupId(),a.getArtifactId(),a.getVersion(),a.getExtension(),
                        a.getClassifier(),d.getScope(),d.isOptional()));
                if(matches(a))winner=node;
            }
        }
        var steps=new ArrayList<TransitiveUsage.Step>();
        String status="absent",selected=null,scope=null;
        if(winner!=null){
            selected=winner.getArtifact().getVersion();
            scope=winner.getDependency().getScope();
            boolean same=winner.getArtifact().getBaseVersion().equals(input.target().version());
            if(key(winner.getArtifact()).timestamped())
                same=same&&input.target().buildPath(input.targetPath()).endsWith("/"+input.target().artifactId()+"-"+selected);
            status=same?"selected":"different";
            omitted.remove(selected);
            for(var current=winner;current!=root;current=parent.get(current)){
                var from=parent.get(current);
                var pom=from==root?input.project().pom():models.get(key(from.getArtifact())).pom();
                var a=current.getArtifact();
                var dep=current.getDependency();
                steps.add(new TransitiveUsage.Step(pom.repo(),pom.path(),pom.sha256(),pom.groupId(),pom.artifactId(),
                        pom.version(),dep.getScope(),dep.isOptional(),a.getExtension(),a.getClassifier()));
            }
            Collections.reverse(steps);
        }
        return new Report(status,selected,scope,steps,List.copyOf(profiles),List.of(),graph.size(),
                List.copyOf(omitted),models.values().stream().map(Document::pom).toList(),graph,null);
    }
}
