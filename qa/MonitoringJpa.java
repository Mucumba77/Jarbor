package dev.jarbor.operations;

import dev.jarbor.operations.internal.persistence.MonitorAlertStore;
import dev.jarbor.operations.internal.persistence.MonitorSampleStore;
import dev.jarbor.operations.internal.persistence.MonitorStore;
import jakarta.persistence.EntityManagerFactory;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.UUID;
import org.hibernate.SessionFactory;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.orm.jpa.JpaTransactionManager;
import org.springframework.transaction.IllegalTransactionStateException;
import org.springframework.transaction.support.TransactionTemplate;

/** Real PostgreSQL, inside OrphanRetention's isolated Flyway fixture. All changes roll back. */
public final class MonitoringJpa {
    private static void check(boolean ok,String message){
        if(!ok)throw new AssertionError(message);
    }

    private static void policy(JdbcTemplate db,MonitorStore store,String revision){
        check(store.locked().revision().equals(revision),"Locked policy revision");
        // A second, independent connection must not be able to start another evaluation.
        try(var other=db.getDataSource().getConnection();var stmt=other.createStatement()){
            stmt.execute("select singleton from monitor_policy for update nowait");
            throw new AssertionError("Missing monitor policy row lock");
        }catch(SQLException e){
            if(!"55P03".equals(e.getSQLState()))throw new AssertionError(e);
        }
        UUID second=UUID.randomUUID(),third=UUID.randomUUID();
        check(store.configure(91,92,93,4,12,71,250,5678,revision,second)==1,"New thresholds");
        check(store.configure(11,12,13,1,1,0,0,0,revision,UUID.randomUUID())==0,"Stale revision");
        check(store.configure(51,52,53,5,0,null,null,null,second.toString(),third)==1,"Legacy request");
        check(db.queryForObject("""
                select revision=? and heap_percent=51 and disk_percent=52 and quota_percent=53
                    and failures=5 and backup_hours=0 and cpu_percent=71 and database_ms=250 and requests_5m=5678
                from monitor_policy
                """,Boolean.class,third),"Optional thresholds survive omitted fields");
        check(store.configure(51,52,53,5,0,0,0,0,third.toString(),UUID.randomUUID())==1 &&
                db.queryForObject("select cpu_percent=0 and database_ms=0 and requests_5m=0 from monitor_policy",
                        Boolean.class),"Explicit zero disables optional limits");
    }

    private static void alerts(JdbcTemplate db,MonitorAlertStore store){
        UUID old=UUID.randomUUID(),fresh=UUID.randomUUID();
        store.open(old,"quota","qa-instance","qa","warning","Quota");
        check(store.acknowledge(old,"tester")==1 && store.acknowledge(old,"other")==0,"Acknowledge once");
        check(store.active().equals(List.of(new MonitorAlertStore.Open("quota","qa-instance",old))),
                "Acknowledged incident remains active");
        store.resolve(List.of(old));
        check(store.acknowledge(old,"again")==0 && store.existsById(old),"Resolved incident retained");
        store.open(fresh,"quota","qa-instance","qa","warning","Again");
        var all=store.alerts(true);
        check(all.size()==2 && all.getFirst().id().equals(fresh) && all.getFirst().acknowledged()==null &&
                all.getLast().id().equals(old) && all.getLast().resolved()!=null &&
                all.getLast().acknowledgedBy().equals("tester") && store.alerts(false).equals(all.subList(0,1)),
                "Recurrence starts unread, history follows active alerts");
        db.update("""
                insert into monitor_alerts(code,source,repo,severity,message,resolved)
                select 'historic',n::text,'','warning','QA',now()-n*interval '1 second'
                from generate_series(1,51) n
                """);
        store.retainRecent();
        check(store.alerts(true).size()==51 && store.existsById(fresh) && store.existsById(old) &&
                db.queryForObject("select max(source::integer) from monitor_alerts where code='historic'",
                        Integer.class)==49,"Retain exactly 50 most recent resolved alerts plus active ones");
    }

