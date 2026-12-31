package dev.jarbor.artifacts;

import dev.jarbor.shared.Inputs;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;

class PropertiesTest {
    @Test void escapedSeparators(){
        var values=ArtifactProperties.parse("team=qa,ops|version=1.2;note=a\\,b\\=c\\|d\\;e\\\\f");
        assertEquals(List.of("a,b=c|d;e\\f"),values.get("note"));
        assertEquals(List.of("qa","ops"),values.get("team"));
        assertEquals(List.of("1.2"),values.get("version"));
    }
    @Test void rejectsAmbiguousAssignments(){
        for(String bad:List.of("","a=b|","=x","a=b\\","a=b\\x","a=b,b","a=x|a=y","a==b","a=b,,c","key=a;bad"))
            assertThrows(ResponseStatusException.class,()->ArtifactProperties.parse(bad),bad);
    }
    @Test void typedValuesOnly() throws Exception {
        for(String raw:List.of("{\"a\":[1]}","{\"a\":[null]}","{\"a\":[{}]}","{\"a\":[true]}","{\"a\":[]}","[]","{\"a\":[\" \"]}")){
            var data=Inputs.json.readTree(raw);
            assertThrows(ResponseStatusException.class,()->ArtifactProperties.validate(data));
        }
        assertThrows(ResponseStatusException.class,()->ArtifactProperties.value("\ud800"));
        assertDoesNotThrow(()->ArtifactProperties.value("Äöü 🧪"));
    }
    @Test void propertyDataStaysOutOfListResponses(){
        var item=new Storage.Item("demo","example.jar",1,"a","b","c","d",java.time.Instant.now(),
                "{\"team\":[\"review\"]}",UUID.randomUUID());
        assertEquals(List.of("review"),ArtifactProperties.read(item).get("team"));
        var result=Inputs.json.valueToTree(item);
        assertFalse(result.has("propertyJson"));
        assertFalse(result.has("propertyRevision"));
        assertFalse(result.toString().contains("review"));
    }
    @Test void exactClassifier(){
        var gav=Map.of("g","org.example","a","core","v","1.0");
        assertTrue(ArtifactSearch.matches("org/example/core/1.0/core-1.0.jar",gav));
        assertFalse(ArtifactSearch.matches("org/example/core/1.0.1/core-1.0.1.jar",gav));
        assertFalse(ArtifactSearch.matches("org/example/x/core/1.0/core-1.0.jar",gav));
        String path="org/example/core/1.0/core-1.0-tests.api.jar";
        assertTrue(ArtifactSearch.matches(path,Map.of("c","tests.api")));
        assertFalse(ArtifactSearch.matches(path,Map.of("c","tests")));
        assertTrue(ArtifactSearch.matches("org/example/core/1.0/core-1.0-bin.tar.gz",Map.of("c","bin")));
    }
    @Test void timestampedSnapshot(){
        var params=Map.of("c","sources","v","2.0-SNAPSHOT");
        var base="org/example/core/2.0-SNAPSHOT/";
        assertTrue(ArtifactSearch.matches(base+"core-2.0-20260101.120000-8-sources.jar",params));
        assertTrue(ArtifactSearch.matches(base+"core-2.0-SNAPSHOT-sources.jar",params));
        assertFalse(ArtifactSearch.matches(base+"other-2.0-SNAPSHOT-sources.jar",params));
        assertFalse(ArtifactSearch.matches(base+"maven-metadata.xml",params));
    }
}
