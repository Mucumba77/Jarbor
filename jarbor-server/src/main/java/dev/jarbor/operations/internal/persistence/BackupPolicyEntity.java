package dev.jarbor.operations.internal.persistence;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name="backup_policy")
class BackupPolicyEntity {
    @Id boolean singleton;
    String daily;
    @Column(name="next_run") Instant nextRun;
    UUID revision;

    protected BackupPolicyEntity(){}
}
