package dev.jarbor.builds.internal.persistence;

import jakarta.persistence.*;
import java.io.Serializable;
import java.time.Instant;
import java.util.UUID;
import org.hibernate.annotations.Immutable;

/** Revisions are shared by all builds that publish the same bytes. */
@Entity
@Immutable
@Table(name="release_checks")
@IdClass(ReleaseCheckEntity.Key.class)
class ReleaseCheckEntity {
    public record Key(String sha256,long generation) implements Serializable {}

    @Id String sha256;
    @Id long generation;
    UUID revision;
    String report;
    @Column(name="block_reason") String blockReason;
    String actor;
    @Column(insertable=false) Instant recorded;

    protected ReleaseCheckEntity(){}
}
