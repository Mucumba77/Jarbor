package dev.jarbor.operations;

import dev.jarbor.artifactmodel.Checksums;
import dev.jarbor.artifacts.ObjectFiles;
import dev.jarbor.artifacts.Storage;
import dev.jarbor.audit.AuditJpa;
import dev.jarbor.artifacts.ArtifactRetention;
import dev.jarbor.artifacts.internal.persistence.ArtifactPersistence;
import dev.jarbor.configuration.InstanceFiles;
import dev.jarbor.configuration.LocalDatabase;
import dev.jarbor.identity.Access;
import dev.jarbor.identity.IdentityAccess;
import dev.jarbor.identity.Rights;
import dev.jarbor.repositories.Catalog;
import dev.jarbor.operations.internal.persistence.*;
import java.io.IOException;
import java.net.*;
import java.nio.file.*;
import java.nio.file.attribute.FileTime;
import java.sql.DriverManager;
import java.time.*;
import java.util.*;
import dev.jarbor.infrastructure.database.DatabaseMigrations;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.orm.jpa.JpaTransactionManager;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.util.FileSystemUtils;
import org.springframework.web.server.ResponseStatusException;

import static java.nio.charset.StandardCharsets.UTF_8;
import static java.nio.file.LinkOption.NOFOLLOW_LINKS;

/**
 * JDK 21, Depot classes + runtime dependencies. Set DEPOT_QA_FIXTURE=1 and DEPOT_PG_HOME.
 * Uses an entirely new cluster and object directory. Never reads DEPOT_DATA or DEPOT_JDBC.
 */
public final class OrphanRetention {
    private static final String REPO="libs-snapshot-local";
    private static final Cleanup.Selection ORPHANS=new Cleanup.Selection("orphans","",0);
    private static final Cleanup.Selection TRASH=new Cleanup.Selection("trash",REPO,0);
    private final JdbcTemplate db;
    private final TransactionTemplate tx;
    private final StorageGate gate=new StorageGate();
    private final Catalog catalog;
    private final IdentityAccess identities;
    private final Storage storage;
    private final ArtifactRetention retention;
    private final StoragePolicyStore policies;
    private final StorageInventory inventory;
    private final ObservationStore observations;
    private final MaintenanceStore maintenance;
    private final BackupJobStore backups;
    private final IntegrityPlan integrity;
    private final Cleanup cleanup;
    private final Access.User actor=new Access.User("tester","admin","","",new Rights("admin",List.of()),UUID.randomUUID(),null);
    private final Path marker;
    private int checks;

