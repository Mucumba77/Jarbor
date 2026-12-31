package dev.jarbor.artifacts;

import dev.jarbor.artifactmodel.ArtifactPath;
import dev.jarbor.identity.Rights;
import dev.jarbor.repositories.Catalog;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.function.BiFunction;

/** Cached reads never initiate a remote transfer. */
public interface CachedResolver {
    record Hit(Storage.Item item,byte[] merged,boolean stale){}
    Hit cached(Catalog.Repo target,String path,Rights rights) throws IOException;

    // Downloads and the inventory preview must agree on member order and snapshot ownership.
    static List<Hit> choose(Catalog.Repo target,String path,List<Catalog.Repo> members,
                            BiFunction<Catalog.Repo,String,Hit> lookup){
        if(target.virtual() && ArtifactPath.snapshot(path) && !ArtifactPath.metadata(path)){
            String meta=ArtifactPath.parent(path)+"/maven-metadata.xml";
            for(var repo:members){
                Hit selected=lookup.apply(repo,meta);
                if(selected==null) continue;
                Hit hit=lookup.apply(repo,path);
                if(hit==null) return List.of();
                return List.of(new Hit(hit.item(),null,hit.stale() || selected.stale()));
            }
            if(!ArtifactPath.name(path).contains("-SNAPSHOT")) return List.of();
        }
        boolean merge=target.virtual() && ArtifactPath.metadata(path) && !ArtifactPath.snapshot(path);
        var hits=new ArrayList<Hit>();
        for(var repo:members){
            Hit hit=lookup.apply(repo,path);
            if(hit==null) continue;
            hits.add(hit);
            if(!merge) break;
        }
        return hits;
    }
}
