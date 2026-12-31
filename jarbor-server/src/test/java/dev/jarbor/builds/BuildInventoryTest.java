package dev.jarbor.builds;

import dev.jarbor.artifacts.ArtifactLookup.Location;
import dev.jarbor.artifacts.Storage;
import dev.jarbor.builds.internal.persistence.BuildStore;
import dev.jarbor.identity.Access;
import dev.jarbor.identity.IdentityAccess;
import dev.jarbor.repositories.Catalog;
import dev.jarbor.repositories.RepoOptions;
import java.nio.file.*;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class BuildInventoryTest {
    private final BuildStore db=mock(BuildStore.class);
    private final Catalog catalog=mock(Catalog.class);
    private final Storage storage=mock(Storage.class);
    private final Builds builds=new Builds(mock(IdentityAccess.class),db,catalog,storage);
    private final Access.User admin=new Access.User("tester","admin","","",null,UUID.randomUUID(),null);
    private final UUID id=UUID.randomUUID(),instance=UUID.randomUUID();
    private final String hash="a".repeat(64);

    private Catalog.Repo repo(String key,UUID identity,boolean enabled){
        return new Catalog.Repo(key,"local","release","",List.of(),false,0,0,enabled,0,RepoOptions.DEFAULT,"",identity);
    }

    @Test void oneSnapshotDistinguishesChangedFilesFromMissingOrReplacedRepositories(@TempDir Path root) throws Exception {
        when(catalog.routes()).thenReturn(List.of(repo("live",instance,true),repo("off",instance,false),
                repo("replaced",UUID.randomUUID(),true)));
        when(db.summary(any(),eq(id))).thenReturn(Optional.of(
                new Builds.Summary(id,"sample","1",Instant.EPOCH,"ci",6,2,18,0)));
        var files=new ArrayList<BuildStore.File>();
        var current=new HashMap<Location,Storage.Fingerprint>();
        for(var key:List.of("live","off","replaced","gone")){
            files.add(new BuildStore.File(false,"app",key,instance,"out.jar",hash,3));
            current.put(new Location(key,"out.jar"),new Storage.Fingerprint(key,"out.jar",hash,3));
        }
        files.add(new BuildStore.File(false,"app","live",instance,"changed.jar",hash,3));
        current.put(new Location("live","changed.jar"),new Storage.Fingerprint("live","changed.jar",hash,4));
        files.add(new BuildStore.File(false,"app","live",instance,"missing.jar",hash,3));
        for(var module:List.of("core","api"))
            files.add(new BuildStore.File(true,module,"live",instance,"dep.jar",hash,3));
        current.put(new Location("live","dep.jar"),new Storage.Fingerprint("live","dep.jar","b".repeat(64),3));
        when(db.files(id)).thenReturn(files);
        when(storage.fingerprints(anyCollection())).thenReturn(current);
        when(storage.root()).thenReturn(root);
        Files.writeString(Files.createDirectory(root.resolve("aa")).resolve(hash),"abc");

        var detail=builds.detail(admin,id);
        assertEquals(List.of("available","missing","missing","missing","changed","missing"),
                detail.artifacts().stream().map(Builds.File::state).toList());
        assertEquals(List.of("core","api"),detail.dependencies().stream().map(Builds.File::module).toList());
        assertTrue(detail.dependencies().stream().allMatch(f->f.state().equals("changed") && f.sha256().equals(hash)));
        assertFalse(detail.promotable());
        verify(catalog).routes();
        verify(storage).fingerprints(files.stream().map(f->new Location(f.repo(),f.path())).toList());
    }

    @Test void rejectedSummaryDoesNotReadFileInventory(){
        when(db.summary(any(),eq(id))).thenReturn(Optional.empty());
        assertEquals(404,assertThrows(ResponseStatusException.class,()->builds.detail(admin,id)).getStatusCode().value());
        verify(db,never()).files(any());
        verifyNoInteractions(storage);
    }
}
