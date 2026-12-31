package dev.jarbor.operations;

import dev.jarbor.shared.AuditTrail;
import dev.jarbor.operations.internal.persistence.BackupJobStore;
import dev.jarbor.configuration.SettingsReferences;
import dev.jarbor.configuration.internal.persistence.SetupStore;
import dev.jarbor.analysis.PomWorkerControl;
import dev.jarbor.webhooks.internal.persistence.WebhookStore;
import dev.jarbor.analysis.internal.persistence.PomWorkerStore;
import dev.jarbor.builds.internal.persistence.BuildStore;
import dev.jarbor.maven.Retrievals;
import dev.jarbor.maven.internal.persistence.RetrievalStore;
import dev.jarbor.audit.AuditHistory;
import dev.jarbor.audit.internal.persistence.AuditPersistence;
import dev.jarbor.audit.internal.persistence.AuditQueries;
import dev.jarbor.identity.Accounts;
import dev.jarbor.identity.IdentityAccess;
import dev.jarbor.identity.Rights;
import dev.jarbor.identity.internal.persistence.IdentityPersistence;
import dev.jarbor.artifacts.ArtifactInventory;
import dev.jarbor.artifacts.ArtifactRetention;
import dev.jarbor.artifacts.ArtifactUsageIndex;
import dev.jarbor.artifacts.ArtifactLookup;
import dev.jarbor.artifacts.internal.persistence.ArtifactPersistence;
import dev.jarbor.repositories.*;
import dev.jarbor.repositories.internal.persistence.RepositoryPersistence;
import jakarta.persistence.EntityManagerFactory;
import java.sql.*;
import java.util.*;
import javax.sql.DataSource;
import org.hibernate.SessionFactory;
import org.springframework.context.annotation.*;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.orm.jpa.*;
import org.springframework.orm.jpa.vendor.HibernateJpaVendorAdapter;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.EnableTransactionManagement;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

/** Isolated, Flyway-initialized database supplied by OrphanRetention. */
@Configuration(proxyBeanMethods=false)
@EnableTransactionManagement
@EnableJpaRepositories(basePackageClasses={RepositoryPersistence.class,IdentityPersistence.class,
        AuditPersistence.class,ArtifactPersistence.class,RetrievalStore.class,BuildStore.class,PomWorkerStore.class,
        WebhookStore.class,SetupStore.class,BackupJobStore.class})
@Import({StorageInventory.class,SettingsReferences.class,PomWorkerControl.class,Retrievals.class,Accounts.class,IdentityAccess.class,IdentityPersistence.class,RepositoryPersistence.class,RepositoryConfiguration.class,
        ArtifactLookup.class,ArtifactRetention.class,ArtifactUsageIndex.class,ArtifactInventory.class,AuditHistory.class,AuditQueries.class})
@ComponentScan(basePackageClasses=ArtifactPersistence.class)
@ComponentScan(basePackages="dev.jarbor.audit",useDefaultFilters=false,
        includeFilters=@ComponentScan.Filter(type=FilterType.ASSIGNABLE_TYPE,classes=AuditTrail.class))
class RepositoryJpa {
    @Bean JdbcTemplate jdbcTemplate(DataSource source){return new JdbcTemplate(source);}

    @Bean LocalContainerEntityManagerFactoryBean entityManagerFactory(DataSource source){
        var factory=new LocalContainerEntityManagerFactoryBean();
        factory.setJpaVendorAdapter(new HibernateJpaVendorAdapter());
        factory.setDataSource(source);
        factory.setPackagesToScan(RepositoryPersistence.class.getPackageName(),IdentityPersistence.class.getPackageName(),
                AuditPersistence.class.getPackageName(),ArtifactPersistence.class.getPackageName(),
                RetrievalStore.class.getPackageName(),BuildStore.class.getPackageName(),
                PomWorkerStore.class.getPackageName(),WebhookStore.class.getPackageName(),
                SetupStore.class.getPackageName(),BackupJobStore.class.getPackageName());
        factory.setJpaPropertyMap(Map.of("hibernate.hbm2ddl.auto","validate","hibernate.generate_statistics","true",
                "hibernate.session_factory.statement_inspector",(org.hibernate.resource.jdbc.spi.StatementInspector)
                        sql->dev.jarbor.maven.RetrievalRetention.clock(IntegrityJpa.INSPECTOR.inspect(sql))));
        return factory;
    }

