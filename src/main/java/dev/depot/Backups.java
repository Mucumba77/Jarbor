package dev.depot;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.annotation.*;
import java.io.*;
import java.nio.file.*;
import java.sql.*;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import org.slf4j.*;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static dev.depot.Catalog.require;
import static org.springframework.http.HttpStatus.*;

@RestController
@RequestMapping("/api/v1/backups")
class Backups {
    record Job(UUID id,String action,UUID backupId,String status,Instant started,Instant finished,
               String message,String target,boolean scheduled){}
    record Item(UUID id,Instant created,boolean scheduled,long bytes,long objects,long files,String sha256,
                Instant verified,Boolean valid,boolean available){
        BackupArchive.Index index(){return new BackupArchive.Index(id,created.toString(),scheduled,bytes,objects,files,sha256);}
    }
    record Overview(String directory,String restoreRoot,String zone,boolean windows,boolean enabled,String time,
                    String revision,Instant nextRun,boolean busy,List<Job> jobs,List<Item> items){}

    private final Catalog c;
    private final BackupArchive archives;
    private final TransactionTemplate tx;
    private final ExecutorService worker=Executors.newSingleThreadExecutor(Thread.ofPlatform().name("depot-backup").factory());
    private static final Logger log=LoggerFactory.getLogger(Backups.class);
    private final ZoneId zone=ZoneId.systemDefault();
    private boolean closing;

    Backups(Catalog c,BackupArchive archives,TransactionTemplate tx){
        this.c=c;
        this.archives=archives;
        this.tx=tx;
    }

    @PostConstruct
    void recover(){
        c.db.update("update backup_jobs set status='failed',finished=now(),message='Durch Serverstopp unterbrochen.' where status='running'");
    }
    @PreDestroy
    void close(){
        synchronized(this){closing=true;}
        worker.close();
    }

    private static Instant instant(ResultSet r,String column) throws SQLException {
        var time=r.getTimestamp(column);
        return time==null?null:time.toInstant();
    }
    private static Job job(ResultSet r,int i) throws SQLException {
        return new Job(r.getObject("id",UUID.class),r.getString("action"),r.getObject("backup_id",UUID.class),
                r.getString("status"),instant(r,"started"),instant(r,"finished"),r.getString("message"),
                r.getString("target"),r.getBoolean("scheduled"));
    }
    private Item item(ResultSet r,int i) throws SQLException {
        UUID id=r.getObject("id",UUID.class);
        return new Item(id,instant(r,"created"),r.getBoolean("scheduled"),r.getLong("bytes"),r.getLong("objects"),
                r.getLong("files"),r.getString("sha256"),instant(r,"verified"),r.getObject("valid",Boolean.class),
                archives.available(id));
    }
    private void save(BackupArchive.Index meta){
        c.db.update("""
             insert into backup_files(id,created,scheduled,bytes,objects,files,sha256) values(?,?,?,?,?,?,?)
             on conflict(id) do nothing
             """,meta.id(),Timestamp.from(Instant.parse(meta.created())),meta.scheduled(),meta.bytes(),meta.objects(),
                meta.files(),meta.sha256());
    }

    BackupArchive.Index verified(UUID id){
        return c.db.query("select * from backup_files where id=? and valid and verified is not null",this::item,id)
                .stream().filter(Item::available).map(Item::index).findFirst()
                .orElseThrow(()->new ResponseStatusException(CONFLICT,
                        "Die Sicherung fehlt oder ist nicht geprüft. Bitte eine verfügbare, geprüfte Sicherung wählen."));
    }

    // Also discover complete pairs on a replacement installation. Never replace a known digest.
    private void discover(){
        if(!Files.isDirectory(archives.directory,LinkOption.NOFOLLOW_LINKS)) return;
        var known=new HashSet<>(c.db.queryForList("select id::text from backup_files",String.class));
        try(var metadata=Files.newDirectoryStream(archives.directory,"*.json")){
            for(var path:metadata){
                String file=path.getFileName().toString();
                if(file.length()!=41) continue;
                String name=file.substring(0,36);
                if(known.contains(name)) continue;
                try{
                    var id=UUID.fromString(name);
                    if(id.toString().equals(name)) save(archives.index(id));
                }catch(IOException|RuntimeException e){log.warn("Sicherungsindex nicht lesbar: {}",file);}
            }
        }catch(IOException e){throw new ResponseStatusException(SERVICE_UNAVAILABLE,"Sicherungsordner ist nicht lesbar.");}
    }

    @GetMapping
    Overview overview(@RequestAttribute Access.User user){
        user.admin();
        discover();
        var jobs=c.db.query("select * from backup_jobs order by started desc limit 100",Backups::job);
        var items=c.db.query("select * from backup_files order by created desc",this::item);
        return c.db.queryForObject("select * from backup_policy",(r,i)->new Overview(archives.directory.toString(),
                archives.restoreRoot.toString(),zone.getId(),File.separatorChar=='\\',r.getTimestamp("next_run")!=null,
                r.getString("daily"),r.getString("revision"),instant(r,"next_run"),
                jobs.stream().anyMatch(j->j.status.equals("running")),jobs,items));
    }

