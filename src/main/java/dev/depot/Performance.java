package dev.depot;

import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;

record Performance(Index index,Cache cache,int windowMinutes,long requests,int slowThresholdMs,long slowCount,List<Slow> slow) {
    record Index(long total,long pending,long failed,long partial,boolean paused){}
    record Cache(long hits,long remote,long offline,long stale){}
    record Slow(UUID requestId,Instant time,String repo,String method,int status,long durationMs,String outcome){}
    private static final int MINUTES=60, THRESHOLD=1000;
    private static final String WINDOW=" from retrievals where "+Retrievals.VISIBLE+
            " and time>=now()-interval '"+MINUTES+" minutes' and method in ('GET','HEAD')";

    static Performance snapshot(JdbcTemplate db){
        var coverage=ArtifactUsage.coverage(db," from artifacts where "+PomUsageIndex.POMS,List.of());
        var index=new Index(coverage.total(),coverage.pending(),coverage.failed(),coverage.partial(),
                db.queryForObject("select paused from pom_worker",Boolean.class));
        // Read the same bounded history as the diagnostic view. Never include request paths or identities.
        var counts=db.queryForObject("""
                select count(*), count(*) filter(where duration_ms>=?),
                  count(*) filter(where outcome='CACHE' and status between 200 and 299),
                  count(*) filter(where outcome='REMOTE' and status between 200 and 299),
                  count(*) filter(where outcome='OFFLINE' and status between 200 and 299),
                  count(*) filter(where outcome='STALE' and status between 200 and 299)
                """+WINDOW,(r,i)->new long[]{r.getLong(1),r.getLong(2),r.getLong(3),r.getLong(4),r.getLong(5),r.getLong(6)},THRESHOLD);
        List<Slow> slow=counts[1]==0?List.of():db.query(
                "select request_id,time,repo,method,status,duration_ms,outcome"+WINDOW+
                " and duration_ms>=? order by duration_ms desc,id desc limit 5",
                (r,i)->new Slow(r.getObject(1,UUID.class),r.getTimestamp(2).toInstant(),r.getString(3),
                        r.getString(4),r.getInt(5),r.getLong(6),r.getString(7)),THRESHOLD);
        return new Performance(index,new Cache(counts[2],counts[3],counts[4],counts[5]),MINUTES,counts[0],THRESHOLD,counts[1],slow);
    }
}
