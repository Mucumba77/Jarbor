package dev.depot;

import java.io.*;
import java.nio.file.Files;
import java.time.Instant;
import java.util.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static dev.depot.Catalog.require;
import static org.springframework.http.HttpStatus.*;

@RestController
@RequestMapping("/api/v1")
class ArtifactOperations {
    private final Catalog c;
    private final Storage store;
    private final Versions versions;
    private final ReleaseChecks checks;
    ArtifactOperations(Catalog c,Storage store,Versions versions,ReleaseChecks checks){
        this.checks=checks;
        this.c=c;
        this.store=store;
        this.versions=versions;
    }

    record Request(String action,String repo,String path,String scope,String targetRepo,String targetPath,String revision,
                   String expectedSha256){
        boolean whole(){return "version".equals(scope);}
        boolean removes(){return !"copy".equals(action);}
        boolean transfers(){return !"delete".equals(action);}
        String destination(String original){
            return whole() || targetPath==null || targetPath.isEmpty()?original:targetPath;
        }
    }
    record Preview(String revision,int count,long bytes,List<String> paths,List<String> warnings){}
    record Plan(Catalog.Repo source,Catalog.Repo target,List<Storage.Item> files,boolean indexed,Preview preview){}
    record Result(int count,UUID trashId){}
    record Batch(UUID id,String repo,String path,String actor,Instant deleted,String action,boolean whole,boolean indexed){}
    record Trash(UUID id,String repo,String path,String actor,Instant deleted,String action,long count,long bytes,List<String> paths){}

    private static void conflict(boolean condition,String message){
        if(condition) throw new ResponseStatusException(CONFLICT,message);
    }
    private static void allow(boolean permitted){
        if(!permitted) throw new ResponseStatusException(FORBIDDEN,"Erforderliche Berechtigung für diesen Pfad fehlt");
    }
    private Access.User lock(Access.User user){
        // Use the same permissions barrier as uploads. Never hold a lock across the confirmation dialog.
        c.db.execute("lock table accounts in share mode");
        return user.refresh(c.db);
    }
    private void guard(Catalog.Repo a,Catalog.Repo b){
        if(b==null || a.key().equals(b.key())) c.guard(a,true);
        else if(a.key().compareTo(b.key())<0){c.guard(a,true);c.guard(b,true);}
        else {c.guard(b,true);c.guard(a,true);}
    }

    private List<Storage.Item> directory(String repo,String dir){
        return c.db.query("""
                select %s from artifacts where repo=? and starts_with(path,?) and strpos(substr(path,?),'/')=0
                order by path
                """.formatted(Storage.ANNOTATED),Storage::row,repo,dir+"/",dir.length()+2);
    }
    private boolean managedSnapshot(String repo,String path){
        return Storage.snapshot(path) && store.find(repo,Versions.parent(path)+"/maven-metadata.xml")!=null;
    }
    private void target(Catalog.Repo repo,String path,String incomingHash){
        allow(repo.options().accepts(path));
        conflict(!MavenController.acceptsVersion(repo,path),"Version passt nicht zur Richtlinie des Ziel-Repositories.");
        conflict(store.find(repo.key(),path)!=null,"Ziel ist bereits belegt. Vorhandene Dateien bleiben unverändert.");
        if(incomingHash!=null) store.checkReservation(repo.key(),path,incomingHash);
    }
    private static void ordinary(String path){
        require(!Storage.metadata(path) && !Versions.name(path).equals("maven-metadata.xml") &&
                MavenController.sidecar(path).isEmpty(),"Metadaten und Prüfsummen werden von Jarbor verwaltet.");
    }
    private static void stamp(java.security.MessageDigest digest,Object value){
        digest.update(Objects.toString(value,"").getBytes(java.nio.charset.StandardCharsets.UTF_8));
        digest.update((byte)0);
    }
    private static void stampRepo(java.security.MessageDigest digest,Catalog.Repo repo){
        stamp(digest,repo.instanceId());
        stamp(digest,repo.revision());
    }
    private static void stampFile(java.security.MessageDigest digest,Storage.Item item){
        if(item==null){stamp(digest,"absent");return;}
        stamp(digest,item.path());
        stamp(digest,item.sha256());
        stamp(digest,item.created());
        stamp(digest,item.propertyRevision());
    }