    @Bean JpaTransactionManager transactionManager(EntityManagerFactory emf){return new JpaTransactionManager(emf);}

    @Bean Catalog catalog(RepositoryPersistence store,RepositoryInventory artifacts,AuditTrail audit,RepositoryConfiguration config){
        return new Catalog(store,artifacts,audit,config,List.of(),List.of("com.firma"),null);
    }

    private static void check(boolean ok,String message){
        if(!ok)throw new AssertionError(message);
    }

    private static void sharedLock(Statement other,String key,boolean locked){
        String select="select 1 from repos where key='"+key+"' for ";
        try{
            try(var read=other.executeQuery(select+"share nowait")){check(read.next(),"Competing reader");}
            try(var write=other.executeQuery(select+"no key update nowait")){
                check(!locked && write.next(),"Missing shared repository lock");
            }catch(SQLException conflict){
                if(!locked || !"55P03".equals(conflict.getSQLState()))throw conflict;
            }
        }catch(SQLException e){throw new AssertionError(e);}
    }

    private static void keyShare(Statement other,boolean blocked){
        // A weaker FOR NO KEY UPDATE would allow this foreign-key reader through.
        try(var rows=other.executeQuery("select 1 from repos where key='libs-release-local' for key share nowait")){
            check(!blocked && rows.next(),"Publication must exclude competing KEY SHARE until rollback");
        }catch(SQLException conflict){
            if(!blocked || !"55P03".equals(conflict.getSQLState()))throw new AssertionError(conflict);
        }
    }

    private static void verifyGuard(TransactionTemplate tx,JdbcTemplate db,Catalog catalog,
                                    org.hibernate.stat.Statistics stats){
        for(boolean exclusive:List.of(false,true)){
            for(boolean replaceInstance:List.of(false,true)){
                tx.executeWithoutResult(status->{
                    status.setRollbackOnly();
                    String key="qa-guard-limit";
                    db.update("insert into repos(key,type,policy) values(?,'local','mixed')",key);
                    var snapshot=catalog.get(key);
                    stats.clear();
                    check(catalog.guard(snapshot,exclusive)==0,"Unlimited must be distinct from a missing row");
                    // The quota token changes independently of the configuration revision during an upload.
                    long limit=3_000_000_000L;
                    check(db.update("update repos set quota_bytes=?,quota_revision=gen_random_uuid() where key=?",
                            limit,key)==1,"Quota fixture");
                    check(catalog.guard(snapshot,exclusive)==limit,"Guard returned a stale or truncated quota");
                    check(stats.getPrepareStatementCount()==2 && stats.getEntityLoadCount()==0,
                            "Each guard must read the current quota and acquire its lock in one projection");
                    check(db.update(replaceInstance
                            ?"update repos set instance_id=gen_random_uuid() where key=?"
                            :"update repos set revision=revision+1 where key=?",key)==1,"Stale guard fixture");
                    try{
                        catalog.guard(snapshot,exclusive);
                        throw new AssertionError("Guard accepted a stale "+(replaceInstance?"instance":"revision"));
                    }catch(ResponseStatusException conflict){
                        check(conflict.getStatusCode().value()==409,"Wrong stale guard response");
                    }
                });
            }
        }
    }

