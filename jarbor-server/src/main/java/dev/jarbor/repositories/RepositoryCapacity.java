package dev.jarbor.repositories;

import java.util.List;
import java.util.UUID;

/** Repository identity and quota configuration, without connection details or credentials. */
public interface RepositoryCapacity {
    record Entry(String key,String type,UUID instance,boolean enabled,long quota,UUID revision){}
    record Instance(String key,UUID id){}

    List<Entry> list(boolean quotasOnly);
    List<Instance> instances();
}
