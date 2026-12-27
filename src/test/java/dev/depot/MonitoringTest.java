package dev.depot;

import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.*;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class MonitoringTest {
    private static final Instant NOW=Instant.parse("2026-01-01T10:00:00Z");
    @Test void historyUsesAlignedIntervalsAndExplicitGaps(){
        for(var name:List.of("1h","24h","7d","30d")){
            var range=MonitoringHistory.Range.parse(name);
            var now=NOW.plusSeconds(17);
            long first=range.start(now),last=first+(long)(range.count()-1)*range.step();
            assertEquals(0,first%range.step());
            assertTrue(last<=now.getEpochSecond() && last+range.step()>now.getEpochSecond());
            assertEquals(first+range.step(),range.start(Instant.ofEpochSecond(last+range.step())));
            var realZero=new MonitoringHistory.Point(Instant.ofEpochSecond(last),1,null,0d,0d,0d,0L,0L,0);
            var rows=range.fill(now,Map.of(last,realZero));
            assertEquals(range.count(),rows.size());
            assertEquals(realZero,rows.getLast());
            assertNull(rows.getFirst().requests5m());
            assertEquals(0,rows.getFirst().samples());
            assertEquals(Instant.ofEpochSecond(first),rows.getFirst().time());
        }
        assertThrows(ResponseStatusException.class,()->MonitoringHistory.Range.parse("31d"));
    }

    @Test void optionalLimitsIgnoreUnavailableMetricsAndRespectExactBoundaries(){
        assertFalse(Monitoring.exceeded(null,1));
        assertFalse(Monitoring.exceeded(100,0));
        assertFalse(Monitoring.exceeded(99.999,100));
        assertTrue(Monitoring.exceeded(100,100));
        assertTrue(Monitoring.exceeded(1000000001L,1000000000));
        assertNull(Monitoring.percent(0,0));
        assertEquals(50d,Monitoring.percent(Long.MAX_VALUE/2,Long.MAX_VALUE),1e-8);
    }

    @Test void requestsAndErrorsShareTheSameFiveMinuteWindow(){
        var traffic=new Traffic();
        traffic.record(NOW,null,200,"a","api","GET",1);
        traffic.record(NOW,null,503,"b","api","GET",1);
        traffic.record(NOW.plusSeconds(1),null,404,"c","api","GET",1);
        assertEquals(new Traffic.Window(2,1),traffic.recent(NOW));
        assertEquals(new Traffic.Window(3,1),traffic.recent(NOW.plusSeconds(299)));
        assertEquals(new Traffic.Window(1,0),traffic.recent(NOW.plusSeconds(300)));
        assertEquals(new Traffic.Window(0,0),traffic.recent(NOW.plusSeconds(301)));
    }
    @Test void thresholdsDoNotRoundUpOrOverflow(){
        assertFalse(Monitoring.reached(100,0,50));
        assertFalse(Monitoring.reached(3074,6149,50));
        assertTrue(Monitoring.reached(3074,6148,50));
        assertFalse(Monitoring.reached(Long.MAX_VALUE-1,Long.MAX_VALUE,100));
        assertTrue(Monitoring.reached(Long.MAX_VALUE,Long.MAX_VALUE,100));
    }

    @Test void rollingWindowsExpireWhileIdle(){
        var traffic=new Traffic();
        traffic.record(NOW,null,503,"a","api","GET",1);
        traffic.record(NOW.plusSeconds(1),null,500,"b","api","GET",3);
        assertEquals(2,traffic.recent(NOW.plusSeconds(299)).failures());
        assertEquals(1,traffic.recent(NOW.plusSeconds(300)).failures());
        assertEquals(0,traffic.recent(NOW.plusSeconds(301)).failures());
        var snapshot=traffic.snapshot(NOW.plusSeconds(3599),Set.of());
        assertEquals(60,snapshot.series().size());
        assertEquals(2,snapshot.series().getFirst().errors5xx());
        var next=traffic.snapshot(NOW.plusSeconds(3600),Set.of());
        assertEquals(0,next.series().stream().mapToLong(Traffic.Minute::requests).sum());
        assertEquals(2L,next.totals().get("errors5xx"));
    }

    @Test void boundedErrorsAndOnlyKnownMethods(){
        var traffic=new Traffic();
        for(int i=0;i<220;i++) traffic.record(NOW,null,404,"id"+i,"maven","private-marker",0);
        var errors=traffic.snapshot(NOW,Set.of()).errors();
        assertEquals(200,errors.size());
        assertEquals("id219",errors.getFirst().requestId());
        assertEquals("id20",errors.getLast().requestId());
        assertTrue(errors.stream().allMatch(e->e.method().equals("OTHER") && e.repo().isEmpty()));
    }

    @Test void zeroByteDownloadsAndIndependentRepositoryInstances(){
        var traffic=new Traffic();
        var first=UUID.randomUUID();
        var next=UUID.randomUUID();
        traffic.record(NOW,new Traffic.Route(first,"libs",0,-1),200,"id","maven","GET",3);
        assertEquals(1,traffic.totals().get("downloads"));
        assertEquals(0,traffic.totals().get("sentBytes"));
        traffic.forget(first);
        assertEquals(0,traffic.snapshot(NOW,Set.of(next)).repositories().get(next).get("downloads"));
        assertEquals(1,traffic.totals().get("downloads"));
    }

    @Test void pollingCannotExtendAnIdleSession(){
        var req=new MockHttpServletRequest("GET","/api/v1/monitoring/summary");
        var session=new MockHttpSession();
        var revision=UUID.randomUUID();
        session.setAttribute("revision",revision);
        session.setMaxInactiveInterval(60);
        req.setSession(session);
        long now=session.getCreationTime();
        assertEquals(revision,Accounts.activeRevision(req,now+59000));
        req.setRequestURI("/api/v1/monitoring");
        assertNull(Accounts.activeRevision(req,now+60000));
        assertTrue(session.isInvalid());
    }
    @Test void activeSessionSurvivesBeyondTheInitialInterval(){
        var req=new MockHttpServletRequest("PUT","/api/v1/monitoring/settings");
        var session=new MockHttpSession();
        var revision=UUID.randomUUID();
        session.setAttribute("revision",revision);
        session.setMaxInactiveInterval(60);
        req.setSession(session);
        long now=session.getCreationTime();
        assertEquals(revision,Accounts.activeRevision(req,now+59000));
        req.setMethod("GET");
        req.setRequestURI("/api/v1/monitoring");
        assertEquals(revision,Accounts.activeRevision(req,now+61000));
        assertNull(Accounts.activeRevision(req,now+119000));
    }

    @Test void allAutomaticReadsRespectTheLastUserAction(){
        var req=new MockHttpServletRequest("GET","/api/v1/overview");
        var session=new MockHttpSession();
        var revision=UUID.randomUUID();
        session.setAttribute("revision",revision);
        session.setMaxInactiveInterval(60);
        req.setSession(session);
        long start=session.getCreationTime();
        assertEquals(revision,Accounts.activeRevision(req,start+30000));
        // A delayed request must not move the activity timestamp backwards.
        assertEquals(revision,Accounts.activeRevision(req,start+10000));
        for(String path:List.of("backups","monitoring","monitoring/summary","monitoring/metrics","monitoring/history","maintenance")){
            req.setRequestURI("/api/v1/"+path);
            assertEquals(revision,Accounts.activeRevision(req,start+89999));
        }
        req.setRequestURI("/api/v1/overview");
        assertNull(Accounts.activeRevision(req,start+90000));
        assertTrue(session.isInvalid());
    }

    @Test void absentSessionIsNotCreatedByPolling(){
        var req=new MockHttpServletRequest("GET","/api/v1/monitoring/summary");
        assertNull(Accounts.activeRevision(req,System.currentTimeMillis()));
        assertNull(req.getSession(false));
    }

    @Test void localLivenessDoesNotDependOnDatabaseOrStore(){
        var monitor=mock(Monitoring.class);
        var controller=new MonitoringController(monitor,null);
        var request=new MockHttpServletRequest("GET","/api/v1/health/live");
        request.setRemoteAddr("127.0.0.1");
        request.setServerName("localhost");
        assertEquals(Map.of("status","up"),controller.health(request,null).getBody());
        verifyNoInteractions(monitor);
        request.setRequestURI("/api/v1/health/ready");
        when(monitor.probe()).thenReturn(new Monitoring.Health(null,true,1,1),
                new Monitoring.Health(0.1,false,0,1),new Monitoring.Health(0.1,true,1,1));
        for(int i=0;i<2;i++){
            var result=controller.health(request,null);
            assertEquals(503,result.getStatusCode().value());
            assertEquals(Map.of("status","down"),result.getBody());
        }
        assertEquals(Map.of("status","up"),controller.health(request,null).getBody());
    }

    @Test void onlyAdminsCanRequestTheReducedPrometheusSample(){
        var monitor=mock(Monitoring.class);
        var controller=new MonitoringController(monitor,null);
        var reader=new Access.User("reader","read","","",null,UUID.randomUUID(),null);
        assertEquals(403,assertThrows(ResponseStatusException.class,()->controller.metrics(reader)).getStatusCode().value());
        verifyNoInteractions(monitor);
        var traffic=new Traffic();
        traffic.record(NOW,null,503,"id","api","GET",1);
        traffic.record(NOW,new Traffic.Route(UUID.randomUUID(),"libs",42,-1),200,"id2","maven","GET",2);
        assertEquals(traffic.snapshot(NOW,Set.of()).totals(),traffic.totals());
        Map<String,Object> sample=new HashMap<>(traffic.totals());
        sample.put("ready",true);
        sample.put("cpuPercent",null);
        when(monitor.dashboard(false)).thenReturn(sample);
        var admin=new Access.User("admin","admin","","",null,UUID.randomUUID(),null);
        var metrics=controller.metrics(admin);
        verify(monitor).dashboard(false);
        verify(monitor,never()).dashboard(true);
        assertTrue(metrics.contains("depot_http_requests_total 2\n"));
        assertTrue(metrics.contains("depot_http_errors_5xx_total 1\n"));
        assertTrue(metrics.contains("depot_sent_bytes_total 42\n"));
        assertFalse(metrics.contains("depot_process_cpu_percent"));
    }
}
