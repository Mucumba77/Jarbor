package dev.jarbor.setup;

import java.io.IOException;
import java.nio.channels.FileChannel;
import java.nio.channels.OverlappingFileLockException;
import java.nio.file.*;
import java.util.*;
import java.util.jar.JarOutputStream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import static org.junit.jupiter.api.Assertions.*;

/** Synthetic manifests, isolated directories and an explicit stand-in for the server checks. */
class SetupUpgradeTest {
    private static final String OLD="dev.depot.Depot",CURRENT="dev.jarbor.Jarbor";
    @TempDir Path temp;

    private static Path data(Path work)throws IOException {
        var data=Files.createDirectory(work.resolve("Server Daten"));
        Files.createDirectory(data.resolve("objects"));
        Files.createDirectory(data.resolve("postgres"));
        Files.writeString(data.resolve("postgres/PG_VERSION"),"17\n");
        for(String file:List.of("connections.key","postgres.secret","depot.lock"))Files.createFile(data.resolve(file));
        return data;
    }

    private static List<String> files(Path directory)throws IOException {
        try(var stream=Files.list(directory)){
            return stream.map(p->p.getFileName().toString()).sorted().toList();
        }
    }

    private static class Checks implements InstallationChecks {
        final List<String> calls=new ArrayList<>();
        public String describe(Path data){calls.add("config");return "ok";}
        public void verifyBackup(Path data){calls.add("backup");}
        public void verifyDatabase(Path data)throws IOException {
            calls.add("database");
            try(var channel=FileChannel.open(data.resolve("depot.lock"),StandardOpenOption.WRITE)){
                assertThrows(OverlappingFileLockException.class,channel::tryLock);
            }
            assertTrue(files(data.getParent()).stream().noneMatch(n->n.startsWith(".depot-stage-") || n.contains(".previous-")));
        }
        public Path createPrivateDirectory(Path path){throw new AssertionError("Unexpected extraction");}
    }

    @Test void patchAcceptsPublishedSourcesWithMatchingLaunchersOnly() throws IOException {
        var patch=new ProgramVersion(CURRENT,"4.0.1");
        patch.requireCandidate("4.0.1");
        patch.requireSupportedSource(new ProgramVersion(OLD,"3.9.0"));
        patch.requireSupportedSource(new ProgramVersion(CURRENT,"4.0.0"));
        patch.requireSupportedSource(patch);
        for(var invalid:List.of(new ProgramVersion(OLD,"4.0.0"),new ProgramVersion(CURRENT,"3.9.0"),
                new ProgramVersion(CURRENT,"4.0.2"),new ProgramVersion(OLD,"3.8.0")))
            assertThrows(IOException.class,()->patch.requireSupportedSource(invalid));
    }

    @Test void unsupportedSourcesFailBeforeHostChecksOrStaging()throws IOException {
        var source=SetupTest.fixture(temp.resolve("new"),CURRENT,"4.0.0");
        var data=data(temp);
        var checks=new Checks();
        for(var bad:List.of(new ProgramVersion(OLD,"3.8.0"),new ProgramVersion(OLD,"4.0.0"),
                new ProgramVersion(CURRENT,"3.9.0"),new ProgramVersion(CURRENT,"4.0.1"),
                new ProgramVersion("other.Entry","3.9.0"),new ProgramVersion(null,"3.9.0"),
                new ProgramVersion(OLD,null),new ProgramVersion(OLD,"3.09.0"))){
            var target=SetupTest.fixture(temp.resolve(UUID.randomUUID().toString()),bad.entry(),bad.version());
            var inventory=Setup.verify(target);
            var before=files(temp);
            var failure=assertThrows(IOException.class,()->Setup.deploy(checks,source,target,data,"4.0.0"));
            if("3.8.0".equals(bad.version()))assertTrue(failure.getMessage().contains("3.9.0"));
            if("4.0.1".equals(bad.version()))assertTrue(failure.getMessage().contains("Ältere Version"));
            assertEquals(before,files(temp));
            assertEquals(inventory,Setup.verify(target));
            assertTrue(checks.calls.isEmpty());
        }
    }

