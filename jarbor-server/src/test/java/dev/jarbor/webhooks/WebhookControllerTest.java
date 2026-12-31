package dev.jarbor.webhooks;

import dev.jarbor.identity.Access;
import dev.jarbor.identity.Rights;
import dev.jarbor.shared.Inputs;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.server.ResponseStatusException;
import static java.nio.charset.StandardCharsets.UTF_8;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class WebhookControllerTest {
    private static Access.User actor(String role){
        return new Access.User("tester",role,"","",new Rights(role,List.of()),UUID.randomUUID(),null);
    }

    @Test void authorizationAndStrictJsonDecodingPrecedeServiceInvocation() throws Exception {
        var service=mock(WebhookManagement.class);
        var controller=new WebhookController(service);
        var admin=actor("admin");
        var request=new MockHttpServletRequest("POST","/api/v1/webhooks");
        request.setContent(new byte[2*1024*1024+1]);
        assertEquals(403,assertThrows(ResponseStatusException.class,()->controller.create(actor("read"),request))
                .getStatusCode().value());
        assertEquals(413,assertThrows(ResponseStatusException.class,()->controller.create(admin,request))
                .getStatusCode().value());
        var id=UUID.randomUUID();
        var change=new MockHttpServletRequest("PUT","/api/v1/webhooks/"+id);
        change.setContent("{\"enabled\":true,\"enabled\":false}".getBytes(UTF_8));
        assertEquals(400,assertThrows(ResponseStatusException.class,()->controller.toggle(admin,id,change))
                .getStatusCode().value());
        verifyNoInteractions(service);
        change.setContent("{\"enabled\":false}".getBytes(UTF_8));
        controller.toggle(admin,id,change);
        verify(service).toggle(admin,id,Inputs.json.createObjectNode().put("enabled",false));
    }
}
