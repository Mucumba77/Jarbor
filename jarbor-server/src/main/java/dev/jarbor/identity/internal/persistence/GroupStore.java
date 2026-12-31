package dev.jarbor.identity.internal.persistence;

import java.util.*;
import org.springframework.data.jpa.repository.*;
import dev.jarbor.identity.internal.persistence.IdentityPersistence.*;

interface GroupStore extends JpaRepository<GroupEntity,String> {
    @Query("""
        select g.name,g.description,g.revision,m.id.username
        from GroupEntity g left join MembershipEntity m on m.id.groupName=g.name
        where :name='' or g.name=:name order by lower(g.name),lower(m.id.username)
        """)
    List<GroupRow> rows(String name);

    @Query("select g.name from GroupEntity g order by g.name")
    List<String> names();

    @Query("select g.name from GroupEntity g where g.name in :mapped order by g.name")
    List<String> active(Collection<String> mapped);

    @Query("select count(g)>0 from GroupEntity g where lower(g.name)=lower(:name)")
    boolean existsNamed(String name);

    // The global sequence prevents reuse of an old revision after deletion and recreation.
    @Query("select function(nextval as Long, 'group_revision')")
    long nextRevision();

    @Modifying
    @Query("""
        update GroupEntity g set g.revision=function(nextval as Long, 'group_revision')
        where g.name in (select m.id.groupName from MembershipEntity m where m.id.username=:username)
        """)
    void bumpMemberships(String username);

    @Modifying @Query("delete from MembershipEntity m where m.id.groupName=:name")
    void clearMembers(String name);
}
