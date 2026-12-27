package dev.depot;

import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;

class MavenCoordinatesTest {
    @Test void classifierAndCompoundExtension(){
        String path="de/firma/core/1.0/core-1.0-linux.x64.tar.gz";
        var parsed=MavenCoordinates.of(path);
        assertEquals(new MavenCoordinates("de.firma","core","1.0","linux.x64","tar.gz"),parsed);
        assertEquals("de/firma/core/1.0/core-1.0.pom",parsed.pom(path));
    }
    @Test void timestampRetainedForPomOnly(){
        String root="de/firma/core/1.0-SNAPSHOT/core-1.0-20251127.070003-42";
        var parsed=MavenCoordinates.of(root+"-sources.jar");
        assertEquals(new MavenCoordinates("de.firma","core","1.0-SNAPSHOT","sources","jar"),parsed);
        assertEquals(root+".pom",parsed.pom(root+"-sources.jar"));
        assertEquals("",MavenCoordinates.of(root+".pom").classifier());
    }
    @Test void excludesLooseFilesAndMetadata(){
        for(String path:List.of("README","org/acme/x/1/x-1-.jar","org/acme/x/1/x-2.jar",
                "org/acme/x/1-SNAPSHOT/x-1-20251127.070003-42oops.jar",
                "org/acme/x/1-SNAPSHOT/maven-metadata.xml","org/acme/x/1-SNAPSHOT/y.jar"))
            assertEquals("{}",MavenCoordinates.json(path),path);
    }
    @Test void fragmentsUseIndependentFields(){
        var filters=MavenCoordinates.fragments(" : PoRt : : : tar.gz");
        assertEquals(Map.of("artifactId","PoRt","extension","tar.gz"),filters);
        var args=new ArrayList<Object>();
        MavenCoordinates.condition(filters,false,args);
        assertEquals(List.of("%port%","tar.gz"),args);
        assertEquals("%foo!_!!1!%\\%",MavenCoordinates.contains("FOO_!1%\\"));
        args.clear();
        MavenCoordinates.condition(filters,true,args);
        assertEquals(List.of("PoRt","{\"artifactId\":\"PoRt\",\"extension\":\"tar.gz\"}"),args);
    }
    @Test void invalidFiltersAreBadRequests(){
        for(String q:List.of("::::","a:b:c:d:e:f",":a/b","::::.jar",":x%","x:"+"a".repeat(513))){
            var error=assertThrows(ResponseStatusException.class,()->MavenCoordinates.condition(
                    MavenCoordinates.fragments(q),false,new ArrayList<>()),q);
            assertEquals(400,error.getStatusCode().value());
        }
    }
    @Test void staleSnapshotOwnerAndPlainSnapshotFallback(){
        var group=new Catalog.Repo("v","virtual","both","",List.of("r"),false,0,0,true,1,null,"",UUID.randomUUID());
        var member=new Catalog.Repo("r","remote","both","",List.of(),false,0,0,true,1,null,"",UUID.randomUUID());
        String prefix="g/a/1-SNAPSHOT/a-1-";
        var fresh=new Resolver.Hit(null,null,false);
        var result=Resolver.choose(group,prefix+"20251127.070003-42.jar",List.of(member),
                (r,f)->f.endsWith(".xml")?new Resolver.Hit(null,null,true):fresh);
        assertTrue(result.getFirst().stale());
        assertEquals(List.of(fresh),Resolver.choose(group,prefix+"SNAPSHOT.jar",List.of(member),
                (r,f)->f.endsWith(".xml")?null:fresh));
    }
}
