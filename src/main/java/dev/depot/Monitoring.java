package dev.depot;

import java.io.IOException;
import java.lang.management.ManagementFactory;
import java.nio.file.Files;
import java.sql.*;
import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;
import java.util.concurrent.locks.ReentrantLock;
import org.springframework.dao.DataAccessException;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
class Monitoring {
    record Policy(String revision,int heapPercent,int diskPercent,int quotaPercent,int failures,int backupHours,
                  int cpuPercent,int databaseMs,int requests5m){}
    record Alert(UUID id,String code,String repo,String severity,String message,Instant opened,Instant acknowledged,
                 String acknowledgedBy,Instant resolved){}
    record Summary(String status,long unread){}
    record Health(Double databaseMs,boolean storeReady,long freeBytes,long totalBytes){
        boolean ready(){return databaseMs!=null && storeReady;}
    }
    record Repository(UUID instance,String key,String type,boolean enabled,long quota,long files,long bytes){}
    private record Cause(String code,String source){}
    private record Issue(String repo,String severity,String message){}

    private final Catalog c;
    private final Storage storage;
    private final ObjectFiles files;
    private final BackupArchive backups;
    private final Traffic traffic;
    private final TransactionTemplate tx;
    private final ReentrantLock sampling=new ReentrantLock();
    private Double cpu;
    private long cpuSample;
    Monitoring(Catalog c,Storage storage,ObjectFiles files,BackupArchive backups,Traffic traffic,TransactionTemplate tx){
        this.c=c;
        this.storage=storage;
        this.files=files;
        this.backups=backups;
        this.traffic=traffic;
        this.tx=tx;
    }

    Health probe(){
        long start=System.nanoTime();
        String id;
        try{
            id=c.db.queryForObject("select case when bound then store_id::text end from storage_policy",String.class);
        }catch(DataAccessException | org.springframework.transaction.TransactionException e){
            return new Health(null,false,0,0);
        }
        double elapsed=(System.nanoTime()-start)/1_000_000.0;
        try{
            if(id==null) return new Health(elapsed,false,0,0);
            files.bind(id,true,Set.of());
            var root=storage.root();
            var fs=Files.getFileStore(root);
            long free=fs.getUsableSpace();
            return new Health(elapsed,Files.isReadable(root) && Files.isWritable(root) && free>0,free,fs.getTotalSpace());
        }catch(IOException | SecurityException e){
            return new Health(elapsed,false,0,0);
        }
    }

    private Double cpuPercent(){
        long now=System.nanoTime();
        if(cpuSample==0 || now-cpuSample>=1_000_000_000L){
            var bean=ManagementFactory.getOperatingSystemMXBean();
            double value=bean instanceof com.sun.management.OperatingSystemMXBean os?os.getProcessCpuLoad():-1;
            cpu=value>=0 && value<=1?value*100:null;
            cpuSample=now;
        }
        return cpu;
    }

    static boolean reached(long used,long limit,int percent){
        // Ceiling of limit * percent / 100, without overflow or rounding below the threshold.
        return limit>0 && used>=(limit/100)*percent+((limit%100)*percent+99)/100;
    }

    private List<Repository> repositories(boolean full){
        String sql="""
                select r.instance_id,r.key,r.type,r.enabled,r.quota_bytes,count(a.path),coalesce(sum(a.size),0)
                from repos r left join artifacts a on a.repo=r.key
                """;
        if(!full) sql+=" where r.quota_bytes>0 ";
        return c.db.query(sql+" group by r.key order by r.key",(r,i)->new Repository(r.getObject(1,UUID.class),
                r.getString(2),r.getString(3),r.getBoolean(4),r.getLong(5),r.getLong(6),r.getLong(7)));
    }
    private static Instant instant(ResultSet r,String name) throws SQLException {
        var time=r.getTimestamp(name);
        return time==null?null:time.toInstant();
    }
    private Instant latestBackup(){
        return c.db.query("select id,created from backup_files where valid is not false order by created desc",r->{
            while(r.next()) if(backups.available(r.getObject("id",UUID.class))) return instant(r,"created");
            return null;
        });
    }

