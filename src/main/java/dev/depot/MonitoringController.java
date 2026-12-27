package dev.depot;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static dev.depot.Catalog.require;
import static dev.depot.StorageAdmin.*;
import static org.springframework.http.HttpStatus.*;

@RestController
@RequestMapping("/api/v1")
class MonitoringController {
    private final Monitoring monitor;
    private final Catalog c;
    MonitoringController(Monitoring monitor,Catalog c){this.monitor=monitor;this.c=c;}

    @GetMapping({"/health/live","/health/ready"})
    ResponseEntity<Map<String,String>> health(HttpServletRequest request,@RequestAttribute(required=false) Access.User user){
        if(!AuthController.local(request)){
            if(user==null) throw new ResponseStatusException(FORBIDDEN);
            user.admin();
        }
        boolean up=request.getRequestURI().equals("/api/v1/health/live") || monitor.probe().ready();
        return ResponseEntity.status(up?OK:SERVICE_UNAVAILABLE).body(Map.of("status",up?"up":"down"));
    }

    @GetMapping("/monitoring")
    Map<String,Object> dashboard(@RequestAttribute Access.User user){
        user.admin();
        var data=monitor.dashboard(true);
        data.put("performance",monitor.performance());
        return data;
    }

    @PostMapping("/monitoring/index")
    @ResponseStatus(NO_CONTENT)
    @Transactional
    void index(@RequestAttribute Access.User user,@RequestBody JsonNode body){
        user.lockAdmin(c.db);
        require(body.isObject() && body.size()==1 && body.path("paused").isBoolean(),"Pause als Wahrheitswert angeben.");
        boolean paused=body.get("paused").booleanValue();
        if(c.db.update("update pom_worker set paused=? where paused<>?",paused,paused)>0)
            c.log(user.name(),paused?"PAUSE_INDEX":"RESUME_INDEX","","");
    }
    @GetMapping("/monitoring/summary")
    Monitoring.Summary summary(@RequestAttribute Access.User user){
        user.admin();
        return monitor.summary();
    }
    @GetMapping("/monitoring/history")
    MonitoringHistory.History history(@RequestAttribute Access.User user,HttpServletRequest request){
        user.admin();
        var ranges=request.getParameterValues("range");
        require(ranges==null || ranges.length==1,"Nur einen Zeitraum wählen.");
        return MonitoringHistory.read(c.db,ranges==null?"24h":ranges[0],java.time.Instant.now());
    }
    @GetMapping(value="/monitoring/metrics",produces="text/plain;version=0.0.4;charset=UTF-8")
    String metrics(@RequestAttribute Access.User user){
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
        if(data.get("settings") instanceof Monitoring.Policy p){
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
        return out.toString();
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
    private static Long optional(JsonNode body,String field,int max){
        return body.has(field)?number(body,field,max):null;
    }
    @PutMapping("/monitoring/settings")
    @ResponseStatus(NO_CONTENT)
    @Transactional
    void settings(@RequestAttribute Access.User user,@RequestBody JsonNode body){
        user.lockAdmin(c.db);
        changed(c.db.update("""
                update monitor_policy set revision=gen_random_uuid(),heap_percent=?,disk_percent=?,quota_percent=?,
                failures=?,backup_hours=?,cpu_percent=coalesce(?,cpu_percent),
                database_ms=coalesce(?,database_ms),requests_5m=coalesce(?,requests_5m) where revision::text=?
                """,positive(body,"heapPercent",100),positive(body,"diskPercent",100),positive(body,"quotaPercent",100),
                positive(body,"failures",10000),number(body,"backupHours",8760),optional(body,"cpuPercent",100),
                optional(body,"databaseMs",60000),optional(body,"requests5m",1000000000),text(body,"revision"))==0);
        c.log(user.name(),"MONITOR_SETTINGS","","");
    }

    @PostMapping("/monitoring/alerts/{id}/ack")
    @ResponseStatus(NO_CONTENT)
    @Transactional
    void acknowledge(@RequestAttribute Access.User user,@PathVariable UUID id){
        user.lockAdmin(c.db);
        if(c.db.update("""
                update monitor_alerts set acknowledged=now(),acknowledged_by=?
                where id=? and acknowledged is null and resolved is null
                """,user.name(),id)==0){
            if(c.db.queryForList("select id from monitor_alerts where id=?",UUID.class,id).isEmpty())
                throw new ResponseStatusException(NOT_FOUND,"Meldung nicht gefunden.");
            throw new ResponseStatusException(CONFLICT,"Meldung bereits bestätigt oder behoben.");
        }
        c.log(user.name(),"ACK_ALERT","",id.toString());
    }
}
