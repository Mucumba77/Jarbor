package dev.jarbor.operations.internal.persistence;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name="orphan_observations")
class ObservationEntity {
    @Id String sha256;
    @Column(name="observed_at") Instant observedAt;

    protected ObservationEntity(){}
}
