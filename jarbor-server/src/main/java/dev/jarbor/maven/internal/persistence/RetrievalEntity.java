package dev.jarbor.maven.internal.persistence;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;
import org.hibernate.annotations.Immutable;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
@Immutable
@Table(name="retrievals")
class RetrievalEntity {
    @Id @GeneratedValue(strategy=GenerationType.IDENTITY) Long id;
    @Column(name="request_id") UUID requestId;
    Instant time;
    String actor;
    @Column(name="identity_kind") String identity;
    String method;
    String repo;
    boolean virtual;
    String path;
    String checksum;
    int status;
    @Column(name="duration_ms") long durationMs;
    String source;
    String outcome;
    String rule;
    String sha256;
    boolean stale;
    @JdbcTypeCode(SqlTypes.JSON) String sources;
    @JdbcTypeCode(SqlTypes.JSON) String steps;

    protected RetrievalEntity(){}
}
