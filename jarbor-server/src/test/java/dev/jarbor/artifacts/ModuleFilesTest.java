package dev.jarbor.artifacts;

import dev.jarbor.artifactmodel.MavenCoordinates;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class ModuleFilesTest {
    private static String stem(String path){
        var coordinates=MavenCoordinates.of(path);
        assertNotNull(coordinates);
        return coordinates.buildPath(path);
    }

    @Test void allPackagingAndClassifierSuffixesPointAtTheSameBuild(){
        String base="org/acme/parcel/1.2/parcel-1.2";
        for(var suffix:new String[]{".pom",".jar","-sources.jar","-linux-x64.tar.gz","-sources.jar.asc",".pom.asc"}){
            String path=base+suffix;
            assertEquals(base,stem(path));
            assertEquals(base+".pom",MavenCoordinates.of(path).pom(path));
        }
    }

    @Test void timeStampedAndPlainSnapshotsHaveDifferentIdentities(){
        String dir="org/acme/parcel/1.2-SNAPSHOT/";
        String built=dir+"parcel-1.2-20260311.101112-1";
        assertEquals(stem(built+".pom"),stem(built+"-tests.jar"));
        assertNotEquals(stem(built+".pom"),stem(built+"0.jar"));
        assertNotEquals(stem(built+".pom"),stem(dir+"parcel-1.2-SNAPSHOT.jar"));
    }

    @Test void buildRetainsPhysicalPathEvenWhenGroupSpellingIsAmbiguous(){
        String a="org/acme/parcel/1.2/parcel-1.2.jar";
        String b="org.acme/parcel/1.2/parcel-1.2.jar";
        assertEquals(MavenCoordinates.of(a),MavenCoordinates.of(b));
        assertNotEquals(stem(a),stem(b));
    }
}
