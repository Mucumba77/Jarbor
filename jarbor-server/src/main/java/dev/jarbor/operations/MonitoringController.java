package dev.jarbor.operations;

import dev.jarbor.identity.Access;
import dev.jarbor.shared.AdminOnly;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import tools.jackson.databind.JsonNode;
import static org.springframework.http.HttpStatus.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1")
@WithoutStorageReadLock
class MonitoringController {
    private final MonitoringAdmin monitor;

    MonitoringController(MonitoringAdmin monitor){this.monitor=monitor;}

    @GetMapping({"/health/live","/health/ready"})
    ResponseEntity<Map<String,String>> health(HttpServletRequest request,@AuthenticationPrincipal Access.User user){
        boolean up=monitor.health(user,Access.local(request),request.getRequestURI().equals("/api/v1/health/live"));
        return ResponseEntity.status(up?OK:SERVICE_UNAVAILABLE).body(Map.of("status",up?"up":"down"));
    }

    @AdminOnly
    @GetMapping("/monitoring")
    Map<String,Object> dashboard(@AuthenticationPrincipal Access.User user){
        return monitor.dashboard(user);
    }

    @AdminOnly
    @PostMapping("/monitoring/index")
    @ResponseStatus(NO_CONTENT)
    void index(@AuthenticationPrincipal Access.User user,@RequestBody JsonNode body){
        monitor.index(user,body);
    }

    @AdminOnly
    @GetMapping("/monitoring/summary")
    Monitoring.Summary summary(@AuthenticationPrincipal Access.User user){
        return monitor.summary(user);
    }

    @AdminOnly
    @GetMapping("/monitoring/history")
    MonitoringHistory.History history(@AuthenticationPrincipal Access.User user,HttpServletRequest request){
        return monitor.history(user,request.getParameterValues("range"));
    }

    @AdminOnly
    @GetMapping(value="/monitoring/metrics",produces="text/plain;version=0.0.4;charset=UTF-8")
    String metrics(@AuthenticationPrincipal Access.User user){
        return monitor.metrics(user);
    }

    @AdminOnly
    @PutMapping("/monitoring/settings")
    @ResponseStatus(NO_CONTENT)
    void settings(@AuthenticationPrincipal Access.User user,@RequestBody JsonNode body){
        monitor.settings(user,body);
    }

    @AdminOnly
    @PostMapping("/monitoring/alerts/{id}/ack")
    @ResponseStatus(NO_CONTENT)
    void acknowledge(@AuthenticationPrincipal Access.User user,@PathVariable UUID id){
        monitor.acknowledge(user,id);
    }
}
