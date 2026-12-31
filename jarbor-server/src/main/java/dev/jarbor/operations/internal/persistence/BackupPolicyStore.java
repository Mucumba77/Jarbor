package dev.jarbor.operations.internal.persistence;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.*;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.Repository;
import org.springframework.transaction.annotation.*;

public interface BackupPolicyStore extends Repository<BackupPolicyEntity,Boolean> {
    record Policy(String daily,Instant nextRun,UUID revision){}
    @Query("select p.daily,p.nextRun,p.revision from BackupPolicyEntity p where p.singleton")
    Policy current();

    @Query("select instant")
    Instant databaseTime();

    @Query("select count(p)>0 from BackupPolicyEntity p where p.nextRun<=instant")
    boolean due();

    // Serialize the due check with both edits and competing schedulers.
    @Transactional(propagation=Propagation.MANDATORY)
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select p.daily from BackupPolicyEntity p where p.singleton and p.nextRun<=instant")
    Optional<String> lockDue();

    @Transactional(propagation=Propagation.MANDATORY)
    @Modifying @Query("update BackupPolicyEntity p set p.nextRun=:next where p.singleton")
    void advance(Instant next);

    @Transactional(propagation=Propagation.MANDATORY)
    @Modifying @Query("""
            update BackupPolicyEntity p set p.daily=:daily,p.nextRun=:next,p.revision=:replacement
            where p.singleton and cast(p.revision as string)=:expected
            """)
    int schedule(String daily,Instant next,UUID replacement,String expected);
}
