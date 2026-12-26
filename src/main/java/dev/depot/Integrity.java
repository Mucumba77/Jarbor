package dev.depot;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.*;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.sql.*;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import org.slf4j.*;
import org.springframework.http.*;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import static org.springframework.http.HttpStatus.*;

@RestController
@RequestMapping("/api/v1/storage/integrity")
class Integrity {
    record Issue(String sha256,String repo,String path,boolean trash,long references,String reason){}
    record Job(UUID id,String status,Instant started,Instant finished,long total,long checked,long bytesRead,
               long errors,List<Issue> issues,String message){
        boolean active(){return status.equals("running")||status.equals("cancelling");}
    }
    record Overview(Job job){}
    private static final Logger log=LoggerFactory.getLogger(Integrity.class);
    private final Catalog c;
    private final IntegrityScan scan;
    private final IntegrityPlan plan;
    private final StorageGate gate;
    private final ObjectMapper json;
    private final TransactionTemplate tx;
    private final ExecutorService worker=Executors.newSingleThreadExecutor(Thread.ofPlatform().name("depot-integrity").factory());
    private boolean closing;
    private Run run;
    private Job last;
    private Job pending;
    private boolean pendingScheduled;

    Integrity(Catalog c,IntegrityScan scan,StorageGate gate,ObjectMapper json,TransactionTemplate tx,IntegrityPlan plan){
        this.plan=plan;
        this.c=c;this.scan=scan;this.gate=gate;this.json=json;this.tx=tx;
    }

    static final class Run implements IntegrityScan.Progress {
        private final boolean scheduled;
        Run(boolean scheduled){this.scheduled=scheduled;}
        private final UUID id=UUID.randomUUID();
        private final Instant started=Instant.now();
        private volatile boolean cancelled;
        private Statement inventory;
        private volatile long total,bytes;
        private long checked,errors;
        private final List<Issue> issues=new ArrayList<>();
        public boolean cancelled(){return cancelled;}
        public synchronized void inventory(Statement statement){inventory=statement;}
        synchronized void stop(){
            cancelled=true;
            if(inventory!=null){
                try{inventory.cancel();}
                catch(SQLException e){log.warn("Abbruch wird nach der Bestandsaufnahme wirksam.",e);}
            }
        }
        public void total(long n){total=n;}
        public void bytes(int n){bytes+=n;}
        public synchronized void checked(IntegrityScan.ObjectRef r,String reason){
            checked++;
            if(reason==null)return;
            errors++;
            if(issues.size()<100)issues.add(new Issue(r.sha256(),r.repo(),r.path(),r.trash(),r.references(),reason));
        }
        synchronized Job snapshot(String status,String message){
            Instant finished=status.equals("running")||status.equals("cancelling")?null:Instant.now();
            return new Job(id,status,started,finished,total,checked,bytes,errors,List.copyOf(issues),message);
        }
    }

    private void save(Job job,boolean scheduled){
        try{
            String report=json.writeValueAsString(job);
            c.db.update("""
                    insert into integrity_report(report,scheduled) values(?::jsonb,?)
                    on conflict(singleton) do update set report=excluded.report,scheduled=excluded.scheduled
                    """,report,scheduled);
            if(!job.active())plan.archive(job,scheduled,report);
        }catch(JsonProcessingException e){throw new IllegalStateException(e);}
    }
    @PostConstruct
    void recover() throws IOException {
        var rows=c.db.queryForList("select report::text as data,scheduled from integrity_report");
        if(rows.isEmpty())return;
        var row=rows.getFirst();
        last=json.readValue((String)row.get("data"),Job.class);
        boolean interrupted=last.active();
        if(interrupted)last=new Job(last.id(),"failed",last.started(),Instant.now(),0,0,0,0,List.of(),
                "Der Server wurde während der Prüfung beendet. Bitte erneut prüfen.");
        // Import a 1.8 report once. Previously archived IDs are idempotent on restart.
        tx.executeWithoutResult(status->{
            if(interrupted){
                save(last,(boolean)row.get("scheduled"));
                c.log("Jarbor","INTEGRITY_END","",last.id()+" · failed · Serverstopp");
            }else plan.archive(last,(boolean)row.get("scheduled"),(String)row.get("data"));
        });
    }
    @PreDestroy
    void shutdown(){
        synchronized(this){
            closing=true;
            if(run!=null)run.stop();
        }
        worker.close();
    }

    private Job current(){return run==null?last:run.snapshot(run.cancelled?"cancelling":"running","");}
    private Job lookup(UUID id){
        var job=current();
        if(job==null || !job.id().equals(id))throw new ResponseStatusException(NOT_FOUND,"Prüfbericht nicht mehr vorhanden.");
        return job;
    }
    synchronized Issue repairIssue(UUID id,String sha256){
        var job=lookup(id);
        if(!"completed".equals(job.status()))
            throw new ResponseStatusException(CONFLICT,"Bitte zuerst die Integritätsprüfung abschließen.");
        var issue=job.issues().stream().filter(i->i.sha256().equals(sha256)).findFirst()
                .orElseThrow(()->new ResponseStatusException(NOT_FOUND,"Objekt fehlt im aktuellen Prüfbericht."));
        if(!Set.of("missing","size","checksum").contains(issue.reason()))
            throw new ResponseStatusException(CONFLICT,"Dieser Befund kann nicht aus einer Sicherung repariert werden.");
        return issue;
    }
    static void validate(Access.User user,HttpServletRequest request,boolean write) throws IOException {
        user.admin();
        Catalog.require(request.getQueryString()==null,"Keine Parameter zulässig.");
        if(write)Catalog.require(JsonInput.body(request).isEmpty(),"Leeres JSON-Objekt erwartet.");
    }

