package dev.jarbor;

import dev.jarbor.artifacts.internal.persistence.ArtifactSearchPersistence;
import dev.jarbor.artifacts.internal.persistence.ArtifactPersistence;
import dev.jarbor.artifacts.Storage;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import dev.jarbor.audit.AuditHistory;
import dev.jarbor.identity.Access;
import dev.jarbor.identity.Rights;
import dev.jarbor.identity.internal.persistence.IdentityPersistence;
import dev.jarbor.operations.internal.persistence.IntegrityHistoryStore;
import dev.jarbor.operations.internal.persistence.IntegrityReportStore;
import dev.jarbor.operations.internal.persistence.MonitorSampleStore;
import dev.jarbor.operations.internal.persistence.ObservationStore;
import dev.jarbor.repositories.Catalog;
import dev.jarbor.repositories.RepoOptions;
import dev.jarbor.repositories.RepositoryManagement;
import dev.jarbor.repositories.internal.persistence.RepositoryPersistence;
import jakarta.persistence.EntityManagerFactory;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.Map;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.orm.jpa.JpaTransactionManager;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;

class PostgresPersistenceIT extends JarborPostgresIT {
    @Test void orphanObservationPreservesFirstTimestampAcrossBatches(@Autowired ObservationStore observations){
        new TransactionTemplate(transactions).executeWithoutResult(tx->{
            tx.setRollbackOnly();
            var hashes=java.util.stream.IntStream.range(0,501).mapToObj(i->"%064x".formatted(i)).toList();
            var prior=Instant.parse("2025-01-01T00:00:00Z");
            db.update("insert into orphan_observations(sha256,observed_at) values(?,?)",
                    hashes.getFirst(),Timestamp.from(prior));
            observations.observe(hashes);
            var result=observations.observations();
            assertEquals(prior,result.get(hashes.getFirst()));
            assertTrue(hashes.stream().allMatch(hash->result.get(hash)!=null));
        });
    }

    @Test void integrityReportsKeepJsonTypesAndArchiveOnce(
            @Autowired IntegrityHistoryStore history,@Autowired IntegrityReportStore reports){
        new TransactionTemplate(transactions).executeWithoutResult(tx->{
            tx.setRollbackOnly();
            var id=UUID.randomUUID();
            var report="""
                    {"status":"completed","started":"2026-01-01T10:00:00Z","finished":null,
                     "total":3,"checked":2,"bytesRead":5000000000,"errors":1,"message":"Prüfung",
                     "issues":[{"path":"private.jar"}]}
                    """;
            reports.store("{}",false);
            reports.store(report,true);
            var current=reports.current().orElseThrow();
            assertTrue(current.scheduled());
            assertTrue(current.report().contains("private.jar"));
            assertEquals(1,history.archive(id,true,current.report()));
            assertEquals(0,history.archive(id,false,"{}"));
            assertEquals(new IntegrityHistoryStore.Summary(id,"completed","2026-01-01T10:00:00Z",null,
                    3,2,5000000000L,1,"Prüfung",true),history.summaries().getFirst());
        });
    }

    @Test void monitorBucketsKeepMicrosecondBoundaries(@Autowired MonitorSampleStore samples){
        new TransactionTemplate(transactions).executeWithoutResult(tx->{
            tx.setRollbackOnly();
            var boundary=Instant.parse("2026-01-01T00:00:00Z");
            var before=boundary.minusNanos(1000);
            samples.observe(before,null,1d,2d,3d,7,1,1);
            samples.observe(boundary,4d,5d,6d,7d,8,2,2);
            samples.observe(boundary.plusNanos(1000),null,2d,3d,4d,9,1,3);
            var rows=samples.history(300,before,boundary.plusNanos(1000));
            long bucket=boundary.getEpochSecond()/300;
            assertEquals(2,rows.size());
            assertTrue(rows.contains(new MonitorSampleStore.Bucket(bucket-1,1,null,1d,2d,3d,7,1,1)));
            assertTrue(rows.contains(new MonitorSampleStore.Bucket(bucket,2,4d,5d,6d,7d,9,2,3)));
        });
    }

