package dev.jarbor.maven;

import dev.jarbor.identity.Access;
import dev.jarbor.shared.Inputs;
import dev.jarbor.identity.Rights;
import jakarta.persistence.EntityManagerFactory;
import java.io.IOException;
import java.nio.file.Path;
import java.sql.SQLException;
import java.util.*;
import java.time.Instant;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.orm.jpa.JpaTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.web.server.ResponseStatusException;

/** Invoked by OrphanRetention in its private Flyway cluster. All writes target transaction-local fixtures. */
public final class RetrievalRetention {
    private static final Access.User ADMIN=new Access.User("qa","admin","","",new Rights("admin",List.of()),null,null);

    private static void check(boolean ok,String message){
        if(!ok)throw new AssertionError(message);
    }

    private static void fixture(JdbcTemplate db){
        try{
            var directory=Path.of(db.queryForObject("show data_directory",String.class)).toRealPath();
            var root=Path.of(System.getProperty("java.io.tmpdir")).toRealPath();
            if(!directory.getFileName().toString().equals("postgres") ||
                    !directory.getParent().getFileName().toString().matches("depot-orphans-[a-f0-9-]{36}") ||
                    !root.equals(directory.getParent().getParent()) ||
                    !db.queryForObject("select inet_server_addr()=inet '127.0.0.1'",Boolean.class))
                throw new IllegalStateException("Wrong QA cluster");
        }catch(IOException e){throw new IllegalStateException("Unverified QA cluster",e);}
        db.execute("set local search_path=pg_temp");
        db.execute("create temp table retrievals (like public.retrievals including indexes) on commit drop");
        db.execute("create temp sequence qa_retrieval_ids start with 100001");
        db.execute("alter table pg_temp.retrievals alter column id set default nextval('pg_temp.qa_retrieval_ids')");
        check(db.queryForObject("select 'retrievals'::regclass='pg_temp.retrievals'::regclass",Boolean.class),
                "Retrievals must resolve to the private table");
    }

    private static final ThreadLocal<Instant> CLOCK=new ThreadLocal<>();

    // Freeze only the transaction clock in retrieval queries on this fixture's thread.
    public static String clock(String statement){
        var at=CLOCK.get();
        if(at==null || !statement.contains("retrievals"))return statement;
        return statement.replace("current_timestamp","timestamptz '"+at+"'");
    }

    private static void daylightSaving(JdbcTemplate db,Retrievals history){
        db.execute("set local time zone 'Europe/Berlin'");
        try{
            for(String stamp:List.of("2026-03-29T01:30:00Z","2026-10-25T01:30:00Z")){
                db.execute("truncate table pg_temp.retrievals");
                var now=Instant.parse(stamp);
                CLOCK.set(now);
                var day=now.atZone(java.time.ZoneId.of("Europe/Berlin")).minusDays(Retrievals.DAYS).toInstant();
                var hour=now.minusSeconds(3600);
                RetrievalMetrics.row(db,1,day.minusNanos(1000),"GET",200,2,"CACHE");
                RetrievalMetrics.row(db,2,day,"GET",200,2,"CACHE");
                RetrievalMetrics.row(db,3,hour.minusNanos(1000),"GET",200,2,"CACHE");
                RetrievalMetrics.row(db,4,hour,"GET",200,2,"CACHE");
                check(history.performance().requests()==1,"Elapsed hour across DST "+stamp);
                history.expire();
                check(db.queryForList("select id from pg_temp.retrievals order by id",Long.class)
                        .equals(List.of(2L,3L,4L)),"Calendar days across DST "+stamp);
            }
        }finally{CLOCK.remove();}
    }

    private static void seed(JdbcTemplate db){
        db.execute("""
                insert into pg_temp.retrievals(id,request_id,time,actor,identity_kind,method,repo,virtual,path,
                  checksum,status,duration_ms,source,outcome,rule,sha256,stale,sources,steps)
                select n,gen_random_uuid(),now(),'qa','account','GET','test',false,'test.jar','',
                  404,1,'','MISS','DIRECT','',false,'[]','[]' from generate_series(1,100000) n
                """);
    }

