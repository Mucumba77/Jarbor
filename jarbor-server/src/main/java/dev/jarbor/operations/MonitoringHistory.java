package dev.jarbor.operations;

import dev.jarbor.operations.internal.persistence.MonitorSampleStore;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;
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

    static void store(MonitorSampleStore db,Instant now,Double cpu,Double heap,Double disk,Double database,
                      Traffic.Window window,int alerts){
        db.observe(now,cpu,heap,disk,database,window.requests(),window.failures(),alerts);
        db.expire(now.minus(30,ChronoUnit.DAYS));
    }

    static History read(MonitorSampleStore db,String range,Instant now){
        var interval=Range.parse(range);
        var measured=new HashMap<Long,Point>();
        // Aggregate in PostgreSQL so a month of observations returns at most 120 rows.
        for(var row:db.history(interval.step,Instant.ofEpochSecond(interval.start(now)),now)){
            long time=row.bucket()*interval.step;
            measured.put(time,new Point(Instant.ofEpochSecond(time),row.samples(),row.cpu(),row.heap(),row.disk(),
                    row.databaseMs(),row.requests(),row.errors(),row.alerts()));
        }
        return new History(range,now,interval.step,interval.fill(now,measured));
    }
}
