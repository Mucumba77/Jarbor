package dev.jarbor.configuration;

import dev.jarbor.configuration.internal.persistence.SetupStore;
import dev.jarbor.configuration.internal.persistence.SettingsEvidence;
import jakarta.persistence.EntityManagerFactory;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.hibernate.SessionFactory;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.orm.jpa.JpaTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** Configuration projections in OrphanRetention's disposable, Flyway-initialized database. */
public final class ConfigurationJpa {
    private static void check(boolean ok,String message){
        if(!ok)throw new AssertionError(message);
    }

    private static void seed(JdbcTemplate db){
        // Explicit revisions keep the nontransactional group sequence untouched.
        db.update("""
                insert into user_groups(name,description,revision) values
                    ('qa-zulu','not part of the projection',101),('qa-alpha','',102)
                """);
        db.update("""
                insert into repos(key,type,policy,url,enabled,settings,credential) values
                    ('qa-mixed','local','mixed','',true,'{}',''),
                    ('qa-snap','local','snapshot','',true,'{}',''),
                    ('qa-remote','remote','release','https://source.invalid/repo',false,
                     '{"certificate":"source.pem","proxy":"http://proxy.invalid:8080","username":"fixture-user"}',
                     'opaque-repo-credential')
                """);
        db.update("""
                insert into webhooks(id,name,repo,url,certificate,credential,enabled) values
                    (gen_random_uuid(),'paused','qa-mixed','https://paused.invalid/hook','paused.pem','opaque-hook-credential',false),
                    (gen_random_uuid(),'shared','qa-mixed','https://shared.invalid/hook','source.pem','unused',true),
                    (gen_random_uuid(),'system','qa-mixed','https://system.invalid/hook','','unused',true)
                """);
    }

    public static void verify(AnnotationConfigApplicationContext context){
        if(!"1".equals(System.getenv("DEPOT_QA_FIXTURE")))throw new IllegalStateException("QA fixture required");
        var db=context.getBean(JdbcTemplate.class);
        var setup=context.getBean(SetupStore.class);
        var evidence=context.getBean(SettingsEvidence.class);
        var refs=context.getBean(SettingsReferences.class);
        var tx=new TransactionTemplate(context.getBean(JpaTransactionManager.class));
        var stats=context.getBean(EntityManagerFactory.class).unwrap(SessionFactory.class).getStatistics();
        check(setup.existsByStep("repositories") && !setup.existsByStep("qa-other"),"Exact Flyway setup marker");
        UUID marker=UUID.randomUUID();
        String revision=UUID.randomUUID().toString();
        tx.executeWithoutResult(status->{
            status.setRollbackOnly();
            setup.lockSettings();
            db.update("update storage_policy set bound=false,store_id=?",marker);
            check(!evidence.boundTo(marker),"Unbound storage accepted");
            db.update("update storage_policy set bound=true");
            check(!evidence.boundTo(UUID.randomUUID()) && evidence.boundTo(marker),"Exact storage marker required");
            db.update("""
                    insert into events(actor,action,repo,path) values
                    ('other','SETTINGS','',?),('qa','SETTINGS','other',?),
                    ('qa','SETTINGS','','old'),('qa','OTHER','',?)
                    """,revision,revision,revision);
            check(!evidence.confirmed(revision,"qa"),"Mismatched audit receipt accepted");
            db.update("insert into events(actor,action,repo,path) values('qa','SETTINGS','',?)",revision);
            stats.clear();
            check(evidence.boundTo(marker) && evidence.confirmed(revision,"qa"),"Missing receipt");
            check(stats.getEntityLoadCount()==0 && stats.getPrepareStatementCount()==2,"Scalar recovery proofs");
        });
        tx.executeWithoutResult(status->{
            setup.lockSettings();
            check(!evidence.boundTo(marker) && !evidence.confirmed(revision,"qa"),"Recovery proofs survived rollback");
        });
        var baseline=refs.dependencies();
        check(baseline.options().repositories().equals(List.of("libs-release-local")) &&
                baseline.options().groups().isEmpty() && baseline.webhookUrls().isEmpty(),"Initial settings references");
        tx.executeWithoutResult(status->{
            status.setRollbackOnly();
            seed(db);
            stats.clear();
            var options=refs.options();
            check(stats.getPrepareStatementCount()==3 && stats.getEntityLoadCount()==0,
                    "Setup, group names and release targets only");
            check(options.groups().equals(List.of("qa-alpha","qa-zulu")) &&
                    options.repositories().equals(List.of("libs-release-local","qa-mixed")),
                    "Stable group and local release target order");
            stats.clear();
            var dependencies=refs.dependencies();
            check(stats.getPrepareStatementCount()==8 && stats.getEntityLoadCount()==0,
                    "One query per projection, no full entities or repeated setup check");
            check(dependencies.options().equals(options) &&
                    dependencies.certificates().equals(Set.of("source.pem","paused.pem")) &&
                    dependencies.proxies().equals(List.of("http://proxy.invalid:8080")),
                    "Merge certificate profiles, omit system trust and retain disabled-source proxy");
            check(Set.copyOf(dependencies.remoteUrls()).equals(Set.of("https://repo.maven.apache.org/maven2/",
                    "https://source.invalid/repo")) &&
                    Set.copyOf(dependencies.webhookUrls()).equals(Set.of("https://paused.invalid/hook",
                            "https://shared.invalid/hook","https://system.invalid/hook")),
                    "Include disabled repositories and paused webhooks");
        });
        check(refs.dependencies().equals(baseline),"Configuration must reflect rollback");

        for(Runnable read:List.<Runnable>of(refs::options,refs::dependencies)){
            tx.executeWithoutResult(status->{
                status.setRollbackOnly();
                db.update("insert into depot_setup(step) values('qa-other')");
                check(db.update("delete from depot_setup where step='repositories'")==1,"Remove fixture marker");
                stats.clear();
                try{
                    read.run();
                    throw new AssertionError("Missing repository setup accepted");
                }catch(IllegalStateException expected){
                    check(stats.getPrepareStatementCount()==1,"Fail before querying incomplete references");
                }
            });
            check(setup.existsByStep("repositories") && !setup.existsByStep("qa-other") &&
                    refs.dependencies().equals(baseline),"Missing marker rollback");
        }
        System.out.println("Configuration JPA: setup marker, recovery proofs, reference projections, query counts and rollback passed");
    }
}
