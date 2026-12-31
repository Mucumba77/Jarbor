package dev.jarbor.artifacts;

import dev.jarbor.artifactmodel.ArtifactPath;
import dev.jarbor.identity.Access;
import dev.jarbor.identity.Rights;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;

class ArtifactTest {
    private static final String JAR="com/firma/portal/api/1.0/api-1.0.jar";

    @Test void recognizesMavenLayout(){
        var v=ArtifactPath.version(JAR);
        assertEquals("com.firma.portal:api:1.0",v.coordinates());
        assertEquals("com/firma/portal/api/maven-metadata.xml",v.index());
        assertEquals(v,ArtifactPath.version("com/firma/portal/api/1.0/api-1.0-sources.jar"));
        assertEquals("com.firma:demo:1.0-SNAPSHOT",
                ArtifactPath.version("com/firma/demo/1.0-SNAPSHOT/demo-1.0-20260101.120000-1.jar").coordinates());
        assertNull(ArtifactPath.version("com/firma/portal/api/1.0/notes.txt"));
        assertNull(ArtifactPath.version("README.md"));
        assertNull(ArtifactPath.version("com/firma/portal/api/maven-metadata.xml"));
    }

    @Test void removeIsSeparateAndPersonal(){
        var erase=new Rights.Rule(UUID.randomUUID(),"user","test","libs","com/firma","remove");
        var grants=new Rights("scoped",List.of(erase));
        var user=new Access.User("test","scoped","","",grants,UUID.randomUUID(),null);
        assertTrue(grants.read("libs",JAR));
        assertTrue(user.remove("libs",JAR));
        assertFalse(user.remove("libs",JAR.replace("firma","firma2")));
        assertFalse(user.writable("libs"));
        assertFalse(grants.publish("libs",JAR));
        assertThrows(ResponseStatusException.class,()->user.checkPut("libs",JAR));
        assertFalse(grants.replace("libs",JAR));
        var token=new Access.User("ci","deploy","","",grants,null,UUID.randomUUID());
        assertFalse(token.remove("libs",JAR));
        assertFalse(new Rights("deploy",List.of()).remove("libs",JAR));
        assertTrue(new Rights("admin",List.of()).remove("libs",JAR));
    }

    @Test void publishingAndReplacementNeverGrantRemoval(){
        for(String level:List.of("read","deploy","overwrite")){
            var rights=new Rights("scoped",List.of(new Rights.Rule(UUID.randomUUID(),"group","team","libs","",level)));
            assertFalse(rights.remove("libs",JAR));
            assertFalse(rights.remove("libs",null));
        }
    }

    @Test void wholeVersionPreservesEveryPath(){
        var move=new ArtifactOperations.Request("move","libs",JAR,"version","other",JAR,null,null);
        assertTrue(move.removes());
        assertTrue(move.transfers());
        String pom=JAR.replace(".jar",".pom");
        assertEquals(pom,move.destination(pom));
        var copy=new ArtifactOperations.Request("copy","libs",JAR,"file","other","renamed.jar",null,null);
        assertEquals("renamed.jar",copy.destination(JAR));
        assertFalse(copy.removes());
    }
}