    private void reconcile(Map<Cause,Issue> issues){
        var open=new HashMap<Cause,UUID>();
        c.db.query("select code,source,id from monitor_alerts where resolved is null",r->{
            open.put(new Cause(r.getString(1),r.getString(2)),r.getObject(3,UUID.class));
        });
        issues.forEach((cause,issue)->{
            if(open.remove(cause)==null)
                c.db.update("insert into monitor_alerts(code,source,repo,severity,message) values(?,?,?,?,?)",
                        cause.code,cause.source,issue.repo,issue.severity,issue.message);
        });
        for(UUID id:open.values()) c.db.update("update monitor_alerts set resolved=now() where id=?",id);
        if(!open.isEmpty()) c.db.update("""
                delete from monitor_alerts where id in
                (select id from monitor_alerts where resolved is not null order by resolved desc,id offset 50)
                """);
    }

    private List<Alert> alerts(boolean full){
        return c.db.query("select * from monitor_alerts "+(full?"":"where resolved is null ")+
                "order by resolved desc nulls first,acknowledged nulls first,opened desc,id",(r,i)->
                new Alert(r.getObject("id",UUID.class),r.getString("code"),r.getString("repo"),
                        r.getString("severity"),r.getString("message"),instant(r,"opened"),instant(r,"acknowledged"),
                        r.getString("acknowledged_by"),instant(r,"resolved")));
    }

