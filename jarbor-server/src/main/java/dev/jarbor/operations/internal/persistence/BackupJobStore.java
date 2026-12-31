package dev.jarbor.operations.internal.persistence;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.*;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.Repository;
import org.springframework.transaction.annotation.*;

public interface BackupJobStore extends Repository<BackupJobEntity,UUID> {
    record Job(UUID id,String action,UUID backupId,String status,Instant started,Instant finished,
               String message,String target,boolean scheduled){}

    List<Job> findTop100ByOrderByStartedDescIdAsc();
    Job findJobById(UUID id);

    @Query("select count(j)>0 from BackupJobEntity j where j.status='running'")
    boolean running();

    @Transactional(propagation=Propagation.MANDATORY)
    @Modifying @Query("""
            insert into BackupJobEntity (id,action,backupId,scheduled)
            values (:id,:action,:backupId,:scheduled)
            """)
    void start(UUID id,String action,UUID backupId,boolean scheduled);

    @Transactional(propagation=Propagation.MANDATORY)
    @Modifying @Query("""
            update BackupJobEntity j set j.status=:status,j.message=:message,j.target=:target,j.finished=instant
            where j.id=:id and j.status='running'
            """)
    int finish(UUID id,String status,String message,String target);

    @Transactional(propagation=Propagation.MANDATORY)
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select j.backupId from BackupJobEntity j where j.status='running'")
    List<UUID> lockInterrupted();

    @Transactional(propagation=Propagation.MANDATORY)
    @Modifying @Query("""
            update BackupJobEntity j set j.status='failed',j.finished=instant,
                j.message='Durch Serverstopp unterbrochen.' where j.status='running'
            """)
    int recover();
}
