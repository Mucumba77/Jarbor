package dev.jarbor.operations.internal.persistence;

import java.time.Instant;
import java.util.UUID;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.Repository;
import org.springframework.transaction.annotation.*;

public interface IntegrityPlanStore extends Repository<IntegrityPlanEntity,Boolean> {
    record Slot(UUID revision,String daily,int weekday,Instant nextRun){}

    @Query("""
            select new dev.jarbor.operations.internal.persistence.IntegrityPlanStore$Slot(
                p.revision,p.daily,p.weekday,p.nextRun)
            from IntegrityPlanEntity p where p.singleton=true
            """)
    Slot current();

    @Transactional(propagation=Propagation.MANDATORY)
    @Modifying @Query("""
            update IntegrityPlanEntity p set p.daily=:daily,p.weekday=:weekday,p.nextRun=:nextRun,p.revision=:replacement
            where p.revision=:revision
            """)
    int change(UUID revision,String daily,int weekday,Instant nextRun,UUID replacement);

    @Transactional(propagation=Propagation.MANDATORY)
    @Modifying @Query("""
            update IntegrityPlanEntity p set p.nextRun=:nextRun,p.failed=case when :missed=true then true else p.failed end
            where p.revision=:revision and p.nextRun=:slot
            """)
    int advance(UUID revision,Instant slot,Instant nextRun,boolean missed);

    @Transactional(propagation=Propagation.MANDATORY)
    @Modifying @Query("update IntegrityPlanEntity p set p.damage=:damage,p.failed=false")
    void completed(boolean damage);

    @Transactional(propagation=Propagation.MANDATORY)
    @Modifying @Query("update IntegrityPlanEntity p set p.failed=true")
    void failed();
}
