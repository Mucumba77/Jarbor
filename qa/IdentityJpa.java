package dev.jarbor.operations;

import dev.jarbor.identity.*;
import dev.jarbor.identity.internal.persistence.IdentityPersistence;
import dev.jarbor.identity.internal.persistence.IdentityPersistence.TokenView;
import jakarta.persistence.EntityManagerFactory;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import org.springframework.web.server.ResponseStatusException;
import org.hibernate.SessionFactory;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.orm.jpa.*;
import org.springframework.transaction.support.TransactionTemplate;

/** Runs only against the verified disposable cluster created by OrphanRetention. */
final class IdentityJpa {
    private static void check(boolean ok,String message){
        if(!ok)throw new AssertionError(message);
    }

    private static String firstAdmin(Accounts accounts,IdentityPersistence store) throws Exception {
        check(store.empty(),"Expected an empty accounts table");
        var gate=new CyclicBarrier(2);
        try(var workers=Executors.newFixedThreadPool(2)){
            var results=new ArrayList<Future<Integer>>();
            for(String name:List.of("qa-admin-a","qa-admin-b")){
                results.add(workers.submit(()->{
                    gate.await(10,TimeUnit.SECONDS);
                    try{
                        accounts.create(name,UUID.randomUUID().toString(),"read",null);
                        return 204;
                    }catch(ResponseStatusException conflict){return conflict.getStatusCode().value();}
                }));
            }
            var statuses=new ArrayList<Integer>();
            for(var result:results)statuses.add(result.get(30,TimeUnit.SECONDS));
            Collections.sort(statuses);
            check(statuses.equals(List.of(204,409)),"First-run serialization");
        }
        var users=store.users();
        check(users.size()==1 && users.getFirst().role().equals("admin"),"First account must be admin");
        return users.getFirst().username();
    }