    private static void history(JdbcTemplate db,MonitorSampleStore store){
        var now=Instant.parse("2026-03-29T01:00:00Z");
        var cutoff=now.minus(30,ChronoUnit.DAYS);
        for(var time:List.of(cutoff.minusNanos(1000),cutoff,now.minusNanos(1000),now.plusNanos(1000)))
            store.observe(time,null,0d,null,null,0,0,0);
        store.observe(now.minusSeconds(30),null,5d,null,9d,1,0,2);
        MonitoringHistory.store(store,now,1d,null,null,null,new Traffic.Window(7,3),4);
        MonitoringHistory.store(store,now,99d,99d,99d,99d,new Traffic.Window(99,99),99);
        check(db.queryForObject("select count(*)=5 and min(measured)=? from monitor_samples",Boolean.class,
                Timestamp.from(cutoff)),"Exact 30-day cutoff and duplicate timestamp");
        var points=MonitoringHistory.read(store,"1h",now).points();
        check(points.size()==60 && points.getFirst().samples()==0 && points.getFirst().requests5m()==null,
                "Missing observations are not zero");
        check(points.get(58).equals(new MonitoringHistory.Point(now.minusSeconds(60),2,null,5d,null,9d,1L,0L,2)),
                "Subsecond boundary, nullable maxima and measured zero");
        check(points.getLast().equals(new MonitoringHistory.Point(now,1,1d,null,null,null,7L,3L,4)),
                "Inclusive end, no future samples, first observation wins");
    }

    private static void inventory(AnnotationConfigApplicationContext context,JdbcTemplate db){
        var stats=context.getBean(EntityManagerFactory.class).unwrap(SessionFactory.class).getStatistics();
        var inventory=context.getBean(StorageInventory.class);
        int previous=0;
        for(int count:List.of(1,1000,1001)){
            db.update("""
                    insert into repos(key,type,policy,quota_bytes)
                    select 'qa-monitor-'||n,'local','mixed',10000 from generate_series(?,?) n
                    """,previous+1,count);
            db.update("""
                    insert into artifacts(repo,path,size,sha256,sha1,md5,sha512)
                    select 'qa-monitor-'||n,'item',n,lpad(to_hex(n),64,'0'),'','','' from generate_series(?,?) n
                    """,previous+1,count);
            previous=count;
            long bytes=(long)count*(count+1)/2;
            stats.clear();
            var limited=inventory.repositories(false);
            check(limited.size()==count && limited.stream().allMatch(row->row.files()==1 && row.quota()==10000)
                    && limited.stream().mapToLong(StorageInventory.Sample::bytes).sum()==bytes
                    && stats.getPrepareStatementCount()==(count>1000?3:2) && stats.getEntityLoadCount()==0,
                    "Quota monitor needs metadata and one aggregate per 1000 repositories at "+count);
            stats.clear();
            var full=inventory.repositories(true).stream().filter(row->row.key().startsWith("qa-monitor-")).toList();
            check(full.equals(limited) && stats.getPrepareStatementCount()==2 && stats.getEntityLoadCount()==0,
                    "Full monitor needs metadata and one aggregate at "+count);
            stats.clear();
            var usage=inventory.usage().stream().filter(row->row.key().startsWith("qa-monitor-")).toList();
            check(usage.size()==count && usage.stream().mapToLong(StorageInventory.Usage::activeBytes).sum()==bytes
                    && stats.getPrepareStatementCount()==3 && stats.getEntityLoadCount()==0,
                    "Storage usage needs metadata, active bytes and trash at "+count);
        }
    }

    public static void verify(AnnotationConfigApplicationContext context){
        if(!"1".equals(System.getenv("DEPOT_QA_FIXTURE")))throw new IllegalStateException("QA fixture required");
        var db=context.getBean(JdbcTemplate.class);
        var policy=context.getBean(MonitorStore.class);
        var alerts=context.getBean(MonitorAlertStore.class);
        var samples=context.getBean(MonitorSampleStore.class);
        var tx=new TransactionTemplate(context.getBean(JpaTransactionManager.class));
        String revision=db.queryForObject("select revision::text from monitor_policy",String.class);
        try{
            policy.locked();
            throw new AssertionError("Monitor evaluation outside a transaction");
        }catch(IllegalTransactionStateException expected){ /* mandatory */ }
        tx.executeWithoutResult(status->{
            status.setRollbackOnly();
            policy(db,policy,revision);
            alerts(db,alerts);
            history(db,samples);
        });
        check(db.queryForObject("""
                select revision::text=? and not exists(select 1 from monitor_alerts)
                    and not exists(select 1 from monitor_samples) from monitor_policy
                """,Boolean.class,revision),"Policy, incidents and samples must roll back together");
        tx.executeWithoutResult(status->{
            status.setRollbackOnly();
            inventory(context,db);
        });
        check(db.queryForObject("select count(*) from repos where key like 'qa-monitor-%'",Long.class)==0,
                "Monitoring fixtures must roll back");
        System.out.println("Monitoring JPA: policy lock, revisions, optional thresholds, alerts, history and rollback passed");
        System.out.println("Monitoring JPA: 1/1000/1001 repositories, quota statements 2/2/3, full 2, storage 3 passed");
    }
}
