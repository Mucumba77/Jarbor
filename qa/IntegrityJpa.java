package dev.jarbor.operations;

import dev.jarbor.artifacts.ArtifactInspection;
import dev.jarbor.artifacts.ArtifactInspection.ObjectRow;
import jakarta.persistence.EntityManagerFactory;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Consumer;
import org.hibernate.SessionFactory;
import org.hibernate.resource.jdbc.spi.StatementInspector;
import org.hibernate.stat.Statistics;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.orm.jpa.JpaTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** Exercise PostgreSQL's holdable cursor on OrphanRetention's isolated Flyway cluster. */
public final class IntegrityJpa {
    private static final String REPO="libs-release-local";
    private static final ThreadLocal<List<String>> CURSOR=new ThreadLocal<>();
    static final StatementInspector INSPECTOR=sql->{
        var commands=CURSOR.get();
        if(commands!=null && sql.contains("depot_integrity"))
            commands.add(sql.stripLeading().split(" ",2)[0].toLowerCase(Locale.ROOT));
        return sql;
    };

    private final String prefix=UUID.randomUUID().toString().replace("-","");
    private final UUID batch=UUID.randomUUID();
    private final JdbcTemplate db;
    private final ArtifactInspection inventory;
    private final StorageInventory storage;
    private final TransactionTemplate tx;
    private final Statistics stats;

    private IntegrityJpa(AnnotationConfigApplicationContext context){
        db=context.getBean(JdbcTemplate.class);
        inventory=context.getBean(ArtifactInspection.class);
        storage=context.getBean(StorageInventory.class);
        tx=new TransactionTemplate(context.getBean(JpaTransactionManager.class));
        stats=context.getBean(EntityManagerFactory.class).unwrap(SessionFactory.class).getStatistics();
    }

    private static void check(boolean ok,String message){
        if(!ok)throw new AssertionError(message);
    }

    private String hash(int n){return prefix+"%032x".formatted(n);}

    private void cancelBeforeCommit(List<String> expected){
        var commands=new ArrayList<String>();
        var cancel=new AtomicReference<Runnable>();
        stats.clear();
        CURSOR.set(commands);
        try{
            inventory.inspect(()->commands.size()>=expected.size(),cancel::set,row->{
                throw new AssertionError("Cancelled inventory reached the filesystem");
            });
        }finally{CURSOR.remove();}
        check(commands.equals(expected),"Unexpected cursor command before rollback: "+commands);
        check(stats.getTransactionCount()==1 && stats.getSuccessfulTransactionCount()==0,
                "A cancelled cursor must roll back before materialization");
        check(cancel.get()==null && stats.getSessionOpenCount()>0 &&
                stats.getSessionOpenCount()==stats.getSessionCloseCount(),"Cancellation leaked a session or callback");
    }

    private void scan(int fetches,int stopAt,Consumer<ObjectRow> inspect){
        var commands=new ArrayList<String>();
        var cancel=new AtomicReference<Runnable>();
        int[] seen={0};
        stats.clear();
        CURSOR.set(commands);
        try{
            inventory.inspect(()->seen[0]==stopAt,cancel::set,row->{
                check(cancel.get()==null,"Cancellation must be detached before filesystem reads");
                seen[0]++;
                inspect.accept(row);
            });
        }finally{
            CURSOR.remove();
            check(cancel.get()==null,"No cancellation callback after returning a session");
            check(stats.getSessionOpenCount()>0 && stats.getSessionOpenCount()==stats.getSessionCloseCount(),
                    "Unreleased Hibernate session");
            var expected=new ArrayList<>(List.of("declare"));
            expected.addAll(Collections.nCopies(fetches,"fetch"));
            expected.add("close");
            check(commands.equals(expected),"Cursor commands: "+commands);
        }
        if(stopAt>0)check(seen[0]==stopAt,"Cancellation took effect too late");
    }

