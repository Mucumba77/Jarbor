package dev.jarbor.identity.internal.persistence;

import com.fasterxml.jackson.annotation.JsonIgnore;
import dev.jarbor.identity.Rights;
import jakarta.persistence.EntityManager;
import java.time.Instant;
import java.util.*;
import org.hibernate.Session;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;
import static org.springframework.transaction.annotation.Propagation.MANDATORY;

/** Projections and transactional operations for the six tables owned by identity. */
@Repository
public class IdentityPersistence {
    public record AccountSummary(String username,String role){}
    public record AccountView(String username,String role,UUID revision){}
    public record Credential(String username,String role,UUID revision,@JsonIgnore String passwordHash){
        @Override public String toString(){return "Credential[redacted]";}
    }
    public record TokenView(UUID id,String name,String role,String repo,String prefix,String owner){}
    public record TokenSummary(UUID id,String name,String role,String repo,String prefix,Instant expires,String owner){}
    public record GroupRow(String name,String description,long revision,String username){}
    public record LoginRow(String principal,UUID id,String groupName,String repo,String prefix,String level){}

    private final AccountStore accounts;
    private final GroupStore groups;
    private final PermissionStore permissions;
    private final TokenStore tokens;
    private final OidcLoginStore logins;
    private final EntityManager em;

    IdentityPersistence(AccountStore accounts,GroupStore groups,PermissionStore permissions,
                        TokenStore tokens,OidcLoginStore logins,EntityManager em){
        this.accounts=accounts;
        this.groups=groups;
        this.permissions=permissions;
        this.tokens=tokens;
        this.logins=logins;
        this.em=em;
    }

    @Transactional(propagation=MANDATORY)
    public void lockChanges(){accounts.lockChanges();}
    @Transactional(propagation=MANDATORY)
    public void lockPublication(){accounts.lockPublication();}
    @Transactional(propagation=MANDATORY)
    public boolean lockAdmin(UUID revision){return accounts.lockAdmin(revision).isPresent();}
    @Transactional(propagation=MANDATORY)
    public boolean lockOwner(String name){return accounts.lockOwner(name).isPresent();}

    public boolean empty(){return !accounts.existsByUsernameNotNull();}
    public List<AccountSummary> users(){return accounts.summaries();}
    // Resolve every request against current database state, without materializing managed credentials.
    public Optional<AccountView> account(UUID revision){
        return Optional.ofNullable(em.createQuery("""
                select new dev.jarbor.identity.internal.persistence.IdentityPersistence$AccountView(
                    a.username,a.role,a.revision)
                from AccountEntity a where a.revision=:revision
                """,AccountView.class).setParameter("revision",revision).getSingleResultOrNull());
    }
    public Optional<AccountView> named(String name){return accounts.named(name);}
    public Optional<Credential> credential(String name){return accounts.credential(name);}
    public Optional<String> role(String username){return accounts.role(username);}
    public boolean allExist(List<String> users){return users.isEmpty() || accounts.countByUsernameIn(users)==users.size();}

    @Transactional(propagation=MANDATORY)
    public void createAccount(String name,String role,UUID revision,String hash){
        em.persist(new AccountEntity(name,role,revision,hash));
        em.flush();
    }

    @Transactional(propagation=MANDATORY)
    public boolean changePassword(UUID previous,UUID next,String hash){
        return accounts.changePassword(previous,next,hash)==1;
    }

    @Transactional(propagation=MANDATORY)
    public void changeRole(String username,String role){
        accounts.changeRole(username,role,UUID.randomUUID());
        permissions.revokeDirect(username);
        tokens.revokeOwned(username);
    }

    @Transactional(propagation=MANDATORY)
    public boolean deleteAccount(String username){
        groups.bumpMemberships(username);
        return accounts.remove(username)==1;
    }

    public List<GroupRow> groups(String name){return groups.rows(name);}
    public List<String> groupNames(){return groups.names();}
    public boolean groupExists(String name){return groups.existsNamed(name);}

    @Transactional(propagation=MANDATORY)
    public void saveGroup(String name,String description,List<String> members,boolean create){
        long revision=groups.nextRevision();
        if(create)em.persist(new GroupEntity(name,description,revision));
        else {
            var group=groups.findById(name).orElseThrow();
            group.description=description;
            group.revision=revision;
            groups.clearMembers(name);
        }
        em.flush();
        if(members.isEmpty())return;
        var session=em.unwrap(Session.class);
        var previous=session.getJdbcBatchSize();
        try{
            session.setJdbcBatchSize(50);
            for(String member:members)em.persist(new MembershipEntity(name,member));
            em.flush();
        }finally{session.setJdbcBatchSize(previous);}
    }

    @Transactional(propagation=MANDATORY)
    public void deleteGroup(String name){
        logins.revokeGroup(name);
        groups.deleteById(name);
        groups.flush();
    }

    public List<Rights.Rule> rules(){return List.copyOf(permissions.ordered());}
    public List<Rights.Rule> rules(String username){return List.copyOf(permissions.forAccount(username));}

    @Transactional(propagation=MANDATORY)
    public boolean grant(Rights.Rule rule){
        var entry=new PermissionEntity(rule);
        if(permissions.occupied(entry.username,entry.groupName,entry.repo,entry.prefix,entry.level))return false;
        em.persist(entry);
        em.flush();
        return true;
    }

    @Transactional(propagation=MANDATORY)
    public Optional<Rights.Rule> revoke(UUID id){
        return permissions.findById(id).map(entry->{
            em.remove(entry);
            em.flush();
            return entry.rule();
        });
    }

    public Optional<TokenView> authenticate(String digest){
        return Optional.ofNullable(em.createQuery("""
                select new dev.jarbor.identity.internal.persistence.IdentityPersistence$TokenView(
                    t.id,t.name,t.role,t.repo,t.prefix,t.owner)
                from TokenEntity t where t.digest=:digest and t.expires>current_timestamp
                """,TokenView.class).setParameter("digest",digest).getSingleResultOrNull());
    }
    public Optional<TokenView> activeToken(UUID id){return tokens.lockActive(id);}
    public List<TokenSummary> tokens(){return tokens.summaries();}

    @Transactional(propagation=MANDATORY)
    public void issue(TokenView token,String digest,Instant expires){
        em.persist(new TokenEntity(token,digest,expires));
        em.flush();
    }

    @Transactional(propagation=MANDATORY)
    public Optional<String> revokeToken(UUID id){
        return tokens.nameOf(id).filter(name->tokens.remove(id)==1);
    }

    public List<LoginRow> session(UUID revision){return logins.session(revision);}

    @Transactional(propagation=MANDATORY)
    public UUID login(String principal,Instant expires,List<String> mapped){
        var active=mapped.isEmpty()?List.<String>of():groups.active(mapped);
        logins.expire(principal);
        if(active.isEmpty())return null;
        UUID revision=UUID.randomUUID();
        em.persist(new OidcLoginEntity(principal,revision,expires,String.join(",",active)));
        em.flush();
        return revision;
    }

    @Transactional
    public void logout(UUID revision){logins.logout(revision);}
}
