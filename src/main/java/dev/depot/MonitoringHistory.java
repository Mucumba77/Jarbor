package dev.depot;

import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** Only scheduled observations enter the history. Reads never create samples. */
final class MonitoringHistory {
    record Point(Instant time,int samples,Double cpuPercent,Double heapPercent,Double diskPercent,
                 Double databaseMs,Long requests5m,Long errors5xx5m,Integer alerts){}
    record History(String range,Instant time,int stepSeconds,List<Point> points){}
    record Range(int step,int count){
        static Range parse(String value){
            return switch(value){
                case "1h" -> new Range(60,60);
                case "24h" -> new Range(600,144);
                case "7d" -> new Range(3600,168);
                case "30d" -> new Range(21600,120);
                default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Zeitraum 1h, 24h, 7d oder 30d wählen.");
            };
        }
        long start(Instant now){
            return (Math.floorDiv(now.getEpochSecond(),step)-count+1)*step;
        }
        List<Point> fill(Instant now,Map<Long,Point> measured){
            var points=new ArrayList<Point>(count);
            long first=start(now);
            for(int i=0;i<count;i++){
                long t=first+(long)i*step;
                Point point=measured.get(t);
                points.add(point!=null?point:new Point(Instant.ofEpochSecond(t),0,null,null,null,null,null,null,null));
            }
            return points;
        }
    }

    static void store(JdbcTemplate db,Instant now,Double cpu,Double heap,Double disk,Double database,
                      Traffic.Window window,int alerts){
        db.update("""
                insert into monitor_samples(measured,cpu_percent,heap_percent,disk_percent,database_ms,
                    requests_5m,errors_5xx_5m,alerts) values(?,?,?,?,?,?,?,?) on conflict(measured) do nothing
                """,Timestamp.from(now),cpu,heap,disk,database,window.requests(),window.failures(),alerts);
        db.update("delete from monitor_samples where measured<?",Timestamp.from(now.minus(30,ChronoUnit.DAYS)));
    }

    static History read(JdbcTemplate db,String range,Instant now){
        var interval=Range.parse(range);
        var measured=new HashMap<Long,Point>();
        // Aggregate in PostgreSQL so a month of observations returns at most 120 rows.
        db.query("""
                select floor(extract(epoch from measured)/?)::bigint as bucket,count(*),
                    max(cpu_percent),max(heap_percent),max(disk_percent),max(database_ms),
                    max(requests_5m),max(errors_5xx_5m),max(alerts)
                from monitor_samples where measured>=? and measured<=? group by bucket
                """,r->{
            long time=r.getLong(1)*interval.step;
            measured.put(time,new Point(Instant.ofEpochSecond(time),r.getInt(2),r.getObject(3,Double.class),
                    r.getObject(4,Double.class),r.getObject(5,Double.class),r.getObject(6,Double.class),
                    r.getLong(7),r.getLong(8),r.getInt(9)));
        },interval.step,Timestamp.from(Instant.ofEpochSecond(interval.start(now))),Timestamp.from(now));
        return new History(range,now,interval.step,interval.fill(now,measured));
    }
}
