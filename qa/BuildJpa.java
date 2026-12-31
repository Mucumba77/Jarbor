package dev.jarbor.builds;

import dev.jarbor.builds.internal.persistence.BuildStore;
import dev.jarbor.builds.internal.persistence.ReleaseStore;
import dev.jarbor.repositories.Catalog;
import dev.jarbor.artifacts.ArtifactInventory;
import dev.jarbor.artifacts.internal.persistence.ArtifactPersistence;
import dev.jarbor.artifacts.ArtifactLookup.Location;
import dev.jarbor.repositories.PathVisibility;
import jakarta.persistence.EntityManagerFactory;
import java.sql.Timestamp;
import java.util.*;
import org.hibernate.Session;
import org.hibernate.SessionEventListener;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.orm.jpa.EntityManagerFactoryUtils;
import org.springframework.orm.jpa.JpaTransactionManager;
import org.springframework.transaction.IllegalTransactionStateException;
import org.springframework.transaction.support.TransactionTemplate;

/** PostgreSQL contract of the build stores in OrphanRetention's disposable Flyway cluster. */
public final class BuildJpa {
    private static final String ACTOR="qa-build-user",NAME="qa-build",NUMBER="001";
    private static final String SOURCE="libs-release-local",TARGET="qa-release",REMOTE="central-proxy";
    private static final String JAR="org/qa/demo/1/demo-1.jar",INPUT="org/qa/input/1/input-1.jar";
    private static final String HASH="a".repeat(64),OTHER="b".repeat(64),DEPENDENCY="c".repeat(64);
    private static final long SIZE=900_000_000L;

    private static void check(boolean ok,String message){
        if(!ok)throw new AssertionError(message);
    }

    private static boolean holds(JdbcTemplate db,String mode){
        return db.queryForObject("""
                select exists(select 1 from pg_locks where pid=pg_backend_pid() and granted
                    and relation='release_checks'::regclass and mode=?)
                """,Boolean.class,mode);
    }

    private static void publish(JdbcTemplate db,BuildStore store,Statistics stats,Catalog catalog,
                                ArtifactInventory inventory,UUID id,UUID second){
        check(store.create(id,NAME,NUMBER,ACTOR)==1,"Build insert");
        check(store.create(UUID.randomUUID(),NAME,NUMBER,ACTOR)==0,"Duplicate run must not abort the transaction");
        check(store.findId(NAME,NUMBER).orElseThrow().equals(id) && store.findId(NAME,"1").isEmpty(),
                "Immutable run key and exact number");
        UUID source=catalog.get(SOURCE).instanceId(),remote=catalog.get(REMOTE).instanceId();
        var files=List.of(
                new BuildStore.File(false,"core",SOURCE,source,JAR,HASH,SIZE),
                new BuildStore.File(false,"core",SOURCE,source,JAR+".copy",HASH,SIZE),
                new BuildStore.File(false,"api",SOURCE,source,JAR+".api",OTHER,SIZE),
                new BuildStore.File(true,"core",REMOTE,remote,INPUT,DEPENDENCY,5),
                new BuildStore.File(true,"api",REMOTE,remote,INPUT,DEPENDENCY,5));
        store.addFiles(id,files);
        check(store.create(second,NAME,"002",ACTOR)==1,"Second build");
        store.addFiles(second,List.of(files.getFirst()));
        check(db.queryForList("select position from build_files where build_id=? order by position",Integer.class,id)
                .equals(List.of(0,1,2,3,4)),"File positions and immediate JDBC visibility");
        catalog.log(ACTOR,"PUBLISH_BUILD","",NAME+"/"+NUMBER);
        // A live artifact may change or disappear. The historical hash and size must remain intact.
        db.update("""
                insert into artifacts(repo,path,size,sha256,sha1,md5,sha512)
                values(?,?,?,?,'','','')
                """,SOURCE,JAR,SIZE+1,OTHER);
        stats.clear();
        var rows=store.files(id);
        check(stats.getPrepareStatementCount()==1 && rows.size()==files.size(),"Single build file lookup");
        var routes=catalog.routes().stream().filter(Catalog.Repo::enabled).collect(
                java.util.stream.Collectors.toMap(Catalog.Repo::key,Catalog.Repo::instanceId));
        var live=inventory.fingerprints(rows.stream().map(f->new Location(f.repo(),f.path())).toList());
        check(stats.getPrepareStatementCount()==3,"One historical query, one catalog snapshot and one bulk lookup");
        for(int i=0;i<files.size();i++){
            var file=files.get(i);
            var row=rows.get(i);
            check(file.module().equals(row.module()) && file.repo().equals(row.repo()) && file.path().equals(row.path())
                    && file.dependency()==row.dependency() && file.instance().equals(routes.get(row.repo()))
                    && file.instance().equals(row.instance()) && file.sha256().equals(row.sha256()) && file.size()==row.size(),
                    "Historical reference or order at position "+i);
        }
        var first=live.get(new Location(rows.getFirst().repo(),rows.getFirst().path()));
        check(OTHER.equals(first.sha256()) && first.size()==SIZE+1
                && !live.containsKey(new Location(rows.getLast().repo(),rows.getLast().path())),"Changed and missing projections");
        var route=new PathVisibility(SOURCE,List.of(""),List.of(),List.of());
        var access=new BuildStore.Scope(false,List.of(route),Map.of(SOURCE,source));
        var page=store.list(access,"",NAME,0,1);
        check(page.total()==1 && page.items().size()==1 && page.items().getFirst().id().equals(second),
                "Unreadable dependency must hide the entire build before counting and paging");
        var replaced=new BuildStore.Scope(false,List.of(route),Map.of(SOURCE,UUID.randomUUID()));
        check(store.list(replaced,"",NAME,0,1).total()==0,"Reused repository key must not restore historical access");
        var unknown=new BuildStore.Scope(false,List.of(route),Map.of());
        check(store.list(unknown,"",NAME,0,1).total()==0,"Missing repository instance must fail closed");
        var admin=new BuildStore.Scope(true,List.of(),Map.of());
        var input=new BuildStore.Reference(REMOTE,remote,INPUT,DEPENDENCY,5);
        check(store.links(admin,input).equals(List.of(new Builds.Link(id,NAME,NUMBER,"dependency"))),
                "Two modules must yield one dependency link");
    }

