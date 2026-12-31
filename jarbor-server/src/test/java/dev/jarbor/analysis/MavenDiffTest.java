package dev.jarbor.analysis;

import dev.jarbor.artifactmodel.Checksums;
import dev.jarbor.artifactmodel.MavenCoordinates;
import dev.jarbor.artifacts.ObjectFiles;
import dev.jarbor.artifacts.Storage;
import java.io.IOException;
import java.nio.file.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import static dev.jarbor.analysis.PomModel.Edge;
import static org.junit.jupiter.api.Assertions.*;

class MavenDiffTest {
    private static Edge edge(String version){
        return new Edge("org.example","api",version,"compile","jar","",false,false,List.of());
    }

    @Test void orderIsMavenOrderOfTargetRatherThanTimestampOrText(){
        assertEquals("higher",MavenDiff.order("1.9","1.10"));
        assertEquals("lower",MavenDiff.order("1.0","1.0-rc1"));
        assertEquals("equal",MavenDiff.order("1.0","1.0.0"));
        assertEquals("equal",MavenDiff.order("2-SNAPSHOT","2-SNAPSHOT"));
        assertEquals("lower",MavenDiff.order("2","2-SNAPSHOT"));
    }

    @Test void propertiesPreserveActualValuesButIgnoreValueOrdering(){
        var a=Map.of("stage",List.of("A","B"),"old",List.of("1"),"owner",List.of("Ann"));
        var b=Map.of("stage",List.of("B","A"),"new",List.of("2"),"owner",List.of("ANN"));
        assertEquals(List.of(
                new MavenDiff.Property("new",List.of(),List.of("2")),
                new MavenDiff.Property("old",List.of("1"),List.of()),
                new MavenDiff.Property("owner",List.of("Ann"),List.of("ANN"))),MavenDiff.properties(a,b));
    }

    @Test void preserveRepeatedDeclarationsAndMatchExactBeforeChanged(){
        var old=List.of(edge("1"),edge("2"),edge("2"),edge("1"));
        var fresh=List.of(edge("2"),edge("3"),edge("2"));
        var diff=MavenDiff.dependencies(old,fresh);
        assertEquals(List.of("unchanged","unchanged","changed","removed"),
                diff.stream().map(MavenDiff.Dependency::change).toList());
        assertEquals(edge("1"),diff.get(2).before());
        assertEquals(edge("3"),diff.get(2).after());
        assertEquals(List.of("version"),diff.get(2).fields());
        assertNull(diff.getLast().after());
        assertEquals("added",MavenDiff.dependencies(fresh,old).getLast().change());
    }

    @Test void classifierAndTypeAreIdentityFields(){
        var base=edge("1");
        for(var changed:List.of(
                new Edge("org.example","api","1","compile","jar","tests",false,false,List.of()),
                new Edge("org.example","api","1","compile","war","",false,false,List.of()))){
            var diff=MavenDiff.dependencies(List.of(base),List.of(changed));
            assertEquals(2,diff.size());
            assertEquals("removed",diff.getFirst().change());
            assertEquals("added",diff.getLast().change());
        }
    }

    @Test void fieldChangesAndExclusionOrderAreIndependent(){
        var a=new Edge("org.example","api","2","runtime","jar","",true,true,List.of("x:y","a:b"));
        var b=new Edge("org.example","api","2","runtime","jar","",true,true,List.of("a:b","x:y"));
        assertEquals("unchanged",MavenDiff.dependencies(List.of(a),List.of(b)).getFirst().change());
        var changed=MavenDiff.dependencies(List.of(edge("1")),List.of(a)).getFirst();
        assertEquals(List.of("version","scope","optional","managed","exclusions"),changed.fields());
    }

    @Test void snapshotClassifierUsesItsOwnTimestamp(){
        String path="org/qa/api/2.0-SNAPSHOT/api-2.0-20260102.050915-7-linux.x86.jar";
        var mv=MavenCoordinates.of(path);
        assertEquals("2.0-SNAPSHOT",mv.version());
        assertEquals("org/qa/api/2.0-SNAPSHOT/api-2.0-20260102.050915-7.pom",mv.pom(path));
    }

    @Test void descriptorIsCheckedForSizeContentAndRegularFile(@TempDir Path temp)throws Exception{
        var storage=new Storage(null,null,null,temp,event->{});
        var files=new ObjectFiles(storage);
        var bytes=new byte[]{1,2,3,4};
        String hash=HexFormat.of().formatHex(Checksums.digest("sha256").digest(bytes));
        var file=Files.createDirectories(storage.root().resolve(hash.substring(0,2))).resolve(hash);
        Files.write(file,bytes);
        assertArrayEquals(bytes,files.readVerified(hash,4,4));
        assertThrows(IOException.class,()->files.readVerified(hash,4,3));
        assertThrows(IOException.class,()->files.readVerified(hash,3,4));
        Files.write(file,new byte[]{4,3,2,1});
        assertThrows(IOException.class,()->files.readVerified(hash,4,4));
        Files.delete(file);
        Files.createDirectory(file);
        assertThrows(IOException.class,()->files.readVerified(hash,4,4));
    }
}