    static Double percent(long used,long total){
        return total>0?100.0*used/total:null;
    }
    static boolean exceeded(Number measurement,int threshold){
        return threshold>0 && measurement!=null && measurement.doubleValue()>=threshold;
    }
    private Summary evaluate(Map<String,Object> detail,boolean full,boolean persist){
        var p=c.db.queryForObject("select * from monitor_policy for update",(r,i)->new Policy(r.getString("revision"),
                r.getInt("heap_percent"),r.getInt("disk_percent"),r.getInt("quota_percent"),
                r.getInt("failures"),r.getInt("backup_hours"),r.getInt("cpu_percent"),
                r.getInt("database_ms"),r.getInt("requests_5m")));
        var health=probe();
        var rows=repositories(full);
        var backup=full || p.backupHours>0?latestBackup():null;
        var now=Instant.now();
        var runtime=Runtime.getRuntime();
        long heap=runtime.totalMemory()-runtime.freeMemory(),max=runtime.maxMemory();
        Double load=cpuPercent(),heapUsed=percent(heap,max),diskUsed=percent(health.totalBytes-health.freeBytes,health.totalBytes);
        var window=traffic.recent(now);
        var issues=new HashMap<Cause,Issue>();
        if(exceeded(load,p.cpuPercent))
            issues.put(new Cause("cpu",""),new Issue("","warning","Grenzwert für die CPU-Auslastung von Jarbor erreicht."));
        if(exceeded(health.databaseMs,p.databaseMs))
            issues.put(new Cause("database",""),new Issue("","warning","Grenzwert für die Dauer der Datenbankabfrage erreicht."));
        if(exceeded(window.requests(),p.requests5m))
            issues.put(new Cause("requests",""),new Issue("","warning","Grenzwert für HTTP-Anfragen in den letzten fünf Minuten erreicht."));
        if(!health.storeReady) issues.put(new Cause("store",""),new Issue("","critical",
                "Objektspeicher nicht bereit. Verzeichnis, Zuordnung und freien Speicher prüfen."));
        if(reached(health.totalBytes-health.freeBytes,health.totalBytes,p.diskPercent))
            issues.put(new Cause("disk",""),new Issue("","warning","Grenzwert für die Belegung des Dateisystems erreicht."));
        if(reached(heap,max,p.heapPercent))
            issues.put(new Cause("heap",""),new Issue("","warning","Grenzwert für den JVM-Heap erreicht."));
        for(var row:rows) if(reached(row.bytes,row.quota,p.quotaPercent))
            issues.put(new Cause("quota",row.instance.toString()),new Issue(row.key,"warning","Warngrenze der Speicherquote erreicht."));
        if(window.failures()>=p.failures)
            issues.put(new Cause("failures",""),new Issue("","critical","Zu viele HTTP-5xx-Fehler in den letzten fünf Minuten."));
        if(p.backupHours>0 && (backup==null || !backup.plusSeconds(3600L*p.backupHours).isAfter(now)))
            issues.put(new Cause("backup",""),new Issue("","warning","Keine ausreichend aktuelle Sicherung verfügbar."));
        if(Boolean.TRUE.equals(c.db.queryForObject("""
                select (select status='failed' from backup_jobs where finished is not null order by started desc limit 1)
                """,Boolean.class)))
            issues.put(new Cause("backup_job",""),new Issue("","warning","Letzter Sicherungsauftrag fehlgeschlagen. Verlauf unter Sicherungen prüfen."));
        c.db.query("select damage,failed from integrity_plan",row->{
            if(row.getBoolean("damage"))
                issues.put(new Cause("integrity",""),new Issue("","critical","Integritätsprüfung mit Befund. Unter Speicher prüfen und anschließend erneut testen."));
            if(row.getBoolean("failed"))
                issues.put(new Cause("integrity_job",""),new Issue("","warning","Integritätsprüfung fehlgeschlagen oder Termin verpasst. Unter Speicher erneut prüfen."));
        });
        if(c.db.queryForObject("select days>0 and last_failed from storage_policy",Boolean.class))
            issues.put(new Cause("cleanup",""),new Issue("","warning","Letzte automatische Bereinigung mit Fehlern. Speicherverwaltung prüfen."));
        reconcile(issues);
        if(persist) MonitoringHistory.store(c.db,now,load,heapUsed,diskUsed,health.databaseMs,window,issues.size());
        var alerts=alerts(full);
        var unread=alerts.stream().filter(a->a.resolved==null && a.acknowledged==null).count();
        String status=issues.isEmpty()?"ok":issues.values().stream().anyMatch(a->a.severity.equals("critical"))?"critical":"warning";
        if(detail!=null){
            var jvm=ManagementFactory.getRuntimeMXBean();
            detail.put("started",Instant.ofEpochMilli(jvm.getStartTime()));
            detail.put("uptimeSeconds",jvm.getUptime()/1000);
            detail.put("version",Objects.requireNonNullElse(getClass().getPackage().getImplementationVersion(),"dev"));
            detail.put("time",now);
            detail.put("status",status);
            detail.put("ready",health.ready());
            detail.put("databaseMs",health.databaseMs);
            detail.put("storeReady",health.storeReady);
            detail.put("cpuPercent",load);
            detail.put("heapPercent",heapUsed);
            detail.put("diskPercent",diskUsed);
            detail.put("requests5m",window.requests());
            detail.put("errors5xx5m",window.failures());
            detail.put("activeAlerts",issues.size());
            detail.put("heapBytes",heap);
            detail.put("heapMaxBytes",max);
            detail.put("threads",ManagementFactory.getThreadMXBean().getThreadCount());
            detail.put("freeBytes",health.freeBytes);
            detail.put("totalBytes",health.totalBytes);
            detail.put("backupAt",backup);
            detail.put("alerts",alerts);
            detail.put("unread",unread);
            detail.put("settings",p);
            if(!full){
                detail.putAll(traffic.totals());
                return new Summary(status,unread);
            }
            var snapshot=traffic.snapshot(now,rows.stream().map(Repository::instance).collect(Collectors.toSet()));
            detail.putAll(snapshot.totals());
            detail.put("series",snapshot.series());
            detail.put("errors",snapshot.errors());
            detail.put("repositories",rows.stream().map(row->{
                var result=new LinkedHashMap<String,Object>(snapshot.repositories().get(row.instance));
                result.put("key",row.key);
                result.put("type",row.type);
                result.put("enabled",row.enabled);
                result.put("files",row.files);
                result.put("bytes",row.bytes);
                result.put("quotaBytes",row.quota);
                return result;
            }).toList());
        }
        return new Summary(status,unread);
    }
    private Summary sample(Map<String,Object> detail,boolean full,boolean persist){
        // Queue concurrent polls before borrowing a database connection.
        sampling.lock();
        try{return tx.execute(s->evaluate(detail,full,persist));}
        finally{sampling.unlock();}
    }
    Summary summary(){return sample(null,false,false);}
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public Performance performance(){return Performance.snapshot(c.db);}
    Map<String,Object> dashboard(boolean full){
        var data=new LinkedHashMap<String,Object>();
        sample(data,full,false);
        return data;
    }
    @Scheduled(initialDelay=15000,fixedDelay=30000)
    public void check(){sample(null,false,true);}
}
