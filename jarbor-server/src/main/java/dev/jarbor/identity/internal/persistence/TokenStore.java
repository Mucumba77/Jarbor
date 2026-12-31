package dev.jarbor.identity.internal.persistence;

import jakarta.persistence.LockModeType;
import java.util.*;
import dev.jarbor.identity.DeploymentReferences;
import org.springframework.data.jpa.repository.*;
import dev.jarbor.identity.internal.persistence.IdentityPersistence.*;

interface TokenStore extends JpaRepository<TokenEntity,UUID>,DeploymentReferences {
    @Override
    @Query("select exists(select 1 from TokenEntity t where t.repo=:key and t.role='deploy' and t.expires>instant)")
    boolean hasDeploymentToken(String key);

    @Query("""
        select t.id,t.name,t.role,t.repo,t.prefix,t.expires,coalesce(t.owner,'')
        from TokenEntity t order by t.expires desc
        """)
    List<TokenSummary> summaries();

    // Hold a shared lock until publication commits, so a revocation cannot slip past the final check.
    @Lock(LockModeType.PESSIMISTIC_READ)
    @Query("""
        select t.id,t.name,t.role,t.repo,t.prefix,t.owner from TokenEntity t
        where t.id=:id and t.expires>current_timestamp
        """)
    Optional<TokenView> lockActive(UUID id);

    @Query("select t.name from TokenEntity t where t.id=:id")
    Optional<String> nameOf(UUID id);

    @Modifying @Query("delete from TokenEntity t where t.id=:id")
    int remove(UUID id);

    @Modifying @Query("delete from TokenEntity t where t.owner=:owner")
    void revokeOwned(String owner);
}
