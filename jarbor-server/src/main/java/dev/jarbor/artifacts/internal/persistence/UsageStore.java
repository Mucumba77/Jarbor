package dev.jarbor.artifacts.internal.persistence;

import java.util.*;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.Repository;

interface UsageStore extends Repository<ArtifactEntity,ArtifactId> {
    @Modifying
    @Query("update ArtifactEntity a set a.usageState=null where a.sha256=:hash and a.usageState='failed'")
    int retry(String hash);

    // PostgreSQL expands one bounded worker batch. A stale parse must never mark newer bytes as indexed.
    @Modifying
    @NativeQuery("""
            update artifacts a set usage_state=b.state,usage_edges=b.edges,usage_format=2
            from jsonb_to_recordset(cast(:batch as jsonb))
                as b(repo text,path text,sha256 text,size bigint,state text,edges jsonb)
            where a.repo=b.repo and a.path=b.path and a.sha256=b.sha256 and a.size=b.size
                and (a.usage_state is null or a.usage_format is null)
            """)
    int indexBatch(String batch);
}
