package dev.jarbor.audit.internal.persistence;

import dev.jarbor.audit.AuditHistory.Origin;
import java.util.*;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.Repository;

// Expose no delete operations. All reads are projections, including read-after-insert.
interface AuditStore extends Repository<AuditEvent,Long> {
    <S extends AuditEvent> S save(S event);

    Optional<Origin> findFirstByRepoAndPathAndActionInOrderByIdDesc(String repo,String path,Collection<String> actions);

    // Keep this selection in sync with ArtifactRetentionStore.MATCH. One insert per batch in one statement.
    @Modifying
    @Query("""
            insert into AuditEvent (actor,action,repo,path)
            select cast(:actor as String),'PURGE',b.repo,b.path from PurgeSource b
            where (:repo='' or b.repo=:repo) and b.deleted <= timestampadd(hour, :offsetHours, offset_datetime)
            """)
    int appendPurges(String actor,String repo,int offsetHours);
}
