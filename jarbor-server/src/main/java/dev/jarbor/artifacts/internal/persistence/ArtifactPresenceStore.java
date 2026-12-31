package dev.jarbor.artifacts.internal.persistence;

import dev.jarbor.identity.ArtifactPresence;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;

interface ArtifactPresenceStore extends Repository<ArtifactEntity,ArtifactId>,ArtifactPresence {
    @Override
    @Query("select count(a)>0 from ArtifactEntity a where a.repo=:repo and a.path=:path")
    boolean exists(String repo,String path);
}
