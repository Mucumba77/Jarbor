package dev.jarbor.operations.internal.persistence;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name="backup_jobs")
class BackupJobEntity {
    @Id UUID id;
    String action;
    @Column(name="backup_id") UUID backupId;
    boolean scheduled;
    Instant started;
    Instant finished;
    String status;
    String message;
    String target;

    protected BackupJobEntity(){}
}
