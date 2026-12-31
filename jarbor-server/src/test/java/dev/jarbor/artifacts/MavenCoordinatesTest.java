package dev.jarbor.artifacts;

import dev.jarbor.artifactmodel.MavenCoordinates;
import dev.jarbor.repositories.Catalog;
import java.util.*;
import org.junit.jupiter.api.Test;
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
            assertEquals("{}",CoordinateSearch.json(path),path);
    }
    @Test void staleSnapshotOwnerAndPlainSnapshotFallback(){
        var group=new Catalog.Repo("v","virtual","both","",List.of("r"),false,0,0,true,1,null,"",UUID.randomUUID());
        var member=new Catalog.Repo("r","remote","both","",List.of(),false,0,0,true,1,null,"",UUID.randomUUID());
        String prefix="g/a/1-SNAPSHOT/a-1-";
        var fresh=new CachedResolver.Hit(null,null,false);
        var result=CachedResolver.choose(group,prefix+"20251127.070003-42.jar",List.of(member),
                (r,f)->f.endsWith(".xml")?new CachedResolver.Hit(null,null,true):fresh);
        assertTrue(result.getFirst().stale());
        assertEquals(List.of(fresh),CachedResolver.choose(group,prefix+"SNAPSHOT.jar",List.of(member),
                (r,f)->f.endsWith(".xml")?null:fresh));
    }
    @Test void snapshotOwnerCannotFallThroughButReleaseMetadataMergesInMemberOrder(){
        var group=new Catalog.Repo("v","virtual","both","",List.of("a","b"),false,0,0,true,1,null,"",UUID.randomUUID());
        var members=group.members().stream().map(key->new Catalog.Repo(key,"remote","both","",
                List.of(),false,0,0,true,1,null,"",UUID.randomUUID())).toList();
        var first=new CachedResolver.Hit(null,null,false);
        var second=new CachedResolver.Hit(null,null,true);
        var missing=CachedResolver.choose(group,"g/a/1-SNAPSHOT/a-1-20251127.070003-42.jar",members,(repo,path)->{
            assertEquals("a",repo.key(),"A missing classifier must not be fetched from another snapshot");
            return path.endsWith(".xml")?first:null;
        });
        assertTrue(missing.isEmpty());
        assertEquals(List.of(first,second),CachedResolver.choose(group,"g/a/maven-metadata.xml",members,
                (repo,path)->repo.key().equals("a")?first:second));
    }
}
