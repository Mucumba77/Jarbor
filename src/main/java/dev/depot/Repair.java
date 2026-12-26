package dev.depot;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.servlet.http.HttpServletRequest;
import java.io.*;
import java.nio.file.*;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import org.slf4j.*;
import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import static dev.depot.Catalog.require;
import static org.springframework.http.HttpStatus.*;

@RestController
@RequestMapping("/api/v1/storage/integrity/{id}/repair")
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
    private final Catalog c;
    private final Integrity integrity;
    private final Backups backups;
    private final BackupArchive archive;
    private final RepairFiles files;
    private final StorageGate gate;
    private final TransactionTemplate tx;
    private static final Logger log=LoggerFactory.getLogger(Repair.class);

    Repair(Catalog c,Integrity integrity,Backups backups,BackupArchive archive,RepairFiles files,
           StorageGate gate,TransactionTemplate tx){
        this.c=c;this.integrity=integrity;this.backups=backups;this.archive=archive;
        this.files=files;this.gate=gate;this.tx=tx;
    }

    private static ResponseStatusException conflict(String reason){return new ResponseStatusException(CONFLICT,reason);}
    private static UUID uuid(JsonNode body,String field){
        String value=StorageAdmin.text(body,field);
        require(value.matches("[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}"),"Ungültige Kennung.");
        return UUID.fromString(value);
    }
    private static JsonNode body(HttpServletRequest request,Access.User user,int fields)throws IOException{
        user.admin();
        require(request.getQueryString()==null,"Keine Parameter zulässig.");
        var input=JsonInput.body(request);
        require(input.size()==fields,"Ungültige Angaben zur Reparatur.");
        return input;
    }
    private static Selection select(UUID job,JsonNode input,Access.User user){
        String hash=StorageAdmin.text(input,"sha256");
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
        var digest=Storage.hash("sha256");
        class Rows implements RowCallbackHandler {
            long active,trash,size=-1;
            final List<Example> paths=new ArrayList<>();
            public void processRow(java.sql.ResultSet row)throws java.sql.SQLException{
                var ref=new Example(row.getString("repo"),row.getString("path"),row.getBoolean("trash"));
                if(ref.trash)trash++;else active++;
                if(paths.size()<10)paths.add(ref);
                long length=row.getLong("size");
                if(length<0 || length>Storage.MAX_FILE || (size>=0 && size!=length))
                    throw conflict("Widersprüchliche Größenangaben. Bitte den Katalog prüfen.");
                size=length;
                for(int i=1;i<=7;i++){
                    digest.update(row.getString(i).getBytes(StandardCharsets.UTF_8));
                    digest.update((byte)0);
                }
            }
        }
        var rows=new Rows();
        c.db.query("""
                select a.repo,a.path,false as trash,a.size,r.instance_id,'' as batch,a.created
                  from artifacts a join repos r on a.repo=r.key where a.sha256=?
                union all
                select b.repo,f.path,true,f.size,r.instance_id,b.id::text,f.created
                  from trash_files f join trash_batches b on f.batch=b.id join repos r on b.repo=r.key where f.sha256=?
                order by trash,repo,path,batch
                """,rows,issue.sha256(),issue.sha256());
        if(rows.active+rows.trash!=issue.references() || rows.paths.isEmpty() ||
                !rows.paths.getFirst().equals(new Example(issue.repo(),issue.path(),issue.trash())))
            throw conflict("Die Verweise haben sich geändert. Bitte die Integritätsprüfung neu starten.");
        return new References(rows.size,rows.active,rows.trash,HexFormat.of().formatHex(digest.digest()),List.copyOf(rows.paths));
    }

    private Plan plan(Selection key){
        var issue=integrity.repairIssue(key.job,key.hash);
        var selected=backups.verified(key.backup);
        var refs=references(issue);
        var store=c.db.queryForList("select store_id::text from storage_policy where bound",String.class)
                .stream().findFirst().orElseThrow(()->conflict("Der Objektspeicher ist nicht zugeordnet."));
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

    @PostMapping("/preview")
    Preview preview(@PathVariable UUID id,@RequestAttribute Access.User user,HttpServletRequest request)throws IOException{
        var key=select(id,body(request,user,2),user);
        begin();
        try{
            var p=plan(key);
            archive.recoverObject(p.archive,key.hash,p.refs.size,OutputStream.nullOutputStream());
            user.refresh(c.db).admin();
            integrity.repairIssue(key.job,key.hash);
            return new Preview(remember(key,p),key.hash,key.backup,p.archive.sha256(),p.refs.size,p.refs.active,p.refs.trash,
                    p.damage.reason(),p.refs.paths);
        }catch(IOException e){throw sourceError(e);}
        finally{busy.set(false);}
    }

    @PostMapping("/apply")
    Result apply(@PathVariable UUID id,@RequestAttribute Access.User user,HttpServletRequest request)throws IOException{
        var input=body(request,user,4);
        var key=select(id,input,user);
        require("REPARIEREN".equals(StorageAdmin.text(input,"confirm")),"Bitte mit REPARIEREN bestätigen.");
        var revision=uuid(input,"revision");
        begin();
        try{
            var expected=consume(revision,key);
            String event=key.job+" · "+key.hash+" · "+key.backup;
            tx.executeWithoutResult(status->{
                user.lockAdmin(c.db);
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
                    user.lockAdmin(c.db);
                    c.log(user.name(),"REPAIR_OBJECT","",event);
                    c.db.update("update artifacts set usage_state=null where sha256=? and usage_state='failed'",key.hash);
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