    private static void evidence(JdbcTemplate db,ReleaseStore checks,Statistics stats,UUID id,UUID second,UUID target){
        checks.lockForUpdate();
        check(holds(db,"ShareRowExclusiveLock"),"Concurrent writers must serialize even before the first check");
        var revision=UUID.randomUUID();
        var blocked=UUID.randomUUID();
        String report="""
                {"scanner":"qa","scannedAt":"2026-01-01T00:00:00Z","licenses":["MIT"],"vulnerabilities":[]}
                """.strip();
        checks.append(HASH,1,UUID.randomUUID(),null,"review",ACTOR);
        checks.append(HASH,2,revision,report,"",ACTOR);
        checks.append(OTHER,1,blocked,null,"review",ACTOR);
        checks.append(DEPENDENCY,1,UUID.randomUUID(),report,"",ACTOR);
        check(db.queryForObject("select count(*) from release_checks where actor=?",Long.class,ACTOR)==4,
                "Check revisions visible before commit");
        stats.clear();
        var latest=checks.latest(id);
        check(stats.getPrepareStatementCount()==1 && latest.size()==2 && Set.copyOf(latest).equals(Set.of(
                new ReleaseStore.Latest(HASH,2,revision,report,""),new ReleaseStore.Latest(OTHER,1,blocked,null,"review"))),
                "Latest generation per distinct output hash only");
        check(checks.latest(second).equals(List.of(new ReleaseStore.Latest(HASH,2,revision,report,""))),
                "Identical output bytes share check revisions across builds");
        String policy="1|30|GPL-3.0";
        checks.proof(id,target,HASH,revision,ACTOR,policy);
        checks.append(HASH,3,UUID.randomUUID(),report,"blocked later",ACTOR);
        check(db.queryForObject("""
                select count(*) from release_proofs p join release_checks c on c.revision=p.revision
                where p.build_id=? and p.target_instance=? and p.sha256=? and p.revision=?
                  and p.actor=? and p.policy=? and c.generation=2
                """,Long.class,id,target,HASH,revision,ACTOR,policy)==1,"Proof must keep the approved revision");
    }

    private static void largeReport(Session session,JdbcTemplate db,BuildStore builds,ArtifactPersistence files,Statistics stats,UUID id){
        var source=UUID.randomUUID();
        var rows=new ArrayList<BuildStore.File>();
        var paths=new ArrayList<Location>();
        for(int n=0;n<1000;n++){
            String path="org/qa/large/1/large-1-"+n+".jar";
            rows.add(new BuildStore.File(false,"module",SOURCE,source,path,HASH,SIZE));
            paths.add(new Location(SOURCE,path));
        }
        check(builds.create(id,NAME,"1000",ACTOR)==1,"Large build");
        db.update("""
                insert into artifacts(repo,path,size,sha256,sha1,md5,sha512)
                select ?,'org/qa/large/1/large-1-'||n||'.jar',?,?,'','','' from generate_series(0,999) n
                """,SOURCE,SIZE,HASH);
        stats.clear();
        var found=files.fingerprints(paths);
        check(found.size()==1000 && found.keySet().containsAll(paths) && stats.getPrepareStatementCount()==1,
                "1,000 composite keys in one lookup");
        class Batches implements SessionEventListener {
            int count;
            @Override public void jdbcExecuteBatchEnd(){count++;}
        }
        var batches=new Batches();
        session.addEventListeners(batches);
        var previous=session.getJdbcBatchSize();
        stats.clear();
        builds.addFiles(id,rows);
        check(batches.count==20 && Objects.equals(previous,session.getJdbcBatchSize()),
                "20 batches of 50 files and restoration of session batch size, got "+batches.count);
        check(stats.getEntityInsertCount()==1000 && stats.getPrepareStatementCount()==1,"Batch insert of 1,000 files");
        var admin=new BuildStore.Scope(true,List.of(),Map.of());
        stats.clear();
        var page=builds.list(admin,"large-1-999",NAME,0,10);
        check(page.total()==1 && page.items().size()==1 && page.items().getFirst().bytes()==1000*SIZE
                && page.items().getFirst().artifacts()==1000 && stats.getPrepareStatementCount()==2,
                "Bounded count and page queries for a large build");
    }

