package dev.jarbor.operations.internal.persistence;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name="monitor_samples")
class MonitorSampleEntity {
    @Id Instant measured;
    @Column(name="cpu_percent") Double cpuPercent;
    @Column(name="heap_percent") Double heapPercent;
    @Column(name="disk_percent") Double diskPercent;
    @Column(name="database_ms") Double databaseMs;
    @Column(name="requests_5m") long requests5m;
    @Column(name="errors_5xx_5m") long errors5xx5m;
    int alerts;

    protected MonitorSampleEntity(){}
}