    private static void verifyPorts(AnnotationConfigApplicationContext context,TransactionTemplate tx,JdbcTemplate db,
                                    Catalog catalog,RepositoryPersistence store){
        var enabled=context.getBean(EnabledRepositories.class);
        var stats=context.getBean(EntityManagerFactory.class).unwrap(SessionFactory.class).getStatistics();
        tx.executeWithoutResult(status->{
            status.setRollbackOnly();
            db.update("""
                    insert into repos(key,type,policy,enabled)
                    select 'qa-route-'||n,'local','mixed',n<>1 from generate_series(1,31) n
                    """);
            var keys=new ArrayList<String>();
            for(int i=31;i>0;i--)keys.add("qa-route-"+i);
            keys.add("central-proxy");
            db.update("insert into repos(key,type,policy,members) values('qa-route','virtual','mixed',?)",String.join(",",keys));
            var target=catalog.get("qa-route");
            var remote=catalog.get("central-proxy");
            var read=new Rights("read",List.of());
            stats.clear();
            var members=catalog.members(target,read);
            check(members.stream().map(Catalog.Repo::key).toList().equals(keys) && !members.get(30).enabled()
                    && members.getLast().equals(remote) && stats.getPrepareStatementCount()==1 && stats.getEntityLoadCount()==0,
                    "One ordered projection must preserve all 32 members including disabled rows and remote details");
            var group=new Rights.Rule(UUID.randomUUID(),"user","qa",target.key(),"","read");
            var single=new Rights("scoped",List.of(group,new Rights.Rule(UUID.randomUUID(),"user","qa",remote.key(),"","read")));
            db.update("insert into repos(key,type,policy,members) values('qa-single','virtual','mixed','central-proxy')");
            var one=catalog.get("qa-single");
            stats.clear();
            check(catalog.members(one,read).equals(List.of(remote)) && stats.getPrepareStatementCount()==1
                    && stats.getEntityLoadCount()==0,"Single-member route must use one projection");
            stats.clear();
            check(catalog.members(target,new Rights("scoped",List.of(group))).isEmpty() && stats.getPrepareStatementCount()==0,
                    "Hidden members must not be queried");
            db.update("delete from repos where key='qa-route-1'");
            check(catalog.members(target,single).equals(List.of(remote)) && stats.getPrepareStatementCount()==1
                    && stats.getEntityLoadCount()==0,"Single visible member must ignore missing hidden rows");
            stats.clear();
            try{
                catalog.members(target,read);
                throw new AssertionError("Missing member silently dropped");
            }catch(ResponseStatusException missing){
                check(missing.getStatusCode().value()==404 && stats.getPrepareStatementCount()==1,"Missing member must fail with 404");
            }
        });
        String first="libs-release-local",second="libs-snapshot-local";
        try(var connection=db.getDataSource().getConnection();var other=connection.createStatement()){
            tx.executeWithoutResult(status->{
                status.setRollbackOnly();
                catalog.guard(catalog.get(first),false);
                check(enabled.lockEnabled(second) && !enabled.lockEnabled("unknown"),"Enabled delivery lock");
                sharedLock(other,first,true);
                sharedLock(other,second,true);
                db.update("update repos set enabled=false where key=?",second);
                check(enabled.enabled(List.of(second,first,"unknown")).equals(List.of(first)) &&
                        !enabled.lockEnabled(second),"Disabled repository accepted");
            });
            sharedLock(other,first,false);
            sharedLock(other,second,false);
            tx.executeWithoutResult(status->{
                status.setRollbackOnly();
                catalog.guard(catalog.get(first),true);
                keyShare(other,true);
            });
            keyShare(other,false);
        }catch(SQLException e){throw new AssertionError(e);}

        verifyGuard(tx,db,catalog,stats);
        tx.executeWithoutResult(status->{
            status.setRollbackOnly();
            String key="qa-quota";
            db.update("insert into repos(key,type,policy,quota_bytes) values(?,'local','mixed',100)",key);
            db.update("""
                    insert into artifacts(repo,path,size,sha256,sha1,md5,sha512)
                    select ?, 'artifact-'||n, 1, 'a', 'b', 'c', 'd' from generate_series(1,100) n
                    """,key);
            stats.clear();
            check(!catalog.exceedsQuota(key,"artifact-1",1) && catalog.exceedsQuota(key,"artifact-1",2)
                    && catalog.exceedsQuota(key,"new",1) && !catalog.exceedsQuota(key,"",0),"Replacement quota");
            check(stats.getPrepareStatementCount()==8 && stats.getEntityLoadCount()==0,"Two scalar reads per quota check");
            var snapshot=catalog.get(key);
            stats.clear();
            long limit=catalog.guard(snapshot,true);
            check(limit==100 && !catalog.exceedsLockedQuota(key,limit),"Exactly 100 linked bytes must fit");
            check(stats.getPrepareStatementCount()==2 && stats.getEntityLoadCount()==0,"Guard and aggregate only");
            db.update("""
                    insert into artifacts(repo,path,size,sha256,sha1,md5,sha512)
                    values(?,'artifact-101',1,'a','b','c','d')
                    """,key);
            stats.clear();
            check(catalog.exceedsLockedQuota(key,catalog.guard(snapshot,true)),
                    "The final check must include the newly linked byte even for duplicate content");
            check(stats.getPrepareStatementCount()==2 && stats.getEntityLoadCount()==0,"Over-limit query count");
            db.update("update repos set quota_bytes=0,quota_revision=gen_random_uuid() where key=?",key);
            stats.clear();
            check(!catalog.exceedsQuota(key,"new",Long.MAX_VALUE) && stats.getPrepareStatementCount()==1,
                    "Unmetered repository must avoid the file aggregate");
            stats.clear();
            check(!catalog.exceedsLockedQuota(key,catalog.guard(snapshot,true))
                    && stats.getPrepareStatementCount()==1 && stats.getEntityLoadCount()==0,
                    "Unlimited publication must use only the lock projection");
        });

        for(String reason:List.of("Papierkorb","Webhooks","Mitglied","Schreibzugang","none")){
            tx.executeWithoutResult(status->{
                status.setRollbackOnly();
                store.lockCatalog();
                String key="qa-guard";
                db.update("insert into repos(key,type,policy) values(?,'local','mixed')",key);
                var repo=catalog.get(key);
                catalog.guard(repo,true);
                db.update("insert into repos(key,type,policy,members) values('qa-group','virtual','mixed',?)",
                        reason.equals("Mitglied")?"libs-release-local,qa-guard,libs-snapshot-local":"qa-guard-other");
                db.update("""
                        insert into tokens(id,name,role,repo,prefix,digest,expires) values
                        (gen_random_uuid(),'read','read',?,'','qa-reader',now()+interval '1 hour'),
                        (gen_random_uuid(),'deploy','deploy',?,'','qa-deployer',now()+? * interval '1 second')
                        """,key,key,reason.equals("Schreibzugang")?1:0);
                if(reason.equals("Webhooks"))db.update("""
                        insert into webhooks(id,name,repo,url,certificate,credential,enabled)
                        values(gen_random_uuid(),'paused',?,'https://qa.invalid','','',false)
                        """,key);
                if(reason.equals("Papierkorb"))db.update("""
                        insert into trash_batches(id,repo,path,actor,action,whole,indexed)
                        values(gen_random_uuid(),?,'a.jar','qa','DELETE',false,false)
                        """,key);
                try{
                    store.remove(repo);
                    check(reason.equals("none") && db.queryForObject("select count(*) from repos where key=?",
                            Integer.class,key)==0,"Missing deletion guard: "+reason);
                }catch(ResponseStatusException conflict){
                    check(!reason.equals("none") && conflict.getStatusCode().value()==409
                            && conflict.getReason().contains(reason),"Wrong deletion guard: "+reason);
                }
            });
        }
    }

