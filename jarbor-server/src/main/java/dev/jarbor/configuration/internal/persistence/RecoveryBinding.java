package dev.jarbor.configuration.internal.persistence;

import jakarta.persistence.*;
import java.util.UUID;
import org.hibernate.annotations.Immutable;

/** Storage identity only. Startup recovery runs before migrations and must not load the operations model. */
@Entity
@Immutable
@Table(name="storage_policy")
class RecoveryBinding {
    @Id boolean singleton;
    boolean bound;
    @Column(name="store_id") UUID storeId;

    protected RecoveryBinding(){}
}