    private OrphanRetention(Path data,AnnotationConfigApplicationContext context) throws Exception {
        db=context.getBean(JdbcTemplate.class);
        tx=new TransactionTemplate(context.getBean(JpaTransactionManager.class));
        catalog=context.getBean(Catalog.class);
        identities=context.getBean(IdentityAccess.class);
        storage=new Storage(identities,context.getBean(ArtifactPersistence.class),catalog,data,event->{});
        marker=storage.root().resolve(".depot-store");
        retention=context.getBean(ArtifactRetention.class);
        policies=context.getBean(StoragePolicyStore.class);
        inventory=context.getBean(StorageInventory.class);
        observations=context.getBean(ObservationStore.class);
        maintenance=context.getBean(MaintenanceStore.class);
        backups=context.getBean(BackupJobStore.class);
        cleanup=new Cleanup(identities,policies,observations,maintenance,backups,catalog,gate,new ObjectFiles(storage),tx,retention);
        integrity=new IntegrityPlan(identities,context.getBean(IntegrityPlanStore.class),
                context.getBean(IntegrityHistoryStore.class),maintenance,catalog,new tools.jackson.databind.ObjectMapper(),tx);
        db.update("insert into accounts(username,role,password_hash,revision) values('tester','admin','unused',?)",actor.revision());
    }
    private void check(boolean value,String what){
        if(!value)throw new AssertionError(what);
        checks++;
    }
    private void conflict(Runnable action){
        try{action.run();throw new AssertionError("409 expected");}
        catch(ResponseStatusException e){check(e.getStatusCode().value()==409,"Wrong conflict response");}
    }
    private record Blob(String hash,Path file,long size){}
    private Blob blob(String text) throws IOException {
        var bytes=text.getBytes(UTF_8);
        var hash=HexFormat.of().formatHex(Checksums.digest("sha256").digest(bytes));
        var dir=Files.createDirectories(storage.root().resolve(hash.substring(0,2)));
        var file=Files.write(dir.resolve(hash),bytes,StandardOpenOption.CREATE_NEW);
        // Old filesystem dates do not authorize an immediate deletion, even at initial discovery.
        Files.setLastModifiedTime(file,FileTime.from(Instant.parse("2001-01-01T00:00:00Z")));
        return new Blob(hash,file,bytes.length);
    }
    private void publish(String path,Blob b){
        db.update("""
            insert into artifacts(repo,path,size,sha256,sha1,md5,sha512)
            values(?,?,?,?,'','','') on conflict(repo,path) do update
            set size=excluded.size,sha256=excluded.sha256
            """,REPO,path,b.size,b.hash);
    }
    private void remove(String path){
        check(db.update("delete from artifacts where repo=? and path=?",REPO,path)==1,"Missing test reference");
    }
    private UUID trash(String path,Blob b,int age){
        UUID id=UUID.randomUUID();
        db.update("""
            insert into trash_batches(id,repo,path,actor,deleted,action,whole,indexed)
            values(?,?,?,'tester',now()-? * interval '24 hours','delete',false,false)
            """,id,REPO,path,age);
        db.update("""
            insert into trash_files(batch,path,size,sha256,sha1,md5,sha512,created)
            values(?,?,?,?,'','','',now())
            """,id,path,b.size,b.hash);
        return id;
    }
    private Instant observed(Blob b){
        return db.query("select observed_at from orphan_observations where sha256=?",
                (r,i)->r.getTimestamp(1).toInstant(),b.hash).stream().findFirst().orElse(null);
    }
    private void age(Blob b,long hours){
        check(db.update("update orphan_observations set observed_at=now()-? * interval '1 hour' where sha256=?",
                hours,b.hash)==1,"Missing observation");
    }
    private Cleanup.Preview plan(Cleanup.Selection selection){
        try{return cleanup.plan(selection,actor.receiptOwner()).preview();}
        catch(IOException e){throw new AssertionError(e);}
    }
    private Cleanup.Result manual(Cleanup.Selection selection,Cleanup.Preview p){
        return cleanup.apply(actor,selection,p.revision());
    }
    private void deleteDue(Blob b){
        var p=plan(ORPHANS);
        check(p.objects()==1 && p.freeBytes()==b.size,"Due object missing from preview");
        var result=manual(ORPHANS,p);
        check(result.objects()==1 && result.freeBytes()==b.size && result.failed()==0,"Wrong physical deletion totals");
        check(Files.notExists(b.file)&&observed(b)==null,"Deletion or observation cleanup failed");
    }

