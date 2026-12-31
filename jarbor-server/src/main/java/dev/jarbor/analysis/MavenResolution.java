package dev.jarbor.analysis;

import dev.jarbor.shared.Inputs;
import dev.jarbor.artifacts.ArtifactLookup;
import dev.jarbor.artifactmodel.MavenCoordinates;
import dev.jarbor.artifacts.ObjectFiles;
import dev.jarbor.artifacts.Storage;
import dev.jarbor.identity.Access;
import dev.jarbor.identity.Rights;
import dev.jarbor.repositories.Catalog;
import tools.jackson.databind.JsonNode;
import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import org.springframework.transaction.annotation.*;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import static dev.jarbor.shared.Inputs.require;
import static org.springframework.http.HttpStatus.*;

/** Only this side of the process boundary can read Depot. Check permissions before every lookup. */
@Service
class MavenResolution {
    record Ref(String repo,String path,String sha256){}
    record Pom(String repo,String path,String sha256,String groupId,String artifactId,String version){
        static Pom of(Storage.Item file){
            var mv=MavenCoordinates.of(file.path());
            return new Pom(file.repo(),file.path(),file.sha256(),mv.groupId(),mv.artifactId(),mv.version());
        }
    }
    record Request(Ref target,Ref project,List<String> profiles,String scope,Map<String,String> properties){}
    record Selected(String groupId,String artifactId,String version,String extension,String classifier,
                    String scope,boolean optional){}
    record Report(String status,String selectedVersion,String scope,List<TransitiveUsage.Step> steps,
                  List<String> activeProfiles,List<String> issues,int dependencyCount,List<String> omittedVersions,
                  List<Pom> sources,List<Selected> dependencies,
                  @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
                  DependencyGraph graph){
        static Report failed(String issue){
            return new Report("incomplete",null,null,List.of(),List.of(),List.of(issue),0,List.of(),List.of(),List.of(),null);
        }
        static Report graph(DependencyGraph result){
            return new Report(result.status(),null,null,List.of(),List.of(),result.issues(),0,List.of(),List.of(),List.of(),result);
        }
    }
    record Input(MavenCoordinates target,String targetPath,Document project,List<String> profiles,String scope,Map<String,String> properties){}
    record Document(Pom pom,byte[] bytes){}
    record Lookup(String groupId,String artifactId,String version){
        String baseVersion(){
            return version==null?null:version.replaceFirst("(^|-)[0-9]{8}[.][0-9]{6}-[0-9]+$","$1SNAPSHOT");
        }
        boolean timestamped(){return version!=null&&!version.equals(baseVersion());}
    }
    record Message(Lookup lookup,Report report){}
    record Reply(Document document,List<String> versions,String error){}

    private final ArtifactLookup lookup;
    private final Catalog c;
    private final Storage store;
    private final ObjectFiles files;
    private final Semaphore slots=new Semaphore(2);
    MavenResolution(ArtifactLookup lookup,Catalog c,Storage store,ObjectFiles files){
        this.lookup=lookup;
        this.c=c;this.store=store;this.files=files;}

