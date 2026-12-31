package dev.jarbor.artifacts.internal.persistence;

import dev.jarbor.artifacts.CoordinateSearch;
import dev.jarbor.artifacts.Storage.Item;
import java.util.*;
import org.springframework.stereotype.Repository;

@Repository
public class UsagePersistence {
    private final ArtifactNative db;
    private final UsageStore usage;

    UsagePersistence(ArtifactNative db,UsageStore usage){
        this.db=db;
        this.usage=usage;
    }

    public List<Item> pending(int limit){
        return db.rows("select "+ArtifactNative.SUMMARY+
                " from artifacts where (usage_state is null or usage_format is null) and "+
                CoordinateSearch.POMS+" order by repo,path limit ?",List.of(limit))
                .stream().map(ArtifactNative::item).toList();
    }

    public void indexBatch(String batch){usage.indexBatch(batch);}
    public void retry(String hash){usage.retry(hash);}
}
