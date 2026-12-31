package dev.jarbor.artifacts;

import dev.jarbor.artifacts.internal.persistence.ArtifactBrowsePersistence;
import dev.jarbor.artifactmodel.ArtifactPath;
import dev.jarbor.identity.Access;
import dev.jarbor.repositories.Catalog;
import java.util.*;
import org.springframework.stereotype.Service;

/** Access paths for exactly one repository-relative filename, based on a consistent catalog snapshot. */
@Service
class ArtifactLocations {
    private final ArtifactBrowsePersistence queries;
    private final Catalog c;
    ArtifactLocations(ArtifactBrowsePersistence queries,Catalog c){
        this.queries=queries;
        this.c=c;}

    record Location(String repo,String type,String source,String state,String sha256){}

    private static Location location(Catalog.Repo via,Storage.Item stored,Storage.Item selected){
        String state=stored.repo().equals(selected.repo())?"selected":
                stored.sha256().equals(selected.sha256())?"identical":"different";
        return new Location(via.key(),via.type(),stored.repo(),state,stored.sha256());
    }

    List<Location> list(Access.User user,Storage.Item selected,List<Catalog.Repo> repositories){
        String path=selected.path();
        String metadata=ArtifactPath.snapshot(path)?ArtifactPath.parent(path)+"/maven-metadata.xml":path;
        var files=new HashMap<String,CachedResolver.Hit>();
        var providers=new HashMap<String,CachedResolver.Hit>();
        var items=queries.locations(user.rights(),path,metadata);
        for(var item:items){
            var hit=new CachedResolver.Hit(item,null,false);
            if(item.path().equals(path)) files.put(item.repo(),hit);
            if(item.path().equals(metadata)) providers.put(item.repo(),hit);
        }
        var members=new HashMap<String,Catalog.Repo>();
        var result=new ArrayList<Location>();
        for(var repo:repositories){
            if(repo.virtual()) continue;
            members.put(repo.key(),repo);
            var hit=files.get(repo.key());
            if(hit!=null) result.add(location(repo,hit.item(),selected));
        }
        for(var group:repositories){
            if(!group.virtual() || !group.enabled() || !user.rights().read(group.key(),path)
                    || !group.options().accepts(path) || group.members().stream().noneMatch(files::containsKey)) continue;
            var ordered=group.members().stream().map(members::get).filter(Objects::nonNull).toList();
            var hits=CachedResolver.choose(group,path,ordered,(member,file)->
                    (file.equals(path)?files:providers).get(member.key()));
            if(hits.size()==1) result.add(location(group,hits.getFirst().item(),selected));
            else result.add(new Location(group.key(),group.type(),null,hits.isEmpty()?"unavailable":"merged",null));
        }
        result.sort(Comparator.comparingInt((Location loc)->loc.repo().equals(selected.repo())?0:loc.type().equals("virtual")?1:2)
                .thenComparing(Location::repo));
        return result;
    }
}