    private static void noExport(Retrievals history,UUID id){
        try{
            history.export(ADMIN,id.toString());
            throw new AssertionError("Expired item downloadable");
        }catch(ResponseStatusException e){if(e.getStatusCode().value()!=404)throw e;}
    }

    private static void age(JdbcTemplate db,Retrievals history,Statistics stats){
        UUID id=UUID.randomUUID();
        stats.clear();
        history.record(new Resolution(ADMIN,"GET","test","test.jar",""),id.toString(),404);
        check(stats.getPrepareStatementCount()==1,"Insert and trimming must share a single statement");
        check(db.queryForObject("select count(*) from pg_temp.retrievals",Integer.class)==100000 &&
                db.queryForObject("select min(id) from pg_temp.retrievals",Long.class)==2L,"Entry limit");
        var params=new LinkedMultiValueMap<String,String>();
        params.set("requestId",id.toString());
        check(db.update("update pg_temp.retrievals set time=now()-interval '30 days' where request_id=?",id)==1,
                "Record must join the caller's transaction");
        stats.clear();
        var rows=history.list(ADMIN,params).items();
        check(rows.size()==1 && rows.getFirst().id().equals("100001"),"Exact age limit");
        check(stats.getPrepareStatementCount()==1,"Single retrieval lookup");
        check(rows.getFirst().equals(history.export(ADMIN,id.toString())),"Export at exact age limit");
        check(stats.getPrepareStatementCount()==2,"Single retrieval export");
        db.update("update pg_temp.retrievals set time=time-interval '1 second' where request_id=?",id);
        check(history.list(ADMIN,params).items().isEmpty(),"Expired item visible");
        noExport(history,id);
        stats.clear();
        history.expire();
        check(stats.getPrepareStatementCount()==1,"Age-based expiry must use one bulk statement");
        check(db.queryForObject("select count(*) from pg_temp.retrievals",Integer.class)==99999,"Expiry");
    }

    private static void gaps(JdbcTemplate db,Retrievals history,Statistics stats){
        // A rolled-back insert can consume a sequence value. Visibility uses the high-water mark, not a row count.
        long high=(1L<<53)+17,cutoff=high-100000;
        for(long id:new long[]{cutoff,cutoff+1,high-2,high})
            check(db.update("update pg_temp.retrievals set id=? where id=(select min(id) from pg_temp.retrievals)",id)==1,
                    "Missing gap fixture");
        UUID hidden=db.queryForObject("select request_id from pg_temp.retrievals where id=?",UUID.class,cutoff);
        var params=new LinkedMultiValueMap<String,String>();
        params.set("limit","2");
        stats.clear();
        var first=history.list(ADMIN,params);
        check(first.items().stream().map(row->row.id()).toList().equals(List.of(Long.toString(high),Long.toString(high-2)))
                && Long.toString(high-2).equals(first.next()),"Exact decimal cursor above 2^53");
        params.set("before",first.next());
        var last=history.list(ADMIN,params);
        check(last.next()==null && last.items().size()==1 && Long.toString(cutoff+1).equals(last.items().getFirst().id()),
                "Exclusive cursor and max(id) boundary");
        check(stats.getPrepareStatementCount()==2,"One query per page");
        noExport(history,hidden);
        stats.clear();
        history.expire();
        check(stats.getPrepareStatementCount()==1,"ID-based expiry must use one bulk statement");
        check(db.queryForList("select id from pg_temp.retrievals order by id",Long.class).equals(List.of(cutoff+1,high-2,high)),
                "Gapped retention cutoff");
    }

