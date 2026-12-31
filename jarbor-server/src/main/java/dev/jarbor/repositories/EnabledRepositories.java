package dev.jarbor.repositories;

import java.util.Collection;
import java.util.List;

/** Batch visibility and the final lock before a delivery is claimed. */
public interface EnabledRepositories {
    List<String> enabled(Collection<String> keys);
    boolean lockEnabled(String key);
}