    private static void validateRef(JsonNode node){
        require(node!=null&&node.isObject()&&node.size()==3&&node.path("repo").isString()
                &&node.path("path").isString()&&node.path("sha256").isString()
                &&node.get("sha256").stringValue().matches("[0-9a-f]{64}"),"Ungültige Dateiauswahl.");
        Inputs.safePath(node.path("path").stringValue());
    }
    static Request parse(JsonNode node){
        return parse(node,false);
    }
    static Request parse(JsonNode node,boolean graph){
        require(node.isObject(),"JSON-Objekt erwartet.");
        node.propertyNames().forEach(k->require(Set.of("project","target","profiles","scope","properties").contains(k),
                "Unbekanntes Feld."));
        if(graph)require(!node.has("target"),"Der Graph benötigt nur eine Projekt-POM.");
        else validateRef(node.get("target"));
        validateRef(node.get("project"));
        String scope=node.has("scope")?node.get("scope").stringValue(""):"all";
        require(Set.of("all","compile","runtime","test").contains(scope),"Ungültiger Klassenpfad.");
        var ids=new LinkedHashSet<String>();
        if(node.has("profiles")){
            var list=node.get("profiles");
            require(list.isArray()&&list.size()<=20,"Maximal 20 Profile angeben.");
            var names=new HashSet<String>();
            for(var id:list){
                require(id.isString()&&id.stringValue().matches("!?[a-zA-Z0-9_.-]{1,100}")
                        &&names.add(id.stringValue().replace("!","")),"Ungültiges oder mehrfach angegebenes Profil.");
                ids.add(id.stringValue());
            }
        }
        var values=new LinkedHashMap<String,String>();
        if(node.has("properties")){
            var props=node.get("properties");
            require(props.isObject()&&props.size()<=20,"Maximal 20 Properties angeben.");
            props.properties().forEach(entry->{
                var v=entry.getValue();
                require(entry.getKey().matches("[a-zA-Z0-9_.-]{1,100}")&&v.isString()&&v.stringValue().length()<=256
                        &&v.stringValue().chars().noneMatch(Character::isISOControl),"Ungültige Property.");
                values.put(entry.getKey(),v.stringValue());
            });
        }
        return new Request(graph?null:Inputs.json.convertValue(node.get("target"),Ref.class),
                Inputs.json.convertValue(node.get("project"),Ref.class),List.copyOf(ids),scope,values);
    }
    Storage.Item selected(Access.User user,Ref ref){
        user.rights().requireVisible(ref.repo());
        var repo=c.get(ref.repo());
        require(!repo.virtual(),"Bitte die physische Quelle auswählen.");
        var item=store.selected(user,repo,ref.path());
        if(!ref.sha256().equals(item.sha256()))
            throw new ResponseStatusException(CONFLICT,"Datei geändert. Bitte neu auswählen.");
        return item;
    }

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    Report resolve(Access.User user,JsonNode body){
        var request=parse(body);
        var target=MavenCoordinates.of(selected(user,request.target()).path());
        var project=selected(user,request.project());
        var mv=MavenCoordinates.of(project.path());
        require(target!=null&&mv!=null&&mv.extension().equals("pom")&&mv.classifier().isEmpty(),
                "Maven-Datei und Haupt-POM auswählen.");
        return withSlot(()->evaluate(request,project,target,user.rights(),new Run()));
    }

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    DependencyGraph graph(Access.User user,JsonNode body){
        var request=parse(body,true);
        var project=selected(user,request.project());
        var mv=MavenCoordinates.of(project.path());
        require(mv!=null&&mv.extension().equals("pom")&&mv.classifier().isEmpty(),"Eine Haupt-POM auswählen.");
        var report=withSlot(()->evaluate(request,project,null,user.rights(),new Run()));
        return report.graph()!=null?report.graph():DependencyGraph.failed(report.issues());
    }

    <T> T withSlot(java.util.function.Supplier<T> action){
        if(!slots.tryAcquire())throw new ResponseStatusException(TOO_MANY_REQUESTS,"Maven-Prüfungen belegt. Bitte erneut versuchen.");
        try{return action.get();}finally{slots.release();}
    }

    /** One request, at most one live Maven process. Cancellation can race with process startup. */
    static final class Run {
        private final long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(60);
        private boolean cancelled;
        private Process current;
        synchronized void cancel(){
            cancelled=true;
            if(current!=null)current.destroyForcibly();
        }
        synchronized void check(){
            if(cancelled || Thread.currentThread().isInterrupted())
                throw new ResponseStatusException(CONFLICT,"Prüfung abgebrochen. Die Auswirkungen sind offen.");
        }
        synchronized void attach(Process process){
            current=process;
            if(cancelled)process.destroyForcibly();
        }
        synchronized void detach(){current=null;}
        long remaining(){return deadline-System.nanoTime();}
    }

    Report evaluate(Request request,Storage.Item project,MavenCoordinates target,Rights rights,Run control){
        control.check();
        if(control.remaining()<=0)return Report.failed("Zeitlimit erreicht. Bitte weniger Projekte auswählen.");
        try{
            var input=new Input(target,request.target()==null?null:request.target().path(),document(project),
                    request.profiles(),request.scope(),request.properties());
            return run(input,rights,control);
        }catch(IOException e){
            return Report.failed("Die POM ist nicht lesbar oder die isolierte Maven-Prüfung wurde abgebrochen.");
        }
    }

