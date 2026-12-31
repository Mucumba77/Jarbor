package dev.jarbor.repositories.internal.persistence;

import dev.jarbor.repositories.EnabledRepositories;
import jakarta.persistence.LockModeType;
import java.util.*;
import org.springframework.data.jpa.repository.*;
import org.springframework.transaction.annotation.*;

interface RepositoryStore extends JpaRepository<RepositoryEntity,String>,EnabledRepositories {
    List<RepositoryRow> findAllProjectedByOrderByKeyAsc();
    List<RepositoryRow> findAllProjectedByKeyIn(Collection<String> keys);
    boolean existsByCredentialNot(String empty);

    @Query("select r.key from RepositoryEntity r where r.type='local' and r.policy<>'snapshot' order by r.key")
    List<String> releaseTargets();

    @Query("select r.url from RepositoryEntity r where r.type='remote'")
    List<String> remoteUrls();

    @Query("select r.quotaRevision from RepositoryEntity r where r.key=:key")
    UUID quotaRevision(String key);

    @Query("select r.quotaBytes from RepositoryEntity r where r.key=:key")
    Optional<Long> quotaBytes(String key);

    @Override @Query("select r.key from RepositoryEntity r where r.enabled and r.key in :keys")
    List<String> enabled(Collection<String> keys);

    @Lock(LockModeType.PESSIMISTIC_READ)
    @Query("select r.key from RepositoryEntity r where r.key=:key and r.enabled")
    Optional<String> lockEnabledRow(String key);

    @Override @Transactional(propagation=Propagation.MANDATORY)
    default boolean lockEnabled(String key){return lockEnabledRow(key).isPresent();}

    // PostgreSQL JSON projection deliberately excludes connection details at the source.
    @NativeQuery("""
            select key,type,policy,'',members,offline,enabled,revision,
                   cast(settings - 'username' - 'auth' - 'proxy' - 'certificate' as text),'',instance_id
            from repos order by key
            """)
    List<RepositoryRow> routes();

    @Query("""
            select distinct function(jsonb_extract_path_text as String, r.settings, 'certificate')
            from RepositoryEntity r
            where function(jsonb_extract_path_text as String, r.settings, 'certificate')<>''
            """)
    List<String> certificates();

    @Query("""
            select distinct function(jsonb_extract_path_text as String, r.settings, 'proxy')
            from RepositoryEntity r
            where function(jsonb_extract_path_text as String, r.settings, 'proxy')<>''
            """)
    List<String> proxies();

    // Serialize multi-row membership changes, including inserts for keys with no row yet.
    @Modifying
    @NativeQuery("lock table repos in share row exclusive mode")
    void lockCatalog();

    // FOR UPDATE also conflicts with KEY SHARE on new foreign keys. NO KEY UPDATE is insufficient.
    @NativeQuery("select quota_bytes from repos where key=:key and instance_id=:instance and revision=:revision for update")
    Optional<Long> lockExclusive(String key,UUID instance,long revision);

    @Lock(LockModeType.PESSIMISTIC_READ)
    @Query("select r.quotaBytes from RepositoryEntity r where r.key=:key and r.instanceId=:instance and r.revision=:revision")
    Optional<Long> lockShared(String key,UUID instance,long revision);

    // Repository keys cannot contain commas. Delimit both ends to avoid sibling-prefix matches.
    @Query("""
            select exists(select 1 from RepositoryEntity r
            where locate(concat(',',:key,','),concat(',',r.members,','))>0)
            """)
    boolean member(String key);
}
