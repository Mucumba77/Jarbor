package dev.jarbor.operations;

import dev.jarbor.artifactmodel.Checksums;
import java.nio.file.*;
import java.util.HexFormat;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import static org.junit.jupiter.api.Assertions.*;

class IntegrityTest {
    @TempDir Path root;
    final Integrity.Run run=new Integrity.Run(false);
    final byte[] original={2,4,6,8};
    final String hash=HexFormat.of().formatHex(Checksums.digest("sha256").digest(original));
    final IntegrityScan.ObjectRef ref=new IntegrityScan.ObjectRef(hash,"snapshots","a.jar",false,2,4,4);

    Path create(byte[] content) throws Exception {
        return Files.write(Files.createDirectories(root.resolve(hash.substring(0,2))).resolve(hash),content);
    }
    String inspect(IntegrityScan.ObjectRef item){
        return IntegrityScan.inspect(root,item,new byte[2],run);
    }

    @Test void streamsAndChecksEvenEqualLengthChanges() throws Exception {
        create(original);
        assertNull(inspect(ref));
        create(new byte[]{2,4,8,6});
        assertEquals("checksum",inspect(ref));
        assertEquals(8,run.snapshot("completed","").bytesRead());
    }
    @Test void missingDirectoryAndWrongSizeDoNotCreateOrRepairFiles() throws Exception {
        assertEquals("missing",inspect(ref));
        var file=create(new byte[]{1,2});
        assertEquals("size",inspect(ref));
        assertEquals(2,Files.size(file));
        Files.delete(file);
        assertEquals("missing",inspect(ref));
        Files.createDirectory(file);
        assertEquals("unreadable",inspect(ref));
        assertEquals(0,run.snapshot("running","").bytesRead());
    }
    @Test void inconsistentMetadataOrInvalidObjectNameNeverReads() throws Exception {
        create(original);
        for(String name:new String[]{"",hash.toUpperCase(java.util.Locale.ROOT),"../"+hash,hash.substring(2)}){
            assertEquals("metadata",inspect(new IntegrityScan.ObjectRef(name,"repo","a",true,1,4,4)));
        }
        assertEquals("metadata",inspect(new IntegrityScan.ObjectRef(hash,"repo","a",true,2,4,5)));
        assertEquals(0,run.snapshot("running","").bytesRead());
    }
    @Test void snapshotsAreImmutableAndCountsContinueAfterIssueLimit(){
        run.total(102);
        run.checked(ref,"missing");
        var first=run.snapshot("running","");
        for(int i=1;i<=100;i++)run.checked(ref,"checksum");
        run.checked(ref,null);
        var end=run.snapshot("completed","");
        assertEquals(1,first.issues().size());
        assertNull(first.finished());
        assertEquals(100,end.issues().size());
        assertEquals(101,end.errors());
        assertEquals(102,end.checked());
        assertNotNull(end.finished());
        assertFalse(end.active());
    }
    @Test void cancellationOnlyTargetsTheRegisteredInventoryQuery(){
        var calls=new java.util.concurrent.atomic.AtomicInteger();
        run.inventory(calls::incrementAndGet);
        run.stop();
        assertTrue(run.cancelled());
        assertEquals(1,calls.get());
        run.inventory(null);
        run.stop();
        assertEquals(1,calls.get());
    }

    @Test void cancellationDuringInspectionDoesNotReportAFalseChecksumIssue() throws Exception {
        create(original);
        run.stop();
        assertNull(inspect(ref));
        assertEquals(0,run.snapshot("cancelled","").bytesRead());
    }

    @Test void reservingAJobRejectsConcurrentCleanupAndDoubleStarts(){
        var gate=new StorageGate();
        gate.reserveInspection();
        assertThrows(org.springframework.web.server.ResponseStatusException.class,gate::enter);
        assertThrows(org.springframework.web.server.ResponseStatusException.class,gate::reserveInspection);
        gate.releaseInspection();
        gate.enter();
        try{assertThrows(org.springframework.web.server.ResponseStatusException.class,gate::reserveInspection);}
        finally{gate.leave();}
        gate.reserveInspection();
        gate.releaseInspection();
    }
}
