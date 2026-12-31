package dev.jarbor.operations;

import dev.jarbor.identity.IdentityAccess;
import dev.jarbor.operations.internal.persistence.BackupFileStore;
import dev.jarbor.operations.internal.persistence.BackupJobStore;
import dev.jarbor.operations.internal.persistence.BackupPolicyStore;
import dev.jarbor.shared.JsonInput;
import dev.jarbor.identity.Access;
import dev.jarbor.repositories.Catalog;
import tools.jackson.databind.JsonNode;
import jakarta.annotation.*;
import java.io.*;
import java.nio.file.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import org.slf4j.*;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import static dev.jarbor.shared.Inputs.require;
import static org.springframework.http.HttpStatus.*;

@Service
class Backups {
    record Job(UUID id,String action,UUID backupId,String status,Instant started,Instant finished,
               String message,String target,boolean scheduled){
        static Job from(BackupJobStore.Job job){
            return new Job(job.id(),job.action(),job.backupId(),job.status(),job.started(),job.finished(),
                    job.message(),job.target(),job.scheduled());
        }
    }
    record Item(UUID id,Instant created,boolean scheduled,long bytes,long objects,long files,String sha256,
                Instant verified,Boolean valid,boolean available){
        BackupArchive.Index index(){return new BackupArchive.Index(id,created.toString(),scheduled,bytes,objects,files,sha256);}
    }
    record Overview(String directory,String restoreRoot,String zone,boolean windows,boolean enabled,String time,
                    String revision,Instant nextRun,boolean busy,List<Job> jobs,List<Item> items){}

    private final IdentityAccess identities;
    private final BackupPolicyStore policy;
    private final BackupFileStore files;
    private final BackupJobStore jobs;
    private final Catalog c;
    private final BackupArchive archives;
    private final TransactionTemplate tx;
    private final JobCompletion completion;
    private final ExecutorService worker=Executors.newSingleThreadExecutor(Thread.ofPlatform().name("depot-backup").factory());
    private static final Logger log=LoggerFactory.getLogger(Backups.class);
    private final ZoneId zone=ZoneId.systemDefault();
    private boolean closing;

    Backups(IdentityAccess identities,BackupPolicyStore policy,BackupFileStore files,BackupJobStore jobs,
            Catalog c,BackupArchive archives,TransactionTemplate tx){
        this.identities=identities;
        this.policy=policy;
        this.files=files;
        this.jobs=jobs;
        this.c=c;
        this.archives=archives;
        this.tx=tx;
        this.completion=new JobCompletion(tx);
    }

    @PostConstruct
    void recover(){
        completion.submit("unterbrochene Sicherungen",()->{
            var interrupted=jobs.lockInterrupted();
            if(interrupted.isEmpty())return;
            if(jobs.recover()!=interrupted.size())throw new IllegalStateException("Sicherungsaufträge geändert.");
            for(var archive:interrupted)c.log("Jarbor","BACKUP_FAILED","",archive.toString());
        });
    }

    void retryCompletion(){completion.retry();}
    @PreDestroy
    void close(){
        synchronized(this){closing=true;}
        worker.close();
    }

    private Item item(BackupFileStore.Archive file){
        return new Item(file.id(),file.created(),file.scheduled(),file.bytes(),file.objects(),file.files(),
                file.sha256(),file.verified(),file.valid(),archives.available(file.id()));
    }

    private void save(BackupArchive.Index meta){
        files.register(meta.id(),Instant.parse(meta.created()),meta.scheduled(),meta.bytes(),meta.objects(),
                meta.files(),meta.sha256());
    }

    BackupArchive.Index verified(UUID id){
        return files.findByIdAndValidTrueAndVerifiedIsNotNull(id).map(this::item)
                .filter(Item::available).map(Item::index)
                .orElseThrow(()->new ResponseStatusException(CONFLICT,
                        "Die Sicherung fehlt oder ist nicht geprüft. Bitte eine verfügbare, geprüfte Sicherung wählen."));
    }

    // Also discover complete pairs on a replacement installation. Never replace a known digest.
    private void discover(){
        if(!Files.isDirectory(archives.directory,LinkOption.NOFOLLOW_LINKS)) return;
        var known=new HashSet<>(files.known());
        try(var metadata=Files.newDirectoryStream(archives.directory,"*.json")){
            for(var path:metadata){
                String file=path.getFileName().toString();
                if(file.length()!=41) continue;
                String name=file.substring(0,36);
                try{
                    var id=UUID.fromString(name);
                    if(!known.contains(id) && id.toString().equals(name)) save(archives.index(id));
                }catch(IOException|RuntimeException e){log.warn("Sicherungsindex nicht lesbar: {}",file);}
            }
        }catch(IOException e){throw new ResponseStatusException(SERVICE_UNAVAILABLE,"Sicherungsordner ist nicht lesbar.");}
    }

    // A status request must not re-index archives or update the backup catalog.
    Item latestAvailable(Access.User user){
        user.admin();
        return files.findAllByOrderByCreatedDescIdAsc().stream().map(this::item)
                .filter(Item::available).findFirst().orElse(null);
    }

    Overview overview(Access.User user){
        user.admin();
        discover();
        var recent=jobs.findTop100ByOrderByStartedDescIdAsc().stream().map(Job::from).toList();
        var items=files.findAllByOrderByCreatedDescIdAsc().stream().map(this::item).toList();
        var plan=policy.current();
        return new Overview(archives.directory.toString(),archives.restoreRoot.toString(),zone.getId(),
                File.separatorChar=='\\',plan.nextRun()!=null,plan.daily(),plan.revision().toString(),plan.nextRun(),
                recent.stream().anyMatch(j->j.status().equals("running")),recent,items);
    }