    private void persistence(){
        var original=policies.current();
        check(policies.boundStoreId().isEmpty(),"Premature storage binding");
        tx.executeWithoutResult(status->{
            status.setRollbackOnly();
            check(policies.lock().equals(original.revision()),"Storage policy lock");
            var peer=new TransactionTemplate(tx.getTransactionManager());
            peer.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
            peer.executeWithoutResult(other->check(
                    db.queryForList("select revision from storage_policy for share skip locked",UUID.class).isEmpty(),
                    "Storage policy lock must exclude concurrent edits"));
            check(policies.bind(original.storeId())==1 && policies.boundStoreId().orElseThrow().equals(original.storeId()),
                    "Bound store ID");
            var revision=UUID.randomUUID();
            var now=policies.current().now();
            policies.edit(10,9,"weekly","01:30",4,now,revision);
            var due=policies.due(now).orElseThrow();
            check(due.revision().equals(revision) && due.nextRun().equals(now) && due.orphanDays()==9 &&
                    due.days()==10 && due.frequency().equals("weekly") && due.weekday()==4 && due.clock().equals("01:30"),
                    "Policy update and inclusive due boundary");
            var next=now.plusSeconds(60);
            check(policies.advance(original.revision(),now,next)==0 && policies.advance(revision,now,next)==1 &&
                    policies.advance(revision,now,next)==0 && policies.due(now).isEmpty(),"Exactly one claim per slot and revision");
            policies.reschedule(now);
            policies.recordRun("qa-error",true);
            check(policies.cleanupFailed() && policies.current().lastRun().equals(now),"Failure flag and transaction clock");
            var plans=maintenance.plans();
            check(plans.stream().map(MaintenanceStore.Plan::task).toList().equals(List.of("backup","integrity","cleanup"))
                    && plans.getLast().nextRun().equals(now) && plans.getLast().revision().equals(revision),
                    "All planner projections");
            var id=UUID.randomUUID();
            maintenance.beginCleanup(id,"auto",true,"running");
            var run=maintenance.runs().stream().filter(r->r.getId().equals(id)).findFirst().orElseThrow();
            check(run.getStarted().equals(now) && run.getFinished()==null && run.getScheduled() &&
                    run.getStatus().equals("running"),"Running maintenance projection");
            db.update("""
                insert into maintenance_runs(task,action,scheduled,status,summary,started,finished)
                select 'cleanup','auto',true,'success','qa',now()-n*interval '1 minute',now()
                from generate_series(1,101) n
                """);
            maintenance.trim();
            check(maintenance.runs().size()==100 &&
                    db.queryForObject("select count(*) from maintenance_runs where finished is not null",Integer.class)==100 &&
                    maintenance.finish(id,"success","done")==1 && maintenance.finish(id,"failed","late")==0,
                    "Limit only finished rows and protect final status");
            var hashes=new ArrayList<String>();
            for(int i=1;i<=501;i++)hashes.add("%064x".formatted(i));
            observations.observe(hashes);
            var before=observations.observations();
            check(before.size()==501,"Observation batch boundary");
            observations.observe(hashes);
            check(observations.observations().equals(before),"Duplicate scan must preserve age");
            observations.forget(before.keySet());
            check(observations.observations().isEmpty(),"Batched observation removal");
            db.update("""
                insert into artifacts(repo,path,size,sha256,sha1,md5,sha512)
                values(?,'qa.jar',7,?,'','',''),(?,'qb.jar',11,?,'','','')
                """,REPO,hashes.getFirst(),REPO,hashes.getLast());
            var batch=trash("qa.zip",new Blob(hashes.get(1),null,13),1);
            db.update("""
                insert into trash_files(batch,path,size,sha256,sha1,md5,sha512,created)
                values(?,'qb.zip',17,?,'','','',now())
                """,batch,hashes.get(2));
            var usage=inventory.usage();
            var row=usage.stream().filter(r->r.key().equals(REPO)).findFirst().orElseThrow();
            check(row.activeBytes()==18 && row.trashBytes()==30 && row.trashCount()==1 &&
                    usage.stream().noneMatch(r->r.type().equals("virtual")),"Independent storage aggregates");
            db.update("update repos set quota_bytes=20 where key=?",REPO);
            var limited=inventory.repositories(false);
            var full=inventory.repositories(true);
            var sample=limited.stream().filter(r->r.key().equals(REPO)).findFirst().orElseThrow();
            check(sample.bytes()==18 && sample.files()==2 && sample.quota()==20 &&
                    sample.instance().equals(db.queryForObject("select instance_id from repos where key=?",UUID.class,REPO)),
                    "Monitoring charges only active files to the repository instance");
            check(full.size()==db.queryForObject("select count(*) from repos",Integer.class) &&
                    full.stream().filter(r->r.quota()>0).toList().equals(limited) &&
                    full.stream().anyMatch(r->r.files()==0 && r.bytes()==0),"Quota filtering and empty repository totals");
        });
        check(policies.current().revision().equals(original.revision()) && policies.boundStoreId().isEmpty() &&
                maintenance.runs().isEmpty() && observations.observations().isEmpty(),"Storage and maintenance rollback");
        System.out.println("Storage JPA: policy, slot claims, planner projections, history, 501 observations and aggregates OK");
    }

