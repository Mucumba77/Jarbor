package dev.jarbor.operations.internal.persistence;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name="integrity_plan")
class IntegrityPlanEntity {
    @Id boolean singleton;
    UUID revision;
    String daily;
    int weekday;
    @Column(name="next_run") Instant nextRun;
    boolean damage;
    boolean failed;

    protected IntegrityPlanEntity(){}
}
