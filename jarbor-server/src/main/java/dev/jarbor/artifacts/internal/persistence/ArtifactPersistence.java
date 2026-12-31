package dev.jarbor.artifacts.internal.persistence;

import dev.jarbor.shared.PathCriteria;
import dev.jarbor.repositories.PathVisibility;
import jakarta.persistence.EntityManager;
import dev.jarbor.repositories.RepositoryInventory.Totals;
import dev.jarbor.artifacts.CoordinateSearch;
import dev.jarbor.artifacts.Storage.Item;
import dev.jarbor.artifacts.Storage.Fingerprint;
import dev.jarbor.artifacts.ArtifactLookup.Location;
import java.util.*;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.*;

@Repository
public class ArtifactPersistence {
    private final ArtifactStore files;
    private final EntityManager em;
    private final TrashPersistence trash;
    private final ArtifactMutations changes;

    ArtifactPersistence(ArtifactStore files,EntityManager em,TrashPersistence trash,ArtifactMutations changes){
        this.files=files;
        this.em=em;
        this.trash=trash;
        this.changes=changes;
    }

    public Map<Location,Fingerprint> fingerprints(Collection<Location> locations){
        if(locations.isEmpty())return Map.of();
        var keys=locations.stream().distinct().map(l->new ArtifactId(l.repo(),l.path())).toList();
        var result=new HashMap<Location,Fingerprint>();
        for(var row:files.fingerprints(keys))result.put(new Location(row.repo(),row.path()),row);
        return result;
    }

    public Item find(String repo,String path){
        return em.createQuery(ArtifactStore.SUMMARY+ArtifactStore.KEY,Item.class)
                .setParameter("repo",repo).setParameter("path",path).getSingleResultOrNull();
    }
    public Item annotated(String repo,String path){return files.annotated(repo,path).orElse(null);}
    public List<Item> preview(String path,String metadata){return files.preview(path,metadata);}

    public Map<String,Totals> totals(String key){
        var result=new HashMap<String,Totals>();
        for(var row:files.totals(key))result.put(row.repo(),new Totals(row.count(),row.bytes()));
        return result;
    }

    public Map<String,Totals> visibleTotals(List<PathVisibility> paths){
        var result=new HashMap<String,Totals>();
        if(paths.isEmpty())return result;
        var cb=em.getCriteriaBuilder();
        var query=cb.createQuery(RepositoryTotal.class);
        var file=query.from(ArtifactEntity.class);
        query.select(cb.construct(RepositoryTotal.class,file.get("repo"),cb.count(file),cb.sum(file.<Long>get("size"))))
                .where(PathCriteria.visible(cb,file.get("repo"),file.get("path"),paths))
                .groupBy(file.get("repo"));
        for(var row:em.createQuery(query).getResultList())result.put(row.repo(),new Totals(row.count(),row.bytes()));
        return result;
    }

    public boolean accepts(String repo,String path,String actor,long since,String algorithm,String value){
        return files.accepts(repo,path,actor,since,algorithm,value);
    }

    public List<String> removed(String repo,String prefix){return trash.removed(repo,prefix);}
    public record Reservation(boolean inTrash,boolean hashConflict){}
    public Reservation reservation(String repo,String path,String hash){return trash.reservation(repo,path,hash);}
    public boolean hasFiles(String repo,String directory){return changes.hasFiles(repo,directory);}
    public void link(Item item,String repo,String path){changes.link(item,repo,path);}

    @Transactional(propagation=Propagation.MANDATORY)
    public int publish(Item item,boolean mutable){
        return publish(item,mutable,CoordinateSearch.json(item.path()));
    }

    @Transactional(propagation=Propagation.MANDATORY)
    public int publish(Item item,boolean mutable,String coordinates){
        return files.publish(item.repo(),item.path(),item.size(),item.sha256(),item.sha1(),item.md5(),item.sha512(),
                coordinates,mutable);
    }

    @Transactional(propagation=Propagation.MANDATORY)
    public void remember(String repo,String path,String receipt,long since){
        if(files.remember(repo,path,receipt,since)!=1)throw new IllegalStateException("Fehlende Maven-Metadaten");
    }
}
