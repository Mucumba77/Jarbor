package dev.jarbor.operations;

import dev.jarbor.analysis.PomWorkerControl;
import dev.jarbor.identity.IdentityAccess;
import dev.jarbor.operations.internal.persistence.MonitorStore;
import dev.jarbor.identity.Access;
import dev.jarbor.repositories.Catalog;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.Gauge;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import tools.jackson.databind.JsonNode;
import java.util.*;
import java.util.concurrent.TimeUnit;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import static dev.jarbor.shared.Inputs.require;
import static dev.jarbor.operations.StorageAdmin.*;
import static dev.jarbor.shared.JsonInput.text;
import static org.springframework.http.HttpStatus.*;

@Service
class MonitoringAdmin {
    private final Monitoring monitor;
    private final IdentityAccess identities;
    private final MonitorStore store;
    private final Catalog c;
    private final PomWorkerControl worker;
    private final MeterRegistry meters;
    MonitoringAdmin(IdentityAccess identities,MonitorStore store,Monitoring monitor,Catalog c,PomWorkerControl worker,
                    MeterRegistry meters){
        this.meters=meters;
        this.worker=worker;
        this.identities=identities;
        this.store=store;
        this.monitor=monitor;this.c=c;}

    boolean health(Access.User user,boolean local,boolean live){
        if(!local){
            if(user==null) throw new ResponseStatusException(FORBIDDEN);
            user.admin();
        }
        return live || monitor.probe().ready();
    }

    Map<String,Object> dashboard(Access.User user){
        user.admin();
        var data=monitor.dashboard(true);
        data.put("performance",monitor.performance());
        return data;
    }

    @Transactional
    void index(Access.User user,JsonNode body){
        identities.lockAdmin(user);
        require(body.isObject() && body.size()==1 && body.path("paused").isBoolean(),"Pause als Wahrheitswert angeben.");
        worker.setPaused(user.name(),body.get("paused").booleanValue());
    }
    Monitoring.Summary summary(Access.User user){
        user.admin();
        return monitor.summary();
    }
    MonitoringHistory.History history(Access.User user,String[] ranges){
        user.admin();
        require(ranges==null || ranges.length==1,"Nur einen Zeitraum wählen.");
        return monitor.history(ranges==null?"24h":ranges[0]);
    }
    String metrics(Access.User user){
        user.admin();
        var data=monitor.dashboard(false);
        var out=new StringBuilder();
        metric(out,"up","gauge",Boolean.TRUE.equals(data.get("ready"))?1:0);
        metric(out,"uptime_seconds","gauge",data.get("uptimeSeconds"));
        metric(out,"heap_bytes","gauge",data.get("heapBytes"));
        metric(out,"heap_max_bytes","gauge",data.get("heapMaxBytes"));
        metric(out,"process_cpu_percent","gauge",data.get("cpuPercent"));
        metric(out,"threads","gauge",data.get("threads"));
        metric(out,"disk_free_bytes","gauge",data.get("freeBytes"));
        metric(out,"disk_total_bytes","gauge",data.get("totalBytes"));
        metric(out,"alerts_unread","gauge",data.get("unread"));
        metric(out,"alerts_active","gauge",data.get("activeAlerts"));
        metric(out,"heap_percent","gauge",data.get("heapPercent"));
        metric(out,"disk_percent","gauge",data.get("diskPercent"));
        metric(out,"http_requests_5m","gauge",data.get("requests5m"));
        metric(out,"http_errors_5xx_5m","gauge",data.get("errors5xx5m"));
        if(data.get("databaseMs") instanceof Number ms)
            metric(out,"database_seconds","gauge",ms.doubleValue()/1000);
        if(data.get("settings") instanceof MonitorStore.Policy p){
            metric(out,"threshold_cpu_percent","gauge",p.cpuPercent());
            metric(out,"threshold_database_seconds","gauge",p.databaseMs()/1000.0);
            metric(out,"threshold_http_requests_5m","gauge",p.requests5m());
        }
        metric(out,"http_requests_total","counter",data.get("requests"));
        metric(out,"http_errors_4xx_total","counter",data.get("errors4xx"));
        metric(out,"http_errors_5xx_total","counter",data.get("errors5xx"));
        metric(out,"downloads_total","counter",data.get("downloads"));
        metric(out,"uploads_total","counter",data.get("uploads"));
        metric(out,"sent_bytes_total","counter",data.get("sentBytes"));
        metric(out,"received_bytes_total","counter",data.get("receivedBytes"));
        poolMetrics(out);
        return out.toString();
    }

    // Export only known aggregate values. Registry tags may contain pool names or request details.
    private void poolMetrics(StringBuilder out){
        for(String state:List.of("active","idle","pending","max")){
            var gauges=meters.find("hikaricp.connections."+state).gauges();
            double value=gauges.stream().mapToDouble(Gauge::value).sum();
            if(!gauges.isEmpty() && Double.isFinite(value))
                metric(out,"database_connections_"+state,"gauge",value);
        }
        for(String phase:List.of("acquire","usage")){
            var timers=meters.find("hikaricp.connections."+phase).timers();
            if(timers.isEmpty()) continue;
            String prefix="database_connection_"+phase;
            metric(out,prefix+"_count_total","counter",timers.stream().mapToLong(Timer::count).sum());
            metric(out,prefix+"_seconds_total","counter",timers.stream().mapToDouble(t->t.totalTime(TimeUnit.SECONDS)).sum());
        }
        var timeouts=meters.find("hikaricp.connections.timeout").counters();
        if(!timeouts.isEmpty())
            metric(out,"database_connection_timeouts_total","counter",timeouts.stream().mapToDouble(Counter::count).sum());
    }
    private static void metric(StringBuilder out,String name,String type,Object value){
        if(value!=null) out.append("# TYPE depot_").append(name).append(' ').append(type)
                .append("\ndepot_").append(name).append(' ').append(value).append('\n');
    }

    private static int positive(JsonNode body,String field,int max){
        int value=(int)number(body,field,max);
        require(value>0,"Wert muss positiv sein.");
        return value;
    }
    private static Integer optional(JsonNode body,String field,int max){
        return body.has(field)?(int)number(body,field,max):null;
    }
    @Transactional
    void settings(Access.User user,JsonNode body){
        identities.lockAdmin(user);
        changed(store.configure(positive(body,"heapPercent",100),positive(body,"diskPercent",100),
                positive(body,"quotaPercent",100),positive(body,"failures",10000),(int)number(body,"backupHours",8760),
                optional(body,"cpuPercent",100),optional(body,"databaseMs",60000),optional(body,"requests5m",1000000000),
                text(body,"revision"),UUID.randomUUID())==0);
        c.log(user.name(),"MONITOR_SETTINGS","","");
    }

    @Transactional
    void acknowledge(Access.User user,UUID id){
        identities.lockAdmin(user);
        monitor.acknowledge(id,user.name());
        c.log(user.name(),"ACK_ALERT","",id.toString());
    }
}
