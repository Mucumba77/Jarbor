package dev.jarbor.artifacts.internal.persistence;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

@Entity
@Table(name="artifacts")
@IdClass(ArtifactId.class)
class ArtifactEntity {
    @Id String repo;
    @Id String path;
    long size;
    String sha256;
    String sha1;
    String md5;
    String sha512;
    @Column(insertable=false) Instant created;
    @Column(name="property_revision",insertable=false) UUID propertyRevision;
    @JdbcTypeCode(SqlTypes.JSON) String properties;
    @JdbcTypeCode(SqlTypes.JSON) String maven;
    @JdbcTypeCode(SqlTypes.JSON) @Column(name="submitted_hashes",insertable=false) String submittedHashes;
    @Column(name="usage_state") String usageState;
    @JdbcTypeCode(SqlTypes.JSON) @Column(name="usage_edges") String usageEdges;
    @Column(name="usage_format") Short usageFormat;

    protected ArtifactEntity(){}
}