    private static final String ADMIN="it-quota-admin";
    @Autowired Flyway flyway;
    @Autowired EntityManagerFactory emf;
    @Autowired JpaTransactionManager transactions;
    @Autowired JdbcTemplate db;
    @Autowired Catalog catalog;
    @Autowired RepositoryPersistence repositories;
    @Autowired RepositoryManagement management;
    @Autowired IdentityPersistence identities;
    @Autowired AuditHistory audit;
    @Autowired ArtifactSearchPersistence searches;

    @Test void immutablePublicationHasOneWinner(@Autowired ArtifactPersistence artifacts) throws Exception {
        var path="org/it/race/"+UUID.randomUUID()+".jar";
        var repo="libs-release-local";
        var ready=new CountDownLatch(2);
        var tx=new TransactionTemplate(transactions);
        tx.setTimeout(30);
        try(var workers=Executors.newVirtualThreadPerTaskExecutor()){
            var attempts=List.of("a","b").stream().map(digit->workers.submit(()->tx.execute(status->{
                var item=new Storage.Item(repo,path,1,digit.repeat(64),digit.repeat(40),digit.repeat(32),
                        digit.repeat(128),Instant.EPOCH);
                ready.countDown();
                try{
                    assertTrue(ready.await(10,TimeUnit.SECONDS),"Both writers must enter separate transactions");
                }catch(InterruptedException e){
                    Thread.currentThread().interrupt();
                    throw new AssertionError(e);
                }
                return artifacts.publish(item,false);
            }))).toList();
            int first=attempts.getFirst().get(40,TimeUnit.SECONDS);
            int second=attempts.getLast().get(40,TimeUnit.SECONDS);
            assertEquals(1,first+second);
            assertEquals((first==1?"a":"b").repeat(64),db.queryForObject(
                    "select sha256 from artifacts where repo=? and path=?",String.class,repo,path));
        }finally{
            db.update("delete from artifacts where repo=? and path=?",repo,path);
        }
    }

    @Test void physicalSourceIsFilteredBeforeCountingAndPagingVirtualRoutes(){
        new TransactionTemplate(transactions).executeWithoutResult(status->{
            status.setRollbackOnly();
            for(String repo: List.of("central-proxy","libs-release-local","libs-snapshot-local")){
                db.update("""
                        insert into artifacts(repo,path,size,sha256,sha1,md5,sha512)
                        values(?, 'org/it/fixture.jar', 1, 'sample', 'sample', 'sample', 'sample')
                        """,repo);
            }
            var user=new Rights("admin",List.of());
            var local=Map.of("repo","maven-public","source","local","folder","org/it");
            var remote=Map.of("repo","maven-public","source","remote","folder","org/it");
            var front=searches.search(user,local,0,1,false);
            assertEquals(2L,front.get("total"));
            assertEquals("libs-release-local",onlyRepository(front));
            assertEquals("libs-snapshot-local",onlyRepository(searches.search(user,local,1,1,false)));
            var cached=searches.search(user,remote,0,1,false);
            assertEquals(1L,cached.get("total"));
            assertEquals("central-proxy",onlyRepository(cached));
            var scoped=new Rights("scoped",List.of(
                    new Rights.Rule(UUID.randomUUID(),"user","test","maven-public","org","read"),
                    new Rights.Rule(UUID.randomUUID(),"user","test","libs-release-local","org/it","read")));
            var visible=searches.search(scoped,local,0,1,false);
            assertEquals(1L,visible.get("total"));
            assertEquals("libs-release-local",onlyRepository(visible));
            assertEquals(0L,searches.search(scoped,remote,0,1,false).get("total"));
        });
    }