    @GetMapping
    synchronized Overview status(@RequestAttribute Access.User user,HttpServletRequest request) throws IOException {
        validate(user,request,false);
        return new Overview(current());
    }
    @GetMapping("/{id}/export.json")
    synchronized ResponseEntity<Job> export(@RequestAttribute Access.User user,HttpServletRequest request,
                                            @PathVariable UUID id) throws IOException {
        validate(user,request,false);
        var job=lookup(id);
        if(job.active())throw new ResponseStatusException(CONFLICT,"Die Prüfung ist noch aktiv.");
        return download(job);
    }
    static ResponseEntity<Job> download(Job job){
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_JSON)
                .header(HttpHeaders.CONTENT_DISPOSITION,"attachment; filename=\"depot-integrity-"+job.id()+".json\"").body(job);
    }
    @PostMapping
    @ResponseStatus(ACCEPTED)
    Job start(@RequestAttribute Access.User user,HttpServletRequest request) throws IOException {
        validate(user,request,true);
        return launch(user,null,Instant.now());
    }

    @Scheduled(initialDelay=10000,fixedDelay=10000)
    public void tick(){
        synchronized(this){
            if(closing)return;
            flushReport();
        }
        var now=Instant.now();
        var due=plan.due(now);
        if(due==null)return;
        if(IntegrityPlan.expired(due.next(),now)){
            tx.executeWithoutResult(status->plan.advance(due,now,true));
            return;
        }
        // Give an already running backup priority. A busy slot is retried for one hour.
        if(c.db.queryForObject("select exists(select 1 from backup_jobs where status='running')",Boolean.class))return;
        launch(null,due,now);
    }

    private synchronized Job launch(Access.User user,IntegrityPlan.Plan slot,Instant now){
        boolean scheduled=slot!=null;
        if(closing)throw new ResponseStatusException(SERVICE_UNAVAILABLE,"Der Server wird beendet.");
        if(pending!=null)throw new ResponseStatusException(SERVICE_UNAVAILABLE,"Der letzte Prüfbericht ist noch nicht gespeichert.");
        try{gate.reserveInspection();}
        catch(ResponseStatusException busy){
            if(scheduled && busy.getStatusCode().equals(CONFLICT))return null;
            throw busy;
        }
        try{
            var next=new Run(scheduled);
            var job=next.snapshot("running","");
            boolean accepted=Boolean.TRUE.equals(tx.execute(status->{
                if(scheduled){
                    if(!plan.advance(slot,now,false))return false;
                }else user.lockAdmin(c.db);
                save(job,scheduled);
                c.log(scheduled?"Jarbor (Zeitplan)":user.name(),"INTEGRITY_START","",job.id().toString());
                return true;
            }));
            if(!accepted)return null;
            worker.execute(()->execute(next));
            run=next;
            return job;
        }finally{
            if(run==null)gate.releaseInspection();
        }
    }

    @PostMapping("/{id}/cancel")
    @ResponseStatus(ACCEPTED)
    Job cancel(@RequestAttribute Access.User user,HttpServletRequest request,@PathVariable UUID id) throws IOException {
        validate(user,request,true);
        synchronized(this){
            if(!lookup(id).active())throw new ResponseStatusException(CONFLICT,"Die Prüfung ist bereits beendet.");
            if(!run.cancelled){
                tx.executeWithoutResult(status->{
                    user.lockAdmin(c.db);
                    c.log(user.name(),"INTEGRITY_CANCEL","",id.toString());
                });
                run.stop();
            }
            return current();
        }
    }
    // Keep an unsaved result until the transaction succeeds. A lost commit
    // acknowledgement must not create another history row or completion event.
    private void flushReport(){
        var result=pending;
        if(result==null)return;
        tx.executeWithoutResult(status->{
            if(c.db.queryForObject("select exists(select 1 from integrity_history where id=?)",Boolean.class,result.id()))return;
            save(result,pendingScheduled);
            c.log("Jarbor","INTEGRITY_END","",result.id()+" · "+result.status()+" · "+result.checked()+" geprüft · "+result.errors()+" Fehler");
        });
        last=result;
        pending=null;
    }

    private void execute(Run active){
        boolean failed=true;
        try{
            scan.run(active);
            failed=!active.cancelled && active.checked!=active.total;
        }catch(IOException|RuntimeException e){
            log.error("Integritätsprüfung {} fehlgeschlagen",active.id,e);
        }finally{
            synchronized(this){
                try{
                    pending=failed?active.snapshot("failed","Bestand konnte nicht vollständig geprüft werden. Prüfe Speicherzuordnung und Serverprotokoll."):
                            active.cancelled?active.snapshot("cancelled","Die Prüfung wurde abgebrochen."):
                            active.snapshot("completed","");
                    pendingScheduled=active.scheduled;
                    flushReport();
                }catch(RuntimeException e){
                    last=active.snapshot("failed","Speichern des Prüfberichts fehlgeschlagen. Jarbor versucht es erneut. Bitte Status aktualisieren.");
                    log.error("Prüfbericht {} nicht gespeichert",active.id,e);
                }finally{
                    run=null;
                    gate.releaseInspection();
                }
            }
        }
    }
}
