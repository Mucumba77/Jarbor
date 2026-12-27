package dev.depot;

import java.io.*;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;
import org.slf4j.*;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Service
class Cleanup {
    private static final Logger log=LoggerFactory.getLogger(Cleanup.class);
    private final Catalog c;
    private final StorageGate gate;
    private final ObjectFiles files;
    private final TransactionTemplate tx;
    Cleanup(Catalog c,StorageGate gate,ObjectFiles files,TransactionTemplate tx){
        this.c=c;
        this.gate=gate;
        this.files=files;
        this.tx=tx;
    }

    record Selection(String mode,String repo,int days){}
    record Entry(String repo,String path,Instant deleted,long bytes){}
    record Preview(String revision,long count,long files,long bytes,long objects,long freeBytes,List<Entry> items,
                   int orphanDays,long heldCount,long heldBytes,long untrackedCount,Instant nextEligibleAt){}
    record Result(long count,long objects,long freeBytes,long failed,long heldCount,long heldBytes){}
    record Plan(Preview preview,Map<String,Long> objects){}
    record Policy(int orphanDays,String revision,Instant now){}
    static class Stats {
        long total,count,bytes,heldCount,heldBytes,untrackedCount;
        Instant nextEligibleAt;
        boolean eligible(long size,Instant observed,Policy policy){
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

    Policy policy(){
        return c.db.queryForObject("select orphan_days,revision,now() from storage_policy",
                (r,i)->new Policy(r.getInt(1),r.getString(2),r.getTimestamp(3).toInstant()));
    }

    private Set<String> references(){
        Set<String> used=new HashSet<>();
        c.db.query("select sha256 from artifacts union all select sha256 from trash_files",
                r->{used.add(r.getString(1));});
        return used;
    }
    private String storeId(){
        return c.db.queryForObject("select store_id::text from storage_policy",String.class);
    }
    @EventListener(ApplicationReadyEvent.class)
    public void bind(){
        try{
            boolean bound=c.db.queryForObject("select bound from storage_policy",Boolean.class);
            files.bind(storeId(),bound,bound?Set.of():references());
            if(!bound) c.db.update("update storage_policy set bound=true");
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
                if(user!=null)user.lockAdmin(c.db);
                try{
                    files.bind(storeId(),true,Set.of());
                    scan(policy(),null,null,true);
                }catch(IOException e){
                    throw new ResponseStatusException(CONFLICT,"Objektspeicher nicht eindeutig zugeordnet oder nicht lesbar.",e);
                }
            });
        }finally{gate.leave();}
    }