    private Document document(Storage.Item item)throws IOException{
        if(item.size()>PomModel.MAX_BYTES)throw new IOException();
        return new Document(Pom.of(item),files.readVerified(item.sha256(),item.size(),PomModel.MAX_BYTES));
    }
    private Reply lookup(Lookup key,Rights rights,String preferred)throws IOException{
        var fields=new HashMap<String,String>();
        fields.put("groupId",key.groupId());
        fields.put("artifactId",key.artifactId());
        if(key.version()!=null)fields.put("version",key.baseVersion());
        if(key.version()==null){
            var list=lookup.versions(rights,fields);
            if(list.size()>2048)return new Reply(null,null,"Zu viele Versionen im Suchbereich.");
            return new Reply(null,list,null);
        }
        String filename=key.timestamped()?key.artifactId()+"-"+key.version()+".pom":null;
        var rows=lookup.poms(rights,fields,filename,preferred);
        if(rows.isEmpty())return new Reply(null,null,"POM nicht verfügbar");
        var first=rows.getFirst();
        if(!first.repo().equals(preferred)&&rows.stream().anyMatch(f->!f.sha256().equals(first.sha256())))
            return new Reply(null,null,"Unterschiedliche POMs in mehreren Quellen");
        return new Reply(document(first),null,null);
    }

    // Length-prefixed JSON over private pipes. No settings, credentials or paths in the command line.
    static void send(DataOutputStream out,Object value)throws IOException{
        byte[] bytes;
        try{bytes=Inputs.json.writeValueAsBytes(value);}
        catch(tools.jackson.core.JacksonException e){throw new IOException("Maven-Nachricht nicht schreibbar.",e);}
        out.writeInt(bytes.length);
        out.write(bytes);
        out.flush();
    }
    static <T> T receive(DataInputStream in,Class<T> type)throws IOException{
        int length=in.readInt();
        if(length<=0||length>12*1024*1024)throw new IOException();
        byte[] data=new byte[length];
        in.readFully(data);
        try{return Inputs.json.readValue(data,type);}
        catch(tools.jackson.core.JacksonException e){throw new IOException("Maven-Nachricht nicht lesbar.",e);}
    }
    interface CatalogLookup { Reply find(Lookup key)throws IOException; }
    static Report exchange(DataInputStream in,DataOutputStream out,long bytes,CatalogLookup catalog)throws IOException{
        for(int remaining=1024;;remaining--){
            var msg=receive(in,Message.class);
            // A final report is still valid after the last permitted lookup.
            if(msg.report()!=null)return msg.report();
            if(remaining==0)break;
            var reply=catalog.find(msg.lookup());
            if(reply.document()!=null)bytes+=reply.document().bytes().length;
            if(bytes>32L*1024*1024)break;
            send(out,reply);
        }
        return Report.failed("Suchgrenze für POMs erreicht. Bitte ein kleineres Teilprojekt wählen.");
    }
    private Report run(Input input,Rights rights,Run control)throws IOException{
        String exe=System.getProperty("os.name").startsWith("Windows")?"java.exe":"java";
        String java=Path.of(System.getProperty("java.home"),"bin",exe).toString();
        var command=new ArrayList<>(List.of(java,"-Xmx192m","-XX:+ExitOnOutOfMemoryError","-XX:ActiveProcessorCount=2"));
        var source=new org.springframework.boot.system.ApplicationHome(MavenWorker.class).getSource();
        if(source!=null&&source.isFile()){
            command.add("-jar");
            command.add(source.getAbsolutePath());
        }else command.addAll(List.of("-cp",System.getProperty("java.class.path"),MavenWorker.class.getName()));
        command.add("--maven-model");
        var builder=new ProcessBuilder(command).redirectError(ProcessBuilder.Redirect.DISCARD);
        builder.environment().keySet().removeIf(k->!k.equalsIgnoreCase("SystemRoot"));
        control.check();
        Process worker=builder.start();
        control.attach(worker);
        var timer=Thread.startVirtualThread(()->{
            try{
                long timeout=Math.min(TimeUnit.SECONDS.toNanos(30),control.remaining());
                if(!worker.waitFor(timeout,TimeUnit.NANOSECONDS))worker.destroyForcibly();
            }
            catch(InterruptedException ignored){Thread.currentThread().interrupt();}
        });
        try(var in=new DataInputStream(worker.getInputStream());var out=new DataOutputStream(worker.getOutputStream())){
            send(out,input);
            return exchange(in,out,input.project().bytes().length,key->lookup(key,rights,input.project().pom().repo()));
        }finally{
            control.detach();
            worker.destroyForcibly();
            timer.interrupt();
        }
    }
}
