package dev.jarbor.webhooks;

import dev.jarbor.shared.Inputs;
import dev.jarbor.artifacts.ArtifactInventory;
import dev.jarbor.artifacts.ArtifactLookup.Location;
import dev.jarbor.artifacts.ArtifactPublication;
import dev.jarbor.configuration.WebhookTarget;
import dev.jarbor.webhooks.internal.persistence.EventStore;
import dev.jarbor.webhooks.internal.persistence.WebhookStore;
import java.net.URI;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import dev.jarbor.shared.DepotProperties;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
class Webhooks {
    private final WebhookStore hooks;
    private final EventStore events;
    private final ArtifactInventory inventory;
    private final List<String> hosts;

    @Autowired
    Webhooks(WebhookStore hooks,EventStore events,ArtifactInventory inventory,DepotProperties settings){
        this(hooks,events,inventory,settings.webhookHosts());
    }

    Webhooks(WebhookStore hooks,EventStore events,ArtifactInventory inventory,
             List<String> hosts){
        this.hooks=hooks;
        this.events=events;
        this.inventory=inventory;
        this.hosts=hosts.stream().map(String::strip).filter(s->!s.isEmpty()).distinct().sorted().toList();
        for(String host:this.hosts) WebhookTarget.endpoint("https://"+host+"/",this.hosts);
    }

    List<String> hosts(){return hosts;}
    URI endpoint(String url){return WebhookTarget.endpoint(url,hosts);}
    static String context(UUID id,String repo,String url,String certificate){
        return String.join("\n","webhook",id.toString(),repo,url,certificate);
    }

    // Only the upload transaction can enqueue an artifact. Do not emit notifications
    // for equivalent re-deployments, metadata merging, checksums or proxy caching.
    @EventListener
    @Transactional(propagation=Propagation.MANDATORY)
    public void deployed(ArtifactPublication item){
        for(UUID hook:subscribers(item.repo(),item.path(),item.sha256()))
            enqueue(hook,"artifact.deployed",item.repo(),item.path(),item.sha256(),item.size());
    }

    // Storage holds the repository write lock and publishes this event before replacing the file.
    // Skip the fingerprint read entirely when there are no active destinations.
    List<UUID> subscribers(String repo,String path,String sha256){
        var ids=hooks.subscribers(repo);
        if(ids.isEmpty())return ids;
        var key=new Location(repo,path);
        var previous=inventory.fingerprints(List.of(key)).get(key);
        return previous!=null && previous.sha256().equals(sha256)?List.of():ids;
    }

    private record Event(UUID id,String type,String created,String repo,String path,String sha256,long size){}
    UUID enqueue(UUID hook,String type,String repo,String path,String sha,long size) {
        var id=UUID.randomUUID();
        var now=Instant.now().truncatedTo(java.time.temporal.ChronoUnit.MICROS);
        var body=Inputs.json.writeValueAsString(new Event(id,type,now.toString(),repo,path,sha,size));
        events.enqueue(id,hook,type,path,now,body);
        return id;
    }
}
