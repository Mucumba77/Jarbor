package dev.jarbor.repositories.internal.persistence;

import dev.jarbor.repositories.RepositoryCapacity;
import java.util.List;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;
import org.springframework.transaction.annotation.*;

@Transactional(propagation=Propagation.MANDATORY,readOnly=true)
public interface RepositoryCapacityStore extends Repository<RepositoryEntity,String>,RepositoryCapacity {
    @Override
    @Query("""
            select new dev.jarbor.repositories.RepositoryCapacity$Entry(
                r.key,r.type,r.instanceId,r.enabled,r.quotaBytes,r.quotaRevision)
            from RepositoryEntity r where :quotasOnly=false or r.quotaBytes>0 order by r.key
            """)
    List<Entry> list(boolean quotasOnly);

    @Override
    @Query("select new dev.jarbor.repositories.RepositoryCapacity$Instance(r.key,r.instanceId) from RepositoryEntity r")
    List<Instance> instances();
}