    public static void verify(AnnotationConfigApplicationContext context){
        if(!"1".equals(System.getenv("DEPOT_QA_FIXTURE")))throw new IllegalStateException("QA fixture required");
        var db=context.getBean(JdbcTemplate.class);
        var builds=context.getBean(BuildStore.class);
        var checks=context.getBean(ReleaseStore.class);
        var catalog=context.getBean(Catalog.class);
        var stats=context.getBean(EntityManagerFactory.class).unwrap(SessionFactory.class).getStatistics();
        var tx=new TransactionTemplate(context.getBean(JpaTransactionManager.class));
        // Same transaction timestamp, so the build with the unreadable dependency sorts first by id.
        var id=new UUID(0,1);
        var second=new UUID(0,2);
        var target=UUID.randomUUID();
        try{
            checks.lockForUpdate();
            throw new AssertionError("Release check lock outside transaction");
        }catch(IllegalTransactionStateException expected){ /* requires the enclosing decision transaction */ }
        tx.executeWithoutResult(status->{
            status.setRollbackOnly();
            checks.lockForApproval();
            check(holds(db,"ShareLock") && !holds(db,"ShareRowExclusiveLock"),"Approvals must share a read barrier");
        });
        tx.executeWithoutResult(status->{
            status.setRollbackOnly();
            publish(db,builds,stats,catalog,context.getBean(ArtifactInventory.class),id,second);
            var file=new Location(SOURCE,JAR);
            stats.clear();
            var current=context.getBean(ArtifactPersistence.class).fingerprints(
                    List.of(file,new Location(REMOTE,JAR),file,new Location(SOURCE,JAR+".api")));
            check(current.size()==1 && OTHER.equals(current.get(file).sha256()) && current.get(file).size()==SIZE+1
                    && stats.getPrepareStatementCount()==1,"Single bulk lookup, including duplicate and missing paths");
            evidence(db,checks,stats,id,second,target);
            var result=builds.promote(id,TARGET,target,ACTOR,3,3*SIZE);
            var now=db.queryForObject("select current_timestamp",Timestamp.class).toInstant();
            check(result.targetRepo().equals(TARGET) && result.actor().equals(ACTOR) && result.created().equals(now)
                    && result.count()==3 && result.bytes()==3*SIZE,"Promotion timestamp and 64-bit total");
            check(db.queryForObject("""
                    select count(*) from build_promotions where build_id=? and target=? and instance_id=?
                        and actor=? and files=3 and bytes=? and created=current_timestamp
                    """,Long.class,id,TARGET,target,ACTOR,3*SIZE)==1,"Promotion visible before commit");
        });
        check(db.queryForObject("""
                select (select count(*) from builds where id in (?,?))
                     + (select count(*) from build_files where build_id in (?,?))
                     + (select count(*) from build_promotions where build_id=?)
                     + (select count(*) from release_proofs where build_id=?)
                     + (select count(*) from release_checks where actor=?)
                     + (select count(*) from events where actor=?)
                     + (select count(*) from artifacts where repo=? and path=?)
                """,Long.class,id,second,id,second,id,id,ACTOR,ACTOR,SOURCE,JAR)==0,"Build, files, release evidence and audit rollback");
        tx.executeWithoutResult(status->{
            status.setRollbackOnly();
            var em=EntityManagerFactoryUtils.getTransactionalEntityManager(context.getBean(EntityManagerFactory.class));
            largeReport(Objects.requireNonNull(em).unwrap(Session.class),db,builds,
                    context.getBean(ArtifactPersistence.class),stats,id);
        });
        System.out.println("Build JPA: 1,000 files, unique runs, file order, current state, lock modes, latest evidence, proof, promotion and rollback passed");
    }
}