    private Plan plan(Access.User user,Request request,boolean applying) throws IOException {
        require(request.action!=null && Set.of("copy","move","delete").contains(request.action),"Unbekannte Aktion");
        require(request.whole() || "file".equals(request.scope),"Umfang fehlt");
        String path=Catalog.safePath(request.path);
        ordinary(path);
        var source=c.get(request.repo);
        require(!source.virtual(),"Bitte die physische Quelle auswählen");
        if(request.removes()){
            allow(user.remove(source.key(),path));
            require(source.local(),"Nur lokale Dateien können verschoben oder gelöscht werden.");
        }
        Catalog.Repo target=null;
        if(request.transfers()){
            require(request.targetRepo!=null && !request.targetRepo.isBlank(),"Ziel-Repository fehlt");
            String dest=Catalog.safePath(request.destination(path));
            ordinary(dest);
            user.checkPut(request.targetRepo,dest);
            checks.requireDirectWrite(request.targetRepo);
            target=c.get(request.targetRepo);
            target.checkEnabled();
            require(target.local(),"Das Ziel muss lokal sein.");
            require(!request.whole() || request.targetPath==null || request.targetPath.isEmpty() || request.targetPath.equals(path),
                    "Eine ganze Version behält ihren Pfad.");
            conflict(source.key().equals(target.key()) && path.equals(dest),"Quelle und Ziel sind identisch.");
        }
        if(applying) guard(source,target);
        var selected=ArtifactBrowser.selected(user,source,path,c,store);
        if(request.expectedSha256!=null){
            require(request.expectedSha256.matches("[0-9a-f]{64}"),"Ungültige SHA-256 der Ausgangsdatei.");
            conflict(!request.expectedSha256.equals(selected.sha256()),"Ausgangsdatei geändert. Bitte erneut prüfen.");
        }
        var version=Versions.of(path);
        require(!request.whole() || version!=null,"Kein Maven-Versionspfad.");
        conflict(!request.whole() && managedSnapshot(source.key(),path),"Diese Snapshot-Version kann nur vollständig bearbeitet werden.");
        var files=request.whole()?directory(source.key(),version.directory()):List.of(selected);
        var digest=Storage.hash("sha256");
        stamp(digest,user.receiptOwner());
        stamp(digest,request.action);
        stamp(digest,request.scope);
        stamp(digest,path);
        stampRepo(digest,source);
        var index=version==null?null:store.find(source.key(),version.index());
        stampFile(digest,index);
        if(target!=null){
            stampRepo(digest,target);
            var targetVersion=Versions.of(request.destination(path));
            if(targetVersion!=null) stampFile(digest,store.find(target.key(),targetVersion.index()));
            if(request.whole()) conflict(!directory(target.key(),version.directory()).isEmpty(),"Die Zielversion ist bereits belegt.");
            else conflict(managedSnapshot(target.key(),request.destination(path)),"Ziel ist Teil eines verwalteten Snapshots.");
        }
        long bytes=0;
        for(var file:files){
            String from=file.path();
            allow(user.rights().read(source.key(),from) && source.options().accepts(from) && !(source.remote() && c.internal(from)));
            if(request.removes()) allow(user.remove(source.key(),from));
            stampFile(digest,file);
            if(target!=null){
                String dest=request.destination(from);
                stamp(digest,dest);
                user.checkPut(target.key(),dest);
                target(target,dest,file.sha256());
            }
            verify(file);
            bytes+=file.size();
        }
        var warnings=new ArrayList<String>();
        if(!request.whole() && version!=null) warnings.add("Nur diese Datei ist ausgewählt. Die zugehörige Maven-Version kann dadurch unvollständig sein.");
        if(request.whole()) warnings.add("Die gesamte Version umfasst alle direkt im Versionsordner gespeicherten Dateien.");
        if(request.whole() && source.remote()) warnings.add("Nur bereits zwischengespeicherte Dateien werden übernommen. Der Cache kann unvollständig sein.");
        if(request.whole() || index!=null) warnings.add("Jarbor gleicht die übergeordnete Maven-Versionsliste automatisch ab.");
        if(request.removes() && checks.protectedTarget(source.key())){
            stamp(digest,"protected-source");
            warnings.add("Die Quelle kann im geschützten Repository nicht wiederhergestellt werden. Der Papierkorb belegt weiter Speicherplatz.");
        }else if(request.removes()) warnings.add("Die Quelle bleibt im Papierkorb wiederherstellbar. Der Speicherplatz bleibt belegt.");
        if(!request.whole() && target!=null && !request.destination(path).equals(path))
            warnings.add("Der Zielpfad ändert sich. Der Dateiinhalt und eingebettete Maven-Koordinaten bleiben unverändert.");
        var preview=new Preview(HexFormat.of().formatHex(digest.digest()),files.size(),bytes,
                files.stream().limit(100).map(Storage.Item::path).toList(),warnings);
        return new Plan(source,target,files,index!=null,preview);
    }