    private void seed(){
        db.update("""
                insert into artifacts(repo,path,size,sha256,sha1,md5,sha512)
                select ?,?||n,n,?||lpad(to_hex(n),32,'0'),'','','' from generate_series(1,257) n
                """,REPO,prefix,prefix);
        db.update("""
                insert into trash_batches(id,repo,path,actor,action,whole,indexed)
                values(?,?,?,'tester','delete',false,false)
                """,batch,REPO,prefix);
        db.update("""
                insert into trash_files(batch,path,size,sha256,sha1,md5,sha512,created)
                values(?,?,2,?,'','','',now()),(?,?,258,?,'','','',now())
                """,batch,prefix+"copy",hash(1),batch,prefix+"trash",hash(258));
    }

    private void quotaBoundary(){
        var keys=new ArrayList<String>();
        for(int i=0;i<1000;i++)keys.add("unused-"+prefix+i);
        keys.add(REPO);
        tx.executeWithoutResult(status->{
            stats.clear();
            var totals=inventory.active(keys);
            check(stats.getPrepareStatementCount()==2 && totals.size()==1 &&
                    totals.get(REPO).count()==257 && totals.get(REPO).bytes()==257L*258/2,
                    "Bounded quota queries must include the final partial page and ignore trash");
        });
    }

    private void snapshot(){
        var rows=new ArrayList<ObjectRow>();
        scan(4,-1,row->{
            rows.add(row);
            if(rows.size()==1)
                check(db.update("update artifacts set size=999 where repo=? and path=?",REPO,prefix+"257")==1,
                        "Independent write during inspection");
            if(rows.size()==129)
                check(db.queryForObject("""
                        select exists(select 1 from pg_stat_activity where pid<>pg_backend_pid()
                        and datname=current_database() and state='idle' and xact_start is null
                        and query like '%fetch forward 128 from depot_integrity%')
                        """,Boolean.class),"Filesystem reads must not hold an open transaction");
        });
        check(rows.size()==258 && rows.stream().allMatch(row->row.total()==258),"Distinct inventory size");
        for(int i=1;i<=rows.size();i++)check(rows.get(i-1).sha256().equals(hash(i)),"Ordered inventory at "+i);
        check(rows.getFirst().equals(new ObjectRow(hash(1),REPO,prefix+"1",false,2,1,2,258)),
                "Prefer active binding and retain conflicting sizes");
        check(rows.get(256).minSize()==257 && rows.getLast().trash(),"Consistent snapshot and trash-only object");
        var refs=new ArrayList<StorageInventory.Binding>();
        var instance=db.queryForObject("select instance_id from repos where key=?",UUID.class,REPO);
        stats.clear();
        storage.bindings(hash(1),row->{
            if(refs.isEmpty())check("repeatable read".equals(db.queryForObject("show transaction_isolation",String.class)),
                    "Repair bindings and repository identities must share a repeatable snapshot");
            refs.add(row);
        });
        check(stats.getPrepareStatementCount()==2,"One repository identity query and one ordered binding stream");
        check(refs.size()==2 && !refs.getFirst().trash() && refs.getLast().trash() &&
                refs.stream().allMatch(row->row.instanceId().equals(instance)) &&
                refs.getLast().batch().equals(batch.toString()),"Repair references, repository and batch identity");
    }

    private void verify(){
        scan(1,-1,row->{throw new AssertionError("Expected an empty catalog");});
        try{
            seed();
            quotaBoundary();
            cancelBeforeCommit(List.of("declare"));
            cancelBeforeCommit(List.of("declare","fetch"));
            snapshot();
            scan(2,129,row->{});
            var failure=new AssertionError("Deliberate consumer failure");
            try{
                scan(1,-1,row->{throw failure;});
                throw new AssertionError("Missing inspection error");
            }catch(AssertionError expected){if(expected!=failure)throw expected;}
            scan(3,257,row->{
                if(row.sha256().equals(hash(257)))check(row.minSize()==999,"Next snapshot sees the committed change");
            });
        }finally{
            db.update("delete from trash_batches where id=?",batch);
            db.update("delete from artifacts where repo=? and path like ?",REPO,prefix+"%");
            db.update("delete from orphan_observations where sha256 like ?",prefix+"%");
        }
    }

    public static void verify(AnnotationConfigApplicationContext context){
        new IntegrityJpa(context).verify();
        System.out.println("Integrity JPA: empty cursor, 258 objects, snapshot, rollback before commit, cancellation, CLOSE and session release passed");
    }
}
