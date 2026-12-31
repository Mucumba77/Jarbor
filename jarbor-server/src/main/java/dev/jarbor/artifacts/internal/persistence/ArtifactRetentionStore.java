package dev.jarbor.artifacts.internal.persistence;

import dev.jarbor.artifacts.ArtifactRetention.Batch;
import dev.jarbor.artifacts.ArtifactRetention.Deferred;
import jakarta.persistence.QueryHint;
import java.util.UUID;
import java.util.stream.Stream;
import org.hibernate.jpa.HibernateHints;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.Repository;

public interface ArtifactRetentionStore extends Repository<TrashBatchEntity,UUID> {
    boolean existsByRepo(String key);

    @Query("select coalesce(sum(a.size),0L) from ArtifactEntity a where a.repo=:key and a.path<>:replaced")
    long bytesExcept(String key,String replaced);

    // Same transaction clock and 24-hour intervals as AuditStore.appendPurges.
    String MATCH="(:repo='' or b.repo=:repo) and b.deleted <= timestampadd(hour, :offsetHours, offset_datetime)";
    String ELIGIBLE="select b.id from TrashBatchEntity b where "+MATCH;

    @QueryHints(@QueryHint(name=HibernateHints.HINT_FETCH_SIZE,value="500"))
    @Query("select a.sha256 from ArtifactEntity a union all select f.sha256 from TrashFileEntity f")
    Stream<String> references();

    @QueryHints(@QueryHint(name=HibernateHints.HINT_FETCH_SIZE,value="500"))
    @Query("""
            select new dev.jarbor.artifacts.ArtifactRetention$Batch(b.id,b.repo,b.path,b.whole,b.deleted,count(f),sum(f.size))
            from TrashBatchEntity b join TrashFileEntity f on f.batch=b.id where
            """+MATCH+" group by b.id,b.repo,b.path,b.whole,b.deleted order by b.deleted desc,b.id")
    Stream<Batch> batches(String repo,int offsetHours);

    @QueryHints(@QueryHint(name=HibernateHints.HINT_FETCH_SIZE,value="500"))
    @Query("""
            select distinct new dev.jarbor.artifacts.ArtifactRetention$Deferred(f.sha256,f.size)
            from TrashFileEntity f where f.batch in (
            """+ELIGIBLE+"""
            ) and not exists(select 1 from ArtifactEntity a where a.sha256=f.sha256)
            and not exists(select 1 from TrashFileEntity t where t.sha256=f.sha256 and t.batch not in (
            """+ELIGIBLE+"))")
    Stream<Deferred> deferred(String repo,int offsetHours);

    // One insert per distinct path and hash. A repeated purge must never overwrite the first release hash.
    @Modifying
    @Query("""
            insert into PurgedPathEntity(repo,path,releaseHash)
            select distinct b.repo,f.path,
              case when function(regexp_like as Boolean,f.path,'-SNAPSHOT/[^/]+$')
                      or f.path like '%/maven-metadata.xml' then null else f.sha256 end
            from TrashBatchEntity b join TrashFileEntity f on f.batch=b.id where
            """+MATCH+" on conflict do nothing")
    int remember(String repo,int offsetHours);

    @Modifying
    @Query("delete from TrashBatchEntity b where "+MATCH)
    int purge(String repo,int offsetHours);
}
