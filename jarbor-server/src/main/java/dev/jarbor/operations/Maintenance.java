package dev.jarbor.operations;

import dev.jarbor.identity.Access;
import dev.jarbor.operations.internal.persistence.MaintenanceStore;
import java.time.*;
import java.util.*;
import org.springframework.transaction.annotation.*;
import org.springframework.stereotype.Service;

/** Read the planners' own state, without scanning objects, archives or sensitive report details. */
@Service
class Maintenance {
    record Plan(String task,boolean enabled,String revision,String frequency,String time,int weekday,
                Instant next,int days,int orphanDays){}
    record Run(UUID id,String task,String action,boolean scheduled,String status,Instant started,
               Instant finished,String summary){}
    record Overview(Instant time,String zone,List<Plan> plans,List<Run> runs){}

    private final MaintenanceStore store;
    Maintenance(MaintenanceStore store){this.store=store;}

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public Overview overview(Access.User user){
        user.admin();
        var plans=store.plans().stream().map(p->new Plan(p.task(),p.nextRun()!=null,p.revision().toString(),
                p.frequency(),p.clock(),p.weekday(),p.nextRun(),p.days(),p.orphanDays())).toList();
        var runs=store.runs().stream().map(r->new Run(r.getId(),r.getTask(),r.getAction(),r.getScheduled(),
                r.getStatus(),r.getStarted(),r.getFinished(),r.getSummary())).toList();
        return new Overview(Instant.now(),ZoneId.systemDefault().getId(),plans,runs);
    }
}