    static Instant next(String time,Instant now,ZoneId zone){
        var hour=LocalTime.parse(time);
        var day=now.atZone(zone).toLocalDate();
        var today=day.atTime(hour).atZone(zone).toInstant();
        return today.isAfter(now)?today:day.plusDays(1).atTime(hour).atZone(zone).toInstant();
    }
    private Timestamp nextRun(String time){
        Instant now=c.db.queryForObject("select current_timestamp",Timestamp.class).toInstant();
        return Timestamp.from(next(time,now,zone));
    }
    @PutMapping("/schedule")
    @ResponseStatus(NO_CONTENT)
    void schedule(@RequestAttribute Access.User user,@RequestBody JsonNode body){
        user.admin();
        String time=StorageAdmin.text(body,"time");
        require(body.path("enabled").isBoolean() && time.matches("([01][0-9]|2[0-3]):[0-5][0-9]"),"Ungültige Uhrzeit.");
        boolean enabled=body.path("enabled").booleanValue();
        tx.executeWithoutResult(status->{
            user.lockAdmin(c.db);
            StorageAdmin.changed(c.db.update("update backup_policy set daily=?,next_run=?,revision=gen_random_uuid() where revision::text=?",
                    time,enabled?nextRun(time):null,StorageAdmin.text(body,"revision"))==0);
            c.log(user.name(),"BACKUP_SCHEDULE","",enabled?time+" "+zone:"Aus");
        });
    }

    @PostMapping
    @ResponseStatus(ACCEPTED)
    Job create(@RequestAttribute Access.User user){return submit(user,"create",UUID.randomUUID(),null);}

    @PostMapping("/{id}/verify")
    @ResponseStatus(ACCEPTED)
    Job verify(@RequestAttribute Access.User user,@PathVariable UUID id){return submit(user,"verify",id,null);}

    @PostMapping("/{id}/restore")
    @ResponseStatus(ACCEPTED)
    Job restore(@RequestAttribute Access.User user,@PathVariable UUID id,@RequestBody JsonNode body){
        user.admin();
        require("WIEDERHERSTELLEN".equals(StorageAdmin.text(body,"confirm")),"Bestätigung fehlt.");
        return submit(user,"restore",id,StorageAdmin.text(body,"sha256"));
    }

    @Scheduled(initialDelay=15000,fixedDelay=15000)
    public void daily(){
        if(c.db.queryForObject("select coalesce(next_run<=now(),false) from backup_policy",Boolean.class))
            submit(null,"create",UUID.randomUUID(),null);
    }

    private synchronized Job submit(Access.User user,String action,UUID id,String expected){
        if(user!=null) user.admin();
        if(closing || c.db.queryForObject("select exists(select 1 from backup_jobs where status='running')",Boolean.class)){
            if(user==null) return null;
            throw new ResponseStatusException(CONFLICT,"Ein anderer Sicherungsauftrag läuft noch.");
        }
        var selected=action.equals("create")?null:c.db.query("select * from backup_files where id=?",this::item,id)
                .stream().filter(Item::available).findFirst().orElseThrow(()->new ResponseStatusException(NOT_FOUND,"Sicherungsdatei fehlt."));
        if(action.equals("restore") && (!Boolean.TRUE.equals(selected.valid) || !selected.sha256.equals(expected)))
            throw new ResponseStatusException(CONFLICT,"Bitte die Sicherung zuerst erfolgreich prüfen.");
        var job=tx.execute(status->{
            if(user!=null) user.lockAdmin(c.db);
            else{
                var due=c.db.queryForList("select daily from backup_policy where next_run<=now() for update",String.class);
                if(due.isEmpty()) return null;
                c.db.update("update backup_policy set next_run=?",nextRun(due.getFirst()));
            }
            return c.db.queryForObject("insert into backup_jobs(id,action,backup_id,scheduled) values(?,?,?,?) returning *",
                    Backups::job,UUID.randomUUID(),action,id,user==null);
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
            c.db.update("update backup_files set verified=now(),valid=? where id=?",ok,index.id());
        }
    }

    private void run(Job job,Item selected,String actor){
        String message,target="",event;
        try{
            switch(job.action){
                case "create" -> {
                    var meta=archives.create(job.backupId,job.scheduled);
                    save(meta);
                    if(job.scheduled) validate(meta);
                    message=job.scheduled?"Sicherung erstellt und geprüft.":"Sicherung erstellt.";
                    event="BACKUP";
                }
                case "verify" -> {
                    validate(selected.index());
                    message="Archiv und enthaltene Dateien sind vollständig und stimmen mit den Prüfsummen überein.";
                    event="VERIFY_BACKUP";
                }
                case "restore" -> {
                    target=archives.restore(selected.index(),job.id).toString();
                    message="Eigenständige Kopie vorbereitet. Die laufende Instanz bleibt unverändert.";
                    event="RESTORE_BACKUP";
                }
                default -> throw new IllegalStateException();
            }
        }catch(Exception e){
            log.warn("Sicherungsauftrag {} fehlgeschlagen: {}",job.id,e.getClass().getSimpleName());
            event="BACKUP_FAILED";
            message=switch(job.action){
                case "verify" -> "Integritätsprüfung fehlgeschlagen. ZIP, Indexdatei und Prüfsummen prüfen.";
                case "create" -> e.getCause() instanceof BackupArchive.MissingProfile missing ? missing.getMessage()
                        :"Sicherung fehlgeschlagen. Ordner, freien Speicher, Zertifikate, Schlüssel und Objekte prüfen.";
                default -> "Wiederherstellung fehlgeschlagen. Archiv, freien Speicher, PostgreSQL und lokalen Port 55439 prüfen.";
            };
        }
        for(int attempt=1;attempt<=3;attempt++){
            try{
                c.db.update("update backup_jobs set status=?,message=?,target=?,finished=now() where id=?",
                        event.equals("BACKUP_FAILED")?"failed":"success",message,target,job.id);
                break;
            }catch(org.springframework.dao.DataAccessException e){
                log.error("Status für Sicherungsauftrag {} konnte nicht gespeichert werden (Versuch {})",job.id,attempt);
                if(attempt==3) return;
                try{Thread.sleep(1000L*attempt);}catch(InterruptedException interrupted){
                    Thread.currentThread().interrupt();
                    return;
                }
            }
        }
        c.log(actor,event,"",job.backupId.toString());
    }
}
