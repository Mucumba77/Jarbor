package dev.jarbor.repositories;

import java.util.List;
import java.util.Map;

/** Aggregates over the artifact index, keyed by physical repository. */
public interface RepositoryInventory {
    record Totals(long count,long bytes){
        public static final Totals EMPTY=new Totals(0,0);
    }

    Map<String,Totals> totals(String key);
    Map<String,Totals> visibleTotals(List<PathVisibility> paths);
    long bytesExcept(String key,String replaced);
    boolean hasTrash(String key);
}
