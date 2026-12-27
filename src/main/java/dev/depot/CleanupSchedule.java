package dev.depot;

import com.fasterxml.jackson.databind.JsonNode;
import java.sql.*;
import java.time.*;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import static dev.depot.Catalog.require;

record CleanupSchedule(String frequency,String time,int weekday) {
    record Slot(String revision,Instant due,int days,int orphanDays,CleanupSchedule schedule){}

    static CleanupSchedule read(ResultSet row)throws SQLException{
        return new CleanupSchedule(row.getString("cleanup_frequency"),row.getString("cleanup_time"),
                row.getInt("cleanup_weekday"));
    }

    static CleanupSchedule parse(JsonNode body,CleanupSchedule previous){
        if(!body.has("frequency") && !body.has("time") && !body.has("weekday"))return previous;
        var frequency=StorageAdmin.text(body,"frequency");
        var time=StorageAdmin.text(body,"time");
        int weekday=(int)StorageAdmin.number(body,"weekday",7);
        require(Set.of("hourly","daily","weekly").contains(frequency) &&
                time.matches("([01][0-9]|2[0-3]):[0-5][0-9]") &&
                frequency.equals("weekly")==(weekday>0),"Ungültiger Zeitplan für die Bereinigung.");
        return new CleanupSchedule(frequency,time,weekday);
    }

    Instant next(Instant now,ZoneId zone){
        return frequency.equals("hourly")?now.plusSeconds(3600):IntegrityPlan.next(time,weekday,now,zone);
    }

    static Slot slot(ResultSet row)throws SQLException{
        var next=row.getTimestamp("cleanup_next");
        return new Slot(row.getString("revision"),next==null?null:next.toInstant(),row.getInt("days"),
                row.getInt("orphan_days"),read(row));
    }

    Timestamp afterEdit(int days,Slot old,Instant now,ZoneId zone){
        if(days==0)return null;
        if(old.due!=null && equals(old.schedule))return Timestamp.from(old.due);
        return Timestamp.from(next(now,zone));
    }

    Instant onRestart(Instant due,Instant now,ZoneId zone){
        // Preserve overdue slots for the retry/missed decision. Recompute future calendar
        // slots in case the server zone changed. Legacy hourly plans have no stored slot.
        if(due==null)return now;
        if(!due.isAfter(now) || frequency.equals("hourly"))return due;
        return next(now,zone);
    }

    // Claim exactly one observed slot. A concurrent change or a previous claim wins.
    static boolean advance(JdbcTemplate db,Slot slot,Instant now){
        return db.update("""
                update storage_policy set cleanup_next=? where revision::text=? and cleanup_next=? and days>0
                """,Timestamp.from(slot.schedule.next(now,ZoneId.systemDefault())),slot.revision,Timestamp.from(slot.due))==1;
    }

    String description(){
        return switch(frequency){
            case "hourly" -> "Stündlich";
            case "daily" -> "Täglich "+time;
            default -> DayOfWeek.of(weekday).getDisplayName(java.time.format.TextStyle.FULL,java.util.Locale.GERMAN)+" "+time;
        };
    }
}
