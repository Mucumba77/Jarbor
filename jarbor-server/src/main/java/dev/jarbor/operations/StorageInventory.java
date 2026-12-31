package dev.jarbor.operations;

import dev.jarbor.artifacts.ArtifactInspection;
import dev.jarbor.repositories.RepositoryCapacity;
import dev.jarbor.repositories.RepositoryInventory;
import dev.jarbor.repositories.RepositoryInventory.Totals;
import java.time.Instant;
import java.util.*;
import java.util.function.Consumer;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;

/** Keep repository identity, quota and file aggregates on a single PostgreSQL snapshot. */
@Service
@Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
class StorageInventory {
    record Sample(UUID instance,String key,String type,boolean enabled,long quota,long files,long bytes){}
    record Usage(String key,String type,long activeBytes,long trashBytes,long trashCount,long quotaBytes,String revision){}
    record Binding(String repo,String path,boolean trash,long size,UUID instanceId,String batch,Instant created){}

    private final RepositoryCapacity repositories;
    private final RepositoryInventory inventory;
    private final ArtifactInspection artifacts;

    StorageInventory(RepositoryCapacity repositories,RepositoryInventory inventory,ArtifactInspection artifacts){
        this.repositories=repositories;
        this.inventory=inventory;
        this.artifacts=artifacts;
    }

    List<Sample> repositories(boolean full){
        var rows=repositories.list(!full);
        if(rows.isEmpty())return List.of();
        var active=full?inventory.totals(null):artifacts.active(rows.stream().map(RepositoryCapacity.Entry::key).toList());
        return rows.stream().map(row->{
            var files=active.getOrDefault(row.key(),Totals.EMPTY);
            return new Sample(row.instance(),row.key(),row.type(),row.enabled(),row.quota(),files.count(),files.bytes());
        }).toList();
    }

    List<Usage> usage(){
        var rows=repositories.list(false);
        var active=inventory.totals(null);
        var deleted=artifacts.deleted();
        // Keep the physical sides independent. A multi-file batch counts once and cannot multiply active bytes.
        return rows.stream().filter(row->!row.type().equals("virtual")).map(row->{
            var trash=deleted.getOrDefault(row.key(),Totals.EMPTY);
            return new Usage(row.key(),row.type(),active.getOrDefault(row.key(),Totals.EMPTY).bytes(),
                    trash.bytes(),trash.count(),row.quota(),row.revision().toString());
        }).toList();
    }

    void bindings(String sha256,Consumer<Binding> consume){
        var instances=new HashMap<String,UUID>();
        for(var row:repositories.instances())instances.put(row.key(),row.id());
        artifacts.bindings(sha256,row->{
            var id=instances.get(row.repo());
            if(id==null)throw new IllegalStateException("Fehlende Repository-Instanz für einen Dateiverweis.");
            consume.accept(new Binding(row.repo(),row.path(),row.trash(),row.size(),id,row.batch(),row.created()));
        });
    }
}
