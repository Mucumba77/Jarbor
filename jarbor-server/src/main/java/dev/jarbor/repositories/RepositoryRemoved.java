package dev.jarbor.repositories;

import java.util.UUID;

/** Identifies the removed instance even when the repository key is reused. */
public record RepositoryRemoved(UUID instanceId){}
