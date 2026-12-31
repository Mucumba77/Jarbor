package dev.jarbor.operations.internal.persistence;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.*;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.Repository;
import org.springframework.transaction.annotation.*;

@Transactional(propagation=Propagation.MANDATORY)
public interface MonitorStore extends Repository<MonitorPolicyEntity,Boolean> {
    record Policy(String revision,int heapPercent,int diskPercent,int quotaPercent,int failures,int backupHours,
                  int cpuPercent,int databaseMs,int requests5m){}
    record Backup(UUID id,Instant created){}
    record Integrity(boolean damage,boolean failed){}

    // Serialize the entire evaluation, including alert creation for previously unseen causes.
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select p from MonitorPolicyEntity p where p.singleton=true")
    Optional<MonitorPolicyEntity> lockPolicy();

    default Policy locked(){
        var p=lockPolicy().orElseThrow(()->new IllegalStateException("Überwachung nicht eingerichtet."));
        return new Policy(p.revision.toString(),p.heapPercent,p.diskPercent,p.quotaPercent,p.failures,
                p.backupHours,p.cpuPercent,p.databaseMs,p.requests5m);
    }

    @Modifying
    @Query("""
            update MonitorPolicyEntity p set p.revision=:nextRevision,p.heapPercent=:heap,p.diskPercent=:disk,
                p.quotaPercent=:quota,p.failures=:failures,p.backupHours=:backupHours,
                p.cpuPercent=coalesce(:cpu,p.cpuPercent),p.databaseMs=coalesce(:databaseMs,p.databaseMs),
                p.requests5m=coalesce(:requests,p.requests5m)
            where cast(p.revision as string)=:revision
            """)
    int configure(int heap,int disk,int quota,int failures,int backupHours,Integer cpu,Integer databaseMs,
                  Integer requests,String revision,UUID nextRevision);

    @Query("""
            select new dev.jarbor.operations.internal.persistence.MonitorStore$Backup(f.id,f.created)
            from BackupFileEntity f where f.valid is not false order by f.created desc
            """)
    List<Backup> candidates();

    @Query("select j.status from BackupJobEntity j where j.finished is not null order by j.started desc limit 1")
    Optional<String> latestStatus();

    @Query("""
            select new dev.jarbor.operations.internal.persistence.MonitorStore$Integrity(p.damage,p.failed)
            from IntegrityPlanEntity p
            """)
    Optional<Integrity> integrity();
}