    static void verify(AnnotationConfigApplicationContext context){
        var db=context.getBean(JdbcTemplate.class);
        var store=context.getBean(RepositoryPersistence.class);
        var catalog=context.getBean(Catalog.class);
        var emf=context.getBean(EntityManagerFactory.class);
        var stats=emf.unwrap(SessionFactory.class).getStatistics();
        var tx=new TransactionTemplate(context.getBean(JpaTransactionManager.class));
        tx.setIsolationLevel(TransactionDefinition.ISOLATION_REPEATABLE_READ);
        String key="qa-jpa-0";
        String count="select (select count(*) from repos where key=?)+(select count(*) from events where repo=?)";
        tx.executeWithoutResult(status->{
            status.setRollbackOnly();
            check("repeatable read".equals(db.queryForObject("show transaction_isolation",String.class)),"Wrong isolation");
            store.lockCatalog();
            int initial=catalog.list(false).size();
            for(int i=0;i<20;i++)store.create(new Catalog.Repo("qa-jpa-"+i,"local","release","",List.of(),
                    false,0,0,true,0,RepoOptions.DEFAULT,"",null));
            catalog.log("tester","CREATE_REPO",key,"");
            check(db.queryForObject(count,Long.class,key,key)==2,"JDBC must see the JPA insert and audit entry");
            Objects.requireNonNull(EntityManagerFactoryUtils.getTransactionalEntityManager(emf)).clear();
            stats.clear();
            check(catalog.list(false).size()==initial+20 && stats.getPrepareStatementCount()==1,"Catalog N+1");
            Objects.requireNonNull(EntityManagerFactoryUtils.getTransactionalEntityManager(emf)).clear();
            stats.clear();
            check(catalog.routes().size()==initial+20 && stats.getPrepareStatementCount()==1,"Routes N+1");
            check(db.update("""
                    update repos set settings='{"timeoutSeconds": 73}'::jsonb
                    where key in (?, 'central-proxy')
                    """,key)==2,"Shared settings fixture");
            check(catalog.get("central-proxy").options().timeoutSeconds()==73
                    && catalog.get(key).options().timeoutSeconds()==30
                    && catalog.get("central-proxy").options().timeoutSeconds()==73,
                    "Identical JSON must be interpreted according to repository type");
            stats.clear();
            var before=catalog.get(key);
            var repeated=catalog.get(key);
            check(repeated.equals(before) && repeated.options()==before.options()
                    && stats.getPrepareStatementCount()==2 && stats.getEntityLoadCount()==0,
                    "Repeated lookup must read a fresh projection but can reuse immutable options");
            db.update("""
                    update repos set revision=revision+1,
                        settings=jsonb_set(settings,'{description}',to_jsonb('changed'::text))
                    where key=?
                    """,key);
            var changed=catalog.get(key);
            check(changed.revision()==before.revision()+1 && changed.options().description().equals("changed")
                    && !before.options().description().equals("changed"),"Stale JPA projection or settings");
            try{
                catalog.guard(before,true);
                throw new AssertionError("Stale revision accepted");
            }catch(ResponseStatusException conflict){
                check(conflict.getStatusCode().value()==409,"Wrong conflict response");
            }
            check(db.update("""
                    update repos set settings='{"certificate":"qa.pem","proxy":"https://qa.invalid"}'::jsonb
                    where key in ('qa-jpa-1','qa-jpa-2')
                    """)==2,"Duplicate reference fixture");
            db.update("""
                    update repos set settings='{"certificate":null,"proxy":""}'::jsonb where key='qa-jpa-3'
                    """);
            db.update("""
                    update repos set settings='{"certificate":"","proxy":null}'::jsonb where key='qa-jpa-4'
                    """);
            stats.clear();
            check(store.certificates().equals(List.of("qa.pem")) && store.proxies().equals(List.of("https://qa.invalid")),
                    "Reference projections must omit missing, null, empty and duplicate values");
            check(stats.getPrepareStatementCount()==2 && stats.getEntityLoadCount()==0,"Reference projection cost");
        });
        check(db.queryForObject(count,Long.class,key,key)==0,"JPA and audit must roll back together");
        verifyPorts(context,tx,db,catalog,store);
        System.out.println("Repository JPA: isolation, query counts, deletion guards, quotas, shared and exclusive locks, stale snapshots and rollback passed");
    }
}
