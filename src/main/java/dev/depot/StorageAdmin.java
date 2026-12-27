package dev.depot;

import com.fasterxml.jackson.databind.JsonNode;
import java.io.IOException;
import java.nio.file.Files;
import java.time.Instant;
import java.util.*;
import org.springframework.transaction.annotation.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static dev.depot.Catalog.require;
import static org.springframework.http.HttpStatus.*;

@RestController
@RequestMapping("/api/v1/storage")
class StorageAdmin {
    private final Catalog c;
    private final Storage storage;
    private final Cleanup cleanup;
    StorageAdmin(Catalog c,Storage storage,Cleanup cleanup){
        this.c=c;
        this.storage=storage;
        this.cleanup=cleanup;
    }

    record Usage(String key,String type,long activeBytes,long trashBytes,long trashCount,long quotaBytes,String revision){}
    record Overview(long activeBytes,long trashBytes,long objectBytes,long orphanBytes,long freeBytes,long orphanCount,
                    long trashCount,int days,String revision,Instant lastRun,String lastResult,List<Usage> repositories,
                    int orphanDays,long eligibleCount,long eligibleBytes,long heldCount,long heldBytes,
                    long untrackedCount,Instant nextEligibleAt,String cleanupSchedule,Instant cleanupNext){}

    @GetMapping
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    Overview overview(@RequestAttribute Access.User user) throws IOException {
        user.admin();
        var rows=c.db.query("""
                select key,type,coalesce(a.bytes,0),coalesce(t.bytes,0),coalesce(t.n,0),quota_bytes,quota_revision
                from repos left join (select repo,sum(size) bytes from artifacts group by repo) a on key=a.repo
                left join (select b.repo,count(distinct b.id) n,sum(f.size) bytes
                           from trash_batches b join trash_files f on b.id=f.batch group by b.repo) t on key=t.repo
                where type<>'virtual' order by key
                """,(r,i)->new Usage(r.getString(1),r.getString(2),r.getLong(3),r.getLong(4),r.getLong(5),
                        r.getLong(6),r.getString(7)));
        var policy=cleanup.policy();
        var stats=cleanup.stats(policy);
        long free=Files.getFileStore(storage.root()).getUsableSpace();
        return c.db.queryForObject("select * from storage_policy",(r,i)->new Overview(
                rows.stream().mapToLong(Usage::activeBytes).sum(), rows.stream().mapToLong(Usage::trashBytes).sum(),
                stats.total,stats.bytes,free,stats.count,rows.stream().mapToLong(Usage::trashCount).sum(),
                r.getInt("days"),r.getString("revision"),r.getTimestamp("last_run")==null?null:r.getTimestamp("last_run").toInstant(),
                r.getString("last_result"),rows,policy.orphanDays(),stats.count-stats.heldCount,stats.bytes-stats.heldBytes,
                stats.heldCount,stats.heldBytes,stats.untrackedCount,stats.nextEligibleAt,
                CleanupSchedule.read(r).description(),CleanupSchedule.slot(r).due()));
    }

    static long number(JsonNode body,String field,long max){
        var value=body.path(field);
        require(value.isIntegralNumber() && value.canConvertToLong() && value.longValue()>=0 && value.longValue()<=max,
                "Ungültiger Wert für "+field);
        return value.longValue();
    }
    static String text(JsonNode body,String field){
        require(body.path(field).isTextual(),"Angabe fehlt: "+field);
        return body.path(field).textValue();
    }
    static void changed(boolean stale){
        if(stale) throw new ResponseStatusException(CONFLICT,"Der Stand hat sich geändert. Bitte neu laden und prüfen.");
    }

    @PutMapping("/quota")
    @ResponseStatus(NO_CONTENT)
    @Transactional
    void quota(@RequestAttribute Access.User user,@RequestBody JsonNode body){
        user.lockAdmin(c.db);
        var repo=c.get(text(body,"repo"));
        require(repo.local(),"Quoten sind nur für lokale Repositories verfügbar.");
        long limit=number(body,"quotaBytes",1L<<50);
        c.guard(repo,true);
        changed(!text(body,"revision").equals(c.db.queryForObject("select quota_revision::text from repos where key=?",
                String.class,repo.key())));
        if(limit>0 && c.get(repo.key(),true).bytes()>limit)
            throw new ResponseStatusException(CONFLICT,"Die Quote liegt unter der aktuellen Belegung.");
        c.db.update("update repos set quota_bytes=?,quota_revision=gen_random_uuid() where key=?",limit,repo.key());
        c.log(user.name(),"QUOTA",repo.key(),limit==0?"Unbegrenzt":limit+" Bytes");
    }

    @PutMapping("/retention")
    @ResponseStatus(NO_CONTENT)
    @Transactional
    void retention(@RequestAttribute Access.User user,@RequestBody JsonNode body){
        user.lockAdmin(c.db);
        int days=(int)number(body,"days",3650);
        var old=c.db.queryForObject("select * from storage_policy for update",(r,i)->CleanupSchedule.slot(r));
        changed(!old.revision().equals(text(body,"revision")));
        var schedule=CleanupSchedule.parse(body,old.schedule());
        int current=old.orphanDays();
        int orphanDays=body.has("orphanDays")?(int)number(body,"orphanDays",3650):current;
        require(orphanDays>0,"Die Haltefrist beträgt mindestens einen Tag.");
        require((days==0 && orphanDays==current) || "AKTIVIEREN".equals(text(body,"confirm")),"Bestätigung erforderlich.");
        c.db.update("""
                update storage_policy set days=?,orphan_days=?,cleanup_frequency=?,cleanup_time=?,cleanup_weekday=?,
                  cleanup_next=?,revision=gen_random_uuid()
                """,days,orphanDays,schedule.frequency(),schedule.time(),schedule.weekday(),
                schedule.afterEdit(days,old,Instant.now(),java.time.ZoneId.systemDefault()));
        c.log(user.name(),"RETENTION","",(days==0?"Aus":"Papierkorb "+days+" Tage · "+schedule.description())+
                ", Haltefrist "+orphanDays+" Tage");
    }

    @PostMapping("/observe")
    @ResponseStatus(NO_CONTENT)
    void observe(@RequestAttribute Access.User user,@RequestBody JsonNode body){
        user.admin();
        require(body.isObject() && body.isEmpty(),"Leeres JSON-Objekt erforderlich.");
        cleanup.observe(user);
    }

    private Cleanup.Selection selection(JsonNode body){
        var mode=text(body,"mode");
        String repo=text(body,"repo");
        int days=(int)number(body,"days",3650);
        require(mode.equals("trash") || mode.equals("orphans") && repo.isEmpty() && days==0,
                "Ungültige Auswahl für die Bereinigung.");
        return new Cleanup.Selection(mode,repo,days);
    }

    @PostMapping("/preview")
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    Cleanup.Preview preview(@RequestAttribute Access.User user,@RequestBody JsonNode body) throws IOException {
        user.admin();
        return cleanup.plan(selection(body),user.receiptOwner()).preview();
    }

    @PostMapping("/apply")
    Cleanup.Result apply(@RequestAttribute Access.User user,@RequestBody JsonNode body){
        user.admin();
        require("LÖSCHEN".equals(text(body,"confirm")),"Bitte mit LÖSCHEN bestätigen.");
        return cleanup.apply(user,selection(body),text(body,"revision"));
    }
}
