package dev.jarbor.artifacts.internal.persistence;

import dev.jarbor.artifactmodel.ArtifactPath;
import dev.jarbor.artifacts.Storage;
import jakarta.persistence.EntityManager;
import java.time.Instant;
import java.util.*;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.*;

@Repository
public class TrashPersistence {
    private final EntityManager em;
    private final TrashBatchStore batches;
    private final TrashFileStore files;
    private final PurgedPathStore purged;
    private final ArtifactNative queries;

    TrashPersistence(EntityManager em,TrashBatchStore batches,TrashFileStore files,PurgedPathStore purged,ArtifactNative queries){
        this.em=em;
        this.batches=batches;
        this.files=files;
        this.purged=purged;
        this.queries=queries;
    }

    public List<String> removed(String repo,String prefix){return batches.removed(repo,prefix);}
    public ArtifactPersistence.Reservation reservation(String repo,String path,String hash){
        return purged.reservation(repo,path,hash);
    }

    public record Batch(UUID id,String repo,String path,boolean whole,boolean indexed){}
    public record Trash(UUID id,String repo,String path,String actor,Instant deleted,String action,long count,long bytes,List<String> paths){}
    public record Page(long total,List<Trash> items){}

    @Transactional(propagation=Propagation.MANDATORY)
    public UUID archive(String repo,String path,String actor,String action,boolean whole,boolean indexed,List<Storage.Item> items){
        var batch=new TrashBatchEntity(repo,path,actor,action,whole,indexed);
        em.persist(batch);
        em.flush();
        var archived=items.stream().map(item->new TrashFileEntity(batch.id,item)).toList();
        archived.forEach(em::persist);
        // The orphan tracker must see every trash reference before removal of the live ones.
        em.flush();
        archived.forEach(em::detach);
        return batch.id;
    }

    @Transactional(propagation=Propagation.MANDATORY)
    public Optional<Batch> lock(UUID id){
        return batches.findById(id).map(b->new Batch(b.id,b.repo,b.path,b.whole,b.indexed));
    }

    public List<Storage.Item> files(Batch batch){
        var rows=files.findByBatchOrderByPath(batch.id);
        rows.forEach(em::detach);
        return rows.stream().map(f->f.item(batch.repo)).toList();
    }

    @Transactional(propagation=Propagation.MANDATORY)
    public void remove(Batch batch){
        // The database cascades to trash_files and checks object references on deletion.
        em.remove(em.getReference(TrashBatchEntity.class,batch.id));
        em.flush();
    }

    public Page list(String visibility,List<?> parameters,String q,int offset,int limit){
        var args=new ArrayList<Object>(parameters);
        String filter=visibility;
        if(!q.isBlank()){
            filter+=" and strpos(lower(repo||'/'||path||' '||actor),?)>0";
            args.add(q.strip().toLowerCase(Locale.ROOT));
        }
        long total=queries.count("select count(*) from trash_batches where "+filter,args);
        if(offset>=total)return new Page(total,List.of());
        args.add(limit);
        args.add(offset);
        // PostgreSQL LATERAL aggregates only the authorized page. Do not fetch every file of a large version.
        var items=queries.rows("""
                select b.id,b.repo,b.path,b.actor,b.deleted,b.action,b.whole,x.n,x.bytes,x.paths
                from (select * from trash_batches where %s order by deleted desc,id limit ? offset ?) b
                join lateral (select count(*) as n,cast(sum(size) as bigint) as bytes,
                    (array_agg(path order by path))[1:100] as paths from trash_files where batch=b.id) x on true
                order by b.deleted desc,b.id
                """.formatted(filter),args).stream().map(r->{
            String path=r.get("path",String.class);
            return new Trash(r.get("id",UUID.class),r.get("repo",String.class),
                    r.get("whole",Boolean.class)?ArtifactPath.parent(path):path,r.get("actor",String.class),
                    ArtifactNative.instant(r.get("deleted")),r.get("action",String.class),
                    r.get("n",Number.class).longValue(),r.get("bytes",Number.class).longValue(),
                    List.of(r.get("paths",String[].class)));
        }).toList();
        return new Page(total,items);
    }
}
