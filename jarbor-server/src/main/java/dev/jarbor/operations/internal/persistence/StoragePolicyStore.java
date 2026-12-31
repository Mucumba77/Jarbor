package dev.jarbor.operations.internal.persistence;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.*;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.Repository;
import org.springframework.transaction.annotation.*;

public interface StoragePolicyStore extends Repository<StoragePolicyEntity,Boolean> {
    record Policy(UUID revision,UUID storeId,boolean bound,int days,int orphanDays,String frequency,
                  String clock,int weekday,Instant nextRun,Instant lastRun,String lastResult,Instant now){}

    // Use the transaction clock for both the age test and the revision digest.
    String POLICY="""
            select new dev.jarbor.operations.internal.persistence.StoragePolicyStore$Policy(
                s.revision,s.storeId,s.bound,s.days,s.orphanDays,s.frequency,s.clock,s.weekday,
                s.nextRun,s.lastRun,s.lastResult,instant)
            from StoragePolicyEntity s where s.singleton=true
            """;

    @Query(POLICY)
    Policy current();

    @Query(POLICY+" and s.days>0 and s.nextRun<=:now")
    Optional<Policy> due(Instant now);

    @Query("select s.storeId from StoragePolicyEntity s where s.bound=true")
    Optional<UUID> boundStoreId();

    @Query("select count(s)>0 from StoragePolicyEntity s where s.days>0 and s.lastFailed=true")
    boolean cleanupFailed();

    @Modifying @Transactional
    @Query("update StoragePolicyEntity s set s.bound=true where s.storeId=:storeId and s.bound=false")
    int bind(UUID storeId);

    // Keep the lock across planning and logical deletion without caching mutable policy state.
    @Transactional(propagation=Propagation.MANDATORY)
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select s.revision from StoragePolicyEntity s where s.singleton")
    UUID lock();

    @Transactional(propagation=Propagation.MANDATORY)
    @Modifying
    @Query("""
            update StoragePolicyEntity s set s.days=:days,s.orphanDays=:orphanDays,s.frequency=:frequency,
                s.clock=:clock,s.weekday=:weekday,s.nextRun=:nextRun,s.revision=:revision where s.singleton=true
            """)
    void edit(int days,int orphanDays,String frequency,String clock,int weekday,Instant nextRun,UUID revision);

    @Transactional(propagation=Propagation.MANDATORY)
    @Modifying
    @Query("update StoragePolicyEntity s set s.nextRun=:nextRun where s.singleton=true")
    void reschedule(Instant nextRun);

    @Transactional(propagation=Propagation.MANDATORY)
    @Modifying
    @Query("""
            update StoragePolicyEntity s set s.nextRun=:nextRun
            where s.revision=:revision and s.nextRun=:due and s.days>0
            """)
    int advance(UUID revision,Instant due,Instant nextRun);

    @Transactional(propagation=Propagation.MANDATORY)
    @Modifying
    @Query("""
            update StoragePolicyEntity s set s.lastRun=instant,s.lastResult=:message,s.lastFailed=:failed
            where s.singleton=true
            """)
    void recordRun(String message,boolean failed);
}
