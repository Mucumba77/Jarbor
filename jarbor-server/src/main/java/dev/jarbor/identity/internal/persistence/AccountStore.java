package dev.jarbor.identity.internal.persistence;

import jakarta.persistence.LockModeType;
import java.util.*;
import org.springframework.data.jpa.repository.*;
import dev.jarbor.identity.internal.persistence.IdentityPersistence.*;

interface AccountStore extends JpaRepository<AccountEntity,String> {
    boolean existsByUsernameNotNull();

    @Query("select a.username,a.role from AccountEntity a order by lower(a.username)")
    List<AccountSummary> summaries();

    @Query("select a.username,a.role,a.revision from AccountEntity a where lower(a.username)=lower(:name)")
    Optional<AccountView> named(String name);

    @Query("select a.username,a.role,a.revision,a.passwordHash from AccountEntity a where lower(a.username)=lower(:name)")
    Optional<Credential> credential(String name);

    @Query("select a.role from AccountEntity a where a.username=:username")
    Optional<String> role(String username);

    long countByUsernameIn(Collection<String> usernames);

    @Modifying
    @Query("update AccountEntity a set a.passwordHash=:hash,a.revision=:next where a.revision=:previous")
    int changePassword(UUID previous,UUID next,String hash);

    @Modifying
    @Query("update AccountEntity a set a.role=:role,a.revision=:revision where a.username=:name")
    void changeRole(String name,String role,UUID revision);

    @Modifying
    @Query("""
        delete from AccountEntity a where a.username=:name and
            (a.role<>'admin' or (select count(b) from AccountEntity b where b.role='admin')>1)
        """)
    int remove(String name);

    // PostgreSQL table locks also cover accounts and memberships which do not yet exist.
    @Modifying @NativeQuery("lock table accounts in share row exclusive mode")
    void lockChanges();

    @Modifying @NativeQuery("lock table accounts in share mode")
    void lockPublication();

    @Lock(LockModeType.PESSIMISTIC_READ)
    @Query("select a.username from AccountEntity a where a.revision=:revision and a.role='admin'")
    Optional<String> lockAdmin(UUID revision);

    @Lock(LockModeType.PESSIMISTIC_READ)
    @Query("select a.username from AccountEntity a where a.username=:name and a.role='scoped'")
    Optional<String> lockOwner(String name);
}
