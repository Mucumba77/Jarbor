package dev.jarbor.operations;

import dev.jarbor.shared.Inputs;
import dev.jarbor.artifacts.ArtifactRetention;
import dev.jarbor.identity.IdentityAccess;
import dev.jarbor.operations.internal.persistence.BackupJobStore;
import dev.jarbor.operations.internal.persistence.MaintenanceStore;
import dev.jarbor.operations.internal.persistence.ObservationStore;
import dev.jarbor.operations.internal.persistence.StoragePolicyStore;
import dev.jarbor.artifactmodel.ArtifactPath;
import dev.jarbor.artifactmodel.Checksums;
import dev.jarbor.artifacts.ObjectFiles;
import dev.jarbor.identity.Access;
import dev.jarbor.repositories.Catalog;
import java.io.*;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;
import org.slf4j.*;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Service
public class Cleanup {
    private static final Logger log=LoggerFactory.getLogger(Cleanup.class);
    private final IdentityAccess identities;
    private final StoragePolicyStore policies;
    private final ObservationStore observations;
    private final MaintenanceStore maintenance;
    private final BackupJobStore backups;
    private final Catalog c;
    private final StorageGate gate;
    private final ObjectFiles files;
    private final TransactionTemplate tx;
    private final JobCompletion completion;
    private final ArtifactRetention retention;
    Cleanup(IdentityAccess identities,StoragePolicyStore policies,ObservationStore observations,MaintenanceStore maintenance,
            BackupJobStore backups,Catalog c,StorageGate gate,ObjectFiles files,TransactionTemplate tx,ArtifactRetention retention){
        this.retention=retention;
        this.identities=identities;
        this.policies=policies;
        this.observations=observations;
        this.maintenance=maintenance;
        this.backups=backups;
        this.c=c;
        this.gate=gate;
        this.files=files;
        this.tx=tx;
        this.completion=new JobCompletion(tx);
    }

    record Selection(String mode,String repo,int days){}
    record Entry(String repo,String path,Instant deleted,long bytes){}
    record Preview(String revision,long count,long files,long bytes,long objects,long freeBytes,List<Entry> items,
                   int orphanDays,long heldCount,long heldBytes,long untrackedCount,Instant nextEligibleAt){}
    record Result(long count,long objects,long freeBytes,long failed,long heldCount,long heldBytes){}
    record Plan(Preview preview,Map<String,Long> objects){}
    public record Policy(int orphanDays,String revision,Instant now){}
    public static class Stats {
        public long total,count,bytes,heldCount,heldBytes,untrackedCount;
        public Instant nextEligibleAt;
        public boolean eligible(long size,Instant observed,Policy policy){
            count++;
            bytes+=size;
            if(observed==null) untrackedCount++;
            else{
                var due=observed.plus(policy.orphanDays,ChronoUnit.DAYS);
                if(!due.isAfter(policy.now)) return true;
                if(nextEligibleAt==null || due.isBefore(nextEligibleAt)) nextEligibleAt=due;
            }
            heldCount++;
            heldBytes+=size;
            return false;
        }
    }

    static Policy policy(StoragePolicyStore.Policy row){
        return new Policy(row.orphanDays(),row.revision().toString(),row.now());
    }

    @EventListener(ApplicationReadyEvent.class)
    public void bind(){
        try{
            var row=policies.current();
            files.bind(row.storeId().toString(),row.bound(),row.bound()?Set.of():retention.references());
            if(!row.bound())policies.bind(row.storeId());
            observe();
        }catch(ResponseStatusException e){
            log.warn("Erste Erfassung verwaister Objekte verschoben: {}",e.getReason());
        }catch(IOException e){
            log.error("Bereinigung gesperrt: {}",e.getMessage());
        }
    }

    // Unknown files (including pre-upgrade files) are never dated by their mtime.
    // GET and preview remain read-only. Only a bound, exclusive scan can start their clock.
    void observe(){observe(null);}
    void observe(Access.User user){
        gate.enter();
        try{
            tx.executeWithoutResult(status->{
                if(user!=null)identities.lockAdmin(user);
                try{
                    var row=policies.current();
                    files.bind(row.storeId().toString(),true,Set.of());
                    scan(policy(row),null,null,true);
                }catch(IOException e){
                    throw new ResponseStatusException(CONFLICT,"Objektspeicher nicht eindeutig zugeordnet oder nicht lesbar.",e);
                }
            });
        }finally{gate.leave();}
    }

