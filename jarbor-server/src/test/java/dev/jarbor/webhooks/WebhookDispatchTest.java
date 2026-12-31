package dev.jarbor.webhooks;

import dev.jarbor.repositories.EnabledRepositories;
import dev.jarbor.webhooks.internal.persistence.EventStore;
import dev.jarbor.webhooks.internal.persistence.EventStore.Destination;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class WebhookDispatchTest {
    private final EventStore events=mock(EventStore.class);
    private final EnabledRepositories repositories=mock(EnabledRepositories.class);
    private final WebhookDispatch queue=new WebhookDispatch(events,repositories);

    @Test void pollsOnlyDistinctDueRepositoriesAndRechecksActivityBeforeClaim(){
        var first=new Destination(UUID.randomUUID(),"live");
        var second=new Destination(UUID.randomUUID(),"live");
        var paused=new Destination(UUID.randomUUID(),"paused");
        when(events.due()).thenReturn(List.of(first,paused,second));
        when(repositories.enabled(List.of("live","paused"))).thenReturn(List.of("live"));
        assertEquals(List.of(first,second),queue.ready());
        verify(repositories).enabled(List.of("live","paused"));
        when(repositories.lockEnabled("live")).thenReturn(false,true);
        assertTrue(queue.claim(first).isEmpty());
        verify(events,never()).claim(any(),any());
        queue.claim(second);
        verify(events).claim(second.hook(),second.repo());
    }

    @Test void emptyQueueDoesNotReadTheCatalog(){
        when(events.due()).thenReturn(List.of());
        assertTrue(queue.ready().isEmpty());
        verifyNoInteractions(repositories);
    }
}
