package dev.jarbor.artifacts;

import dev.jarbor.repositories.RepositoryInventory;
import dev.jarbor.repositories.PathVisibility;
import java.util.*;
import dev.jarbor.artifacts.internal.persistence.ArtifactPersistence;
import dev.jarbor.artifacts.internal.persistence.ArtifactRetentionStore;
import org.springframework.stereotype.Component;

/** Aggregate the local artifact index without loading every path into memory. */
@Component
public class ArtifactInventory implements RepositoryInventory {
    private final ArtifactPersistence db;
    private final ArtifactRetentionStore retention;
    ArtifactInventory(ArtifactPersistence db,ArtifactRetentionStore retention){
        this.db=db;
        this.retention=retention;
    }

    public Map<ArtifactLookup.Location,Storage.Fingerprint> fingerprints(Collection<ArtifactLookup.Location> locations){
        return db.fingerprints(locations);
    }

    @Override public long bytesExcept(String key,String replaced){return retention.bytesExcept(key,replaced);}
    @Override public boolean hasTrash(String key){return retention.existsByRepo(key);}

    public List<Storage.Item> preview(String path,String metadata){
        return db.preview(path,metadata);
    }

    @Override public Map<String,Totals> totals(String key){return db.totals(key);}

    @Override public Map<String,Totals> visibleTotals(List<PathVisibility> paths){
        return db.visibleTotals(paths);
    }
}
