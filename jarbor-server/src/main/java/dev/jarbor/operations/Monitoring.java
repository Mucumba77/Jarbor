package dev.jarbor.operations;

import dev.jarbor.operations.internal.persistence.MonitorStore;
import dev.jarbor.operations.internal.persistence.MonitorAlertStore;
import dev.jarbor.operations.internal.persistence.MonitorSampleStore;
import dev.jarbor.operations.internal.persistence.StoragePolicyStore;
import dev.jarbor.analysis.PomWorkerControl;
import dev.jarbor.artifacts.ObjectFiles;
import dev.jarbor.artifacts.Storage;
import dev.jarbor.maven.Retrievals;
import java.io.IOException;
import java.lang.management.ManagementFactory;
import java.nio.file.Files;
import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;
import java.util.concurrent.locks.ReentrantLock;
import org.springframework.dao.DataAccessException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

@Service
class Monitoring {
    record Summary(String status,long unread){}
    record Health(Double databaseMs,boolean storeReady,long freeBytes,long totalBytes){
        boolean ready(){return databaseMs!=null && storeReady;}
    }
    private record Cause(String code,String source){}
    private record Issue(String repo,String severity,String message){}

    private final MonitorStore store;
    private final StorageInventory inventory;
    private final MonitorAlertStore alertStore;
    private final MonitorSampleStore samples;
    private final StoragePolicyStore policy;
    private final Retrievals retrievals;
    private final PomWorkerControl worker;
    private final Storage storage;
    private final ObjectFiles files;
    private final BackupArchive backups;
    private final Traffic traffic;
    private final TransactionTemplate tx;
    private final ReentrantLock sampling=new ReentrantLock();
    private Double cpu;
    private long cpuSample;
    Monitoring(MonitorStore store,MonitorAlertStore alerts,MonitorSampleStore samples,StoragePolicyStore policy,
               Storage storage,ObjectFiles files,BackupArchive backups,Traffic traffic,TransactionTemplate tx,
               Retrievals retrievals,PomWorkerControl worker,StorageInventory inventory){
        this.inventory=inventory;
        this.retrievals=retrievals;
        this.worker=worker;
        this.store=store;
        this.alertStore=alerts;
        this.samples=samples;
        this.policy=policy;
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
            id=policy.boundStoreId().map(UUID::toString).orElse(null);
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

    private Instant latestBackup(){
        for(var file:store.candidates())if(backups.available(file.id()))return file.created();
        return null;
    }

    private void reconcile(Map<Cause,Issue> issues){
        var open=new HashMap<Cause,UUID>();
        for(var a:alertStore.active())open.put(new Cause(a.code(),a.source()),a.id());
        issues.forEach((cause,issue)->{
            if(open.remove(cause)==null)
                alertStore.open(UUID.randomUUID(),cause.code,cause.source,issue.repo,issue.severity,issue.message);
        });
        if(!open.isEmpty()){
            alertStore.resolve(open.values());
            alertStore.retainRecent();
        }
    }

    MonitoringHistory.History history(String range){
        return MonitoringHistory.read(samples,range,Instant.now());
    }

    void acknowledge(UUID id,String actor){
        if(alertStore.acknowledge(id,actor)>0)return;
        if(!alertStore.existsById(id))
            throw new ResponseStatusException(HttpStatus.NOT_FOUND,"Meldung nicht gefunden.");
        throw new ResponseStatusException(HttpStatus.CONFLICT,"Meldung bereits bestätigt oder behoben.");
    }

    static Double percent(long used,long total){
        return total>0?100.0*used/total:null;
    }
    static boolean exceeded(Number measurement,int threshold){
        return threshold>0 && measurement!=null && measurement.doubleValue()>=threshold;
    }
    private Summary evaluate(Map<String,Object> detail,boolean full,boolean persist,List<StorageInventory.Sample> rows){
        var p=store.locked();
        var health=probe();
        var backup=full || p.backupHours()>0?latestBackup():null;
        var now=Instant.now();
        var runtime=Runtime.getRuntime();
        long heap=runtime.totalMemory()-runtime.freeMemory(),max=runtime.maxMemory();
        Double load=cpuPercent(),heapUsed=percent(heap,max),diskUsed=percent(health.totalBytes-health.freeBytes,health.totalBytes);
        var window=traffic.recent(now);
        var issues=new HashMap<Cause,Issue>();
        if(exceeded(load,p.cpuPercent()))
            issues.put(new Cause("cpu",""),new Issue("","warning","Grenzwert für die CPU-Auslastung von Jarbor erreicht."));
        if(exceeded(health.databaseMs,p.databaseMs()))
            issues.put(new Cause("database",""),new Issue("","warning","Grenzwert für die Dauer der Datenbankabfrage erreicht."));
        if(exceeded(window.requests(),p.requests5m()))
            issues.put(new Cause("requests",""),new Issue("","warning","Grenzwert für HTTP-Anfragen in den letzten fünf Minuten erreicht."));
        if(!health.storeReady) issues.put(new Cause("store",""),new Issue("","critical",
                "Objektspeicher nicht bereit. Verzeichnis, Zuordnung und freien Speicher prüfen."));
        if(reached(health.totalBytes-health.freeBytes,health.totalBytes,p.diskPercent()))
            issues.put(new Cause("disk",""),new Issue("","warning","Grenzwert für die Belegung des Dateisystems erreicht."));
        if(reached(heap,max,p.heapPercent()))
            issues.put(new Cause("heap",""),new Issue("","warning","Grenzwert für den JVM-Heap erreicht."));
        for(var row:rows) if(reached(row.bytes(),row.quota(),p.quotaPercent()))
            issues.put(new Cause("quota",row.instance().toString()),new Issue(row.key(),"warning","Warngrenze der Speicherquote erreicht."));
        if(window.failures()>=p.failures())
            issues.put(new Cause("failures",""),new Issue("","critical","Zu viele HTTP-5xx-Fehler in den letzten fünf Minuten."));
        if(p.backupHours()>0 && (backup==null || !backup.plusSeconds(3600L*p.backupHours()).isAfter(now)))
            issues.put(new Cause("backup",""),new Issue("","warning","Keine ausreichend aktuelle Sicherung verfügbar."));
        if(store.latestStatus().filter("failed"::equals).isPresent())
            issues.put(new Cause("backup_job",""),new Issue("","warning","Letzter Sicherungsauftrag fehlgeschlagen. Verlauf unter Sicherungen prüfen."));
        store.integrity().ifPresent(row->{
            if(row.damage())
                issues.put(new Cause("integrity",""),new Issue("","critical","Integritätsprüfung mit Befund. Unter Speicher prüfen und anschließend erneut testen."));
            if(row.failed())
                issues.put(new Cause("integrity_job",""),new Issue("","warning","Integritätsprüfung fehlgeschlagen oder Termin verpasst. Unter Speicher erneut prüfen."));
        });
        if(policy.cleanupFailed())
            issues.put(new Cause("cleanup",""),new Issue("","warning","Letzte automatische Bereinigung mit Fehlern. Speicherverwaltung prüfen."));
        reconcile(issues);
        if(persist) MonitoringHistory.store(samples,now,load,heapUsed,diskUsed,health.databaseMs,window,issues.size());
        var alerts=alertStore.alerts(full);
        var unread=alerts.stream().filter(a->a.resolved()==null && a.acknowledged()==null).count();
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
            var snapshot=traffic.snapshot(now,rows.stream().map(StorageInventory.Sample::instance).collect(Collectors.toSet()));
            detail.putAll(snapshot.totals());
            detail.put("series",snapshot.series());
            detail.put("errors",snapshot.errors());
            detail.put("repositories",rows.stream().map(row->{
                var result=new LinkedHashMap<String,Object>(snapshot.repositories().get(row.instance()));
                result.put("key",row.key());
                result.put("type",row.type());
                result.put("enabled",row.enabled());
                result.put("files",row.files());
                result.put("bytes",row.bytes());
                result.put("quotaBytes",row.quota());
                return result;
            }).toList());
        }
        return new Summary(status,unread);
    }
    private Summary sample(Map<String,Object> detail,boolean full,boolean persist){
        // Queue concurrent polls before borrowing a database connection.
        sampling.lock();
        try{
            // Finish the read-only snapshot before acquiring the alert lock. This leaves writes at
            // READ COMMITTED and avoids borrowing a second connection during collection.
            var rows=inventory.repositories(full);
            return tx.execute(s->evaluate(detail,full,persist,rows));
        }
        finally{sampling.unlock();}
    }
    Summary summary(){return sample(null,false,false);}
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public Performance performance(){
        return Performance.snapshot(worker.globalCoverage(),worker.paused(),retrievals.performance());
    }
    Map<String,Object> dashboard(boolean full){
        var data=new LinkedHashMap<String,Object>();
        sample(data,full,false);
        return data;
    }
    public void check(){sample(null,false,true);}
}
