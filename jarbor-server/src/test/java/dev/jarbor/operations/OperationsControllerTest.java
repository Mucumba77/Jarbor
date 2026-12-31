package dev.jarbor.operations;

import dev.jarbor.identity.Access;
import dev.jarbor.shared.AdminOnly;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.core.annotation.AnnotatedElementUtils;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class OperationsControllerTest {
    private static final Access.User ADMIN=new Access.User("admin","admin","","",null,UUID.randomUUID(),null);

    @Test void storageReadLockAndAdminGateFollowTheHttpHandler(){
        var gate=new StorageGate();
        int handlers=0;
        for(var bean:List.of(new BackupsController(null),new OperationsController(null,null),
                new StorageAdminController(null),new MonitoringController(null),new IntegrityController(null,null,null))){
            for(var method:bean.getClass().getDeclaredMethods()){
                if(!AnnotatedElementUtils.hasAnnotation(method,RequestMapping.class))continue;
                handlers++;
                var handler=new HandlerMethod(bean,method);
                var name=method.getName();
                boolean health=bean instanceof MonitoringController && name.equals("health");
                assertEquals(!health,handler.hasMethodAnnotation(AdminOnly.class),method.toString());
                boolean independent=bean instanceof MonitoringController
                        || bean instanceof OperationsController && name.equals("overview")
                        || bean instanceof StorageAdminController && Set.of("observe","apply").contains(name)
                        || bean instanceof IntegrityController && name.equals("apply");
                assertTrue(gate.preHandle(null,null,handler));
                try{
                    // A read lock cannot be upgraded to an exclusive lock on the request thread.
                    if(independent){
                        gate.enter();
                        gate.leave();
                    }else{
                        var busy=assertThrows(ResponseStatusException.class,gate::enter,method.toString());
                        assertEquals(409,busy.getStatusCode().value());
                    }
                }finally{gate.afterCompletion(null,null,handler,new Exception("Request failed"));}
                gate.enter();
                gate.leave();
            }
        }
        assertEquals(31,handlers);
    }

    @Test void integrityRejectsQueryParametersDuplicateKeysAndUnexpectedBodiesBeforeDispatch(){
        var integrity=mock(Integrity.class);
        var plan=mock(IntegrityPlan.class);
        var repair=mock(Repair.class);
        var controller=new IntegrityController(integrity,plan,repair);
        var query=new MockHttpServletRequest();
        query.setQueryString("unexpected=1");
        assertEquals(400,assertThrows(ResponseStatusException.class,()->controller.status(ADMIN,query))
                .getStatusCode().value());
        var duplicate=new MockHttpServletRequest();
        duplicate.setContent("{\"enabled\":true,\"enabled\":false}".getBytes(StandardCharsets.UTF_8));
        assertEquals(400,assertThrows(ResponseStatusException.class,()->controller.change(ADMIN,duplicate))
                .getStatusCode().value());
        var extra=new MockHttpServletRequest();
        extra.setContent("{\"confirm\":true}".getBytes(StandardCharsets.UTF_8));
        assertEquals(400,assertThrows(ResponseStatusException.class,()->controller.start(ADMIN,extra))
                .getStatusCode().value());
        verifyNoInteractions(integrity,plan,repair);
    }

    @Test void forwardedLivenessStillRequiresAnAdministrator(){
        var monitor=mock(Monitoring.class);
        var controller=new MonitoringController(new MonitoringAdmin(null,null,monitor,null,null,null));
        var request=new MockHttpServletRequest("GET","/api/v1/health/live");
        request.setRemoteAddr("127.0.0.1");
        request.setServerName("localhost");
        request.addHeader("X-Forwarded-For","192.0.2.1");
        var reader=new Access.User("reader","read","","",null,UUID.randomUUID(),null);
        assertEquals(403,assertThrows(ResponseStatusException.class,()->controller.health(request,null))
                .getStatusCode().value());
        assertEquals(403,assertThrows(ResponseStatusException.class,()->controller.health(request,reader))
                .getStatusCode().value());
        assertEquals(Map.of("status","up"),controller.health(request,ADMIN).getBody());
        verifyNoInteractions(monitor);
    }
}
