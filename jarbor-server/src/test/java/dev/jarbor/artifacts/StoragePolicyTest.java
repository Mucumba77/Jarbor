package dev.jarbor.artifacts;

import dev.jarbor.shared.Inputs;
import dev.jarbor.artifacts.internal.persistence.ArtifactPersistence;
import dev.jarbor.repositories.Catalog;
import dev.jarbor.repositories.RepoOptions;
import java.io.ByteArrayInputStream;
import static org.mockito.Mockito.*;
import dev.jarbor.operations.Cleanup;
import dev.jarbor.operations.StorageAdmin;
import java.io.IOException;
import java.nio.file.*;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;

class StoragePolicyTest {
    @TempDir Path temp;
    private static final String HASH="ab".repeat(32);

    @Test void exactExpiryIsEligibleButUnobservedFilesStayProtected(){
        var now=Instant.parse("2026-03-29T04:00:00Z");
        var policy=new Cleanup.Policy(1,"revision",now);
        var stats=new Cleanup.Stats();
        assertFalse(stats.eligible(17,null,policy));
        assertFalse(stats.eligible(19,now.minusSeconds(86399),policy));
        assertTrue(stats.eligible(23,now.minusSeconds(86400),policy));
        assertTrue(stats.eligible(27,now.minusSeconds(86401),policy));
        assertEquals(4,stats.count);
        assertEquals(86,stats.bytes);
        assertEquals(1,stats.untrackedCount);
        assertEquals(2,stats.heldCount);
        assertEquals(36,stats.heldBytes);
        assertEquals(now.plusSeconds(1),stats.nextEligibleAt);
    }
    @Test void nextExpiryUsesEarliestProtectedTimeAndFullDays(){
        var now=Instant.parse("2026-10-25T02:00:00Z");
        var policy=new Cleanup.Policy(7,"revision",now);
        var stats=new Cleanup.Stats();
        assertTrue(stats.eligible(0,now.minusSeconds(604800),policy));
        assertNull(stats.nextEligibleAt);
        assertFalse(stats.eligible(0,now,policy));
        assertFalse(stats.eligible(0,now.minusSeconds(86400),policy));
        assertEquals(now.plusSeconds(6*86400),stats.nextEligibleAt);
    }

    @Test void stagingSnapshotsSkipsTheReleaseLookupButStillChecksQuota() throws IOException {
        var artifacts=mock(ArtifactPersistence.class);
        var catalog=mock(Catalog.class);
        var repo=new Catalog.Repo("local","local","mixed","",List.of(),false,0,0,true,1,
                RepoOptions.DEFAULT,"",UUID.randomUUID());
        var storage=new Storage(null,artifacts,catalog,temp,event->{});
        String snapshot="com/example/lib/1-SNAPSHOT/lib-1-SNAPSHOT.jar";
        String release="com/example/lib/1/lib-1.jar";
        var item=storage.store(repo,snapshot,new ByteArrayInputStream(new byte[]{1}),1,Map.of());
        verifyNoInteractions(artifacts);
        verify(catalog).exceedsQuota("local",snapshot,1L);
        when(artifacts.find("local",release)).thenReturn(item);
        var conflict=assertThrows(ResponseStatusException.class,()->
                storage.store(repo,release,new ByteArrayInputStream(new byte[]{2}),1,Map.of()));
        assertEquals(409,conflict.getStatusCode().value());
        verify(artifacts).find("local",release);
    }

