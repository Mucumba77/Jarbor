package dev.depot;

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

    private ObjectFiles files() throws IOException {
        return new ObjectFiles(new Storage(null,temp));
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
            var body=Catalog.json.readTree("{\"days\":"+value+"}");
            assertThrows(ResponseStatusException.class,()->StorageAdmin.number(body,"days",3650));
        }
        assertEquals(0,StorageAdmin.number(Catalog.json.readTree("{\"days\":0}"),"days",3650));
        assertEquals(3650,StorageAdmin.number(Catalog.json.readTree("{\"days\":3650}"),"days",3650));
    }
}