    @Test void verifierRejectsForeignOrMismatchedCandidateEvenOnFreshInstall()throws IOException {
        var target=temp.resolve("target");
        for(var bad:List.of(new ProgramVersion(OLD,"4.0.0"),new ProgramVersion(CURRENT,"3.9.0"),
                new ProgramVersion(CURRENT,"4.1.0"),new ProgramVersion("other.Main","4.0.0"))){
            var source=SetupTest.fixture(temp.resolve(UUID.randomUUID().toString()),bad.entry(),bad.version());
            assertThrows(IOException.class,()->Setup.deploy(new Checks(),source,target,null,"4.0.0"));
            assertTrue(Files.notExists(target));
        }
        var source=SetupTest.fixture(temp.resolve("current"),CURRENT,"4.0.0");
        assertThrows(IOException.class,()->Setup.deploy(new Checks(),source,target,null,null));
        try(var out=new JarOutputStream(Files.newOutputStream(source.resolve("depot.jar")))){}
        assertThrows(IOException.class,()->ProgramVersion.read(source));
        assertTrue(Files.notExists(target));
    }

    @Test void schemaFailureLeavesOldFilesInPlaceAndReleasesLock()throws IOException {
        var source=SetupTest.fixture(temp.resolve("new"),CURRENT,"4.0.0");
        var target=SetupTest.fixture(temp.resolve("installed"),OLD,"3.9.0");
        var data=data(temp);
        var before=files(temp);
        var inventory=Setup.verify(target);
        var checks=new Checks(){
            @Override public void verifyDatabase(Path folder)throws IOException {
                super.verifyDatabase(folder);
                throw new IOException("drift");
            }
        };
        assertEquals("drift",assertThrows(IOException.class,
                ()->Setup.deploy(checks,source,target,data,"4.0.0")).getMessage());
        assertEquals(List.of("config","backup","database"),checks.calls);
        assertEquals(inventory,Setup.verify(target));
        assertEquals(before,files(temp));
        try(var channel=FileChannel.open(data.resolve("depot.lock"),StandardOpenOption.WRITE);
            var lock=channel.tryLock()){assertNotNull(lock);}
    }

    @Test void runningServiceOrClusterPreventsAllChecksAndMoves()throws IOException {
        var source=SetupTest.fixture(temp.resolve("new"),CURRENT,"4.0.0");
        var target=SetupTest.fixture(temp.resolve("installed"),OLD,"3.9.0");
        var data=data(temp);
        var checks=new Checks();
        var inventory=Setup.verify(target);
        var before=files(temp);
        try(var channel=FileChannel.open(data.resolve("depot.lock"),StandardOpenOption.WRITE);
            var lock=channel.lock()){
            assertThrows(IOException.class,()->Setup.deploy(checks,source,target,data,"4.0.0"));
        }
        Files.createFile(data.resolve("postgres/postmaster.pid"));
        assertThrows(IOException.class,()->Setup.deploy(checks,source,target,data,"4.0.0"));
        assertTrue(checks.calls.isEmpty());
        assertEquals(before,files(temp));
        assertEquals(inventory,Setup.verify(target));
    }

    @Test void legacyBridgeAndSameVersionUpdateRequireAllChecksAndRetainThePreviousTree()throws IOException {
        for(String version:List.of("3.9.0","4.0.0"))for(String launcher:List.of(OLD,CURRENT)){
            var work=Files.createDirectory(temp.resolve(version+"-"+launcher));
            var source=SetupTest.fixture(work.resolve("new"),CURRENT,version);
            var target=SetupTest.fixture(work.resolve("installed"),launcher,launcher.equals(OLD)?"3.9.0":version);
            Files.writeString(target.resolve("keep.txt"),"old installation");
            var checks=new Checks();
            Setup.deploy(checks,source,target,data(work),version);
            assertEquals(List.of("config","backup","database"),checks.calls);
            assertEquals(Setup.verify(source),Setup.verify(target));
            var retained=files(work).stream().filter(n->n.startsWith("installed.previous-")).toList();
            assertEquals(1,retained.size());
            assertEquals("old installation",Files.readString(work.resolve(retained.getFirst()).resolve("keep.txt")));
        }
    }
}
