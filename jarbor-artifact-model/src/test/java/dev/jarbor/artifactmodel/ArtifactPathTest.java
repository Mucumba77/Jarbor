package dev.jarbor.artifactmodel;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import static org.junit.jupiter.api.Assertions.*;

class ArtifactPathTest {
    @Test void cliAndServerUseTheSamePathRules() {
        var path="de/firma/test-lib/1.0+build/test-lib-1.0+build.jar";
        assertEquals(path,ArtifactPath.validate(path));
        assertEquals("a".repeat(1500),ArtifactPath.validate("a".repeat(1500)));
        for(var bad:List.of("",".","..","/a","a/","a//b","a/../b","a/./b","a\\b","a%2fb","a".repeat(1501)))
            assertThrows(IllegalArgumentException.class,()->ArtifactPath.validate(bad),bad);
        assertThrows(IllegalArgumentException.class,()->ArtifactPath.validate(null));
    }

    @Test void snapshotAndCompoundClassifierArePreserved() {
        String base="org/test/lib/1.0-SNAPSHOT/lib-1.0-20260101.120000-2";
        String path=base+"-linux.tar.gz";
        var parsed=MavenCoordinates.of(path);
        assertEquals(new MavenCoordinates("org.test","lib","1.0-SNAPSHOT","linux","tar.gz"),parsed);
        assertEquals(base+".pom",parsed.pom(path));
        assertTrue(ArtifactPath.snapshot(path));
        assertEquals("org/test/lib/maven-metadata.xml",ArtifactPath.version(path).index());
        assertNull(MavenCoordinates.of("org/test/lib/maven-metadata.xml"));
    }

    @Test void sidecarsAndPackageDigests(@TempDir Path temp) throws Exception {
        for(String suffix:List.of("sha1","md5","sha256","sha512"))
            assertEquals(suffix,ArtifactPath.sidecar("test.jar."+suffix));
        assertEquals("",ArtifactPath.sidecar("test.jar"));
        assertEquals("",ArtifactPath.sidecar("sha256"));
        assertThrows(IllegalArgumentException.class,()->Checksums.digest("other"));
        var file=Files.writeString(temp.resolve("artifact.bin"),"abc");
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",Checksums.sha256(file));
    }
}
