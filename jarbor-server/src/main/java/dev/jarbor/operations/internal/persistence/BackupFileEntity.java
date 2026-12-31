package dev.jarbor.operations.internal.persistence;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name="backup_files")
class BackupFileEntity {
    @Id UUID id;
    Instant created;
    boolean scheduled;
    long bytes;
    long objects;
    long files;
    String sha256;
    Instant verified;
    Boolean valid;

    protected BackupFileEntity(){}
}