    private void initial() throws Exception {
        var active=blob("existing reference");
        publish("keep.jar",active);
        var old=blob("legacy orphan");
        cleanup.bind();
        check(Files.isRegularFile(marker)&&observed(old)!=null&&observed(active)==null,"First start scan");
        var p=plan(ORPHANS);
        check(p.orphanDays()==7&&p.heldCount()==1&&p.objects()==0&&p.untrackedCount()==0,"Upgrade safety");
        Instant first=observed(old);
        cleanup.bind();
        check(first.equals(observed(old)),"Rebinding restarted the clock");
        var unknown=blob("aborted upload");
        var previous=plan(ORPHANS);
        check(previous.heldCount()==2 && previous.untrackedCount()==1 && observed(unknown)==null,"Read-only preview");
        check(previous.nextEligibleAt().equals(first.plus(Duration.ofDays(7))),"Oldest scheduled object");
        cleanup.observe();
        check(observed(unknown)!=null&&Files.exists(unknown.file),"Observe must track without removing");
        conflict(()->manual(ORPHANS,previous));
        var protectedPlan=plan(ORPHANS);
        cleanup.observe();
        check(protectedPlan.equals(plan(ORPHANS)),"Repeated observation changed the plan");
        var result=manual(ORPHANS,protectedPlan);
        check(result.objects()==0&&result.heldCount()==2&&result.heldBytes()==old.size+unknown.size,"Early collection");
        check(Files.exists(old.file)&&Files.exists(unknown.file)&&Files.exists(active.file),"Protected objects lost");
        age(old,169);
        deleteDue(old);
        age(unknown,169);
        deleteDue(unknown);
        System.out.println("Upgrade, observation, manual hold and deletion totals OK");
    }
    private void boundaries() throws Exception {
        var b=blob("boundary");
        cleanup.observe();
        tx.executeWithoutResult(status->{
            // now() is fixed inside this transaction. No OS or server clock changes.
            db.update("""
                update orphan_observations
                set observed_at=now()-interval '168 hours'+interval '1 microsecond' where sha256=?
                """,b.hash);
            var held=plan(ORPHANS);
            check(held.heldCount()==1&&held.objects()==0&&held.freeBytes()==0,"One microsecond too early");
            age(b,168);
            var due=plan(ORPHANS);
            check(due.heldCount()==0&&due.objects()==1&&due.freeBytes()==b.size,"Exact deadline");
            check(!held.revision().equals(due.revision()),"Eligibility missing from revision");
        });
        var expired=plan(ORPHANS);
        db.update("update storage_policy set orphan_days=8,revision=gen_random_uuid()");
        conflict(()->manual(ORPHANS,expired));
        check(plan(ORPHANS).heldCount()==1,"Extended hold not applied");
        db.update("update storage_policy set orphan_days=7,revision=gen_random_uuid()");
        age(b,169);
        deleteDue(b);
        System.out.println("Deadline at 168 hours, one microsecond before it and policy conflicts OK");
    }
    private void references() throws Exception {
        var a=blob("old snapshot");
        var b=blob("new snapshot");
        String path="module/1-SNAPSHOT/module-1-SNAPSHOT.jar";
        publish(path,a);
        publish("shared.jar",a);
        publish(path,b);
        check(observed(a)==null,"Shared content became orphaned");
        remove("shared.jar");
        check(observed(a)!=null,"Final reference did not start a hold");
        age(a,169);
        var prior=plan(ORPHANS);
        var time=observed(a);
        tx.executeWithoutResult(status->{
            publish(path,a);
            check(observed(a)==null&&observed(b)!=null,"In-transaction reference transition");
            status.setRollbackOnly();
        });
        check(time.equals(observed(a))&&observed(b)==null,"Roll back observation with publication");
        publish(path,a);
        check(observed(a)==null,"Returning reference must cancel the clock");
        publish(path,b);
        check(observed(a).isAfter(time)&&observed(b)==null,"Reference cycle did not restart hold");
        conflict(()->manual(ORPHANS,prior));
        check(plan(ORPHANS).objects()==0,"Old age reused after reference cycle");
        age(a,169);
        var stored=trash("old.jar",a,30);
        check(observed(a)==null,"Trash reference not protected");
        check(plan(ORPHANS).objects()==0,"Trash reference eligible");
        var p=plan(TRASH);
        check(p.objects()==0&&p.freeBytes()==0&&p.heldCount()==1&&p.heldBytes()==a.size,"Deferred purge totals");
        String purges="select count(*) from events where action='PURGE' and repo=? and path='old.jar' and actor='tester'";
        String batches="select count(*) from trash_batches where id=?";
        // This plan has no physical deletions. Roll back the logical deletion and the audit record together.
        tx.executeWithoutResult(status->{
            manual(TRASH,p);
            check(db.queryForObject(batches,Integer.class,stored)==0 && db.queryForObject(purges,Integer.class,REPO)==1,
                    "Purge and event must be visible together");
            status.setRollbackOnly();
        });
        check(db.queryForObject(batches,Integer.class,stored)==1 && db.queryForObject(purges,Integer.class,REPO)==0,
                "Purge rollback must restore the batch without an audit entry");
        var result=manual(TRASH,p);
        check(result.count()==1&&result.objects()==0&&result.freeBytes()==0&&result.heldCount()==1,"Trash purge result");
        check(db.queryForObject(batches,Integer.class,stored)==0,"Trash remains");
        check(db.queryForObject(purges,Integer.class,REPO)==1,"Manual purge must log the removed batch once");
        check(observed(a)!=null&&plan(ORPHANS).objects()==0&&Files.exists(a.file),"Final purge must start a new hold");
        age(a,169);
        deleteDue(a);
        check(Files.exists(b.file)&&observed(b)==null,"Active snapshot collected");
        System.out.println("Deduplication, upsert, rollback, reference return, cascade and permanent logical purge OK");
    }
    private void automatic() throws Exception {
        var old=blob("automatic expired");
        var fresh=blob("automatic protected");
        cleanup.observe();
        age(old,169);
        var unknown=blob("unknown before scheduled scan");
        var trash=blob("automatically purge trash");
        trash("due.zip",trash,90);
        var shared=blob("multiple trash references");
        trash("first.zip",shared,90);
        trash("second.zip",shared,0);
        cleanup.run();
        check(Files.exists(old.file)&&observed(unknown)==null,"Disabled schedule has side effects");
        db.update("update storage_policy set days=30,revision=gen_random_uuid(),cleanup_next=now()-interval '2 hours'");
        db.update("insert into maintenance_runs(task,action,scheduled,status,summary) values('cleanup','auto',true,'running','')");
        cleanup.resume();
        check(db.queryForObject("select count(*) from maintenance_runs where scheduled and status='failed' and finished is not null",Integer.class)==1,
                "Interrupted cleanup not recovered");
        cleanup.run();
        check(db.queryForObject("select count(*) from maintenance_runs where scheduled and status='missed'",Integer.class)==1,
                "Expired slot not recorded");
        check(Files.exists(old.file)&&observed(unknown)==null,"Missed schedule collected data");
        db.update("update storage_policy set cleanup_next=now()-interval '30 seconds'");
        gate.reserveInspection();
        try{cleanup.run();}finally{gate.releaseInspection();}
        check(db.queryForObject("select cleanup_next<=now() from storage_policy",Boolean.class),"Busy gate consumed slot");
        check(Files.exists(old.file)&&observed(unknown)==null,"Busy gate collected data");
        cleanup.run();
        check(Files.notExists(old.file)&&observed(old)==null,"Expired object not collected");
        check(Files.exists(unknown.file)&&observed(unknown)!=null,"Automatic discovery failed");
        check(Files.exists(trash.file)&&observed(trash)!=null,"Automatic trash purge bypassed hold");
        check(Files.exists(shared.file)&&observed(shared)==null,"Retained trash reference removed");
        check(Files.exists(fresh.file)&&observed(fresh)!=null,"Early automatic removal");
        check(db.queryForObject("select last_run is not null and not last_failed from storage_policy",Boolean.class),"Schedule failed");
        check(db.queryForObject("select count(*) from trash_batches",Integer.class)==1,"Age filter mismatch");
        check(db.queryForList("select path from events where action='PURGE' and repo=? and actor='Jarbor (Automatik)' order by path",
                String.class,REPO).equals(List.of("due.zip","first.zip")),"Scheduled purge must log only expired batches");
        check(plan(ORPHANS).heldCount()==3,"Automatic hold total");
        for(var b:List.of(unknown,fresh,trash))age(b,169);
        cleanup.run();
        check(Files.exists(unknown.file)&&observed(unknown)!=null,"Same slot executed twice");
        db.update("update storage_policy set cleanup_next=now()-interval '30 seconds'");
        cleanup.run();
        check(plan(ORPHANS).heldCount()==0&&plan(ORPHANS).objects()==0,"Second sweep incomplete");
        for(var b:List.of(unknown,fresh,trash))check(Files.notExists(b.file)&&observed(b)==null,"Automatic unlink");
        check(Files.exists(shared.file),"Shared bytes removed on second sweep");
        db.update("update storage_policy set days=0,cleanup_next=null,revision=gen_random_uuid()");
        System.out.println("Disabled schedule, scheduled discovery, expired holds and shared trash OK");
    }
    private void missedIntegrity(){
        // The shared history must keep the missed cleanup when another planner restarts.
        db.update("update integrity_plan set next_run=now()-interval '70 minutes'");
        integrity.resume();
        integrity.resume();
        check(db.queryForObject("select count(*) from maintenance_runs where task='integrity' and status='missed' and scheduled and finished is not null",Integer.class)==1,
                "Missed integrity slot not recorded exactly once");
        check(db.queryForObject("select count(*) from maintenance_runs where task='cleanup' and status='missed'",Integer.class)==1,
                "Missed cleanup lost on integrity restart");
        check(db.queryForObject("select next_run>now() from integrity_plan",Boolean.class),"Integrity schedule not advanced");
    }
    private void safeguards() throws Exception {
        var b=blob("marker and lock");
        cleanup.observe();
        age(b,169);
        var plan=plan(ORPHANS);
        gate.beginSnapshot();
        try {
            conflict(cleanup::observe);
            conflict(()->manual(ORPHANS,plan));
        } finally {gate.endSnapshot();}
        String id=Files.readString(marker);
        Files.delete(marker);
        conflict(cleanup::observe);
        conflict(()->manual(ORPHANS,plan));
        Files.writeString(marker,UUID.randomUUID().toString(),StandardOpenOption.CREATE_NEW);
        conflict(cleanup::observe);
        conflict(()->manual(ORPHANS,plan));
        Files.writeString(marker,id);
        check(Files.exists(b.file)&&plan.equals(plan(ORPHANS)),"Marker or lock rejection changed state");
        var broken=new Cleanup(identities,policies,observations,maintenance,backups,catalog,gate,new ObjectFiles(storage){
            @Override public void remove(String hash,long size) throws IOException {
                if(!hash.equals(b.hash))throw new AssertionError("Unexpected removal");
                throw new IOException("Deliberate QA unlink failure");
            }
        },tx,retention);
        var failure=broken.apply(actor,ORPHANS,plan.revision());
        check(failure.failed()==1&&failure.objects()==0&&failure.freeBytes()==0,"Failure counted as success");
        check(db.queryForObject("select count(*) from maintenance_runs where not scheduled and action='orphans' and status='failed' and finished is not null",Integer.class)==1,
                "Manual unlink failure missing in history");
        check(Files.exists(b.file)&&observed(b)==null,"Expired observation reused on failed removal");
        check(plan(ORPHANS).untrackedCount()==1,"Untracked file missing");
        conflict(()->manual(ORPHANS,plan));
        cleanup.observe();
        check(plan(ORPHANS).heldCount()==1&&plan(ORPHANS).objects()==0,"Retry without renewed hold");
        age(b,169);
        deleteDue(b);
        System.out.println("Exclusive gate, missing and wrong marker, one intentional unlink failure and safe retry OK");
    }

