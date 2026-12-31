package dev.jarbor.configuration;

import dev.jarbor.configuration.internal.persistence.SetupStore;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/** Preview reads one snapshot. Applying a ticket re-reads the references in the admin transaction. */
@Service
@Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
public class SettingsReferences {
    record Options(List<String> groups,List<String> repositories){}
    record Dependencies(Options options,Set<String> certificates,List<String> proxies,
                        List<String> remoteUrls,List<String> webhookUrls){}

    private final SetupStore setup;
    private final SettingsAccess identities;
    private final RepositoryReferences repositories;
    private final WebhookReferences webhooks;

    SettingsReferences(SetupStore setup,SettingsAccess identities,RepositoryReferences repositories,
                       WebhookReferences webhooks){
        this.setup=setup;
        this.identities=identities;
        this.repositories=repositories;
        this.webhooks=webhooks;
    }

    public Options options(){
        if(!setup.existsByStep("repositories"))
            throw new IllegalStateException("Einrichtung der Repositories unvollständig.");
        return new Options(identities.groupNames(),repositories.releaseTargets());
    }

    public Dependencies dependencies(){
        var available=options();
        var profiles=new HashSet<>(repositories.certificates());
        profiles.addAll(webhooks.certificates());
        return new Dependencies(available,Set.copyOf(profiles),repositories.proxies(),
                repositories.remoteUrls(),webhooks.urls());
    }
}
