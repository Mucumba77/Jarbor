package dev.jarbor.artifacts.internal.persistence;

import jakarta.persistence.*;

@Entity
@Table(name="purged_paths")
@IdClass(ArtifactId.class)
class PurgedPathEntity {
    @Id String repo;
    @Id String path;
    @Column(name="release_hash") String releaseHash;

    protected PurgedPathEntity(){}
}
