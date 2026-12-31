package dev.jarbor.operations.internal.persistence;

import java.time.Instant;
import java.util.List;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.Repository;
import org.springframework.transaction.annotation.*;

public interface MonitorSampleStore extends Repository<MonitorSampleEntity,Instant> {
    record Bucket(long bucket,int samples,Double cpu,Double heap,Double disk,Double databaseMs,
                  long requests,long errors,int alerts){}

    @Transactional(propagation=Propagation.MANDATORY)
    @Modifying
    @Query("""
            insert into MonitorSampleEntity (measured,cpuPercent,heapPercent,diskPercent,databaseMs,
                                            requests5m,errors5xx5m,alerts)
            values (:measured,:cpu,:heap,:disk,:databaseMs,:requests,:errors,:alerts)
            on conflict (measured) do nothing
            """)
    void observe(Instant measured,Double cpu,Double heap,Double disk,Double databaseMs,long requests,long errors,int alerts);

    @Transactional(propagation=Propagation.MANDATORY)
    @Modifying @Query("delete from MonitorSampleEntity s where s.measured<:cutoff")
    void expire(Instant cutoff);

    // PostgreSQL numeric epoch arithmetic keeps subsecond samples on the correct side of the bucket boundary.
    @Query("""
            select new dev.jarbor.operations.internal.persistence.MonitorSampleStore$Bucket(
                   cast(floor(extract(epoch from s.measured)/:step) as Long),cast(count(*) as Integer),
                   max(s.cpuPercent),max(s.heapPercent),max(s.diskPercent),max(s.databaseMs),
                   max(s.requests5m),max(s.errors5xx5m),max(s.alerts))
            from MonitorSampleEntity s where s.measured>=:start and s.measured<=:stop group by 1
            """)
    List<Bucket> history(int step,Instant start,Instant stop);
}
