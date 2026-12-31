package dev.jarbor.operations;

import dev.jarbor.artifacts.ArtifactUsageIndex;
import dev.jarbor.identity.IdentityAccess;
import dev.jarbor.operations.internal.persistence.StoragePolicyStore;
import dev.jarbor.shared.JsonInput;
import dev.jarbor.artifactmodel.Checksums;
import dev.jarbor.artifacts.Storage;
import dev.jarbor.identity.Access;
import dev.jarbor.repositories.Catalog;
import tools.jackson.databind.JsonNode;
import java.io.*;
import java.nio.file.*;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import org.slf4j.*;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import static dev.jarbor.shared.Inputs.require;
import static org.springframework.http.HttpStatus.*;

@Service
class Repair {
    record Example(String repo,String path,boolean trash){}
    record Preview(UUID revision,String sha256,UUID backupId,String backupSha256,long bytes,
                   long active,long trash,String reason,List<Example> paths){}
    record Result(String sha256,long bytes,long active,long trash){}
    record Selection(UUID job,String hash,UUID backup,String owner){}
    record References(long size,long active,long trash,String fingerprint,List<Example> paths){}
    record Plan(String store,BackupArchive.Index archive,References refs,RepairFiles.Damage damage){}
    record Approval(Selection selection,Plan plan,Instant expires){}
    private final Map<UUID,Approval> approvals=new LinkedHashMap<>();
    private final AtomicBoolean busy=new AtomicBoolean();
    private final ArtifactUsageIndex index;
    private final IdentityAccess identities;
    private final StorageInventory inventory;
    private final StoragePolicyStore policy;
    private final Catalog c;
    private final Integrity integrity;
    private final Backups backups;
    private final BackupArchive archive;
    private final RepairFiles files;
    private final StorageGate gate;
    private final TransactionTemplate tx;
    private static final Logger log=LoggerFactory.getLogger(Repair.class);

    Repair(IdentityAccess identities,StorageInventory inventory,StoragePolicyStore policy,Catalog c,
           Integrity integrity,Backups backups,BackupArchive archive,RepairFiles files,
           StorageGate gate,TransactionTemplate tx,ArtifactUsageIndex index){
        this.index=index;
        this.identities=identities;
        this.inventory=inventory;
        this.policy=policy;
        this.c=c;this.integrity=integrity;this.backups=backups;this.archive=archive;
        this.files=files;this.gate=gate;this.tx=tx;
    }

    private static ResponseStatusException conflict(String reason){return new ResponseStatusException(CONFLICT,reason);}
    private static UUID uuid(JsonNode body,String field){
        String value=JsonInput.text(body,field);
        require(value.matches("[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}"),"Ungültige Kennung.");
        return UUID.fromString(value);
    }
    private static Selection select(UUID job,JsonNode input,Access.User user){
        String hash=JsonInput.text(input,"sha256");
        require(hash.matches("[0-9a-f]{64}"),"Ungültige SHA-256.");
        return new Selection(job,hash,uuid(input,"backupId"),user.receiptOwner());
    }
    private synchronized UUID remember(Selection key,Plan plan){
        var now=Instant.now();
        approvals.values().removeIf(row->!row.expires().isAfter(now));
        if(approvals.size()>=128)approvals.remove(approvals.keySet().iterator().next());
        var revision=UUID.randomUUID();
        approvals.put(revision,new Approval(key,plan,now.plusSeconds(900)));
        return revision;
    }
    private synchronized Plan consume(UUID revision,Selection key){
        var receipt=approvals.get(revision);
        if(receipt==null || !receipt.selection.equals(key) || !receipt.expires.isAfter(Instant.now()))
            throw conflict("Die Vorschau ist nicht mehr gültig. Bitte erneut prüfen.");
        approvals.remove(revision);
        return receipt.plan;
    }

    // Hash all bindings, including repository identity and trash batch. Display only a bounded sample.
    private References references(Integrity.Issue issue){
        var digest=Checksums.digest("sha256");
        class Rows {
            long active,trash,size=-1;
            final List<Example> paths=new ArrayList<>();
            void add(StorageInventory.Binding row){
                var ref=new Example(row.repo(),row.path(),row.trash());
                if(ref.trash)trash++;else active++;
                if(paths.size()<10)paths.add(ref);
                long length=row.size();
                if(length<0 || length>Storage.MAX_FILE || (size>=0 && size!=length))
                    throw conflict("Widersprüchliche Größenangaben. Bitte den Katalog prüfen.");
                size=length;
                for(String part:List.of(row.repo(),row.path(),Boolean.toString(row.trash()),Long.toString(length),
                        row.instanceId().toString(),row.batch(),row.created().toString())){
                    digest.update(part.getBytes(StandardCharsets.UTF_8));
                    digest.update((byte)0);
                }
            }
        }
        var rows=new Rows();
        inventory.bindings(issue.sha256(),rows::add);
        if(rows.active+rows.trash!=issue.references() || rows.paths.isEmpty() ||
                !rows.paths.getFirst().equals(new Example(issue.repo(),issue.path(),issue.trash())))
            throw conflict("Die Verweise haben sich geändert. Bitte die Integritätsprüfung neu starten.");
        return new References(rows.size,rows.active,rows.trash,HexFormat.of().formatHex(digest.digest()),List.copyOf(rows.paths));
    }

