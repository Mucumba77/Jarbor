package dev.jarbor.analysis;

import dev.jarbor.identity.Access;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class AnalysisControllerTest {
    private final ArtifactComparison comparison=mock(ArtifactComparison.class);
    private final ArtifactUsage usage=mock(ArtifactUsage.class);
    private final AnalysisController api=new AnalysisController(comparison,usage,mock(Dependencies.class),mock(MavenResolution.class));
    private final Access.User user=new Access.User("qa","read","","",null,UUID.randomUUID(),null);
    private final String base="a".repeat(64),target="b".repeat(64);

    @Test void comparisonDownloadUsesSamePayloadAndOnlyChangesDisposition(){
        var result=new ArtifactComparison.Comparison(null,null,"upgrade",false,2,List.of(),List.of());
        when(comparison.compare(user,"one","a",base,"two","b",target)).thenReturn(result);
        for(var suffix:List.of("",".json")){
            var request=new MockHttpServletRequest("GET","/api/v1/artifacts/compare"+suffix);
            var response=api.compare(user,request,"one","a",base,"two","b",target);
            assertSame(result,response.getBody());
            assertEquals(MediaType.APPLICATION_JSON,response.getHeaders().getContentType());
            assertEquals(suffix.isEmpty()?null:"attachment; filename=\"depot-maven-compare.json\"",
                    response.getHeaders().getFirst(HttpHeaders.CONTENT_DISPOSITION));
        }
    }

    @Test void duplicateOrUnknownParametersFailBeforeLookup(){
        var request=new MockHttpServletRequest();
        request.addParameter("repo","one");
        request.addParameter("repo","two");
        assertEquals(400,assertThrows(ResponseStatusException.class,()->api.usage(user,request,
                "one","a",base,null,null,"",0,10)).getStatusCode().value());
        assertEquals(400,assertThrows(ResponseStatusException.class,()->api.compare(user,request,
                "one","a",base,"two","b",target)).getStatusCode().value());
        var unknown=new MockHttpServletRequest();
        unknown.addParameter("otherRepo","two");
        assertEquals(400,assertThrows(ResponseStatusException.class,()->api.pomSource(user,unknown,
                "one","a",base)).getStatusCode().value());
        verifyNoInteractions(comparison,usage);
    }
}
