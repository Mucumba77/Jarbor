package dev.jarbor.operations.internal.persistence;

import java.time.Instant;
import java.util.*;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.Repository;
import org.springframework.transaction.annotation.*;

@Transactional(propagation=Propagation.MANDATORY)
public interface MonitorAlertStore extends Repository<MonitorAlertEntity,UUID> {
    record Open(String code,String source,UUID id){}
    record Alert(UUID id,String code,String repo,String severity,String message,Instant opened,Instant acknowledged,
                 String acknowledgedBy,Instant resolved){}

    @Query("""
            select new dev.jarbor.operations.internal.persistence.MonitorAlertStore$Open(a.code,a.source,a.id)
            from MonitorAlertEntity a where a.resolved is null
            """)
    List<Open> active();

    @Modifying
    @Query("""
            insert into MonitorAlertEntity (id,code,source,repo,severity,message)
            values (:id,:code,:source,:repo,:severity,:message)
            """)
    void open(UUID id,String code,String source,String repo,String severity,String message);

    @Modifying @Query("update MonitorAlertEntity a set a.resolved=instant where a.id in :ids")
    void resolve(Collection<UUID> ids);

    @Modifying
    @Query("""
            delete from MonitorAlertEntity a where a.id in
                (select r.id from MonitorAlertEntity r where r.resolved is not null
                 order by r.resolved desc,r.id offset 50 rows)
            """)
    void retainRecent();

    @Query("""
            select new dev.jarbor.operations.internal.persistence.MonitorAlertStore$Alert(
                a.id,a.code,a.repo,a.severity,a.message,a.opened,a.acknowledged,a.acknowledgedBy,a.resolved)
            from MonitorAlertEntity a where :full=true or a.resolved is null
            order by a.resolved desc nulls first,a.acknowledged asc nulls first,a.opened desc,a.id
            """)
    List<Alert> alerts(boolean full);

    @Modifying
    @Query("""
            update MonitorAlertEntity a set a.acknowledged=instant,a.acknowledgedBy=:actor
            where a.id=:id and a.acknowledged is null and a.resolved is null
            """)
    int acknowledge(UUID id,String actor);

    boolean existsById(UUID id);
}
