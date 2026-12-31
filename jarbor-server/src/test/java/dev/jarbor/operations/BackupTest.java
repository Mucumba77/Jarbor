package dev.jarbor.operations;

import dev.jarbor.shared.Inputs;
import dev.jarbor.infrastructure.BackupData;

import dev.jarbor.artifactmodel.Checksums;
import java.io.*;
import java.nio.file.*;
import java.time.*;
import java.util.*;
import java.util.zip.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import static org.junit.jupiter.api.Assertions.*;

class BackupTest {
    private final ZoneId berlin=ZoneId.of("Europe/Berlin");
    @TempDir Path temp;

    @Test void corruptBackupJsonIsAnIoFailure() throws IOException {
        var id=UUID.randomUUID();
        var marker=Files.writeString(temp.resolve(id+".json"),"{");
        assertThrows(IOException.class,()->BackupArchive.readIndex(marker));
        Path archive=temp.resolve(id+".zip");
        try(var zip=new ZipOutputStream(Files.newOutputStream(archive))){
            write(zip,"manifest.json",new byte[]{'{'});
        }
        try(var zip=new ZipFile(archive.toFile())){
            var index=new BackupArchive.Index(id,"2026-01-01T00:00:00Z",false,100,0,0,"");
            assertThrows(IOException.class,()->BackupArchive.check(zip,index,null));
        }
    }

    @Test void dailyNeverImmediatelyRepeats(){
        Instant due=Instant.parse("2026-01-15T01:00:00Z");
        assertEquals(due,Backups.next("02:00",due.minusSeconds(1),berlin));
        assertEquals(due.plusSeconds(86400),Backups.next("02:00",due,berlin));
        assertEquals(due.plusSeconds(86400),Backups.next("02:00",due.plusSeconds(3600),berlin));
    }
    @Test void clockChange(){
        assertEquals(Instant.parse("2026-03-29T01:30:00Z"),
                Backups.next("02:30",Instant.parse("2026-03-28T15:00:00Z"),berlin));
        assertEquals(Instant.parse("2026-10-26T01:30:00Z"),
                Backups.next("02:30",Instant.parse("2026-10-25T00:31:00Z"),berlin));
    }
    @Test void extractionStaysInsideThePrivateWorkspace() throws IOException {
        Path root=Files.createDirectory(temp.resolve("restore"));
        assertEquals(root.resolve("connections.key"),BackupArchive.restorePath(root,"connections.key"));
        String object=BackupArchive.objectName("a".repeat(64));
        Path file=BackupArchive.restorePath(root,object);
        assertEquals(root.resolve(object),file);
        assertTrue(Files.isDirectory(file.getParent()));
        assertThrows(IOException.class,()->BackupArchive.restorePath(root,"../restore-other/file"));
        assertThrows(IOException.class,()->BackupArchive.restorePath(root,temp.resolve("other").toString()));
        assertFalse(Files.exists(temp.resolve("restore-other")));
        Files.createFile(root.resolve("certificates"));
        assertThrows(IOException.class,()->BackupArchive.restorePath(root,"certificates/team.pem"));
    }

    @Test void onlyKnownEntries(){
        assertTrue(BackupArchive.permitted("certificates/team.pem"));
        assertTrue(BackupArchive.permitted("db/trash_files.copy"));
        for(String bad:List.of("db/exec.sql","certificates/../../a.pem","../connections.key","postgres.secret",
                "db/backup_jobs.copy","db/backup_policy.copy","/absolute","C:\\data","objects/../../key"))
            assertFalse(BackupArchive.permitted(bad));
    }

    private void write(ZipOutputStream zip,String name,byte[] content) throws IOException {
        zip.putNextEntry(new ZipEntry(name));
        zip.write(content);
        zip.closeEntry();
    }
    private void check(String extra,boolean corrupt) throws IOException {
        check(extra,corrupt,1,1);
    }
    private void check(String extra,boolean corrupt,int format,int contents) throws IOException {
        var id=UUID.randomUUID();
        var index=new BackupArchive.Index(id,"2026-01-01T00:00:00Z",false,100,0,0,"");
        Path archive=temp.resolve(id+".zip");
        var entries=new LinkedHashMap<String,String>();
        for(var table:BackupData.tables(contents)) entries.put(BackupData.entry(table),"");
        entries.put("connections.key","");
        entries.put("objects/.depot-store","");
        if(extra!=null) entries.put(extra,"");
        try(var zip=new ZipOutputStream(Files.newOutputStream(archive))){
            for(var key:entries.keySet()){
                write(zip,key,new byte[0]);
                entries.put(key,HexFormat.of().formatHex(Checksums.digest("sha256").digest()));
            }
            if(corrupt) entries.put("db/accounts.copy","0".repeat(64));
            var manifest=new BackupArchive.Manifest(format,id,0,0,1,entries);
            write(zip,"manifest.json",Inputs.json.writeValueAsBytes(manifest));
        }
        try(var zip=new ZipFile(archive.toFile())){BackupArchive.check(zip,index,null);}
    }
    @Test void buildsRequireFormatTwo(){
        assertDoesNotThrow(()->check(null,false,2,2));
        assertThrows(IOException.class,()->check(null,false,1,2));
        assertThrows(IOException.class,()->check(null,false,2,1));
        assertThrows(IOException.class,()->check(null,false,3,2));
    }
    @Test void propertiesRequireFormatThree(){
        assertDoesNotThrow(()->check(null,false,3,3));
        assertThrows(IOException.class,()->check(null,false,2,3));
        assertThrows(IOException.class,()->check(null,false,4,3));
    }
    @Test void orphanPolicyUsesFormatFourWithoutObservations(){
        assertDoesNotThrow(()->check(null,false,4,4));
        assertThrows(IOException.class,()->check(null,false,3,4));
        assertThrows(IOException.class,()->check(null,false,5,4));
        assertDoesNotThrow(()->check(null,false,5,5));
        assertThrows(IOException.class,()->check(null,false,4,5));
        assertThrows(IOException.class,()->check(null,false,6,5));
        assertDoesNotThrow(()->check(null,false,6,6));
        assertThrows(IOException.class,()->check(null,false,5,6));
        assertThrows(IOException.class,()->check(null,false,7,6));
        assertThrows(IOException.class,()->check("db/orphan_observations.copy",false,4,4));
        assertTrue(BackupData.tables(4).stream().anyMatch(t->t.contains("orphan_days")));
        assertTrue(BackupArchive.permitted("db/storage_policy-v4.copy"));
        assertTrue(BackupArchive.permitted("db/storage_policy.copy"));
    }
    @Test void alteredEntryDigest(){
        assertThrows(IOException.class,()->check(null,true));
        assertDoesNotThrow(()->check(null,false));
    }
    @Test void extraEntryEvenWithValidDigest(){
        assertThrows(IOException.class,()->check("../escape",false));
        assertThrows(IOException.class,()->check("db/untrusted.copy",false));
    }
}
