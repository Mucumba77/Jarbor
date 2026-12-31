package dev.jarbor.webhooks;

import dev.jarbor.repositories.EnabledRepositories;
import dev.jarbor.webhooks.internal.persistence.EventStore;
import dev.jarbor.webhooks.internal.persistence.EventStore.Destination;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Short database operations only. The sender opens the HTTPS connection after claim returns. */
@Service
class WebhookDispatch {
    private final EventStore events;
    private final EnabledRepositories repositories;

    WebhookDispatch(EventStore events,EnabledRepositories repositories){
        this.events=events;
        this.repositories=repositories;
    }

    List<Destination> ready(){
        var due=events.due();
        if(due.isEmpty())return due;
        var keys=due.stream().map(Destination::repo).distinct().toList();
        var enabled=Set.copyOf(repositories.enabled(keys));
        return due.stream().filter(d->enabled.contains(d.repo())).toList();
    }

    @Transactional
    Optional<EventStore.Job> claim(Destination target){
        // The earlier poll is only a hint. Recheck under lock even for a worker draining a long queue.
        if(!repositories.lockEnabled(target.repo()))return Optional.empty();
        return events.claim(target.hook(),target.repo());
    }
}