    @Test void stagingClearsTheTransferBufferEvenOnFailure() throws IOException {
        var repo=new Catalog.Repo("local","local","mixed","",List.of(),false,0,0,true,1,
                RepoOptions.DEFAULT,"",UUID.randomUUID());
        var storage=new Storage(null,mock(ArtifactPersistence.class),mock(Catalog.class),temp,event->{});
        class InterruptedUpload extends java.io.InputStream {
            byte[] touched;
            @Override public int read(){throw new AssertionError();}
            @Override public int read(byte[] bytes) throws IOException {
                touched=bytes;
                Arrays.fill(bytes,(byte)93);
                throw new IOException("Client disconnected");
            }
        }
        var failed=new InterruptedUpload();
        String path="com/example/lib/1/lib-1.jar";
        assertThrows(IOException.class,()->storage.store(repo,path,failed,-1,Map.of()));
        assertArrayEquals(new byte[failed.touched.length],failed.touched);
        var bytes=new byte[failed.touched.length+1];
        Arrays.fill(bytes,(byte)17);
        var next=new ByteArrayInputStream(bytes){
            @Override public int read(byte[] buffer) throws IOException {
                assertSame(failed.touched,buffer);
                return super.read(buffer);
            }
        };
        var item=storage.store(repo,path,next,bytes.length,Map.of());
        assertArrayEquals(bytes,Files.readAllBytes(storage.file(item)));
        assertArrayEquals(new byte[failed.touched.length],failed.touched);
        var download=new java.io.ByteArrayOutputStream();
        storage.transfer(item,download);
        assertArrayEquals(bytes,download.toByteArray());
        var disconnect=new java.io.OutputStream(){
            @Override public void write(int b) throws IOException {throw new IOException("Disconnected");}
        };
        assertThrows(IOException.class,()->storage.transfer(item,disconnect));
        assertArrayEquals(new byte[failed.touched.length],failed.touched);
    }

    private ObjectFiles files() throws IOException {
        return new ObjectFiles(new Storage(null,null,null,temp,event->{}));
    }
    private Path blob() throws IOException {
        var folder=Files.createDirectories(temp.resolve("objects/ab"));
        return Files.writeString(folder.resolve(HASH),"test");
    }
    @Test void onlyExactHashPathsAreCollected() throws Exception {
        var files=files();
        var original=blob();
        Files.writeString(original.resolveSibling(HASH+".part"),"in progress");
        Files.writeString(original.resolveSibling("cd".repeat(32)),"other prefix");
        Files.createDirectory(original.resolveSibling("ab"+"c".repeat(62)));
        Files.writeString(temp.resolve("objects/upload-1.part"),"in progress");
        var seen=new HashMap<String,Long>();
        files.scan(seen::put);
        assertEquals(Map.of(HASH,4L),seen);
        assertThrows(IOException.class,()->files.remove("../"+HASH,4));
        assertThrows(IOException.class,()->files.remove(HASH,5));
        assertEquals("test",Files.readString(original));
        files.remove(HASH,4);
        assertFalse(Files.exists(original));
        assertTrue(Files.exists(original.resolveSibling(HASH+".part")));
    }

    @Test void firstAssociationRequiresConsistentReferences() throws Exception {
        var files=files();
        blob();
        assertThrows(IOException.class,()->files.bind("first",false,Set.of()));
        assertThrows(IOException.class,()->files.bind("first",false,Set.of(HASH,"ef".repeat(32))));
        files.bind("first",false,Set.of(HASH));
        files.bind("first",true,Set.of());
        assertThrows(IOException.class,()->files.bind("other",true,Set.of()));
        assertThrows(IOException.class,()->files.bind("other",false,Set.of(HASH)));
    }

    @Test void lostMarkerDoesNotPermitAnotherBinding() throws Exception {
        var files=files();
        files.bind("first",false,Set.of());
        Files.delete(temp.resolve("objects/.depot-store"));
        assertThrows(IOException.class,()->files.bind("first",true,Set.of()));
    }

    @Test void invalidThresholdCannotAccidentallySelectAll() throws Exception {
        for(var value:List.of("null","1.1","-1","3651","true","\"0\"","999999999999999999999999999")){
            var body=Inputs.json.readTree("{\"days\":"+value+"}");
            assertThrows(ResponseStatusException.class,()->StorageAdmin.number(body,"days",3650));
        }
        assertEquals(0,StorageAdmin.number(Inputs.json.readTree("{\"days\":0}"),"days",3650));
        assertEquals(3650,StorageAdmin.number(Inputs.json.readTree("{\"days\":3650}"),"days",3650));
    }
}
