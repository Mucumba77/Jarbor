package dev.jarbor.repositories;

import dev.jarbor.identity.Rights;
import dev.jarbor.shared.PathCriteria;
import dev.jarbor.repositories.Catalog.Repo;
import java.util.*;
import java.util.stream.Stream;

/** The same physical routes and Maven filters apply to artifacts and their public history. */
public record PathVisibility(String key,List<String> grants,List<String> includes,List<String> excludes) implements PathCriteria.Scope {
    public static List<PathVisibility> physical(List<Repo> rows,List<String> privateGroups,Repo target,Rights rights){
        return rows.stream().filter(r->r.enabled() && !r.virtual() && rights.visible(r.key()))
                .filter(r->target==null || !target.virtual() || target.members().contains(r.key()))
                .map(r->new PathVisibility(r.key(),grants(rights,r.key()),r.options().includes(),
                        r.remote()?Stream.concat(r.options().excludes().stream(),privateGroups.stream()).distinct().toList()
                                :r.options().excludes()))
                .toList();
    }

    /** An empty prefix grants the entire repository. An empty list grants nothing. */
    public static List<String> grants(Rights rights,String key){
        return rights.scoped()?rights.readablePrefixes(key):List.of("");
    }
}