    private void purgeReceipts(){
        tx.executeWithoutResult(status->{
            status.setRollbackOnly();
            var first=new Blob("a".repeat(64),null,1);
            var second=new Blob("b".repeat(64),null,1);
            String release="org/qa/1/qa-1.jar";
            String snapshot="org/qa/1-SNAPSHOT/qa-1.jar";
            String metadata="org/qa/maven-metadata.xml";
            String nested="org/qa/1-SNAPSHOT/sub/qa-1.jar";
            for(String path:List.of(release,snapshot,metadata,nested))trash(path,first,30);
            trash(release,first,30);
            trash("future.jar",first,1);
            retention.purge("tester",REPO,30);
            String sql="select release_hash from purged_paths where repo=? and path=?";
            for(String path:List.of(release,nested))
                check(first.hash.equals(db.queryForObject(sql,String.class,REPO,path)),"Protected release "+path);
            for(String path:List.of(snapshot,metadata))
                check(db.queryForObject(sql,String.class,REPO,path)==null,"Mutable path "+path);
            check(db.queryForList(sql,REPO,"future.jar").isEmpty(),"Premature release receipt");
            trash(release,second,30);
            retention.purge("tester",REPO,30);
            check(first.hash.equals(db.queryForObject(sql,String.class,REPO,release)),"First release hash must survive");
        });
    }

