package dev.jarbor.operations;

import dev.jarbor.artifactmodel.Checksums;
import dev.jarbor.artifacts.ObjectFiles;
import dev.jarbor.artifacts.Storage;
import java.io.*;
import java.nio.file.*;
import java.util.HexFormat;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;

import static org.junit.jupiter.api.Assertions.*;

class RepairTest {
    @TempDir Path data;
    private Path root,file;
    private RepairFiles repair;
    private final byte[] original={2,4,6,8}, bad={2,4,8,6};
    private final String hash=HexFormat.of().formatHex(Checksums.digest("sha256").digest(original));
    @BeforeEach void init()throws IOException {
        var storage=new Storage(null,null,null,data,event->{});
        root=storage.root();
        file=root.resolve(hash.substring(0,2)).resolve(hash);
        repair=new RepairFiles(storage,new ObjectFiles(storage),null);
    }

    @Test void boundedExtractionRequiresBothLengthAndDigest() throws IOException {
        for(byte[] input:new byte[][]{bad,{2,4},{2,4,6,8,10}}){
            var output=new ByteArrayOutputStream();
            assertThrows(IOException.class,()->RepairFiles.copy(new ByteArrayInputStream(input),output,hash,4));
            assertTrue(output.size()<=4);
        }
        var good=new ByteArrayOutputStream();
        RepairFiles.copy(new ByteArrayInputStream(original),good,hash,4);
        assertArrayEquals(original,good.toByteArray());
        var empty=HexFormat.of().formatHex(Checksums.digest("sha256").digest());
        RepairFiles.copy(InputStream.nullInputStream(),OutputStream.nullOutputStream(),empty,0);
    }
    @Test void rejectsUntrustedNamesAndDirectories()throws IOException{
        for(String name:new String[]{"",hash.toUpperCase(java.util.Locale.ROOT),"../"+hash,"x".repeat(64)}){
            assertThrows(IOException.class,()->RepairFiles.inspect(root,name,4));
        }
        Files.createDirectories(file);
        assertThrows(IOException.class,()->RepairFiles.inspect(root,hash,4));
        var staged=Files.write(root.resolve("repair.part"),original);
        assertThrows(IOException.class,()->repair.publish(staged,hash,4));
        assertTrue(Files.isDirectory(file));
        assertArrayEquals(original,Files.readAllBytes(staged));
    }
    @Test void restoresMissingFileAndThenReplacesOnlyTheDamagedBytes()throws IOException{
        assertEquals("missing",RepairFiles.inspect(root,hash,4).reason());
        var staged=root.resolve("repair.part");
        repair.publish(Files.write(staged,original),hash,4);
        assertFalse(Files.exists(staged));
        assertEquals("healthy",RepairFiles.inspect(root,hash,4).reason());
        assertThrows(IOException.class,()->RepairFiles.inspect(root,hash,8));
        Files.write(file,bad);
        assertEquals("checksum",RepairFiles.inspect(root,hash,4).reason());
        repair.publish(Files.write(staged,original),hash,4);
        assertArrayEquals(original,Files.readAllBytes(file));
    }
    @Test void changedStageLeavesLiveTargetUntouched()throws IOException{
        Files.createDirectories(file.getParent());
        Files.write(file,new byte[]{9});
        var first=RepairFiles.inspect(root,hash,4);
        assertEquals("size",first.reason());
        Files.write(file,new byte[]{10});
        assertNotEquals(first,RepairFiles.inspect(root,hash,4));
        var staged=Files.write(root.resolve("repair.part"),bad);
        assertThrows(IOException.class,()->repair.publish(staged,hash,4));
        assertArrayEquals(new byte[]{10},Files.readAllBytes(file));
    }
    @Test void ongoingInspectionOrSharedReadExcludesPublication()throws Exception{
        var gate=new StorageGate();
        gate.reserveInspection();
        assertThrows(org.springframework.web.server.ResponseStatusException.class,gate::enterRepair);
        gate.releaseInspection();
        gate.beginSnapshot();
        try{assertThrows(org.springframework.web.server.ResponseStatusException.class,gate::enterRepair);}
        finally{gate.endSnapshot();}
        gate.enterRepair();
        try{assertThrows(org.springframework.web.server.ResponseStatusException.class,gate::reserveInspection);}
        finally{gate.leave();}
    }
}