    private Plan plan(Selection key){
        var issue=integrity.repairIssue(key.job,key.hash);
        var selected=backups.verified(key.backup);
        var refs=references(issue);
        var store=policy.boundStoreId().orElseThrow(()->conflict("Der Objektspeicher ist nicht zugeordnet.")).toString();
        try{
            var damage=files.damage(store,key.hash,refs.size);
            if(!issue.reason().equals(damage.reason()))
                throw conflict("Der Befund ist nicht mehr aktuell. Bitte die Integritätsprüfung neu starten.");
            return new Plan(store,selected,refs,damage);
        }catch(IOException e){throw conflict("Der Objektspeicher oder die betroffene Datei kann nicht sicher geprüft werden.");}
    }

    private static ResponseStatusException sourceError(IOException e){
        return conflict(e instanceof FileNotFoundException?"Dieses Objekt fehlt in der Sicherung. Bitte eine andere wählen.":
                "Der Inhalt konnte nicht sicher bereitgestellt werden. Bitte Archiv, Prüfsummen und freien Speicher prüfen.");
    }
    private void begin(){
        if(!busy.compareAndSet(false,true))throw conflict("Eine andere Reparatur oder Vorprüfung läuft bereits.");
    }

    Preview preview(UUID id,Access.User user,JsonNode input){
        user.admin();
        require(input.size()==2,"Ungültige Angaben zur Reparatur.");
        var key=select(id,input,user);
        begin();
        try{
            var p=plan(key);
            archive.recoverObject(p.archive,key.hash,p.refs.size,OutputStream.nullOutputStream());
            identities.refresh(user).admin();
            integrity.repairIssue(key.job,key.hash);
            return new Preview(remember(key,p),key.hash,key.backup,p.archive.sha256(),p.refs.size,p.refs.active,p.refs.trash,
                    p.damage.reason(),p.refs.paths);
        }catch(IOException e){throw sourceError(e);}
        finally{busy.set(false);}
    }

    Result apply(UUID id,Access.User user,JsonNode input){
        user.admin();
        require(input.size()==4,"Ungültige Angaben zur Reparatur.");
        var key=select(id,input,user);
        require("REPARIEREN".equals(JsonInput.text(input,"confirm")),"Bitte mit REPARIEREN bestätigen.");
        var revision=uuid(input,"revision");
        begin();
        try{
            var expected=consume(revision,key);
            String event=key.job+" · "+key.hash+" · "+key.backup;
            tx.executeWithoutResult(status->{
                identities.lockAdmin(user);
                c.log(user.name(),"REPAIR_REQUEST","",event);
            });
            var published=new AtomicBoolean();
            try{
                return repair(user,key,expected,event,published);
            }catch(RuntimeException e){
                try{c.log(user.name(),published.get()?"REPAIR_UNCONFIRMED":"REPAIR_FAILED","",event);}
                catch(RuntimeException audit){e.addSuppressed(audit);}
                if(published.get()){
                    log.error("Objekt ersetzt, Datenbankabschluss unbestätigt: {}",event,e);
                    throw new ResponseStatusException(SERVICE_UNAVAILABLE,
                            "Datei ersetzt, Protokollierung nicht bestätigt. Bitte die Integritätsprüfung neu starten.");
                }
                throw e;
            }
        }finally{busy.set(false);}
    }

    private Result repair(Access.User user,Selection key,Plan expected,String event,AtomicBoolean published){
        // No exclusive lock while reading the whole archive. Recheck all mutable state at publication.
        if(!expected.equals(plan(key)))throw conflict("Der Bestand hat sich geändert. Bitte erneut prüfen.");
        Path staged;
        try{staged=files.stage(expected.archive,key.hash,expected.refs.size);}
        catch(IOException e){throw sourceError(e);}
        try{
            gate.enterRepair();
            try{
                if(!expected.equals(plan(key)))throw conflict("Der Bestand hat sich geändert. Bitte erneut prüfen.");
                var r=expected.refs;
                tx.executeWithoutResult(status->{
                    identities.lockAdmin(user);
                    c.log(user.name(),"REPAIR_OBJECT","",event);
                    index.retry(key.hash);
                    try{
                        files.publish(staged,key.hash,r.size);
                        published.set(true);
                    }
                    catch(IOException e){throw conflict("Die Datei konnte nicht atomar ersetzt werden. Bitte den Speicher prüfen.");}
                });
                return new Result(key.hash,r.size,r.active,r.trash);
            }finally{gate.leave();}
        }finally{
            if(!published.get())try{Files.deleteIfExists(staged);}
            catch(IOException e){log.warn("Temporäre Reparaturdatei konnte nicht entfernt werden.",e);}
        }
    }
}