    private static void capture(JdbcTemplate db,Retrievals history,Statistics stats){
        UUID request=UUID.randomUUID();
        var trace=new Resolution(ADMIN,"HEAD","all","com/example/lib/1/lib-1.jar","sha256");
        trace.virtual=true;
        trace.source="west";
        trace.sha256="a".repeat(64);
        trace.stale=true;
        trace.rule="FIRST";
        trace.steps.add(new Resolution.Step("west","remote",17,UUID.randomUUID(),false,
                Resolution.Result.STALE,"Gruppe \"West\" · München"));
        stats.clear();
        history.record(trace,request.toString(),200);
        check(stats.getPrepareStatementCount()==1 && stats.getEntityLoadCount()==0,
                "Capture must use one write and no entity loads");
        check(Boolean.TRUE.equals(db.queryForObject("""
                select abs(extract(epoch from (time - cast(? as timestamptz)))) < 0.000002
                   and actor='qa' and identity_kind='account' and method='HEAD' and repo='all' and virtual
                   and path=? and checksum='sha256' and status=200 and duration_ms>=0 and source='west'
                   and outcome='STALE' and rule='FIRST' and sha256=? and stale
                   and sources=cast(? as jsonb) and steps=cast(? as jsonb)
                from pg_temp.retrievals where request_id=?
                """,Boolean.class,java.sql.Timestamp.from(trace.time),trace.path,trace.sha256,
                Inputs.json.valueToTree(trace.sources()).toString(),Inputs.json.valueToTree(trace.steps).toString(),request)),
                "All capture fields including escaped JSON must match the resolved request");
    }

    private static void failedWrite(JdbcTemplate db,Retrievals history,Statistics stats){
        // Exhaust only the private sequence. PostgreSQL rejects the INSERT before writing or logging any row.
        db.execute("alter sequence pg_temp.qa_retrieval_ids maxvalue 100001");
        check(db.queryForObject("select nextval('pg_temp.qa_retrieval_ids')",Long.class)==100001L,"Private sequence");
        stats.clear();
        history.record(new Resolution(ADMIN,"GET","test","test.jar",""),UUID.randomUUID().toString(),404);
        check(stats.getPrepareStatementCount()==1,"Failed diagnostics must not retry or skip the write");
        // The method must have returned normally despite a genuine database error in this transaction.
        try{
            db.queryForObject("select 1",Integer.class);
            throw new AssertionError("Expected the database to reject the diagnostics write");
        }catch(DataAccessException e){
            // The driver may attach the original sequence exception as a nested cause.
            if(!(e.getCause() instanceof SQLException sql) || !"25P02".equals(sql.getSQLState()))throw e;
        }
    }

    public static void verify(AnnotationConfigApplicationContext context){
        if(!"1".equals(System.getenv("DEPOT_QA_FIXTURE")))throw new IllegalStateException("QA fixture required");
        var db=context.getBean(JdbcTemplate.class);
        var history=context.getBean(Retrievals.class);
        var stats=context.getBean(EntityManagerFactory.class).unwrap(SessionFactory.class).getStatistics();
        var tx=new TransactionTemplate(context.getBean(JpaTransactionManager.class));
        String state="select (select count(*) from public.retrievals) as rows,last_value,is_called from public.retrievals_id_seq";
        var before=tx.execute(status->{
            status.setRollbackOnly();
            fixture(db);
            var original=db.queryForMap(state);
            seed(db);
            age(db,history,stats);
            gaps(db,history,stats);
            RetrievalMetrics.verify(db,history);
            daylightSaving(db,history);
            return original;
        });
        tx.executeWithoutResult(status->{
            status.setRollbackOnly();
            fixture(db);
            capture(db,history,stats);
        });
        tx.executeWithoutResult(status->{
            status.setRollbackOnly();
            fixture(db);
            failedWrite(db,history,stats);
        });
        check(before.equals(db.queryForMap(state)),"Public diagnostics or sequence changed");
        System.out.println("Retrieval JPA: 100001 / 100000, exact age, expiry, export, ID gaps, large cursor, capture fields, query counts, failed write and rollback passed");
    }
}