    private Stats scan(Policy policy,Map<String,Long> orphans,java.util.function.Consumer<String> stamp,
                       boolean recordMissing) throws IOException {
        var used=references();
        var observed=new HashMap<String,Instant>();
        c.db.query("select sha256,observed_at from orphan_observations",
                r->{observed.put(r.getString(1),r.getTimestamp(2).toInstant());});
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
            c.db.batchUpdate("insert into orphan_observations(sha256) values(?) on conflict do nothing",
                    missing,500,(p,hash)->p.setString(1,hash));
            forget(observed.keySet());
        }
        return stats;
    }
    private void forget(Collection<String> hashes){
        c.db.batchUpdate("delete from orphan_observations where sha256=?",hashes,500,(p,hash)->p.setString(1,hash));
    }
    Stats stats(Policy policy) throws IOException {return scan(policy,null,null,false);}

    // Each query in a plan uses the same transaction timestamp. Match whole batches only.
    private static final String MATCH="""
            (b.repo=? or ?='') and b.deleted<=current_timestamp - ? * interval '24 hours'
            """;
    private static final String ELIGIBLE="select b.id from trash_batches b where "+MATCH;
    private static Object[] params(Selection s){return new Object[]{s.repo,s.repo,s.days};}

    Plan plan(Selection s,String owner) throws IOException {
        if(!s.repo.isEmpty()) Catalog.require(c.get(s.repo).local(),"Nur lokale Repositories haben einen Papierkorb.");
        var digest=Storage.hash("sha256");
        var stamp=new java.util.function.Consumer<String>(){
            public void accept(String value){
                digest.update(value.getBytes(java.nio.charset.StandardCharsets.UTF_8));
                digest.update((byte)0);
            }
        };
        stamp.accept(owner);
        stamp.accept(s.toString());
        var policy=policy();
        stamp.accept(policy.revision());
        stamp.accept(Integer.toString(policy.orphanDays()));
        var objects=new TreeMap<String,Long>();
        var deferred=new TreeMap<String,Long>();
        var items=new ArrayList<Entry>();
        long count=0,totalFiles=0,bytes=0;
        if(!s.mode.equals("orphans")){
            var batches=c.db.query("""
                    select b.id,b.repo,b.path,b.whole,b.deleted,count(*) as n,sum(f.size) as bytes
                    from trash_batches b join trash_files f on f.batch=b.id where
                    """+MATCH+" group by b.id order by b.deleted desc,b.id",(r,i)->{
                stamp.accept(r.getString("id"));
                if(i<100){
                    String path=r.getString("path");
                    items.add(new Entry(r.getString("repo"),r.getBoolean("whole")?Versions.parent(path):path,
                            r.getTimestamp("deleted").toInstant(),r.getLong("bytes")));
                }
                return new long[]{r.getLong("n"),r.getLong("bytes")};
            },params(s));
            count=batches.size();
            for(var batch:batches){totalFiles+=batch[0];bytes+=batch[1];}
            if(count>0) c.db.query("with selected as ("+ELIGIBLE+"""
                    ) select distinct f.sha256,f.size from trash_files f join selected s on s.id=f.batch
                    where not exists(select 1 from artifacts a where a.sha256=f.sha256)
                      and not exists(select 1 from trash_files t where t.sha256=f.sha256
                          and not exists(select 1 from selected other where other.id=t.batch))
                    """,r->{deferred.put(r.getString(1),r.getLong(2));},params(s));
        }
        var stats=s.mode.equals("trash")?new Stats():scan(policy,objects,stamp,s.mode.equals("auto"));
        deferred.forEach((hash,size)->stamp.accept("defer/"+hash+"/"+size));
        stats.heldCount+=deferred.size();
        stats.heldBytes+=deferred.values().stream().mapToLong(Long::longValue).sum();
        long free=objects.values().stream().mapToLong(Long::longValue).sum();
        return new Plan(new Preview(HexFormat.of().formatHex(digest.digest()),count,totalFiles,bytes,objects.size(),free,items,
                policy.orphanDays(),stats.heldCount,stats.heldBytes,stats.untrackedCount,stats.nextEligibleAt),objects);
    }

    private void purge(Selection s,String actor){
        // Keep only path history for stale publication guards, never an object reference.
        c.db.update("""
                insert into purged_paths(repo,path,release_hash)
                select distinct b.repo,f.path,case when f.path ~ '-SNAPSHOT/[^/]+$' or f.path like '%/maven-metadata.xml'
                    then null else f.sha256 end
                from trash_batches b join trash_files f on f.batch=b.id where
                """+MATCH+" on conflict do nothing",params(s));
        c.db.update("insert into events(actor,action,repo,path) select ?,'PURGE',b.repo,b.path from trash_batches b where "+
                MATCH,actor,s.repo,s.repo,s.days);
        c.db.update("delete from trash_batches b where "+MATCH,params(s));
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
            String actor=user==null?"Jarbor (Automatik)":user.name();
            var job=tx.execute(status->{
                Selection s=requested;
                if(user==null){
                    if(!CleanupSchedule.advance(c.db,slot,Instant.now()))return null;
                    s=new Selection("auto","",slot.days());
                }else{
                    user.lockAdmin(c.db);
                    c.db.queryForObject("select revision from storage_policy for update",String.class);
                }
                Plan p;
                try{
                    files.bind(storeId(),true,Set.of());
                    p=plan(s,user==null?"system":user.receiptOwner());
                }catch(IOException e){
                    throw new ResponseStatusException(CONFLICT,"Objektspeicher nicht eindeutig zugeordnet oder nicht lesbar.",e);
                }
                if(user!=null) StorageAdmin.changed(!p.preview.revision.equals(revision));
                c.db.update("""
                        insert into maintenance_runs(id,task,action,scheduled,status,summary)
                        values(?,'cleanup',?,?,'running','Bereinigung läuft.')
                        """,id,s.mode,user==null);
                if(p.preview.count>0) purge(s,actor);
                // Consume observations before touching files. A crash or failed unlink
                // cannot transfer an expired timestamp to a future object of the same hash.
                forget(p.objects.keySet());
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
            var result=new Result(job.preview.count,job.objects.size()-failed,free,failed,
                    job.preview.heldCount,job.preview.heldBytes);
            String summary=result.count+(result.count==1?" Vorgang, ":" Vorgänge, ")+
                    result.objects+(result.objects==1?" Objekt, ":" Objekte, ")+free+" Byte freigegeben, "+
                    result.heldCount+" zurückgestellt, "+failed+" Fehler";
            finish(id,user==null,summary,failed>0);
            if(user!=null || result.count+result.objects+result.failed>0) c.log(actor,"CLEANUP","",summary);
            return result;
        }catch(RuntimeException failure){
            // Only a committed logical deletion has a running entry. Rejected previews leave none.
            if(failure instanceof ResponseStatusException && user!=null)throw failure;
            tx.executeWithoutResult(status->{
                String message="Bereinigung fehlgeschlagen. Bitte das Serverprotokoll prüfen.";
                if(slot!=null && CleanupSchedule.advance(c.db,slot,Instant.now())){
                    c.db.update("""
                            insert into maintenance_runs(id,task,action,scheduled,status,summary)
                            values(?,'cleanup','auto',true,'running','')
                            """,id);
                }
                finish(id,slot!=null,message,true);
            });
            throw failure;
        }finally{gate.leave();}
    }

    private void finish(UUID id,boolean scheduled,String message,boolean failed){
        tx.executeWithoutResult(status->{
            if(c.db.update("""
                    update maintenance_runs set status=?,finished=now(),summary=? where id=? and status='running'
                    """,failed?"failed":"success",message,id)==0)return;
            if(scheduled)recordRun(message,failed);
            Maintenance.trim(c.db);
        });
    }

    private void recordRun(String message,boolean failed){
        c.db.update("update storage_policy set last_run=now(),last_result=?,last_failed=?",message,failed);
    }

    @jakarta.annotation.PostConstruct
    void resume(){
        tx.executeWithoutResult(status->{
            var interrupted=c.db.queryForList("""
                    update maintenance_runs set status='failed',finished=now(),
                        summary='Bereinigung durch Serverstopp unterbrochen.'
                    where task='cleanup' and status='running' returning scheduled
                    """,Boolean.class);
            if(interrupted.contains(true))recordRun("Bereinigung durch Serverstopp unterbrochen.",true);
            if(!interrupted.isEmpty())Maintenance.trim(c.db);
            var slot=c.db.queryForObject("select * from storage_policy for update",(r,i)->CleanupSchedule.slot(r));
            if(slot.days()>0){
                var next=slot.schedule().onRestart(slot.due(),Instant.now(),java.time.ZoneId.systemDefault());
                if(!next.equals(slot.due()))
                    c.db.update("update storage_policy set cleanup_next=?",java.sql.Timestamp.from(next));
            }
        });
    }

    @Scheduled(initialDelay=30000,fixedDelay=15000)
    public void run(){
        var due=c.db.query("select * from storage_policy where days>0 and cleanup_next<=?",
                (r,i)->CleanupSchedule.slot(r),java.sql.Timestamp.from(Instant.now()));
        if(due.isEmpty())return;
        var slot=due.getFirst();
        var now=Instant.now();
        if(IntegrityPlan.expired(slot.due(),now)){
            tx.executeWithoutResult(status->{
                if(CleanupSchedule.advance(c.db,slot,now)){
                    Maintenance.missed(c.db,"cleanup","auto",slot.due());
                    recordRun("Termin verpasst. Kein Lauf gestartet.",true);
                }
            });
            return;
        }
        // A busy gate leaves the slot pending. Retry without delaying other scheduled tasks.
        if(c.db.queryForObject("select exists(select 1 from backup_jobs where status='running')",Boolean.class))return;
        try{execute(null,null,null,slot);}
        catch(ResponseStatusException e){
            if(e.getStatusCode()!=CONFLICT)throw e;
        }
    }
}
