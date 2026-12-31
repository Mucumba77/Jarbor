package dev.jarbor.operations.internal.persistence;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name="maintenance_runs")
class MaintenanceEntity {
    @Id UUID id;
    String task,action,status,summary;
    boolean scheduled;
    Instant started,finished;

    protected MaintenanceEntity(){}
}
