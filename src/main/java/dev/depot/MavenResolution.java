package dev.depot;

import com.fasterxml.jackson.databind.JsonNode;
import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import org.springframework.transaction.annotation.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import static dev.depot.Catalog.require;
import static org.springframework.http.HttpStatus.*;

/** Only this side of the process boundary can read Depot. Check permissions before every lookup. */
@RestController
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

    private final Catalog c;
    private final Storage store;
    private final ObjectFiles files;
    private final Semaphore slots=new Semaphore(2);
    MavenResolution(Catalog c,Storage store,ObjectFiles files){this.c=c;this.store=store;this.files=files;}

    private static void validateRef(JsonNode node){
        require(node!=null&&node.isObject()&&node.size()==3&&node.path("repo").isTextual()
                &&node.path("path").isTextual()&&node.path("sha256").isTextual()
                &&node.get("sha256").textValue().matches("[0-9a-f]{64}"),"Ungültige Dateiauswahl.");
        Catalog.safePath(node.path("path").textValue());
    }
    static Request parse(JsonNode node){
        return parse(node,false);
    }
    static Request parse(JsonNode node,boolean graph){
        require(node.isObject(),"JSON-Objekt erwartet.");
        node.fieldNames().forEachRemaining(k->require(Set.of("project","target","profiles","scope","properties").contains(k),
                "Unbekanntes Feld."));
        if(graph)require(!node.has("target"),"Der Graph benötigt nur eine Projekt-POM.");
        else validateRef(node.get("target"));
        validateRef(node.get("project"));
        String scope=node.has("scope")?node.get("scope").asText():"all";
        require(Set.of("all","compile","runtime","test").contains(scope),"Ungültiger Klassenpfad.");
        var ids=new LinkedHashSet<String>();
        if(node.has("profiles")){
            var list=node.get("profiles");
            require(list.isArray()&&list.size()<=20,"Maximal 20 Profile angeben.");
            var names=new HashSet<String>();
            for(var id:list){
                require(id.isTextual()&&id.asText().matches("!?[a-zA-Z0-9_.-]{1,100}")
                        &&names.add(id.asText().replace("!","")),"Ungültiges oder mehrfach angegebenes Profil.");
                ids.add(id.asText());
            }
        }
        var values=new LinkedHashMap<String,String>();
        if(node.has("properties")){
            var props=node.get("properties");
            require(props.isObject()&&props.size()<=20,"Maximal 20 Properties angeben.");
            props.fields().forEachRemaining(entry->{
                var v=entry.getValue();
                require(entry.getKey().matches("[a-zA-Z0-9_.-]{1,100}")&&v.isTextual()&&v.asText().length()<=256
                        &&v.asText().chars().noneMatch(Character::isISOControl),"Ungültige Property.");
                values.put(entry.getKey(),v.textValue());
            });
        }
        return new Request(graph?null:Catalog.json.convertValue(node.get("target"),Ref.class),
                Catalog.json.convertValue(node.get("project"),Ref.class),List.copyOf(ids),scope,values);
    }
    Storage.Item selected(Access.User user,Ref ref){
        user.rights().requireVisible(ref.repo());
        var repo=c.get(ref.repo());
        require(!repo.virtual(),"Bitte die physische Quelle auswählen.");
        var item=ArtifactBrowser.selected(user,repo,ref.path(),c,store);
        if(!ref.sha256().equals(item.sha256()))
            throw new ResponseStatusException(CONFLICT,"Datei geändert. Bitte neu auswählen.");
        return item;
    }

    @PostMapping("/api/v1/artifacts/resolution")
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    Report resolve(@RequestAttribute Access.User user,@RequestBody JsonNode body){
        var request=parse(body);
        var target=MavenCoordinates.of(selected(user,request.target()).path());
        var project=selected(user,request.project());
        var mv=MavenCoordinates.of(project.path());
        require(target!=null&&mv!=null&&mv.extension().equals("pom")&&mv.classifier().isEmpty(),
                "Maven-Datei und Haupt-POM auswählen.");
        return withSlot(()->evaluate(request,project,target,user.rights(),new Run()));
    }

    @PostMapping("/api/v1/artifacts/graph")
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    DependencyGraph graph(@RequestAttribute Access.User user,@RequestBody JsonNode body){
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
        var args=new ArrayList<Object>();
        args.add(Catalog.json.valueToTree(fields).toString());
        String where=" from artifacts where "+PomUsageIndex.POMS+" and maven @> ?::jsonb and "+c.visible(null,args,rights);
        if(key.version()==null){
            var list=c.db.queryForList("select distinct maven->>'version'"+where+" order by 1 limit 2049",
                    String.class,args.toArray());
            if(list.size()>2048)return new Reply(null,null,"Zu viele Versionen im Suchbereich.");
            return new Reply(null,list,null);
        }
        if(key.timestamped()){
            where+=" and split_part(reverse(path),'/',1)=reverse(?)";
            args.add(key.artifactId()+"-"+key.version()+".pom");
        }
        args.add(preferred);
        var rows=c.db.query("select * from (select distinct on (repo) "+Storage.SUMMARY+where+
                " order by repo,created desc,path) p order by (repo=?) desc,repo",Storage::row,args.toArray());
        if(rows.isEmpty())return new Reply(null,null,"POM nicht verfügbar");
        var first=rows.getFirst();
        if(!first.repo().equals(preferred)&&rows.stream().anyMatch(f->!f.sha256().equals(first.sha256())))
            return new Reply(null,null,"Unterschiedliche POMs in mehreren Quellen");
        return new Reply(document(first),null,null);
    }

    // Length-prefixed JSON over private pipes. No settings, credentials or paths in the command line.
    static void send(DataOutputStream out,Object value)throws IOException{
        byte[] bytes=Catalog.json.writeValueAsBytes(value);
        out.writeInt(bytes.length);
        out.write(bytes);
        out.flush();
    }
    static <T> T receive(DataInputStream in,Class<T> type)throws IOException{
        int length=in.readInt();
        if(length<=0||length>12*1024*1024)throw new IOException();
        byte[] data=new byte[length];
        in.readFully(data);
        return Catalog.json.readValue(data,type);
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
        var source=new org.springframework.boot.system.ApplicationHome(Depot.class).getSource();
        if(source!=null&&source.isFile()){
            command.add("-jar");
            command.add(source.getAbsolutePath());
        }else command.addAll(List.of("-cp",System.getProperty("java.class.path"),Depot.class.getName()));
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
