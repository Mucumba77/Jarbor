package dev.jarbor.configuration.internal.persistence;

import java.util.UUID;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;
import org.springframework.transaction.annotation.*;

/** Same reads for live retries and the isolated pre-Flyway recovery context. No writes or entity loads. */
@Transactional(propagation=Propagation.MANDATORY,readOnly=true)
public interface SettingsEvidence extends Repository<RecoveryReceipt,Long> {
    @Query("select exists(select 1 from RecoveryBinding b where b.bound and b.storeId=:id)")
    boolean boundTo(UUID id);

    @Query("""
            select exists(select 1 from RecoveryReceipt e
            where e.action='SETTINGS' and e.repo='' and e.path=:revision and e.actor=:actor)
            """)
    boolean confirmed(String revision,String actor);
}
