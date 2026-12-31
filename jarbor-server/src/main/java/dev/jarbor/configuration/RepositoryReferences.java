package dev.jarbor.configuration;

import java.util.List;

/** Repository settings that must remain valid after a configuration change. */
public interface RepositoryReferences {
    boolean hasCredentials();
    List<String> releaseTargets();
    List<String> remoteUrls();
    List<String> certificates();
    List<String> proxies();
}