    private void verify(Storage.Item file) throws IOException {
        var path=store.file(file);
        conflict(!Files.isRegularFile(path) || Files.size(path)!=file.size(),"Die gespeicherte Datei ist nicht vollständig verfügbar.");
    }

    @PostMapping("/artifacts/preview")
    @Transactional(readOnly=true,isolation=org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    Preview preview(@RequestAttribute Access.User user,@RequestBody Request request) throws IOException {
        return plan(user,request,false).preview;
    }

    private UUID archive(Request request,Plan plan,String actor){
        UUID batch=UUID.randomUUID();
        c.db.update("""
             insert into trash_batches(id,repo,path,actor,action,whole,indexed) values(?,?,?,?,?,?,?)
             """,batch,plan.source.key(),request.path,actor,request.action,request.whole(),plan.indexed);
        for(var file:plan.files){
            c.db.update("""
                insert into trash_files(batch,path,size,sha256,sha1,md5,sha512,created,properties,property_revision)
                select ?,path,size,sha256,sha1,md5,sha512,created,properties,property_revision from artifacts where repo=? and path=?
                """,batch,file.repo(),file.path());
            c.db.update("delete from artifacts where repo=? and path=?",file.repo(),file.path());
            c.log(actor,request.transfers()?"MOVE":"DELETE_ARTIFACT",file.repo(),file.path());
        }
        return batch;
    }
    private void link(Storage.Item file,String repo,String path,String actor,String action){
        c.db.update("""
             insert into artifacts(repo,path,size,sha256,sha1,md5,sha512,properties,maven) values(?,?,?,?,?,?,?,?::jsonb,?::jsonb)
             """,repo,path,file.size(),file.sha256(),file.sha1(),file.md5(),file.sha512(),file.propertyJson(),MavenCoordinates.json(path));
        c.log(actor,action,repo,path);
    }

    @PostMapping("/artifacts/apply")
    @Transactional(rollbackFor=IOException.class)
    Result apply(@RequestAttribute Access.User user,@RequestBody Request request) throws IOException {
        require(request.revision!=null && !request.revision.isBlank(),"Bitte zuerst die Vorschau laden.");
        var current=lock(user);
        var plan=plan(current,request,true);
        conflict(!plan.preview.revision.equals(request.revision),"Die Auswahl hat sich geändert. Bitte die Vorschau neu laden.");
        UUID batch=null;
        if(request.removes()){
            batch=archive(request,plan,current.name());
            versions.reconcile(plan.source,Versions.of(request.path),false,current.name());
        }
        if(plan.target!=null){
            for(var item:plan.files)
                link(item,plan.target.key(),request.destination(item.path()),current.name(),request.removes()?"MOVE":"COPY");
            var destination=Versions.of(request.destination(request.path));
            if(destination!=null && (request.whole() || plan.indexed || store.find(plan.target.key(),destination.index())!=null))
                versions.reconcile(plan.target,destination,true,current.name());
        }
        if(plan.target!=null) store.checkQuota(plan.target.key());
        if(request.removes() && (plan.target==null || !plan.source.key().equals(plan.target.key())))
            store.checkQuota(plan.source.key());
        return new Result(plan.files.size(),batch);
    }

    @GetMapping("/trash")
    Map<String,Object> trash(@RequestAttribute Access.User user,@RequestParam(defaultValue="") String q,
                            @RequestParam(defaultValue="0") int offset,@RequestParam(defaultValue="50") int limit){
        require(offset>=0 && limit>0 && limit<=200 && q.length()<512,"Ungültiger Suchbereich");
        if(user.tokenId()!=null || !(user.rights().scoped() || user.role().equals("admin")))
            return Map.of("total",0,"items",List.of());
        var rights=user.rights();
        var removal=new Rights(rights.role(),rights.rules().stream().filter(r->r.level().equals("remove")).toList());
        var args=new ArrayList<Object>();
        String condition=c.visible(null,args,removal);
        if(!q.isBlank()){
            args.add(q.strip().toLowerCase(Locale.ROOT));
            condition+=" and strpos(lower(repo||'/'||path||' '||actor),?)>0";
        }
        long total=c.db.queryForObject("select count(*) from trash_batches where "+condition,Long.class,args.toArray());
        args.add(limit);
        args.add(offset);
        var items=c.db.query("""
             select b.*,x.n,x.bytes,x.paths from (select * from trash_batches where
             """+condition+"""
              order by deleted desc,id limit ? offset ?) b
             join lateral (select count(*) as n,sum(size) as bytes,
                (array_agg(path order by path))[1:100] as paths from trash_files where batch=b.id) x on true
             order by b.deleted desc,b.id
             """,(r,i)->new Trash(r.getObject("id",UUID.class),r.getString("repo"),
                r.getBoolean("whole")?Versions.parent(r.getString("path")):r.getString("path"),
                r.getString("actor"),r.getTimestamp("deleted").toInstant(),r.getString("action"),
                r.getLong("n"),r.getLong("bytes"),List.of((String[])r.getArray("paths").getArray())),args.toArray());
        return Map.of("total",total,"items",items);
    }

    @PostMapping("/trash/{id}/restore")
    @Transactional(rollbackFor=IOException.class)
    Result restore(@RequestAttribute Access.User user,@PathVariable UUID id) throws IOException {
        var current=lock(user);
        var batch=c.db.query("select * from trash_batches where id=? for update",
                (r,i)->new Batch(id,r.getString("repo"),r.getString("path"),r.getString("actor"),
                        r.getTimestamp("deleted").toInstant(),r.getString("action"),r.getBoolean("whole"),
                        r.getBoolean("indexed")),id).stream().findFirst()
                .orElseThrow(()->new ResponseStatusException(NOT_FOUND,"Papierkorbeintrag fehlt."));
        allow(current.remove(batch.repo,batch.path));
        checks.requireDirectWrite(batch.repo);
        var repo=c.get(batch.repo);
        c.guard(repo,true);
        repo.checkEnabled();
        require(repo.local(),"Wiederherstellung nur für lokale Repositories.");
        if(batch.whole) conflict(!directory(batch.repo,Versions.parent(batch.path)).isEmpty(),
                "Das ursprüngliche Versionsverzeichnis ist bereits belegt.");
        else conflict(managedSnapshot(batch.repo,batch.path),"Das Ziel gehört inzwischen zu einem verwalteten Snapshot.");
        var files=c.db.query("select ?::text as repo,f.* from trash_files f where batch=? order by path",
                Storage::row,batch.repo,id);
        conflict(files.isEmpty(),"Leerer Papierkorbeintrag.");
        for(var file:files){
            allow(current.remove(batch.repo,file.path()));
            target(repo,file.path(),null);
            verify(file);
        }
        for(var file:files) link(file,batch.repo,file.path(),current.name(),"RESTORE");
        if(batch.indexed) versions.reconcile(repo,Versions.of(batch.path),true,current.name());
        store.checkQuota(repo.key());
        c.db.update("delete from trash_batches where id=?",id);
        return new Result(files.size(),null);
    }
}
