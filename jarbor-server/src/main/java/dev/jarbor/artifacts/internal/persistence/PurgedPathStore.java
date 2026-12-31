package dev.jarbor.artifacts.internal.persistence;

import org.springframework.data.repository.Repository;
import org.springframework.data.jpa.repository.Query;

interface PurgedPathStore extends Repository<PurgedPathEntity,ArtifactId> {
    // Both checks must see the same statement snapshot, including during trash cleanup.
    @Query("""
            select new dev.jarbor.artifacts.internal.persistence.ArtifactPersistence$Reservation(
                exists(select 1 from TrashFileEntity f join TrashBatchEntity b on b.id=f.batch
                       where b.repo=:repo and f.path=:path),
                exists(select 1 from PurgedPathEntity p
                       where p.repo=:repo and p.path=:path and p.releaseHash<>:hash))
            """)
    ArtifactPersistence.Reservation reservation(String repo,String path,String hash);
}
