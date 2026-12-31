package dev.jarbor.artifacts.internal.persistence;

import jakarta.persistence.LockModeType;
import java.util.*;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.Repository;

interface TrashBatchStore extends Repository<TrashBatchEntity,UUID> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<TrashBatchEntity> findById(UUID id);

    @Query("""
            select b.path from TrashBatchEntity b where b.repo=:repo and locate(:prefix,b.path)=1
            union
            select p.path from PurgedPathEntity p where p.repo=:repo and locate(:prefix,p.path)=1
            """)
    List<String> removed(String repo,String prefix);
}
