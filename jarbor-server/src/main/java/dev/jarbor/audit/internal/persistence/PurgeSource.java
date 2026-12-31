package dev.jarbor.audit.internal.persistence;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;
import org.hibernate.annotations.Immutable;

/**
 * Read-only source for the unbounded INSERT ... SELECT during cleanup. No row crosses
 * the JVM boundary. Only artifacts owns trash mutations and controls the purge transaction.
 */
@Entity
@Immutable
@Table(name="trash_batches")
class PurgeSource {
    @Id UUID id;
    String repo,path;
    Instant deleted;

    protected PurgeSource(){}
}