    private void test() throws Exception {
        purgeReceipts();
        persistence();
        initial();
        boundaries();
        references();
        automatic();
        missedIntegrity();
        safeguards();
        System.out.println("Orphan retention: "+checks+" checks passed");
    }

    public static void main(String[] args) throws Exception {
        if(!"1".equals(System.getenv("DEPOT_QA_FIXTURE"))||args.length!=0)
            throw new IllegalStateException("DEPOT_QA_FIXTURE=1 required, no database arguments accepted");
        var home=System.getenv("DEPOT_PG_HOME");
        if(home==null||!Path.of(home).isAbsolute()||!Files.isDirectory(Path.of(home,"bin")))
            throw new IllegalStateException("Absolute DEPOT_PG_HOME required");
        int port;
        try(var socket=new ServerSocket(0,1,InetAddress.getByName("127.0.0.1"))){port=socket.getLocalPort();}
        var tmp=Path.of(System.getProperty("java.io.tmpdir")).toRealPath();
        var data=InstanceFiles.createPrivate(tmp.resolve("depot-orphans-"+UUID.randomUUID()),true);
        var db=new LocalDatabase(data);
        try {
            String password=db.start(port,false);
            try(var con=DriverManager.getConnection("jdbc:postgresql://127.0.0.1:"+port+"/postgres","depot",password)){
                var source=new SingleConnectionDataSource(con,true);
                var jdbc=new JdbcTemplate(source);
                var directory=Path.of(jdbc.queryForObject("show data_directory",String.class)).toRealPath();
                if(!directory.equals(data.resolve("postgres").toRealPath())||!directory.getParent().equals(data))
                    throw new IllegalStateException("Wrong QA cluster");
                var migrationSource=new DriverManagerDataSource(con.getMetaData().getURL(),"depot",password);
                DatabaseMigrations.migrate(migrationSource,data);
                DatabaseMigrations.migrate(migrationSource,data); // restart, no duplicate triggers or seed data
                try(var context=new AnnotationConfigApplicationContext()){
                    context.registerBean(javax.sql.DataSource.class,()->migrationSource);
                    context.register(RepositoryJpa.class);
                    dev.jarbor.webhooks.WebhookJpa.registerListener(context);
                    context.refresh();
                    RepositoryJpa.verify(context);
                    IdentityJpa.verify(context);
                    AuditJpa.verify(context);
                    ArtifactJpa.verify(context);
                    dev.jarbor.maven.RetrievalRetention.verify(context);
                    dev.jarbor.builds.BuildJpa.verify(context);
                    dev.jarbor.analysis.AnalysisJpa.verify(context);
                    dev.jarbor.webhooks.WebhookJpa.verify(context);
                    dev.jarbor.configuration.ConfigurationJpa.verify(context);
                    BackupJpa.verify(context);
                    MonitoringJpa.verify(context);
                    IntegrityJpa.verify(context);
                    new OrphanRetention(data,context).test();
                }
            }
        }finally{
            db.close();
            if(!Files.notExists(data.resolve("postgres/postmaster.pid"),NOFOLLOW_LINKS)
                    ||!data.getParent().equals(tmp)||!data.toRealPath().equals(data))
                throw new IllegalStateException("Review private QA cluster before removal: "+data);
            FileSystemUtils.deleteRecursively(data);
        }
    }
}
