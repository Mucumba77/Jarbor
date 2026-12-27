package dev.depot;

import jakarta.servlet.http.HttpServletRequest;
import java.sql.*;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.*;
import org.springframework.web.bind.annotation.*;

/** Read the planners' own state, without scanning objects, archives or sensitive report details. */
@RestController
class Maintenance {
    record Plan(String task,boolean enabled,String revision,String frequency,String time,int weekday,
                Instant next,int days,int orphanDays){}
    record Run(UUID id,String task,String action,boolean scheduled,String status,Instant started,
               Instant finished,String summary){}
    record Overview(Instant time,String zone,List<Plan> plans,List<Run> runs){}

    private final JdbcTemplate db;
    Maintenance(JdbcTemplate db){this.db=db;}

    static void trim(JdbcTemplate db){
        db.update("""
                delete from maintenance_runs where id in
                  (select id from maintenance_runs where finished is not null order by started desc,id offset 100)
                """);
    }

    static void missed(JdbcTemplate db,String task,String action,Instant slot){
        db.update("""
                insert into maintenance_runs(task,action,scheduled,status,started,finished,summary)
                values(?,?,true,'missed',?,now(),'Termin verpasst. Kein Lauf gestartet.')
                """,task,action,Timestamp.from(slot));
        trim(db);
    }

    private static Instant instant(ResultSet row,String field)throws SQLException{
        var value=row.getTimestamp(field);
        return value==null?null:value.toInstant();
    }

    @GetMapping("/api/v1/maintenance")
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public Overview overview(@RequestAttribute Access.User user,HttpServletRequest request){
        user.admin();
        Catalog.require(request.getQueryString()==null,"Keine Parameter zulässig.");
        var plans=db.query("""
                select 'backup' as task,revision,'daily' as frequency,daily as clock,0 as weekday,
                       next_run,0 as days,0 as orphan_days from backup_policy
                union all
                select 'integrity',revision,case when weekday=0 then 'daily' else 'weekly' end,
                       daily,weekday,next_run,0,0 from integrity_plan
                union all
                select 'cleanup',revision,cleanup_frequency,cleanup_time,cleanup_weekday,
                       cleanup_next,days,orphan_days from storage_policy
                """,(r,i)->new Plan(r.getString("task"),r.getTimestamp("next_run")!=null,r.getString("revision"),
                r.getString("frequency"),r.getString("clock"),r.getInt("weekday"),instant(r,"next_run"),
                r.getInt("days"),r.getInt("orphan_days")));
        var runs=db.query("""
                with checks as (
                    select id,scheduled,report from integrity_history
                    union all
                    select (report->>'id')::uuid,scheduled,report from integrity_report
                      where report->>'status' in ('running','cancelling')
                ), recent_backups as (
                    select id,action,scheduled,status,started,finished from backup_jobs
                    order by started desc,id limit 100
                )
                select id,task,action,scheduled,status,started,finished,summary from maintenance_runs
                union all
                select id,'backup',action,scheduled,status,started,finished,
                    case when status='running' then 'Auftrag läuft.'
                         when status='failed' then 'Auftrag fehlgeschlagen. Details unter Sicherungen.'
                         when action='restore' then 'Eigenständige Kopie vorbereitet.'
                         when action='verify' then 'Archiv geprüft.'
                         when scheduled then 'Sicherung erstellt und geprüft.'
                         else 'Sicherung erstellt.' end
                from recent_backups
                union all
                select id,'integrity','check',scheduled,
                    case when report->>'status' in ('running','cancelling') then 'running'
                         when report->>'status'='cancelled' then 'cancelled'
                         when report->>'status'<>'completed' then 'failed'
                         when (report->>'errors')::bigint>0 then 'warning' else 'success' end,
                    (report->>'started')::timestamptz,(report->>'finished')::timestamptz,
                    case when report->>'status' in ('running','cancelling') then 'Prüfung läuft.'
                         else concat(report->>'checked',' geprüft · ',report->>'errors',' Fehler') end
                from checks
                order by started desc,id limit 100
                """,(r,i)->new Run(r.getObject("id",UUID.class),r.getString("task"),r.getString("action"),
                r.getBoolean("scheduled"),r.getString("status"),instant(r,"started"),instant(r,"finished"),
                r.getString("summary")));
        return new Overview(Instant.now(),ZoneId.systemDefault().getId(),plans,runs);
    }
}
