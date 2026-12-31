package dev.jarbor.analysis;

import dev.jarbor.shared.Inputs;
import tools.jackson.databind.node.ObjectNode;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

import static dev.jarbor.analysis.MavenResolution.*;
import static org.junit.jupiter.api.Assertions.*;

class ArtifactImpactTest {
    private static final Ref TARGET=new Ref("libs","org/base/1/base-1.pom","a".repeat(64));
    private static final Ref PROJECT=new Ref("apps","org/demo/1/demo-1.pom","b".repeat(64));
    private static ObjectNode batch(Ref... projects){
        var json=Inputs.json.createObjectNode();
        json.set("target",Inputs.json.valueToTree(TARGET));
        json.set("projects",Inputs.json.valueToTree(projects));
        return json;
    }
    @Test void orderAndConfigurationAreShared(){
        var body=batch(PROJECT,TARGET);
        var id=UUID.randomUUID();
        body.put("requestId",id.toString()).put("scope","runtime");
        body.putArray("profiles").add("night").add("!local");
        body.putObject("properties").put("region","west");
        var parsed=ArtifactImpact.batch(body);
        assertEquals(id,parsed.id());
        assertEquals(List.of(PROJECT,TARGET),parsed.requests().stream().map(Request::project).toList());
        parsed.requests().forEach(q->{
            assertEquals("runtime",q.scope());
            assertEquals(List.of("night","!local"),q.profiles());
            assertEquals(Map.of("region","west"),q.properties());
        });
    }
    @Test void rejectsAmbiguousOrInvalidBatches(){
        var changed=new Ref(PROJECT.repo(),PROJECT.path(),"c".repeat(64));
        for(var body:List.of(batch(),batch(PROJECT,changed),batch(PROJECT).put("project","extra"),
                batch(PROJECT).put("requestId","0-0-0-0-0"),batch(PROJECT).put("scope","everything"),
                batch(new Ref("repo","org/demo/1/demo-1-test.pom",PROJECT.sha256())))){
            var error=assertThrows(ResponseStatusException.class,()->ArtifactImpact.batch(body));
            assertEquals(400,error.getStatusCode().value());
        }
    }
    private static ArtifactImpact.Result model(String status,Ref source){
        var q=ArtifactImpact.batch(batch(PROJECT)).requests().getFirst();
        var pom=new Pom(source.repo(),source.path(),source.sha256(),"org","base","1");
        return ArtifactImpact.result(q,new Report(status,null,null,List.of(),List.of(),List.of(),0,List.of(),List.of(pom),List.of(),null));
    }
    @Test void exactModelInputCountsEvenOutsideClasspath(){
        assertEquals("model",model("absent",TARGET).status());
        assertTrue(model("absent",TARGET).match());
        assertFalse(model("absent",new Ref("other",TARGET.path(),TARGET.sha256())).match());
        assertFalse(model("absent",new Ref("libs",TARGET.path(),PROJECT.sha256())).match());
        assertFalse(model("incomplete",TARGET).match());
    }
    @Test void cancelledRunRejectsFurtherWork(){
        var run=new Run();
        run.cancel();
        run.cancel();
        assertEquals(409,assertThrows(ResponseStatusException.class,run::check).getStatusCode().value());
    }
}
