package dev.jarbor.operations.internal.persistence;

import java.time.Instant;
import java.util.*;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.Repository;
import org.springframework.transaction.annotation.*;

public interface MaintenanceStore extends Repository<MaintenanceEntity,UUID> {
    record Plan(String task,UUID revision,String frequency,String clock,int weekday,Instant nextRun,int days,int orphanDays){}

    @Transactional(propagation=Propagation.MANDATORY)
    @Modifying
    @Query("""
            insert into MaintenanceEntity (id,task,action,scheduled,status,summary)
            values (:id,'cleanup',:action,:scheduled,'running',:summary)
            """)
    void beginCleanup(UUID id,String action,boolean scheduled,String summary);

    @Transactional(propagation=Propagation.MANDATORY)
    @Modifying
    @Query("""
            update MaintenanceEntity r set r.status=:status,r.finished=instant,r.summary=:message
            where r.id=:id and r.status='running'
            """)
    int finish(UUID id,String status,String message);

    interface Interrupted {
        UUID getId();
        boolean getScheduled();
    }

    // PostgreSQL RETURNING identifies exactly the jobs transitioned by this restart.
    @Transactional(propagation=Propagation.MANDATORY)
    @NativeQuery("""
            update maintenance_runs set status='failed',finished=now(),summary=:message
            where task='cleanup' and status='running' returning id,scheduled
            """)
    List<Interrupted> interruptCleanup(String message);

    @Transactional(propagation=Propagation.MANDATORY)
    @Modifying
    @Query("""
            delete from MaintenanceEntity r where r.id in
              (select m.id from MaintenanceEntity m where m.finished is not null order by m.started desc,m.id offset 100)
            """)
    void trim();

    @Transactional(propagation=Propagation.MANDATORY)
    @Modifying
    @Query("""
            insert into MaintenanceEntity (id,task,action,scheduled,status,started,finished,summary)
            values (:id,:task,:action,true,'missed',:slot,instant,'Termin verpasst. Kein Lauf gestartet.')
            """)
    void insertMissed(UUID id,String task,String action,Instant slot);

    @Transactional(propagation=Propagation.MANDATORY)
    default void missed(String task,String action,Instant slot){
        insertMissed(UUID.randomUUID(),task,action,slot);
        trim();
    }

    @Query("""
            select new dev.jarbor.operations.internal.persistence.MaintenanceStore$Plan(
                    p.task,p.revision,p.frequency,p.clock,p.weekday,p.nextRun,p.days,p.orphanDays)
            from (
                select 1 as priority,'backup' as task,b.revision as revision,'daily' as frequency,b.daily as clock,
                       0 as weekday,b.nextRun as nextRun,0 as days,0 as orphanDays from BackupPolicyEntity b
                union all
                select 2,'integrity',i.revision,case when i.weekday=0 then 'daily' else 'weekly' end,
                       i.daily,i.weekday,i.nextRun,0,0 from IntegrityPlanEntity i
                union all
                select 3,'cleanup',s.revision,s.frequency,s.clock,s.weekday,s.nextRun,s.days,s.orphanDays
                from StoragePolicyEntity s
            ) p order by p.priority
            """)
    List<Plan> plans();

    interface Run {
        UUID getId();
        String getTask();
        String getAction();
        boolean getScheduled();
        String getStatus();
        Instant getStarted();
        Instant getFinished();
        String getSummary();
    }

    // Extract only public status fields from JSONB, with one global limit over the three job histories.
    @NativeQuery("""
            with checks as (
                select id,scheduled,report from integrity_history
                union all
                select cast(report->>'id' as uuid),scheduled,report from integrity_report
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
                     when cast(report->>'errors' as bigint)>0 then 'warning' else 'success' end,
                cast(report->>'started' as timestamptz),cast(report->>'finished' as timestamptz),
                case when report->>'status' in ('running','cancelling') then 'Prüfung läuft.'
                     else concat(report->>'checked',' geprüft · ',report->>'errors',' Fehler') end
            from checks
            order by started desc,id limit 100
            """)
    List<Run> runs();
}
