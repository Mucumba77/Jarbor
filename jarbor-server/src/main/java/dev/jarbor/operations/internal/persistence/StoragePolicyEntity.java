package dev.jarbor.operations.internal.persistence;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name="storage_policy")
class StoragePolicyEntity {
    @Id boolean singleton;
    UUID revision;
    @Column(name="store_id") UUID storeId;
    boolean bound;
    int days;
    @Column(name="orphan_days") int orphanDays;
    @Column(name="cleanup_frequency") String frequency;
    @Column(name="cleanup_time") String clock;
    @Column(name="cleanup_weekday") int weekday;
    @Column(name="cleanup_next") Instant nextRun;
    @Column(name="last_run") Instant lastRun;
    @Column(name="last_result") String lastResult;
    @Column(name="last_failed") boolean lastFailed;

    protected StoragePolicyEntity(){}
}
