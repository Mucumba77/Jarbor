package dev.jarbor.builds;

import dev.jarbor.builds.internal.persistence.BuildStore;
import dev.jarbor.artifactmodel.ArtifactPath;
import dev.jarbor.artifactmodel.Checksums;
import dev.jarbor.artifacts.Storage;
import dev.jarbor.artifacts.Versions;
import dev.jarbor.identity.Access;
import dev.jarbor.repositories.Catalog;
import java.io.*;
import java.nio.file.Files;
import java.security.*;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static dev.jarbor.builds.Builds.*;
import static dev.jarbor.shared.Inputs.require;
import static org.springframework.http.HttpStatus.CONFLICT;

@Service
class BuildPromotion {
    private final BuildStore db;
    private final Catalog c;
    private final Builds builds;
    private final Storage store;
    private final Versions versions;
    private final ReleaseChecks checks;
    BuildPromotion(BuildStore db,Catalog c,Builds builds,Storage store,Versions versions,ReleaseChecks checks){
        this.db=db;
        this.checks=checks;
        this.c=c;this.builds=builds;this.store=store;this.versions=versions;
    }

    record Preview(String revision,int count,long bytes,List<String> paths,List<String> warnings){}
    record Plan(Builds.Summary build,Catalog.Repo target,List<Storage.Item> items,
                Set<ArtifactPath.Version> versions,Preview preview,List<ReleaseChecks.Check> proofs){}

    private static void stamp(MessageDigest digest,Object... values){
        for(Object value:values){
            digest.update(Objects.toString(value,"").getBytes(java.nio.charset.StandardCharsets.UTF_8));
            digest.update((byte)0);
        }
    }

    private void verify(Storage.Item item){
        MessageDigest sha=Checksums.digest("sha256");
        try(var in=new DigestInputStream(Files.newInputStream(store.file(item)),sha)){
            long bytes=in.transferTo(OutputStream.nullOutputStream());
            conflict(bytes!=item.size() || !HexFormat.of().formatHex(sha.digest()).equals(item.sha256()),
                    "Integritätsprüfung fehlgeschlagen. "+item.path());
        }catch(IOException e){throw new ResponseStatusException(CONFLICT,"Datei nicht lesbar. "+item.path());}
    }

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    Preview preview(Access.User user,UUID id,String destination){
        return plan(user,id,destination,false).preview();
    }

    private Plan plan(Access.User user,UUID id,String destination,boolean applying){
        allow(!user.role().equals("read"));
        var detail=builds.detail(user,id);
        require(destination!=null && !destination.isBlank(),"Ziel-Repository fehlt.");
        var sources=new TreeMap<String,Catalog.Repo>();
        for(var file:detail.artifacts()){
            user.checkPut(destination,file.path());
            conflict(file.repo().equals(destination),"Quelle und Ziel sind identisch.");
            conflict(ArtifactPath.snapshot(file.path()),"Snapshots können nicht als Release freigegeben werden.");
            conflict(!file.state().equals("available"),"Build-Datei fehlt oder wurde geändert. "+file.path());
            sources.computeIfAbsent(file.repo(),c::get);
        }
        var target=c.get(destination);
        target.checkEnabled();
        require(target.local(),"Für die Freigabe ist ein lokales Ziel erforderlich.");
        sources.put(destination,target);
        var digest=Checksums.digest("sha256");
        stamp(digest,user.receiptOwner(),id,destination);
        for(var repo:sources.values()){
            if(applying) c.guard(repo,true);
            stamp(digest,repo.instanceId(),repo.revision());
        }
        stamp(digest,c.quotaRevision(destination));
        var entries=new ArrayList<Storage.Item>();
        var directories=new LinkedHashSet<ArtifactPath.Version>();
        var verified=new HashSet<String>();
        long bytes=0;
        for(var file:detail.artifacts()){
            var source=sources.get(file.repo());
            source.checkEnabled();
            conflict(!source.local() || !source.instanceId().equals(file.instance()),"Quell-Repository wurde ersetzt.");
            String path=file.path();
            allow(user.rights().read(source.key(),path) && source.options().accepts(path) && target.options().accepts(path));
            conflict(!Catalog.acceptsVersion(target,path),"Ziel erlaubt keine Releases.");
            var current=store.annotated(source.key(),path);
            conflict(current==null || !current.sha256().equals(file.sha256()) || current.size()!=file.size(),
                    "Build-Datei fehlt oder wurde geändert. "+path);
            conflict(store.find(destination,path)!=null,"Zielpfad bereits belegt. "+path);
            store.checkReservation(destination,path,file.sha256());
            var version=ArtifactPath.version(path);
            if(version!=null && directories.add(version)){
                user.checkPut(destination,version.index());
                allow(target.options().accepts(version.index()));
                conflict(store.hasFiles(destination,version.directory()),
                        "Zielversion bereits belegt. "+version.coordinates());
                var index=store.find(destination,version.index());
                if(index!=null){
                    stamp(digest,index.path(),index.sha256(),index.created());
                    if(verified.add(index.sha256())) verify(index);
                }
            }
            stamp(digest,file.repo(),path,current.sha256(),current.created(),current.propertyRevision());
            if(verified.add(current.sha256())) verify(current);
            entries.add(current);
            bytes+=current.size();
        }
        List<ReleaseChecks.Check> proofs=List.of();
        if(checks.protectedTarget(destination)){
            proofs=checks.approve(detail,applying);
            stamp(digest,checks.policy());
            for(var proof:proofs)stamp(digest,proof.sha256(),proof.revision());
        }
        var preview=new Preview(HexFormat.of().formatHex(digest.digest()),entries.size(),bytes,
                entries.stream().map(Storage.Item::path).toList(),List.of(
                "Nur die aufgeführten Ausgaben werden kopiert. Quellen und Abhängigkeiten bleiben unverändert.",
                "Jarbor aktualisiert Maven-Versionslisten und prüft beim Freigeben die Speicherquote einschließlich Metadaten."));
        return new Plan(detail.build(),target,entries,directories,preview,proofs);
    }

    @Transactional(rollbackFor=IOException.class)
    Promotion apply(Access.User user,UUID id,String destination,String revision) throws IOException {
        require(revision!=null && !revision.isBlank(),"Bitte zuerst die Vorschau laden.");
        var actor=builds.lock(user);
        var plan=plan(actor,id,destination,true);
        conflict(!plan.preview.revision.equals(revision),"Der Stand hat sich geändert. Bitte die Vorschau neu laden.");
        for(var item:plan.items){
            store.link(item,destination,item.path());
            c.log(actor.name(),"COPY",destination,item.path());
        }
        for(var version:plan.versions) versions.reconcile(plan.target,version,true,actor.name());
        store.checkQuota(destination);
        checks.recordProof(id,plan.target,actor.name(),plan.proofs);
        var result=db.promote(id,destination,plan.target.instanceId(),actor.name(),plan.preview.count,plan.preview.bytes);
        c.log(actor.name(),"PROMOTE_BUILD",destination,plan.build.name()+"/"+plan.build.number());
        return result;
    }
}