    private String onlyRepository(Map<String,Object> page){
        var items=(List<?>)page.get("items");
        assertEquals(1,items.size());
        return ((dev.jarbor.artifacts.Storage.Item)items.getFirst()).repo();
    }

    @Test void identityProjectionsHoldSharedRowLocksUntilCommit() throws SQLException {
        var admin=UUID.randomUUID();
        var token=new IdentityPersistence.TokenView(UUID.randomUUID(),"it","deploy","","","it-scoped");
        var tx=new TransactionTemplate(transactions);
        tx.executeWithoutResult(status->{
            identities.createAccount("it-admin","admin",admin,"disabled-fixture");
            identities.createAccount("it-scoped","scoped",UUID.randomUUID(),"disabled-fixture");
            identities.issue(token,"it-fixture",Instant.now().plusSeconds(600));
        });
        var rows=List.of("select 1 from accounts where username='it-admin'",
                "select 1 from accounts where username='it-scoped'","select 1 from tokens where digest='it-fixture'");
        // A separate physical connection must still allow readers but reject competing changes.
        try(var other=db.getDataSource().getConnection();var statement=other.createStatement()){
            tx.executeWithoutResult(status->{
                assertTrue(identities.lockAdmin(admin));
                assertTrue(identities.lockOwner("it-scoped"));
                assertEquals(token,identities.activeToken(token.id()).orElseThrow());
                for(var row:rows){
                    assertDoesNotThrow(()->{
                        try(var result=statement.executeQuery(row+" for share nowait")){assertTrue(result.next());}
                    });
                    for(String mode:List.of("update","no key update")){
                        var conflict=assertThrows(SQLException.class,
                                ()->statement.executeQuery(row+" for "+mode+" nowait"),row);
                        assertEquals("55P03",conflict.getSQLState(),row);
                    }
                }
            });
            for(var row:rows){
                try(var result=statement.executeQuery(row+" for update nowait")){assertTrue(result.next());}
            }
        }finally{
            db.update("delete from accounts where username in ('it-admin','it-scoped')");
        }
    }

    @Test void removingAGroupRevokesOnlyExactMembershipsAndAdvancesSurvivingRevisions(){
        new TransactionTemplate(transactions).executeWithoutResult(status->{
            status.setRollbackOnly();
            identities.createAccount("it-member","scoped",UUID.randomUUID(),"disabled-fixture");
            identities.saveGroup("it-team","",List.of(),true);
            identities.saveGroup("it-team-two","",List.of("it-member"),true);
            var expires=Instant.now().plusSeconds(600);
            var both=identities.login("oidc:both",expires,List.of("it-team","it-team-two"));
            var other=identities.login("oidc:other",expires,List.of("it-team-two"));
            assertFalse(identities.session(both).isEmpty());
            identities.deleteGroup("it-team");
            assertTrue(identities.session(both).isEmpty());
            assertFalse(identities.session(other).isEmpty());
            var previous=identities.groups("it-team-two").getFirst().revision();
            assertTrue(identities.deleteAccount("it-member"));
            assertTrue(identities.groups("it-team-two").getFirst().revision()>previous);
        });
    }

    @Test void newDatabaseUsesTheVersionedSchemaAndAllTenJpaModels(){
        flyway.validate();
        assertEquals(0,flyway.info().pending().length);
        assertEquals(List.of("V1__repository_and_backup_data.sql","V2__local_state_and_indexes.sql"),
                db.queryForList("""
                        select script from flyway_schema_history
                         where success and type='SQL' and version in ('1','2') order by installed_rank
                        """,String.class));
        var expected=JarborModules.FEATURES.stream().map(name->"dev.jarbor."+name+".internal.persistence")
                .collect(Collectors.toSet());
        var mapped=emf.getMetamodel().getEntities().stream().map(entity->entity.getJavaType().getPackageName())
                .collect(Collectors.toSet());
        assertEquals(expected,mapped);
        assertEquals(List.of("libs-release-local","libs-snapshot-local","central-proxy"),
                catalog.get("maven-public").members());
    }

