package dev.jarbor.operations.internal.persistence;

import jakarta.persistence.QueryHint;
import java.time.Instant;
import java.util.*;
import java.util.stream.Stream;
import org.hibernate.jpa.HibernateHints;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.Repository;
import org.springframework.transaction.annotation.*;

public interface ObservationStore extends Repository<ObservationEntity,String> {
    record Observation(String sha256,Instant observedAt){}

    @Transactional(readOnly=true)
    default Map<String,Instant> observations(){
        var result=new HashMap<String,Instant>();
        try(var stream=all()){
            stream.forEach(row->result.put(row.sha256(),row.observedAt()));
        }
        return result;
    }

    @QueryHints(@QueryHint(name=HibernateHints.HINT_FETCH_SIZE,value="500"))
    @Query("select new dev.jarbor.operations.internal.persistence.ObservationStore$Observation(o.sha256,o.observedAt) from ObservationEntity o")
    Stream<Observation> all();

    // The trigger may already have dated a blob. Keep its timestamp, and let PostgreSQL date new rows.
    @Transactional(propagation=Propagation.MANDATORY)
    @Modifying
    @Query("""
            insert into ObservationEntity(sha256)
            select function(unnest as String,:hashes) on conflict do nothing
            """)
    void observeBatch(String[] hashes);

    @Transactional(propagation=Propagation.MANDATORY)
    @Modifying @Query("delete from ObservationEntity o where o.sha256 in :hashes")
    void forgetBatch(Collection<String> hashes);

    default void observe(List<String> hashes){
        for(int i=0;i<hashes.size();i+=500)
            observeBatch(hashes.subList(i,Math.min(i+500,hashes.size())).toArray(String[]::new));
    }

    default void forget(Set<String> hashes){
        var batch=new ArrayList<String>(500);
        for(String hash:hashes){
            batch.add(hash);
            if(batch.size()==500){forgetBatch(batch);batch.clear();}
        }
        if(!batch.isEmpty())forgetBatch(batch);
    }
}
