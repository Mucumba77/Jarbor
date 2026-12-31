package dev.jarbor.artifacts;

import dev.jarbor.artifacts.internal.persistence.ArtifactRetentionStore;
import dev.jarbor.audit.PurgeAudit;
import java.time.Instant;
import java.util.*;
import java.util.function.Consumer;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/** Snapshot of references and eligible trash batches for manual and scheduled cleanup. */
@Service
public class ArtifactRetention {
    private final ArtifactRetentionStore store;
    private final PurgeAudit audit;

    ArtifactRetention(ArtifactRetentionStore store,PurgeAudit audit){
        this.store=store;
        this.audit=audit;
    }

    public record Batch(UUID id,String repo,String path,boolean whole,Instant deleted,long files,long bytes){}
    public record Deferred(String hash,long size){}
    public record Plan(long count,long files,long bytes,List<Batch> samples,SortedMap<String,Long> deferred){}

    @Transactional(readOnly=true)
    public Set<String> references(){
        var used=new HashSet<String>();
        try(var hashes=store.references()){hashes.forEach(used::add);}
        return used;
    }

    @Transactional(readOnly=true)
    public Plan plan(String repo,int days,Consumer<String> stamp){
        int hours=Math.multiplyExact(days,-24);
        var samples=new ArrayList<Batch>();
        long count=0,files=0,bytes=0;
        try(var batches=store.batches(repo,hours)){
            var rows=batches.iterator();
            while(rows.hasNext()){
                var b=rows.next();
                stamp.accept(b.id.toString());
                if(count<100)samples.add(b);
                count++;
                files+=b.files;
                bytes+=b.bytes;
            }
        }
        var deferred=new TreeMap<String,Long>();
        if(count>0)try(var held=store.deferred(repo,hours)){
            held.forEach(item->deferred.put(item.hash,item.size));
        }
        return new Plan(count,files,bytes,samples,deferred);
    }

    @Transactional(propagation=Propagation.MANDATORY)
    public void purge(String actor,String repo,int days){
        int hours=Math.multiplyExact(days,-24);
        store.remember(repo,hours);
        int recorded=audit.logPurge(actor,repo,days);
        if(recorded!=store.purge(repo,hours))
            throw new ResponseStatusException(HttpStatus.CONFLICT,"Der Stand hat sich geändert. Bitte neu laden und prüfen.");
    }
}
