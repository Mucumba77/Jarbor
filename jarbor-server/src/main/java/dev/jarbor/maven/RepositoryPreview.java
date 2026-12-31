package dev.jarbor.maven;

import dev.jarbor.shared.Inputs;
import dev.jarbor.identity.IdentityAccess;
import dev.jarbor.artifactmodel.ArtifactPath;
import dev.jarbor.artifacts.Storage;
import dev.jarbor.artifacts.ArtifactInventory;
import dev.jarbor.identity.Access;
import dev.jarbor.artifacts.CachedResolver;
import dev.jarbor.repositories.Catalog;
import static dev.jarbor.repositories.RepositoryDraft.draft;
import tools.jackson.databind.JsonNode;
import java.time.Instant;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import static dev.jarbor.shared.Inputs.require;

/** Read-only comparison against a single catalog snapshot. Never invokes a transport or reads blobs. */
@Service
class RepositoryPreview {
    enum State {HIT,MERGED,MISS,DISABLED,FILTERED,PRIVATE}
    enum Decision {LOCAL,CACHE,OFFLINE,MISS,OFFLINE_MISS,DISABLED,FILTERED,PRIVATE,REMOTE_UNKNOWN,EXPIRED}
    enum Change {NEW,UNCHANGED,ROUTE,CONTENT,LOST,FOUND,SOURCES}
    record Step(String repo,boolean metadata,Decision result){}
    record Result(State state,List<String> sources,String sha256,boolean uncertain,List<Step> steps){}
    record Comparison(String repo,boolean virtual,Result before,Result after,Change change){}
    record Report(String path,String checksum,List<Comparison> items){}

    private final Catalog c;
    private final IdentityAccess access;
    private final ArtifactInventory artifacts;
    RepositoryPreview(Catalog c,IdentityAccess access,ArtifactInventory artifacts){
        this.c=c;
        this.access=access;
        this.artifacts=artifacts;
    }

    @Transactional(isolation=Isolation.REPEATABLE_READ,readOnly=true)
    Report compare(Access.User user,JsonNode input){
        require(input.size()==2 && input.has("repository") && input.has("path"),"Repository und Pfad erforderlich.");
        require(input.get("path").isString(),"Ungültiges Feld: path");
        var raw=input.get("path").stringValue();
        require(raw.length()<=1507,"Ungültige Pfadlänge");
        var checksum=ArtifactPath.sidecar(raw);
        var path=Inputs.artifactPath("/"+raw,checksum);
        access.refreshAdmin(user);
        var routes=new LinkedHashMap<String,Catalog.Repo>();
        for(var repo:c.routes()) routes.put(repo.key(),repo);
        var draft=draft(input.path("repository"),routes);
        var metadata=ArtifactPath.snapshot(path)&&!ArtifactPath.metadata(path)?ArtifactPath.parent(path)+"/maven-metadata.xml":path;
        var files=artifacts.preview(path,metadata);
        var inventory=new Inventory(c,path,routes,files,Instant.now());
        var comparisons=new ArrayList<Comparison>();
        comparisons.add(inventory.compare(draft.key(),draft));
        for(var repo:routes.values()){
            if(repo.virtual()&&repo.members().contains(draft.key()))comparisons.add(inventory.compare(repo.key(),draft));
        }
        return new Report(path,checksum,comparisons);
    }

    static Change change(Result before,Result after){
        if(before==null)return Change.NEW;
        if(before.equals(after))return Change.UNCHANGED;
        if(before.sources.isEmpty()!=after.sources.isEmpty())return before.sources.isEmpty()?Change.FOUND:Change.LOST;
        if(!before.sources.equals(after.sources)&&(before.state==State.MERGED||after.state==State.MERGED))return Change.SOURCES;
        if(!before.sha256.equals(after.sha256))return Change.CONTENT;
        return Change.ROUTE;
    }

    static final class Inventory {
        private final Catalog catalog;
        private final String path;
        private final Map<String,Catalog.Repo> routes;
        private final Instant now;
        private final Map<String,Storage.Item> files=new HashMap<>(), metadata=new HashMap<>();

        Inventory(Catalog catalog,String path,Map<String,Catalog.Repo> routes,List<Storage.Item> items,Instant now){
            this.catalog=catalog;this.path=path;this.routes=routes;this.now=now;
            for(var item:items) (item.path().equals(path)?files:metadata).put(item.repo(),item);
        }

        Comparison compare(String key,Catalog.Repo draft){
            var original=routes.get(key);
            var proposed=key.equals(draft.key())?draft:original;
            var before=original==null?null:resolve(original,null);
            var after=resolve(proposed,draft);
            return new Comparison(key,proposed.virtual(),before,after,change(before,after));
        }

        private Result resolve(Catalog.Repo target,Catalog.Repo draft){
            if(target.virtual()&&(!target.enabled()||!target.options().accepts(path)))
                return new Result(target.enabled()?State.FILTERED:State.DISABLED,List.of(),"",false,List.of());
            var members=target.virtual()?target.members().stream().map(key->
                    draft!=null&&key.equals(draft.key())?draft:routes.get(key)).toList():List.of(target);
            var steps=new ArrayList<Step>();
            var hits=CachedResolver.choose(target,path,members,(repo,file)->{
                boolean probe=!file.equals(path);
                var item=(probe?metadata:files).get(repo.key());
                var decision=decide(repo,file,item);
                steps.add(new Step(repo.key(),probe,decision));
                return switch(decision){
                    case LOCAL,CACHE,OFFLINE,EXPIRED -> new CachedResolver.Hit(item,null,false);
                    default -> null;
                };
            });
            boolean uncertain=steps.stream().anyMatch(s->s.result==Decision.REMOTE_UNKNOWN||s.result==Decision.EXPIRED);
            var sources=hits.stream().map(h->h.item().repo()).toList();
            var state=switch(hits.size()){
                case 0 -> target.virtual()?State.MISS:switch(steps.getFirst().result){
                    case DISABLED -> State.DISABLED;
                    case FILTERED -> State.FILTERED;
                    case PRIVATE -> State.PRIVATE;
                    default -> State.MISS;
                };
                case 1 -> State.HIT;
                default -> State.MERGED;
            };
            return new Result(state,sources,hits.size()==1?hits.getFirst().item().sha256():"",uncertain,steps);
        }

        private Decision decide(Catalog.Repo repo,String file,Storage.Item item){
            if(!repo.enabled())return Decision.DISABLED;
            if(!repo.options().accepts(file))return Decision.FILTERED;
            if(repo.remote()&&catalog.internal(file))return Decision.PRIVATE;
            if(!repo.remote())return item==null?Decision.MISS:Decision.LOCAL;
            if(repo.offline())return item==null?Decision.OFFLINE_MISS:Decision.OFFLINE;
            if(item==null)return Decision.REMOTE_UNKNOWN;
            // Keep the installed cache lifetimes. The draft carries only routing fields.
            return Resolver.fresh(item,routes.get(repo.key()).options(),now)?Decision.CACHE:Decision.EXPIRED;
        }
    }
}
