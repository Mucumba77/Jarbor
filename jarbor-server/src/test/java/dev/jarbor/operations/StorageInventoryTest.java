package dev.jarbor.operations;

import dev.jarbor.artifacts.ArtifactInspection;
import dev.jarbor.repositories.RepositoryCapacity;
import dev.jarbor.repositories.RepositoryInventory;
import dev.jarbor.repositories.RepositoryInventory.Totals;
import java.time.Instant;
import java.util.*;
import java.util.function.Consumer;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class StorageInventoryTest {
    private final RepositoryCapacity repositories=mock(RepositoryCapacity.class);
    private final RepositoryInventory inventory=mock(RepositoryInventory.class);
    private final ArtifactInspection artifacts=mock(ArtifactInspection.class);
    private final StorageInventory storage=new StorageInventory(repositories,inventory,artifacts);

    @Test void shortSampleReadsOnlyQuotaRepositories(){
        when(repositories.list(true)).thenReturn(List.of());
        assertTrue(storage.repositories(false).isEmpty());
        verifyNoInteractions(artifacts,inventory);
        var instance=UUID.randomUUID();
        when(repositories.list(true)).thenReturn(List.of(
                new RepositoryCapacity.Entry("local","local",instance,false,100,UUID.randomUUID())));
        when(artifacts.active(List.of("local"))).thenReturn(Map.of("local",new Totals(3,80)));
        assertEquals(List.of(new StorageInventory.Sample(instance,"local","local",false,100,3,80)),
                storage.repositories(false));
        verify(artifacts).active(List.of("local"));
        verifyNoMoreInteractions(artifacts);
        verifyNoInteractions(inventory);
    }

    @Test void repairRejectsABindingWithoutRepositoryIdentity(){
        var hash="a".repeat(64);
        when(repositories.instances()).thenReturn(List.of());
        doAnswer(call->{
            Consumer<ArtifactInspection.Binding> consume=call.getArgument(1);
            consume.accept(new ArtifactInspection.Binding("deleted","a.jar",false,42,"",Instant.EPOCH));
            return null;
        }).when(artifacts).bindings(eq(hash),any());
        assertThrows(IllegalStateException.class,()->storage.bindings(hash,row->fail("Unknown repository accepted")));
    }
}
