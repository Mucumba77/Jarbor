package dev.jarbor.operations;

import dev.jarbor.identity.IdentityAccess;
import dev.jarbor.operations.internal.persistence.IntegrityHistoryStore;
import dev.jarbor.operations.internal.persistence.IntegrityPlanStore;
import dev.jarbor.operations.internal.persistence.MaintenanceStore;
import dev.jarbor.shared.JsonInput;
import dev.jarbor.identity.Access;
import dev.jarbor.repositories.Catalog;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import jakarta.annotation.PostConstruct;
import java.io.IOException;
import java.time.*;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import static dev.jarbor.shared.Inputs.require;

@Service
class IntegrityPlan {
    record Plan(String revision,boolean enabled,String time,int weekday,String zone,Instant next){}
    record Entry(UUID id,String status,Instant started,Instant finished,long total,long checked,
                 long bytesRead,long errors,String message,boolean scheduled){}
    record History(List<Entry> items){}

    private final IdentityAccess identities;
    private final IntegrityPlanStore plans;
    private final IntegrityHistoryStore history;
    private final MaintenanceStore maintenance;
    private final Catalog c;
    private final ObjectMapper json;
    private final TransactionTemplate tx;
    private final ZoneId zone=ZoneId.systemDefault();

    IntegrityPlan(IdentityAccess identities,IntegrityPlanStore plans,IntegrityHistoryStore history,
                  MaintenanceStore maintenance,Catalog c,ObjectMapper json,TransactionTemplate tx){
        this.identities=identities;
        this.plans=plans;
        this.history=history;
        this.maintenance=maintenance;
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

    private Plan current(){
        var slot=plans.current();
        return new Plan(slot.revision().toString(),slot.nextRun()!=null,slot.daily(),slot.weekday(),
                zone.getId(),slot.nextRun());
    }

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

    Plan schedule(Access.User user){
        user.admin();
        return current();
    }

    Plan change(Access.User user,JsonNode body){
        user.admin();
        var time=JsonInput.text(body,"time");
        var revision=JsonInput.text(body,"revision");
        int weekday=(int)StorageAdmin.number(body,"weekday",7);
        require(body.size()==4 && body.path("enabled").isBoolean()
                && time.matches("([01][0-9]|2[0-3]):[0-5][0-9]")
                && revision.matches("[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}"),"Ungültiger Prüfplan.");
        boolean enabled=body.path("enabled").booleanValue();
        return tx.execute(status->{
            identities.lockAdmin(user);
            Instant at=enabled?next(time,weekday,Instant.now(),zone):null;
            StorageAdmin.changed(plans.change(UUID.fromString(revision),time,weekday,at,UUID.randomUUID())==0);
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
        var at=next(plan.time,plan.weekday,now,zone);
        if(plans.advance(UUID.fromString(plan.revision),plan.next,at,missed)==0)return false;
        if(missed){
            maintenance.missed("integrity","check",plan.next);
            c.log("Jarbor (Zeitplan)","INTEGRITY_MISSED","",plan.next.toString());
        }
        return true;
    }

    void archive(Integrity.Job job,boolean scheduled,String report){
        if(history.archive(job.id(),scheduled,report)==0)return;
        history.trim();
        if(job.status().equals("completed"))plans.completed(job.errors()>0);
        else if(job.status().equals("failed"))plans.failed();
    }

    History history(Access.User user){
        user.admin();
        return new History(history.summaries().stream().map(r->new Entry(r.id(),r.status(),
                Instant.parse(r.started()),Instant.parse(r.finished()),r.total(),r.checked(),r.bytesRead(),
                r.errors(),r.message(),r.scheduled())).toList());
    }

    Integrity.Job export(Access.User user,UUID id)throws IOException{
        user.admin();
        var report=history.report(id).orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,
                "Prüfbericht nicht mehr im Verlauf."));
        return json.readValue(report,Integrity.Job.class);
    }
}