    private Stats scan(Policy policy,Map<String,Long> orphans,java.util.function.Consumer<String> stamp,
                       boolean recordMissing) throws IOException {
        var used=retention.references();
        var observed=observations.observations();
        var missing=new ArrayList<String>();
        var checked=stamp==null?null:new TreeMap<String,String>();
        var stats=new Stats();
        files.scan((hash,size)->{
            stats.total+=size;
            if(!used.contains(hash)){
                var since=observed.remove(hash);
                if(recordMissing && since==null) missing.add(hash);
                boolean eligible=stats.eligible(size,since,policy);
                if(checked!=null) checked.put(hash,size+"/"+since+"/"+eligible);
                if(eligible && orphans!=null) orphans.put(hash,size);
            }
        });
        if(checked!=null) checked.forEach((hash,entry)->stamp.accept(hash+"/"+entry));
        if(recordMissing){
            observations.observe(missing);
            observations.forget(observed.keySet());
        }
        return stats;
    }

    Stats stats(Policy policy) throws IOException {return scan(policy,null,null,false);}

    Plan plan(Selection s,String owner) throws IOException {
        return plan(s,owner,policy(policies.current()));
    }

    private Plan plan(Selection s,String owner,Policy policy) throws IOException {
        if(!s.repo.isEmpty()) Inputs.require(c.get(s.repo).local(),"Nur lokale Repositories haben einen Papierkorb.");
        var digest=Checksums.digest("sha256");
        var stamp=new java.util.function.Consumer<String>(){
            public void accept(String value){
                digest.update(value.getBytes(java.nio.charset.StandardCharsets.UTF_8));
                digest.update((byte)0);
            }
        };
        stamp.accept(owner);
        stamp.accept(s.toString());
        stamp.accept(policy.revision());
        stamp.accept(Integer.toString(policy.orphanDays()));
        var objects=new TreeMap<String,Long>();
        Map<String,Long> deferred=Map.of();
        var items=new ArrayList<Entry>();
        long count=0,totalFiles=0,bytes=0;
        if(!s.mode.equals("orphans")){
            var selected=retention.plan(s.repo,s.days,stamp);
            count=selected.count();
            totalFiles=selected.files();
            bytes=selected.bytes();
            for(var batch:selected.samples())
                items.add(new Entry(batch.repo(),batch.whole()?ArtifactPath.parent(batch.path()):batch.path(),
                        batch.deleted(),batch.bytes()));
            deferred=selected.deferred();
        }
        var stats=s.mode.equals("trash")?new Stats():scan(policy,objects,stamp,s.mode.equals("auto"));
        deferred.forEach((hash,size)->stamp.accept("defer/"+hash+"/"+size));
        stats.heldCount+=deferred.size();
        stats.heldBytes+=deferred.values().stream().mapToLong(Long::longValue).sum();
        long free=objects.values().stream().mapToLong(Long::longValue).sum();
        return new Plan(new Preview(HexFormat.of().formatHex(digest.digest()),count,totalFiles,bytes,objects.size(),free,items,
                policy.orphanDays(),stats.heldCount,stats.heldBytes,stats.untrackedCount,stats.nextEligibleAt),objects);
    }

    // Commit the logical deletion first. On crash or filesystem error only unreferenced
    // objects can remain, and a later orphan pass can retry them.
    Result apply(Access.User user,Selection requested,String revision){
        return execute(Objects.requireNonNull(user),requested,revision,null);
    }

    private Result execute(Access.User user,Selection requested,String revision,CleanupSchedule.Slot slot){
        UUID id=UUID.randomUUID();
        gate.enter();
        try{
            if(completion.pending())throw unconfirmed();
            String actor=user==null?"Jarbor (Automatik)":user.name();
            Result result=remove(id,user,requested,revision,slot,actor);
            if(result==null)return null;
            boolean failed=result.failed>0;
            boolean audit=user!=null || result.count+result.objects+result.failed>0;
            String summary=result.count+(result.count==1?" Vorgang, ":" Vorgänge, ")+
                    result.objects+(result.objects==1?" Objekt, ":" Objekte, ")+result.freeBytes+" Byte freigegeben, "+
                    result.heldCount+" zurückgestellt, "+result.failed+" Fehler";
            if(!completion.submit("Bereinigung "+id,()->finish(id,slot!=null,summary,failed,audit?actor:null)))
                throw unconfirmed();
            return result;
        }finally{gate.leave();}
    }

    private static ResponseStatusException unconfirmed(){
        return new ResponseStatusException(SERVICE_UNAVAILABLE,
                "Abschluss der Bereinigung noch unbestätigt. Bitte den Auftragsstatus prüfen.");
    }