    @Test void routingProjectionKeepsFiltersButOmitsRemoteConnectionDetails(){
        var key="it-remote-"+UUID.randomUUID();
        var options=new RepoOptions("Testquelle",List.of("org.example"),List.of("org.example.privategroup"),
                "basic","fixture","proxy-profile","certificate-profile",300,600,30,30,1,false);
        new TransactionTemplate(transactions).executeWithoutResult(status->{
            status.setRollbackOnly();
            repositories.lockCatalog();
            repositories.create(new Catalog.Repo(key,"remote","mixed","https://example.invalid/",List.of(),
                    false,0,0,true,0,options,"opaque-fixture",null));
            var stored=catalog.get(key);
            assertEquals(options,stored.options());
            assertTrue(stored.hasSecret());
            assertEquals("https://example.invalid/",stored.url());
            var route=catalog.routes().stream().filter(repo->repo.key().equals(key)).findFirst().orElseThrow();
            assertEquals(stored.instanceId(),route.instanceId());
            assertEquals(stored.revision(),route.revision());
            assertEquals(options.includes(),route.options().includes());
            assertEquals(options.excludes(),route.options().excludes());
            assertEquals(options.metadataSeconds(),route.options().metadataSeconds());
            assertEquals("",route.url());
            assertFalse(route.hasSecret());
            assertEquals("none",route.options().auth());
            assertEquals("",route.options().username());
            assertEquals("",route.options().proxy());
            assertEquals("",route.options().certificate());
        });
        assertEquals(0,db.queryForObject("select count(*) from repos where key=?",Integer.class,key));
    }

    @Test
    @WithMockUser(username=ADMIN,roles="ADMIN")
    void staleQuotaRevisionRollsBackTheRepositoryAccountAndAuditTogether(){
        var key="it-quota-"+UUID.randomUUID();
        var admin=new Access.User(ADMIN,"admin","","",new Rights("admin",List.of()),UUID.randomUUID(),null);
        new TransactionTemplate(transactions).executeWithoutResult(status->{
            // The authority alone is insufficient. The service also locks a live account revision.
            identities.createAccount(ADMIN,"admin",admin.revision(),"disabled-fixture");
            repositories.lockCatalog();
            repositories.create(new Catalog.Repo(key,"local","release","",List.of(),
                    false,0,0,true,0,RepoOptions.DEFAULT,"",null));
            var before=catalog.get(key);
            var revision=catalog.quotaRevision(key).toString();
            management.quota(admin,key,8192,revision);
            assertNotEquals(revision,catalog.quotaRevision(key).toString());
            assertEquals(before,catalog.get(key),"Quota changes must not advance the configuration revision");
            assertFalse(catalog.exceedsQuota(key,"new.jar",8192));
            assertTrue(catalog.exceedsQuota(key,"new.jar",8193));
            var time=db.queryForObject("select current_timestamp",Timestamp.class).toInstant();
            assertEquals(List.of(new AuditHistory.Recent(time,ADMIN,"QUOTA",key,"8192 Bytes")),
                    audit.recent(admin).stream().filter(event->event.repo().equals(key)).toList());
            assertFalse(status.isRollbackOnly());
            var stale=assertThrows(ResponseStatusException.class,()->management.quota(admin,key,16384,revision));
            assertEquals(409,stale.getStatusCode().value());
            assertTrue(status.isRollbackOnly(),"The transactional service must mark the shared transaction for rollback");
            status.setRollbackOnly(); // Acknowledge the expected rollback in the outer template.
        });
        assertEquals(0,db.queryForObject("select count(*) from repos where key=?",Integer.class,key));
        assertEquals(0,db.queryForObject("select count(*) from accounts where revision=?",Integer.class,admin.revision()));
        assertEquals(0,db.queryForObject("select count(*) from events where repo=?",Integer.class,key));
    }
}
