package dev.jarbor.repositories;

import dev.jarbor.repositories.internal.persistence.RepositoryPersistence;
import dev.jarbor.configuration.RepositoryReferences;
import java.util.List;
import org.springframework.stereotype.Service;

/** Connection references for configuration and backup checks, without fetching secrets. */
@Service
public class RepositoryConfiguration implements RepositoryReferences {
    private final RepositoryPersistence store;
    RepositoryConfiguration(RepositoryPersistence store){this.store=store;}

    public boolean hasCredentials(){return store.hasCredentials();}
    public List<String> releaseTargets(){return store.releaseTargets();}
    public List<String> remoteUrls(){return store.remoteUrls();}
    public List<String> certificates(){return store.certificates();}
    public List<String> proxies(){return store.proxies();}
}
