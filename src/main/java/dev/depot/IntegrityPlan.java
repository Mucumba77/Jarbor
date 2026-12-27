package dev.depot;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PostConstruct;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.sql.*;
import java.time.*;
import java.util.*;
import org.springframework.http.*;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import static dev.depot.Catalog.require;

@RestController
@RequestMapping("/api/v1/storage/integrity")
class IntegrityPlan {
    record Plan(String revision,boolean enabled,String time,int weekday,String zone,Instant next){}
    record Entry(UUID id,String status,Instant started,Instant finished,long total,long checked,
                 long bytesRead,long errors,String message,boolean scheduled){}
    record History(List<Entry> items){}

    private final Catalog c;
    private final ObjectMapper json;
    private final TransactionTemplate tx;
    private final ZoneId zone=ZoneId.systemDefault();

    IntegrityPlan(Catalog c,ObjectMapper json,TransactionTemplate tx){
        this.c=c;this.json=json;this.tx=tx;
    }

    // Resolve each slot as a wall-clock time, never add 24 hours to an instant.
    // atZone moves gaps forward and selects only the earlier offset in overlaps.
    static Instant next(String time,int weekday,Instant now,ZoneId zone){
        var hour=LocalTime.parse(time);
        var date=now.atZone(zone).toLocalDate();
        for(int i=0;i<=7;i++,date=date.plusDays(1)){
            if(weekday!=0 && date.getDayOfWeek().getValue()!=weekday)continue;
            var slot=date.atTime(hour).atZone(zone).toInstant();
            if(slot.isAfter(now))return slot;
        }
        throw new IllegalArgumentException("Ungültiger Wochentag.");
    }
    static boolean expired(Instant due,Instant now){return !now.isBefore(due.plusSeconds(3600));}

    private Plan read(ResultSet row,int i)throws SQLException{
        Timestamp at=row.getTimestamp("next_run");
        return new Plan(row.getString("revision"),at!=null,row.getString("daily"),row.getInt("weekday"),
                zone.getId(),at==null?null:at.toInstant());
    }
    private Plan current(){return c.db.queryForObject("select * from integrity_plan",this::read);}

    @PostConstruct
    void resume(){
        tx.executeWithoutResult(status->{
            var plan=current();
            if(!plan.enabled)return;
            var now=Instant.now();
            // Recompute for the current server zone, including after a zone change.
            advance(plan,now,!plan.next.isAfter(now));
        });
    }

    @GetMapping("/schedule")
    Plan schedule(@RequestAttribute Access.User user,HttpServletRequest request)throws IOException{
        Integrity.validate(user,request,false);
        return current();
    }

    @PutMapping("/schedule")
    Plan change(@RequestAttribute Access.User user,HttpServletRequest request)throws IOException{
        Integrity.validate(user,request,false);
        var body=JsonInput.body(request);
        var time=StorageAdmin.text(body,"time");
        var revision=StorageAdmin.text(body,"revision");
        int weekday=(int)StorageAdmin.number(body,"weekday",7);
        require(body.size()==4 && body.path("enabled").isBoolean()
                && time.matches("([01][0-9]|2[0-3]):[0-5][0-9]")
                && revision.matches("[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}"),"Ungültiger Prüfplan.");
        boolean enabled=body.path("enabled").booleanValue();
        return tx.execute(status->{
            user.lockAdmin(c.db);
            Timestamp at=enabled?Timestamp.from(next(time,weekday,Instant.now(),zone)):null;
            StorageAdmin.changed(c.db.update("""
                    update integrity_plan set daily=?,weekday=?,next_run=?,revision=gen_random_uuid()
                    where revision=?::uuid
                    """,time,weekday,at,revision)==0);
            String day=weekday==0?"Täglich":DayOfWeek.of(weekday).getDisplayName(java.time.format.TextStyle.FULL,Locale.GERMAN);
            c.log(user.name(),"INTEGRITY_SCHEDULE","",enabled?day+" "+time+" "+zone:"Aus");
            return current();
        });
    }

    Plan due(Instant now){
        var plan=current();
        return plan.enabled && !plan.next.isAfter(now)?plan:null;
    }

    // Called inside the same transaction as the start record. A concurrent edit wins
    // if the row no longer describes the exact slot we observed.
    boolean advance(Plan plan,Instant now,boolean missed){
        var at=Timestamp.from(next(plan.time,plan.weekday,now,zone));
        if(c.db.update("""
                update integrity_plan set next_run=?,failed=failed or ?
                where revision=?::uuid and next_run=?
                """,at,missed,plan.revision,Timestamp.from(plan.next))==0)return false;
        if(missed){
            Maintenance.missed(c.db,"integrity","check",plan.next);
            c.log("Jarbor (Zeitplan)","INTEGRITY_MISSED","",plan.next.toString());
        }
        return true;
    }

    void archive(Integrity.Job job,boolean scheduled,String report){
        if(c.db.update("""
                insert into integrity_history(id,scheduled,report) values(?,?,?::jsonb)
                on conflict(id) do nothing
                """,job.id(),scheduled,report)==0)return;
        c.db.update("""
                delete from integrity_history where position in
                (select position from integrity_history order by position desc offset 30)
                """);
        if(job.status().equals("completed"))
            c.db.update("update integrity_plan set damage=?,failed=false",job.errors()>0);
        else if(job.status().equals("failed"))
            c.db.update("update integrity_plan set failed=true");
    }

    @GetMapping("/history")
    History history(@RequestAttribute Access.User user,HttpServletRequest request)throws IOException{
        Integrity.validate(user,request,false);
        return new History(c.db.query("""
                select id,scheduled,report->>'status',report->>'started',report->>'finished',
                  report->>'total',report->>'checked',report->>'bytesRead',report->>'errors',report->>'message'
                from integrity_history order by position desc
                """,(r,i)->new Entry(r.getObject(1,UUID.class),r.getString(3),Instant.parse(r.getString(4)),
                    Instant.parse(r.getString(5)),r.getLong(6),r.getLong(7),r.getLong(8),r.getLong(9),r.getString(10),r.getBoolean(2))));
    }

    @GetMapping("/history/{id}/export.json")
    ResponseEntity<Integrity.Job> export(@RequestAttribute Access.User user,HttpServletRequest request,
                                         @PathVariable UUID id)throws IOException{
        Integrity.validate(user,request,false);
        var rows=c.db.queryForList("select report::text from integrity_history where id=?",String.class,id);
        if(rows.isEmpty())throw new ResponseStatusException(HttpStatus.NOT_FOUND,"Prüfbericht nicht mehr im Verlauf.");
        return Integrity.download(json.readValue(rows.getFirst(),Integrity.Job.class));
    }
}
