package dev.depot;

import java.io.IOException;
import java.net.*;
import java.nio.file.*;
import java.nio.file.attribute.FileTime;
import java.sql.DriverManager;
import java.time.*;
import java.util.*;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.springframework.jdbc.datasource.init.ScriptUtils;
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
    private final Storage storage;
    private final Cleanup cleanup;
    private final Access.User actor=new Access.User("tester","admin","","",new Rights("admin",List.of()),UUID.randomUUID(),null);
    private final Path marker;
    private int checks;

    private OrphanRetention(Path data,SingleConnectionDataSource source) throws Exception {
        db=new JdbcTemplate(source);
        tx=new TransactionTemplate(new DataSourceTransactionManager(source));
        catalog=new Catalog(db,List.of(),List.of("com.firma"),null);
        storage=new Storage(catalog,data);
        marker=storage.root().resolve(".depot-store");
        cleanup=new Cleanup(catalog,gate,new ObjectFiles(storage),tx);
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
        var hash=HexFormat.of().formatHex(Storage.hash("sha256").digest(bytes));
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
        var result=manual(TRASH,p);
        check(result.count()==1&&result.objects()==0&&result.freeBytes()==0&&result.heldCount()==1,"Trash purge result");
        check(db.queryForObject("select count(*) from trash_batches where id=?",Integer.class,stored)==0,"Trash remains");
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
        var integrity=new IntegrityPlan(catalog,new com.fasterxml.jackson.databind.ObjectMapper(),tx);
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
        var broken=new Cleanup(catalog,gate,new ObjectFiles(storage){
            @Override void remove(String hash,long size) throws IOException {
                if(!hash.equals(b.hash))throw new AssertionError("Unexpected removal");
                throw new IOException("Deliberate QA unlink failure");
            }
        },tx);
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

    private void test() throws Exception {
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
        var data=Depot.createPrivate(tmp.resolve("depot-orphans-"+UUID.randomUUID()),true);
        var db=new LocalDatabase(data);
        try {
            String password=db.start(port,false);
            try(var con=DriverManager.getConnection("jdbc:postgresql://127.0.0.1:"+port+"/postgres","depot",password)){
                var source=new SingleConnectionDataSource(con,true);
                var jdbc=new JdbcTemplate(source);
                var directory=Path.of(jdbc.queryForObject("show data_directory",String.class)).toRealPath();
                if(!directory.equals(data.resolve("postgres").toRealPath())||!directory.getParent().equals(data))
                    throw new IllegalStateException("Wrong QA cluster");
                var sql=new ClassPathResource("schema.sql");
                ScriptUtils.executeSqlScript(con,sql);
                ScriptUtils.executeSqlScript(con,sql); // idempotent installation and trigger creation
                new OrphanRetention(data,source).test();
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
