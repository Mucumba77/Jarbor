package dev.jarbor.operations.internal.persistence;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name="monitor_alerts")
class MonitorAlertEntity {
    @Id UUID id;
    String code;
    String source;
    String repo;
    String severity;
    String message;
    Instant opened;
    Instant acknowledged;
    @Column(name="acknowledged_by") String acknowledgedBy;
    Instant resolved;

    protected MonitorAlertEntity(){}
}
