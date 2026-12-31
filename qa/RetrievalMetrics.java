package dev.jarbor.maven;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;

/** Shares RetrievalRetention's private table and transaction clock. */
final class RetrievalMetrics {
    static Retrievals.Slow row(JdbcTemplate db,long id,Instant time,String method,int status,long ms,String outcome){
        var request=new UUID(0,id);
        db.update("""
                insert into pg_temp.retrievals(id,request_id,time,actor,identity_kind,method,repo,virtual,path,
                    checksum,status,duration_ms,source,outcome,rule,sha256,stale,sources,steps)
                values(?,?,?,'qa','account',?,'test',false,'test.jar','',?,?,'',?,'DIRECT','',?,'[]','[]')
                """,id,request,Timestamp.from(time),method,status,ms,outcome,outcome.equals("STALE"));
        return new Retrievals.Slow(request,time,"test",method,status,ms,outcome);
    }

    private static void expect(Retrievals.Metrics actual,Retrievals.Metrics expected){
        if(!expected.equals(actual))throw new AssertionError("Expected "+expected+", got "+actual);
    }

    static void verify(JdbcTemplate db,Retrievals history){
        db.execute("truncate table pg_temp.retrievals");
        var now=db.queryForObject("select current_timestamp",Timestamp.class).toInstant();
        var cutoff=now.minusSeconds(3600);
        expect(history.performance(),new Retrievals.Metrics(0,0,0,0,0,0,List.of()));

        // The global maximum ID also includes methods outside the performance window.
        row(db,1,now,"GET",200,9000,"CACHE");
        row(db,2,cutoff,"HEAD",299,999,"CACHE");
        row(db,3,cutoff.minusNanos(1000),"GET",200,9000,"REMOTE");
        row(db,100001,now,"PUT",200,9000,"CACHE");
        expect(history.performance(),new Retrievals.Metrics(1,0,1,0,0,0,List.of()));

        // Failed requests still count towards latency. Only 2xx responses count as cache outcomes.
        var first=row(db,4,now,"GET",200,3000,"REMOTE");
        var third=row(db,5,now,"HEAD",204,2000,"OFFLINE");
        expect(history.performance(),new Retrievals.Metrics(3,2,1,1,1,0,List.of(first,third)));
        var second=row(db,6,now,"GET",200,2000,"STALE");
        row(db,7,now,"GET",300,1000,"CACHE");
        var fifth=row(db,8,now,"HEAD",199,1000,"REMOTE");
        var fourth=row(db,9,now,"GET",304,1000,"OFFLINE");
        row(db,10,now,"HEAD",503,999,"STALE");
        row(db,11,now,"GET",201,2,"REMOTE");
        row(db,12,now,"GET",200,1,"LOCAL");
        expect(history.performance(),new Retrievals.Metrics(10,6,1,2,1,1,List.of(first,second,third,fourth,fifth)));
        System.out.println("Retrieval metrics: time and ID windows, methods, 2xx outcomes, threshold and top five passed");
    }
}
