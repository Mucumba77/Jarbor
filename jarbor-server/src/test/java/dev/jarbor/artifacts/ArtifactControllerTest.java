package dev.jarbor.artifacts;

import dev.jarbor.identity.Access;
import dev.jarbor.identity.Rights;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.server.ResponseStatusException;
import static java.nio.charset.StandardCharsets.UTF_8;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class ArtifactControllerTest {
    private final Access.User actor=new Access.User("tester","deploy","","",new Rights("deploy",List.of()),UUID.randomUUID(),null);

    @Test void forwardsGavcHeadersAndRootWithoutLosingRepeatedParameters(){
        var service=mock(ArtifactSearch.class);
        var controller=new ArtifactSearchController(service);
        var request=new MockHttpServletRequest("GET","/artifactory/api/search/gavc");
        request.setServerName("repo.example");
        request.addHeader("X-Result-Detail","info");
        request.addParameter("a","sample");
        var filters=Map.of("a","sample");
        controller.search(actor,filters,request);
        verify(service).exact(actor,filters,true,List.of("info"),true,"http://repo.example/artifactory");

        request.addParameter("a","another");
        var search=new ArtifactSearchController(new ArtifactSearch(null));
        var invalid=assertThrows(ResponseStatusException.class,()->search.search(actor,filters,request));
        assertEquals(400,invalid.getStatusCode().value());
    }

    @Test void searchRangeIsCheckedBeforeRepeatedFields(){
        var controller=new ArtifactQueryController(new ArtifactSearch(null));
        var request=new MockHttpServletRequest("GET","/api/v1/artifacts");
        request.addParameter("q","a","b");
        var filters=Map.of("q","a");
        var range=assertThrows(ResponseStatusException.class,()->controller.artifacts(actor,filters,request,0,201));
        assertEquals(400,range.getStatusCode().value());
        assertEquals("Ungültiger Suchbereich",range.getReason());
        var repeated=assertThrows(ResponseStatusException.class,()->controller.modules(actor,filters,request,0,10));
        assertEquals(400,repeated.getStatusCode().value());
        assertEquals("Suchfelder nur einmal angeben.",repeated.getReason());
    }

    @Test void ambiguousJsonAndRecursiveEditsNeverEnterThePropertyTransaction(){
        var service=mock(ArtifactProperties.class);
        var controller=new ArtifactPropertiesController(service);
        var request=new MockHttpServletRequest("PUT","/api/v1/artifacts/properties");
        request.setContent("{\"repo\":\"a\",\"repo\":\"b\"}".getBytes(UTF_8));
        assertEquals(400,assertThrows(ResponseStatusException.class,()->controller.replace(actor,request))
                .getStatusCode().value());
        var patch=new MockHttpServletRequest("DELETE","/artifactory/api/storage/lib/file.jar");
        patch.addParameter("properties","team");
        patch.addParameter("recursive","1");
        assertEquals(400,assertThrows(ResponseStatusException.class,()->controller.patch(actor,"lib","/file.jar",patch))
                .getStatusCode().value());
        verifyNoInteractions(service);
        patch.setParameter("recursive","0");
        controller.patch(actor,"lib","/file.jar",patch);
        verify(service).patch(actor,"lib","/file.jar","team",false);
    }
}
