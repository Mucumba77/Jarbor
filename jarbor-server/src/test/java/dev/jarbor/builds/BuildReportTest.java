package dev.jarbor.builds;

import dev.jarbor.shared.Inputs;
import dev.jarbor.identity.Access;
import java.io.IOException;
import java.util.UUID;
import tools.jackson.databind.node.ObjectNode;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class BuildReportTest {
    private static ObjectNode report(){
        var data=Inputs.json.createObjectNode().put("name","lib").put("number","01+release");
        data.putArray("artifacts").addObject().put("repo","staging").put("path","com/example/lib/1/lib-1.jar")
                .put("sha256","A".repeat(64)).put("module","com.example:lib:1");
        return data;
    }
    @Test void onlyStructuredIdentifiersSurvive(){
        var input=report().put("actor","fake").put("environment","untrusted");
        var result=BuildReport.parse(input);
        assertEquals("01+release",result.number());
        assertEquals("a".repeat(64),result.files().getFirst().sha256());
        assertFalse(result.toString().contains("fake"));
        assertFalse(result.toString().contains("untrusted"));
    }
    @Test void noMetadataSidecarsOrTraversal(){
        for(String bad:new String[]{"../lib.jar","/file.jar","a//b","a/b.jar.sha256","maven-metadata.xml","a/maven-metadata.xml"}){
            var input=report();
            ((ObjectNode)input.get("artifacts").get(0)).put("path",bad);
            assertThrows(ResponseStatusException.class,()->BuildReport.parse(input));
        }
    }
    @Test void duplicateOutputPathsCannotMergeAcrossRepositories(){
        var input=report();
        var copy=((ObjectNode)input.path("artifacts").get(0)).deepCopy().put("repo","other");
        input.withArray("artifacts").add(copy);
        assertThrows(ResponseStatusException.class,()->BuildReport.parse(input));
    }
    @Test void independentModulesCanReferenceTheSameDependency(){
        var input=report();
        var file=((ObjectNode)input.path("artifacts").get(0)).deepCopy().put("repo","dep");
        var entries=input.putArray("dependencies");
        entries.add(file);
        entries.add(file.deepCopy().put("module","another"));
        assertEquals(3,BuildReport.parse(input).files().size());
        entries.add(file);
        assertThrows(ResponseStatusException.class,()->BuildReport.parse(input));
    }
    @Test void boundedStrictJson(){
        var builds=mock(Builds.class);
        var info=mock(BuildInfo.class);
        var nativeApi=new BuildController(builds,mock(BuildPromotion.class));
        var adapter=new BuildInfoApi(info);
        var user=new Access.User("qa","admin","","",null,UUID.randomUUID(),null);
        var req=new MockHttpServletRequest();
        for(String json:new String[]{"[]","{} {}","{\"name\":1,\"name\":2}",""}){
            req.setContent(json.getBytes(StandardCharsets.UTF_8));
            assertEquals(400,assertThrows(ResponseStatusException.class,()->nativeApi.publish(user,req)).getStatusCode().value());
            req.setContent(json.getBytes(StandardCharsets.UTF_8));
            assertEquals(400,assertThrows(ResponseStatusException.class,()->adapter.upload(user,req)).getStatusCode().value());
        }
        req.setContent(new byte[2097153]);
        assertEquals(413,assertThrows(ResponseStatusException.class,()->nativeApi.publish(user,req)).getStatusCode().value());
        req.setContent(new byte[2097153]);
        assertEquals(413,assertThrows(ResponseStatusException.class,()->adapter.upload(user,req)).getStatusCode().value());
        req.setQueryString("project=unknown");
        req.setContent(new byte[2097153]);
        assertEquals(400,assertThrows(ResponseStatusException.class,()->adapter.upload(user,req)).getStatusCode().value());
        verifyNoInteractions(builds,info);
    }

    @Test void releaseMutationRequiresAdminBeforeReadingAndDispatchesToTheRightService() throws IOException {
        var checks=mock(ReleaseChecks.class);
        var api=new ReleaseController(checks);
        var admin=new Access.User("qa","admin","","",null,UUID.randomUUID(),null);
        var reader=new Access.User("qa","read","","",null,UUID.randomUUID(),null);
        var id=UUID.randomUUID();
        var req=new MockHttpServletRequest();
        req.setContent("[]".getBytes(StandardCharsets.UTF_8));
        assertEquals(403,assertThrows(ResponseStatusException.class,()->api.scan(reader,id,req)).getStatusCode().value());
        assertEquals(403,assertThrows(ResponseStatusException.class,()->api.decide(reader,id,req)).getStatusCode().value());
        assertEquals(400,assertThrows(ResponseStatusException.class,()->api.scan(admin,id,req)).getStatusCode().value());
        verifyNoInteractions(checks);
        var scan=Inputs.json.createObjectNode().put("revision","missing");
        var decision=Inputs.json.createObjectNode().put("blockReason","qa");
        req.setContent(Inputs.json.writeValueAsBytes(scan));
        api.scan(admin,id,req);
        req.setContent(Inputs.json.writeValueAsBytes(decision));
        api.decide(admin,id,req);
        verify(checks).scan(admin,id,scan);
        verify(checks).decide(admin,id,decision);
        verifyNoMoreInteractions(checks);
    }
}
