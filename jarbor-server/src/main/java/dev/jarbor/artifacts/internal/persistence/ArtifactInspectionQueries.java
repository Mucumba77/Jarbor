package dev.jarbor.artifacts.internal.persistence;

import dev.jarbor.artifacts.ArtifactInspection;
import dev.jarbor.repositories.RepositoryInventory.Totals;

import jakarta.persistence.EntityManager;
import org.hibernate.Session;
import org.hibernate.SessionFactory;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.*;
import java.util.*;
import java.util.function.*;

import static org.hibernate.resource.jdbc.spi.PhysicalConnectionHandlingMode.DELAYED_ACQUISITION_AND_HOLD;

/** Bounded, immutable projections for inspection and repair. */
@Repository
public class ArtifactInspectionQueries implements ArtifactInspection {
    private final EntityManager em;
    private final SessionFactory sessions;

    public ArtifactInspectionQueries(EntityManager em){
        this.em=em;
        sessions=em.getEntityManagerFactory().unwrap(SessionFactory.class);
    }

    // PostgreSQL keeps a single snapshot after commit and can spill it to disk.
    // HOLD requires the same physical session until CLOSE, even between transactions.
    private static final String INVENTORY="""
            declare depot_integrity no scroll cursor with hold for
            with paths as (
              select sha256,repo,path,false as trash,size from artifacts
              union all
              select f.sha256,b.repo,f.path,true,f.size from trash_files f join trash_batches b on b.id=f.batch
            ), objects as (
              select distinct on (sha256) sha256,repo,path,trash,count(*) over w as refs,
                  min(size) over w as min_size,max(size) over w as max_size
              from paths window w as (partition by sha256)
              order by sha256,trash,repo,path
            )
            select *,count(*) over () as total from objects order by sha256
            """;

    private static List<ObjectRow> fetch(Session session){
        return session.createNativeQuery("fetch forward 128 from depot_integrity",ObjectRow.class).getResultList();
    }

    private static final class InventoryCancelled extends RuntimeException {}

    @Override
    @Transactional(propagation=Propagation.NEVER)
    public void inspect(BooleanSupplier cancelled,Consumer<Runnable> cancellation,Consumer<ObjectRow> inspect){
        try(var session=sessions.withOptions().connectionHandlingMode(DELAYED_ACQUISITION_AND_HOLD).openSession()){
            List<ObjectRow> page;
            cancellation.accept(session::cancelQuery);
            try{
                if(cancelled.getAsBoolean())return;
                // Force the window aggregate during a cancellable FETCH, before COMMIT materializes the rest.
                page=session.fromTransaction(tx->{
                    session.createNativeMutationQuery(INVENTORY).executeUpdate();
                    // Cancellation between statements cannot interrupt an active query. Roll back instead
                    // of committing a held cursor and materializing the rest of a cancelled inventory.
                    if(cancelled.getAsBoolean())throw new InventoryCancelled();
                    var first=fetch(session);
                    if(cancelled.getAsBoolean())throw new InventoryCancelled();
                    return first;
                });
            }catch(InventoryCancelled ex){
                if(ex.getSuppressed().length>0)throw ex;
                return;
            }catch(org.hibernate.JDBCException ex){
                if(cancelled.getAsBoolean() && "57014".equals(ex.getSQLState()) && ex.getSuppressed().length==0)return;
                throw ex;
            }finally{cancellation.accept(null);}
            try{
                while(!page.isEmpty()){
                    for(var row:page){
                        if(cancelled.getAsBoolean())return;
                        inspect.accept(row);
                    }
                    if(cancelled.getAsBoolean())return;
                    page=fetch(session);
                }
            }finally{
                session.inTransaction(tx->session.createNativeMutationQuery("close depot_integrity").executeUpdate());
            }
        }
    }

    // Stream one ordered union. Both the preview and publication check every binding in the same order.
    @Override
    @Transactional(propagation=Propagation.MANDATORY,readOnly=true)
    public void bindings(String sha256,Consumer<Binding> consume){
        var query=em.createQuery("""
                select b.repo,b.path,b.trash,b.size,b.batch,b.created
                from (
                    select a.repo as repo,a.path as path,false as trash,a.size as size,
                           '' as batch,a.created as created
                    from ArtifactEntity a where a.sha256=:sha256
                    union all
                    select t.repo,f.path,true,f.size,cast(t.id as string),f.created
                    from TrashFileEntity f join TrashBatchEntity t on t.id=f.batch
                    where f.sha256=:sha256
                ) b
                order by b.trash,b.repo,b.path,b.batch
                """,Binding.class);
        query.setParameter("sha256",sha256).setHint(org.hibernate.jpa.HibernateHints.HINT_FETCH_SIZE,128);
        try(var stream=query.getResultStream()){stream.forEachOrdered(consume);}
    }

    // Limit the periodic sample to repositories with quotas. Bind each key once without
    // building a request-sized query for the full storage overview.
    @Override
    @Transactional(propagation=Propagation.MANDATORY,readOnly=true)
    public Map<String,Totals> active(List<String> keys){
        var result=new HashMap<String,Totals>();
        for(int start=0;start<keys.size();start+=1000){
            var rows=em.createQuery("""
                    select a.repo,count(a),sum(a.size) from ArtifactEntity a
                    where a.repo in :keys group by a.repo
                    """,RepositoryTotal.class)
                    .setParameter("keys",keys.subList(start,Math.min(start+1000,keys.size()))).getResultList();
            for(var row:rows)result.put(row.repo(),new Totals(row.count(),row.bytes()));
        }
        return result;
    }

    @Override
    @Transactional(propagation=Propagation.MANDATORY,readOnly=true)
    public Map<String,Totals> deleted(){
        var rows=em.createQuery("""
                select b.repo,count(distinct b.id),sum(f.size)
                from TrashBatchEntity b join TrashFileEntity f on f.batch=b.id group by b.repo
                """,RepositoryTotal.class).getResultList();
        var result=new HashMap<String,Totals>();
        for(var row:rows)result.put(row.repo(),new Totals(row.count(),row.bytes()));
        return result;
    }
}
