package dev.jarbor.repositories;

/** Paused hooks also reserve their repository key. */
public interface RepositoryWebhooks {
    boolean hasWebhookForRepository(String key);
}
