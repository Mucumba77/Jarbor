package dev.jarbor.webhooks;

import dev.jarbor.configuration.WebhookTarget;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;

class WebhookTest {
    @Test void onlyConfiguredHttpsAuthorityAndPlainPaths(){
        var hosts=List.of("ci.example.org:8443");
        String base="https://ci.example.org:8443";
        assertEquals("/job/v1",WebhookTarget.endpoint(base+"/job/v1",hosts).getPath());
        for(var invalid:List.of("http://ci.example.org:8443","https://ci.example.org","https://a@ci.example.org:8443",
                "https://ci.example.org.other:8443",base+"/job?secret=1",base+"/job#fragment",
                base+"/dir/../job",base+"/%2e%2e/job",base+"/job\n")){
            assertThrows(ResponseStatusException.class,()->WebhookTarget.endpoint(invalid,hosts));
        }
        assertThrows(ResponseStatusException.class,()->WebhookTarget.endpoint(base,List.of()));
    }

    @Test void signatureCoversTimestampIdentityAndExactUtf8(){
        var id=UUID.fromString("1b6bbda1-b587-4796-80be-f3eaa0783675");
        String key="test-only-fixture-key-0123456789";
        var value=WebhookSender.signature(key,1700000000,id,"Grüße");
        // Independent node:crypto HMAC over the receiver's byte sequence.
        assertEquals("sha256=a3bc3043ceef4bfe51f710ca82dbe0a496ce7fe3deb6e6485e5dea79fef7edb4",value);
        assertNotEquals(value,WebhookSender.signature(key,1700000001,id,"Grüße"));
        assertNotEquals(value,WebhookSender.signature(key,1700000000,UUID.randomUUID(),"Grüße"));
        assertNotEquals(value,WebhookSender.signature(key,1700000000,id,"Grüße\n"));
    }

    @Test void credentialsAreBoundToOneDestination(){
        var id=UUID.randomUUID();
        String url="https://ci.example.org/a";
        String context=Webhooks.context(id,"libs",url,"ca.pem");
        assertNotEquals(context,Webhooks.context(id,"libs",url+"b","ca.pem"));
        assertNotEquals(context,Webhooks.context(id,"libs",url,"other.pem"));
        assertNotEquals(context,Webhooks.context(id,"else",url,"ca.pem"));
        assertNotEquals(context,Webhooks.context(UUID.randomUUID(),"libs",url,"ca.pem"));
    }
}