    static Instant next(String time,Instant now,ZoneId zone){
        var hour=LocalTime.parse(time);
        var day=now.atZone(zone).toLocalDate();
        var today=day.atTime(hour).atZone(zone).toInstant();
        return today.isAfter(now)?today:day.plusDays(1).atTime(hour).atZone(zone).toInstant();
    }
    private Instant nextRun(String time){
        return next(time,policy.databaseTime(),zone);
    }
    void schedule(Access.User user,JsonNode body){
        user.admin();
        String time=JsonInput.text(body,"time");
        require(body.path("enabled").isBoolean() && time.matches("([01][0-9]|2[0-3]):[0-5][0-9]"),"Ungültige Uhrzeit.");
        boolean enabled=body.path("enabled").booleanValue();
        tx.executeWithoutResult(status->{
            identities.lockAdmin(user);
            StorageAdmin.changed(policy.schedule(time,enabled?nextRun(time):null,UUID.randomUUID(),
                    JsonInput.text(body,"revision"))==0);
            c.log(user.name(),"BACKUP_SCHEDULE","",enabled?time+" "+zone:"Aus");
        });
    }

    Job create(Access.User user){return submit(user,"create",UUID.randomUUID(),null);}

    Job verify(Access.User user,UUID id){return submit(user,"verify",id,null);}

    Job restore(Access.User user,UUID id,JsonNode body){
        user.admin();
        require("WIEDERHERSTELLEN".equals(JsonInput.text(body,"confirm")),"Bestätigung fehlt.");
        return submit(user,"restore",id,JsonInput.text(body,"sha256"));
    }

    public void daily(){
        if(policy.due())
            submit(null,"create",UUID.randomUUID(),null);
    }

    private synchronized Job submit(Access.User user,String action,UUID id,String expected){
        if(user!=null) user.admin();
        if(closing || completion.pending() || jobs.running()){
            if(user==null) return null;
            throw new ResponseStatusException(CONFLICT,"Ein anderer Sicherungsauftrag läuft noch.");
        }
        var selected=action.equals("create")?null:files.findArchiveById(id).map(this::item)
                .filter(Item::available).orElseThrow(()->new ResponseStatusException(NOT_FOUND,"Sicherungsdatei fehlt."));
        if(action.equals("restore") && (!Boolean.TRUE.equals(selected.valid) || !selected.sha256.equals(expected)))
            throw new ResponseStatusException(CONFLICT,"Bitte die Sicherung zuerst erfolgreich prüfen.");
        var job=tx.execute(status->{
            if(user!=null) identities.lockAdmin(user);
            else{
                var due=policy.lockDue();
                if(due.isEmpty()) return null;
                policy.advance(nextRun(due.get()));
            }
            var jobId=UUID.randomUUID();
            jobs.start(jobId,action,id,user==null);
            return Job.from(jobs.findJobById(jobId));
        });
        if(job!=null) worker.execute(()->run(job,selected,user==null?"Jarbor (Zeitplan)":user.name()));
        return job;
    }

    private void validate(BackupArchive.Index index) throws IOException {
        boolean ok=false;
        try{
            archives.verify(index);
            ok=true;
        }finally{
            files.verify(index.id(),ok);
        }
    }

    private void run(Job job,Item selected,String actor){
        String message,target="",event;
        try{
            switch(job.action()){
                case "create" -> {
                    var meta=archives.create(job.backupId(),job.scheduled());
                    save(meta);
                    if(job.scheduled()) validate(meta);
                    message=job.scheduled()?"Sicherung erstellt und geprüft.":"Sicherung erstellt.";
                    event="BACKUP";
                }
                case "verify" -> {
                    validate(selected.index());
                    message="Archiv und enthaltene Dateien sind vollständig und stimmen mit den Prüfsummen überein.";
                    event="VERIFY_BACKUP";
                }
                case "restore" -> {
                    target=archives.restore(selected.index(),job.id()).toString();
                    message="Eigenständige Kopie vorbereitet. Die laufende Instanz bleibt unverändert.";
                    event="RESTORE_BACKUP";
                }
                default -> throw new IllegalStateException();
            }
        }catch(Exception e){
            log.warn("Sicherungsauftrag {} fehlgeschlagen: {}",job.id(),e.getClass().getSimpleName());
            event="BACKUP_FAILED";
            message=switch(job.action()){
                case "verify" -> "Integritätsprüfung fehlgeschlagen. ZIP, Indexdatei und Prüfsummen prüfen.";
                case "create" -> e.getCause() instanceof BackupArchive.MissingProfile missing ? missing.getMessage()
                        :"Sicherung fehlgeschlagen. Ordner, freien Speicher, Zertifikate, Schlüssel und Objekte prüfen.";
                default -> "Wiederherstellung fehlgeschlagen. Archiv, freien Speicher, PostgreSQL und lokalen Port 55439 prüfen.";
            };
        }
        finish(job,actor,event,message,target);
    }

    private void finish(Job job,String actor,String event,String message,String target){
        completion.submit("Sicherung "+job.id(),()->{
            String status=event.equals("BACKUP_FAILED")?"failed":"success";
            if(jobs.finish(job.id(),status,message,target)==1)
                c.log(actor,event,"",job.backupId().toString());
        });
    }
}
