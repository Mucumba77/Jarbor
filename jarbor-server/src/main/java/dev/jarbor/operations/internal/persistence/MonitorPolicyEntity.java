package dev.jarbor.operations.internal.persistence;

import jakarta.persistence.*;
import java.util.UUID;

@Entity
@Table(name="monitor_policy")
class MonitorPolicyEntity {
    @Id boolean singleton;
    UUID revision;
    @Column(name="heap_percent") int heapPercent;
    @Column(name="disk_percent") int diskPercent;
    @Column(name="quota_percent") int quotaPercent;
    int failures;
    @Column(name="backup_hours") int backupHours;
    @Column(name="cpu_percent") int cpuPercent;
    @Column(name="database_ms") int databaseMs;
    @Column(name="requests_5m") int requests5m;

    protected MonitorPolicyEntity(){}
}
