package dev.jarbor.artifacts;

import dev.jarbor.shared.Inputs;
import dev.jarbor.identity.IdentityAccess;
import dev.jarbor.artifacts.internal.persistence.ArtifactMutations;
import dev.jarbor.artifacts.internal.persistence.PathFilter;
import dev.jarbor.artifacts.internal.persistence.TrashPersistence;
import dev.jarbor.artifactmodel.ArtifactPath;
import dev.jarbor.artifactmodel.Checksums;
import dev.jarbor.identity.Access;
import dev.jarbor.identity.Rights;
import dev.jarbor.repositories.Catalog;
import dev.jarbor.repositories.ReleasePolicy;
import java.io.*;
import java.nio.file.Files;
import java.util.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import static dev.jarbor.shared.Inputs.require;
import static org.springframework.http.HttpStatus.*;

@Service
class ArtifactOperations {
    private final IdentityAccess identities;
    private final ArtifactMutations mutations;
    private final TrashPersistence trash;
    private final Catalog c;
    private final Storage store;
    private final Versions versions;
    private final ReleasePolicy checks;
    ArtifactOperations(IdentityAccess identities,ArtifactMutations mutations,TrashPersistence trash,
                       Catalog c,Storage store,Versions versions,ReleasePolicy checks){
        this.identities=identities;
        this.mutations=mutations;
        this.trash=trash;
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

    private static void conflict(boolean condition,String message){
        if(condition) throw new ResponseStatusException(CONFLICT,message);
    }
    private static void allow(boolean permitted){
        if(!permitted) throw new ResponseStatusException(FORBIDDEN,"Erforderliche Berechtigung für diesen Pfad fehlt");
    }
    private Access.User lock(Access.User user){
        // Use the same permissions barrier as uploads. Never hold a lock across the confirmation dialog.
        return identities.lockForPublication(user);
    }
    private void guard(Catalog.Repo a,Catalog.Repo b){
        if(b==null || a.key().equals(b.key())) c.guard(a,true);
        else if(a.key().compareTo(b.key())<0){c.guard(a,true);c.guard(b,true);}
        else {c.guard(b,true);c.guard(a,true);}
    }

    private boolean managedSnapshot(String repo,String path){
        return ArtifactPath.snapshot(path) && store.find(repo,ArtifactPath.parent(path)+"/maven-metadata.xml")!=null;
    }
    private void target(Catalog.Repo repo,String path,String incomingHash){
        allow(repo.options().accepts(path));
        conflict(!Catalog.acceptsVersion(repo,path),"Version passt nicht zur Richtlinie des Ziel-Repositories.");
        conflict(store.find(repo.key(),path)!=null,"Ziel ist bereits belegt. Vorhandene Dateien bleiben unverändert.");
        if(incomingHash!=null) store.checkReservation(repo.key(),path,incomingHash);
    }
    private static void ordinary(String path){
        require(!ArtifactPath.metadata(path) && !ArtifactPath.name(path).equals("maven-metadata.xml") &&
                ArtifactPath.sidecar(path).isEmpty(),"Metadaten und Prüfsummen werden von Jarbor verwaltet.");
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
        String path=Inputs.safePath(request.path);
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
            String dest=Inputs.safePath(request.destination(path));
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
        var selected=store.selected(user,source,path);
        if(request.expectedSha256!=null){
            require(request.expectedSha256.matches("[0-9a-f]{64}"),"Ungültige SHA-256 der Ausgangsdatei.");
            conflict(!request.expectedSha256.equals(selected.sha256()),"Ausgangsdatei geändert. Bitte erneut prüfen.");
        }
        var version=ArtifactPath.version(path);
        require(!request.whole() || version!=null,"Kein Maven-Versionspfad.");
        conflict(!request.whole() && managedSnapshot(source.key(),path),"Diese Snapshot-Version kann nur vollständig bearbeitet werden.");
        var files=request.whole()?mutations.directory(source.key(),version.directory()):List.of(selected);
        var digest=Checksums.digest("sha256");
        stamp(digest,user.receiptOwner());
        stamp(digest,request.action);
        stamp(digest,request.scope);
        stamp(digest,path);
        stampRepo(digest,source);
        var index=version==null?null:store.find(source.key(),version.index());
        stampFile(digest,index);
        if(target!=null){
            stampRepo(digest,target);
            var targetVersion=ArtifactPath.version(request.destination(path));
            if(targetVersion!=null) stampFile(digest,store.find(target.key(),targetVersion.index()));
            if(request.whole()) conflict(mutations.hasFiles(target.key(),version.directory()),"Die Zielversion ist bereits belegt.");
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

    @Transactional(readOnly=true,isolation=org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    Preview preview(Access.User user,Request request) throws IOException {
        return plan(user,request,false).preview;
    }

    private UUID archive(Request request,Plan plan,String actor){
        UUID batch=trash.archive(plan.source.key(),request.path,actor,request.action,request.whole(),plan.indexed,plan.files);
        for(var file:plan.files){
            mutations.remove(file);
            c.log(actor,request.transfers()?"MOVE":"DELETE_ARTIFACT",file.repo(),file.path());
        }
        return batch;
    }
    private void link(Storage.Item file,String repo,String path,String actor,String action){
        mutations.link(file,repo,path);
        c.log(actor,action,repo,path);
    }

    @Transactional(rollbackFor=IOException.class)
    Result apply(Access.User user,Request request) throws IOException {
        require(request.revision!=null && !request.revision.isBlank(),"Bitte zuerst die Vorschau laden.");
        var current=lock(user);
        var plan=plan(current,request,true);
        conflict(!plan.preview.revision.equals(request.revision),"Die Auswahl hat sich geändert. Bitte die Vorschau neu laden.");
        UUID batch=null;
        if(request.removes()){
            batch=archive(request,plan,current.name());
            versions.reconcile(plan.source,ArtifactPath.version(request.path),false,current.name());
        }
        if(plan.target!=null){
            for(var item:plan.files)
                link(item,plan.target.key(),request.destination(item.path()),current.name(),request.removes()?"MOVE":"COPY");
            var destination=ArtifactPath.version(request.destination(request.path));
            if(destination!=null && (request.whole() || plan.indexed || store.find(plan.target.key(),destination.index())!=null))
                versions.reconcile(plan.target,destination,true,current.name());
        }
        if(plan.target!=null) store.checkQuota(plan.target.key());
        if(request.removes() && (plan.target==null || !plan.source.key().equals(plan.target.key())))
            store.checkQuota(plan.source.key());
        return new Result(plan.files.size(),batch);
    }

    @Transactional(readOnly=true,isolation=org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    Map<String,Object> trash(Access.User user,String q,int offset,int limit){
        require(offset>=0 && limit>0 && limit<=200 && q.length()<512,"Ungültiger Suchbereich");
        if(user.tokenId()!=null || !(user.rights().scoped() || user.role().equals("admin")))
            return Map.of("total",0,"items",List.of());
        var rights=user.rights();
        var removal=new Rights(rights.role(),rights.rules().stream().filter(r->r.level().equals("remove")).toList());
        var args=new ArrayList<Object>();
        String condition=PathFilter.visible(c,null,args,removal);
        var page=trash.list(condition,args,q,offset,limit);
        return Map.of("total",page.total(),"items",page.items());
    }

    @Transactional(rollbackFor=IOException.class)
    Result restore(Access.User user,UUID id) throws IOException {
        var current=lock(user);
        var batch=trash.lock(id)
                .orElseThrow(()->new ResponseStatusException(NOT_FOUND,"Papierkorbeintrag fehlt."));
        allow(current.remove(batch.repo(),batch.path()));
        checks.requireDirectWrite(batch.repo());
        var repo=c.get(batch.repo());
        c.guard(repo,true);
        repo.checkEnabled();
        require(repo.local(),"Wiederherstellung nur für lokale Repositories.");
        if(batch.whole()) conflict(mutations.hasFiles(batch.repo(),ArtifactPath.parent(batch.path())),
                "Das ursprüngliche Versionsverzeichnis ist bereits belegt.");
        else conflict(managedSnapshot(batch.repo(),batch.path()),"Das Ziel gehört inzwischen zu einem verwalteten Snapshot.");
        var files=trash.files(batch);
        conflict(files.isEmpty(),"Leerer Papierkorbeintrag.");
        for(var file:files){
            allow(current.remove(batch.repo(),file.path()));
            target(repo,file.path(),null);
            verify(file);
        }
        for(var file:files) link(file,batch.repo(),file.path(),current.name(),"RESTORE");
        if(batch.indexed()) versions.reconcile(repo,ArtifactPath.version(batch.path()),true,current.name());
        store.checkQuota(repo.key());
        trash.remove(batch);
        return new Result(files.size(),null);
    }
}