    static void verify(AnnotationConfigApplicationContext context) throws Exception {
        var db=context.getBean(JdbcTemplate.class);
        var store=context.getBean(IdentityPersistence.class);
        var accounts=context.getBean(Accounts.class);
        var emf=context.getBean(EntityManagerFactory.class);
        var stats=emf.unwrap(SessionFactory.class).getStatistics();
        var tx=new TransactionTemplate(context.getBean(JpaTransactionManager.class));
        String admin=firstAdmin(accounts,store),owner="qa-member",group="qa-grants";
        UUID revision=store.named(admin).orElseThrow().revision(),memberRevision=UUID.randomUUID(),token=UUID.randomUUID();
        var actor=new Access.User(admin,"admin","","",new Rights("admin",List.of()),revision,null);
        var direct=new Rights.Rule(UUID.randomUUID(),"user",owner,"libs-snapshot-local","","deploy");
        var audit="select count(*) from events where actor=? and action='UPDATE_ROLE'";
        tx.executeWithoutResult(status->{
            store.lockChanges();
            store.createAccount(owner,"scoped",memberRevision,"unused");
            for(int i=0;i<20;i++)store.createAccount("qa-user-"+i,"read",UUID.randomUUID(),"unused");
            store.saveGroup(group,"",List.of(owner,admin),true);
            store.saveGroup("qa-empty","",List.of(),true);
            store.issue(new TokenView(token,"qa","deploy","","",owner),"unused",Instant.now().plusSeconds(120));
            check(store.grant(direct),"Grant failed");
        });
        tx.executeWithoutResult(status->{
            status.setRollbackOnly();
            store.lockChanges();
            var em=Objects.requireNonNull(EntityManagerFactoryUtils.getTransactionalEntityManager(emf));
            em.clear();
            stats.clear();
            check(store.account(memberRevision).orElseThrow().equals(
                    new IdentityPersistence.AccountView(owner,"scoped",memberRevision))
                    && stats.getPrepareStatementCount()==1 && stats.getEntityLoadCount()==0,"Session projection");
            stats.clear();
            check(store.authenticate("unused").orElseThrow().equals(new TokenView(token,"qa","deploy","","",owner))
                    && stats.getPrepareStatementCount()==1 && stats.getEntityLoadCount()==0,"Token projection");
            check(db.update("update tokens set expires=current_timestamp where id=?",token)==1,"Expire test token");
            stats.clear();
            check(store.authenticate("unused").isEmpty() && stats.getPrepareStatementCount()==1
                    && stats.getEntityLoadCount()==0,"Token accepted at exact expiry");
        });
        tx.executeWithoutResult(status->{
            status.setRollbackOnly();
            store.lockChanges();
            var inherited=new Rights.Rule(UUID.randomUUID(),"group",group,direct.repo(),"","read");
            var unrelated=new Rights.Rule(UUID.randomUUID(),"group","qa-empty",direct.repo(),"","read");
            var nested=new Rights.Rule(UUID.randomUUID(),"user",owner,direct.repo(),"com/firma","remove");
            check(store.grant(nested) && store.grant(inherited) && store.grant(unrelated),"Grant setup");
            var em=Objects.requireNonNull(EntityManagerFactoryUtils.getTransactionalEntityManager(emf));
            em.clear();
            stats.clear();
            check(store.rules(owner).equals(List.of(inherited,direct,nested)) &&
                    stats.getPrepareStatementCount()==1 && stats.getEntityLoadCount()==0,"Scoped grant projection");
            em.clear();
            stats.clear();
            check(store.rules().equals(List.of(unrelated,inherited,direct,nested)) &&
                    stats.getPrepareStatementCount()==1 && stats.getEntityLoadCount()==0,"Ordered grant projection");
            check(store.revoke(inherited.id()).orElseThrow().equals(inherited),"Group grant revocation");
            stats.clear();
            check(store.rules(owner).equals(List.of(direct,nested)) &&
                    stats.getPrepareStatementCount()==1 && stats.getEntityLoadCount()==0,"Revoked group grant visible");
        });
        tx.executeWithoutResult(status->{
            status.setRollbackOnly();
            var em=Objects.requireNonNull(EntityManagerFactoryUtils.getTransactionalEntityManager(emf));
            em.clear();
            stats.clear();
            var users=store.users();
            check(users.size()==22 && users.getFirst().username().equals(admin) &&
                    stats.getPrepareStatementCount()==1,"Account list order or query count");
            em.clear();
            stats.clear();
            var rows=store.groups("");
            check(rows.size()==3 && rows.getFirst().username()==null && rows.getLast().username().equals(owner)
                    && stats.getPrepareStatementCount()==1,"Membership list join or query count");
            em.clear();
            stats.clear();
            check(store.tokens().size()==1 && stats.getPrepareStatementCount()==1,"Token list query count");

            accounts.role(actor,owner.toUpperCase(Locale.ROOT),"read","scoped");
            check(store.account(memberRevision).isEmpty() && store.role(owner).orElseThrow().equals("read"),"Stale role");
            check(store.rules(owner).isEmpty() && store.activeToken(token).isEmpty()
                    && store.authenticate("unused").isEmpty(),"Revocation missing");
            check(db.queryForObject(audit,Long.class,admin)==1,"Missing audit");
        });
        check(store.account(memberRevision).isPresent() && store.role(owner).orElseThrow().equals("scoped"),"Role rollback");
        check(store.rules(owner).size()==1 && store.authenticate("unused").isPresent(),"Grant or token rollback");
        check(db.queryForObject(audit,Long.class,admin)==0,"Audit rollback");

        tx.executeWithoutResult(status->{
            store.lockChanges();
            var login=store.login("oidc:qa",Instant.now().plusSeconds(120),List.of(group));
            var rows=store.session(Objects.requireNonNull(login));
            check(rows.size()==1 && rows.getFirst().id()==null,"Valid login without group grants");
            var before=store.groups(group).getFirst().revision();
            store.saveGroup(group,"new",List.of(owner),false);
            var edited=store.groups(group);
            check(edited.size()==1 && edited.getFirst().revision()>before,"Group edit");
            store.deleteGroup(group);
            check(store.session(login).isEmpty(),"OIDC login survived group deletion");
            store.saveGroup(group,"",List.of(),true);
            check(store.groups(group).getFirst().revision()>edited.getFirst().revision(),"Group revision reused after recreation");
            store.deleteGroup(group);
            check(!store.deleteAccount(admin),"Last administrator removed");
        });
        // Keep the following retention fixture independent of these accounts.
        db.update("delete from user_groups where name='qa-empty'");
        db.update("delete from accounts where username in (?,?) or username like 'qa-user-%'",admin,owner);
        check(store.empty() && store.tokens().isEmpty() && store.rules().isEmpty(),"Cascade cleanup");
        System.out.println("Identity JPA: concurrent setup, grant projections and revocation, list query counts, role/grant/token/audit rollback, OIDC and cascades passed");
    }
}