    private Result remove(UUID id,Access.User user,Selection requested,String revision,CleanupSchedule.Slot slot,String actor){
        Plan job=null;
        try{
            job=tx.execute(status->{
                Selection s=requested;
                if(user==null){
                    if(!CleanupSchedule.advance(policies,slot,Instant.now()))return null;
                    s=new Selection("auto","",slot.days());
                }else{
                    identities.lockAdmin(user);
                    policies.lock();
                }
                Plan p;
                try{
                    var row=policies.current();
                    files.bind(row.storeId().toString(),true,Set.of());
                    p=plan(s,user==null?"system":user.receiptOwner(),policy(row));
                }catch(IOException e){
                    throw new ResponseStatusException(CONFLICT,"Objektspeicher nicht eindeutig zugeordnet oder nicht lesbar.",e);
                }
                if(user!=null) StorageAdmin.changed(!p.preview.revision.equals(revision));
                maintenance.beginCleanup(id,s.mode,user==null,"Bereinigung läuft.");
                if(p.preview.count>0) retention.purge(actor,s.repo,s.days);
                // Consume observations before touching files. A crash or failed unlink
                // cannot transfer an expired timestamp to a future object of the same hash.
                observations.forget(p.objects.keySet());
                return p;
            });
            if(job==null) return null;
            long failed=0,free=0;
            for(var object:job.objects.entrySet()){
                try{
                    files.remove(object.getKey(),object.getValue());
                    free+=object.getValue();
                }catch(IOException e){
                    failed++;
                    log.warn("Binärobjekt {} nicht entfernt",object.getKey(),e);
                }
            }
            return new Result(job.preview.count,job.objects.size()-failed,free,failed,
                    job.preview.heldCount,job.preview.heldBytes);
        }catch(RuntimeException failure){
            // Rejected manual previews leave no running entry. Only the scheduled slot may need claiming.
            if(job==null && user!=null && failure instanceof ResponseStatusException)throw failure;
            completion.submit("Bereinigung "+id,()->{
                String message="Bereinigung fehlgeschlagen. Bitte das Serverprotokoll prüfen.";
                if(slot!=null && CleanupSchedule.advance(policies,slot,Instant.now())){
                    maintenance.beginCleanup(id,"auto",true,"");
                }
                finish(id,slot!=null,message,true,actor);
            });
            throw failure;
        }
    }

    private void finish(UUID id,boolean scheduled,String message,boolean failed,String actor){
        if(maintenance.finish(id,failed?"failed":"success",message)==0)return;
        if(scheduled)policies.recordRun(message,failed);
        maintenance.trim();
        if(actor!=null)c.log(actor,"CLEANUP","",message);
    }

    void retryCompletion(){completion.retry();}

    @jakarta.annotation.PostConstruct
    void resume(){
        completion.submit("unterbrochene Bereinigungen",()->{
            String message="Bereinigung durch Serverstopp unterbrochen.";
            var interrupted=maintenance.interruptCleanup(message);
            for(var job:interrupted)c.log("Jarbor","CLEANUP","",message+" "+job.getId());
            if(interrupted.stream().anyMatch(MaintenanceStore.Interrupted::getScheduled))policies.recordRun(message,true);
            if(!interrupted.isEmpty())maintenance.trim();
            policies.lock();
            var slot=CleanupSchedule.slot(policies.current());
            if(slot.days()>0){
                var next=slot.schedule().onRestart(slot.due(),Instant.now(),java.time.ZoneId.systemDefault());
                if(!next.equals(slot.due()))policies.reschedule(next);
            }
        });
    }

    public void run(){
        if(completion.pending())return;
        var due=policies.due(Instant.now());
        if(due.isEmpty())return;
        var slot=CleanupSchedule.slot(due.orElseThrow());
        var now=Instant.now();
        if(IntegrityPlan.expired(slot.due(),now)){
            tx.executeWithoutResult(status->{
                if(CleanupSchedule.advance(policies,slot,now)){
                    maintenance.missed("cleanup","auto",slot.due());
                    policies.recordRun("Termin verpasst. Kein Lauf gestartet.",true);
                }
            });
            return;
        }
        // A busy gate leaves the slot pending. Retry without delaying other scheduled tasks.
        if(backups.running())return;
        try{execute(null,null,null,slot);}
        catch(ResponseStatusException e){
            if(e.getStatusCode()!=CONFLICT)throw e;
        }
    }
}
