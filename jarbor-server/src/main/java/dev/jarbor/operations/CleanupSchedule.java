package dev.jarbor.operations;

import dev.jarbor.shared.JsonInput;
import tools.jackson.databind.JsonNode;
import dev.jarbor.operations.internal.persistence.StoragePolicyStore;
import java.time.*;
import java.util.Set;
import java.util.UUID;
import static dev.jarbor.shared.Inputs.require;

record CleanupSchedule(String frequency,String time,int weekday) {
    record Slot(UUID revision,Instant due,int days,int orphanDays,CleanupSchedule schedule){}

    static CleanupSchedule parse(JsonNode body,CleanupSchedule previous){
        if(!body.has("frequency") && !body.has("time") && !body.has("weekday"))return previous;
        var frequency=JsonInput.text(body,"frequency");
        var time=JsonInput.text(body,"time");
        int weekday=(int)StorageAdmin.number(body,"weekday",7);
        require(Set.of("hourly","daily","weekly").contains(frequency) &&
                time.matches("([01][0-9]|2[0-3]):[0-5][0-9]") &&
                frequency.equals("weekly")==(weekday>0),"Ungültiger Zeitplan für die Bereinigung.");
        return new CleanupSchedule(frequency,time,weekday);
    }

    Instant next(Instant now,ZoneId zone){
        return frequency.equals("hourly")?now.plusSeconds(3600):IntegrityPlan.next(time,weekday,now,zone);
    }

    static Slot slot(StoragePolicyStore.Policy policy){
        var schedule=new CleanupSchedule(policy.frequency(),policy.clock(),policy.weekday());
        return new Slot(policy.revision(),policy.nextRun(),policy.days(),policy.orphanDays(),schedule);
    }

    Instant afterEdit(int days,Slot old,Instant now,ZoneId zone){
        if(days==0)return null;
        if(old.due!=null && equals(old.schedule))return old.due;
        return next(now,zone);
    }

    Instant onRestart(Instant due,Instant now,ZoneId zone){
        // Preserve overdue slots for the retry/missed decision. Recompute future calendar
        // slots in case the server zone changed. Legacy hourly plans have no stored slot.
        if(due==null)return now;
        if(!due.isAfter(now) || frequency.equals("hourly"))return due;
        return next(now,zone);
    }

    // Claim exactly one observed slot. A concurrent change or a previous claim wins.
    static boolean advance(StoragePolicyStore store,Slot slot,Instant now){
        return store.advance(slot.revision,slot.due,slot.schedule.next(now,ZoneId.systemDefault()))==1;
    }

    String description(){
        return switch(frequency){
            case "hourly" -> "Stündlich";
            case "daily" -> "Täglich "+time;
            default -> DayOfWeek.of(weekday).getDisplayName(java.time.format.TextStyle.FULL,java.util.Locale.GERMAN)+" "+time;
        };
    }
}
