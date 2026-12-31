package dev.jarbor.identity.internal.persistence;

import dev.jarbor.identity.Rights;
import java.util.*;
import org.springframework.data.jpa.repository.*;

interface PermissionStore extends JpaRepository<PermissionEntity,UUID> {
    String RULES="""
        select new dev.jarbor.identity.Rights$Rule(p.id,case when p.username is null then 'group' else 'user' end,
            coalesce(p.username,p.groupName),p.repo,p.prefix,p.level)
        from PermissionEntity p
        """;
    String ORDER=" order by p.repo,p.prefix,case when p.username is null then 0 else 1 end,coalesce(p.username,p.groupName)";

    @Query(RULES+ORDER)
    List<Rights.Rule> ordered();

    @Query(RULES+"""
        where p.username=:username or p.groupName in
          (select m.id.groupName from MembershipEntity m where m.id.username=:username)
        """+ORDER)
    List<Rights.Rule> forAccount(String username);

    // Independent removal permission, shared slot for read/deploy/overwrite.
    @Query("""
        select count(p)>0 from PermissionEntity p
        where (p.username=:username or p.groupName=:groupName) and p.repo=:repo and p.prefix=:prefix
          and ((p.level='remove' and :level='remove') or (p.level<>'remove' and :level<>'remove'))
        """)
    boolean occupied(String username,String groupName,String repo,String prefix,String level);

    @Modifying @Query("delete from PermissionEntity p where p.username=:username")
    void revokeDirect(String username);
}
