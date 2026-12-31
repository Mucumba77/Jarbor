package dev.jarbor.operations.internal.persistence;

import java.util.Optional;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.Repository;
import org.springframework.transaction.annotation.*;

public interface IntegrityReportStore extends Repository<IntegrityReportEntity,Boolean> {
    record Current(String report,boolean scheduled){}

    @Query("""
            select new dev.jarbor.operations.internal.persistence.IntegrityReportStore$Current(r.report,r.scheduled)
            from IntegrityReportEntity r where r.singleton=true
            """)
    Optional<Current> current();

    // Preserve the serialized report as JSONB, including the initial insert on a fresh instance.
    @Transactional(propagation=Propagation.MANDATORY)
    @Modifying @Query("""
            insert into IntegrityReportEntity(singleton,report,scheduled) values(true,:report,:scheduled)
            on conflict(singleton) do update set report=excluded.report,scheduled=excluded.scheduled
            """)
    void store(String report,boolean scheduled);
}
