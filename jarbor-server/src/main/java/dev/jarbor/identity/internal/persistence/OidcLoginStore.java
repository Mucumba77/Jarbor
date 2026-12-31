package dev.jarbor.identity.internal.persistence;

import java.util.*;
import org.springframework.data.jpa.repository.*;
import dev.jarbor.identity.internal.persistence.IdentityPersistence.*;

interface OidcLoginStore extends JpaRepository<OidcLoginEntity,String> {
    @Modifying @Query("delete from OidcLoginEntity l where l.principal=:principal or l.expires<=current_timestamp")
    void expire(String principal);

    @Modifying @Query("delete from OidcLoginEntity l where l.revision=:revision")
    void logout(UUID revision);

    @Modifying
    @Query("""
        delete from OidcLoginEntity l
        where locate(concat(',',:name,','),concat(',',l.groups,','))>0
        """)
    void revokeGroup(String name);

    // Read principal and live grants in the same statement. An active session may have no grants.
    @NativeQuery("""
        select l.principal,p.id,p.group_name,p.repo,p.prefix,p.level
        from oidc_logins l left join permissions p on p.group_name=any(string_to_array(l.groups_csv,','))
        where l.revision=:revision and l.expires>clock_timestamp()
        order by p.repo,p.prefix,p.group_name
        """)
    List<LoginRow> session(UUID revision);
}
