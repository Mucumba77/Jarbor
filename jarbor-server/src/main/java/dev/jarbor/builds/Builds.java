package dev.jarbor.builds;

import dev.jarbor.identity.IdentityAccess;
import dev.jarbor.builds.internal.persistence.BuildStore;
import dev.jarbor.repositories.PathVisibility;
import dev.jarbor.artifactmodel.ArtifactPath;
import dev.jarbor.artifacts.Storage;
import dev.jarbor.artifacts.BuildLinks;
import dev.jarbor.artifacts.ArtifactLookup.Location;
import dev.jarbor.identity.Access;
import dev.jarbor.repositories.Catalog;
import com.fasterxml.jackson.annotation.JsonIgnore;
import java.io.*;
import java.nio.file.*;
import java.time.Instant;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static dev.jarbor.shared.Inputs.require;
import static org.springframework.http.HttpStatus.*;

@Service
public class Builds implements BuildLinks {
    public record Summary(UUID id,String name,String number,Instant created,String actor,long artifacts,long dependencies,
                   long bytes,long promotions){}
    record File(String module,String repo,String path,String sha256,long size,String state,@JsonIgnore UUID instance){}
    public record Promotion(String targetRepo,String actor,Instant created,int count,long bytes){}
    record Detail(Summary build,List<File> artifacts,List<File> dependencies,List<Promotion> promotions,boolean promotable){}
    public record Page(long total,List<Summary> items){}
    private final IdentityAccess identities;
    private final BuildStore db;
    private final Catalog c;
    private final Storage store;
    Builds(IdentityAccess identities,BuildStore db,Catalog c,Storage store){
        this.identities=identities;
        this.db=db;
        this.c=c;this.store=store;}

    static void conflict(boolean bad,String message){
        if(bad) throw new ResponseStatusException(CONFLICT,message);
    }
    static void allow(boolean permitted){
        if(!permitted) throw new ResponseStatusException(FORBIDDEN,"Erforderliche Berechtigung fehlt.");
    }
    static ResponseStatusException missing(){
        return new ResponseStatusException(NOT_FOUND,"Build nicht gefunden.");
    }
    Access.User lock(Access.User user){
        return identities.lockForPublication(user);
    }

    private BuildStore.Scope scope(Access.User user){
        if(user.role().equals("admin"))return new BuildStore.Scope(true,List.of(),Map.of());
        return scope(user,c.routes());
    }

    private BuildStore.Scope scope(Access.User user,List<Catalog.Repo> repos){
        if(user.role().equals("admin"))return new BuildStore.Scope(true,List.of(),Map.of());
        var instances=new HashMap<String,UUID>();
        for(var repo:repos)instances.put(repo.key(),repo.instanceId());
        return new BuildStore.Scope(false,PathVisibility.physical(repos,c.groups,null,user.rights()),instances);
    }

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    Page list(Access.User user,String q,String name,int offset,int limit){
        require(offset>=0 && limit>0 && limit<=200 && q.length()<=512 && name.length()<=128,"Ungültiger Suchbereich.");
        return db.list(scope(user),q.strip().toLowerCase(Locale.ROOT),name,offset,limit);
    }

    public record Run(String key,Instant latest){}
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    List<Run> runs(Access.User user,String name){
        var rows=db.runs(scope(user),name);
        if(name!=null && rows.isEmpty())throw missing();
        return rows;
    }

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    Detail detail(Access.User user,String name,String number){
        return detail(user,db.findId(name,number).orElseThrow(Builds::missing));
    }

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    Detail detail(Access.User user,UUID id){
        var routes=c.routes();
        var scope=scope(user,routes);
        var build=db.summary(scope,id).orElseThrow(Builds::missing);
        var rows=db.files(id);
        // One bulk read, including repeated dependencies. Never match a replacement repository by name.
        var current=store.fingerprints(rows.stream().map(f->new Location(f.repo(),f.path())).toList());
        var enabled=new HashMap<String,UUID>();
        for(var repo:routes)if(repo.enabled())enabled.put(repo.key(),repo.instanceId());
        var outputs=new ArrayList<File>();
        var dependencies=new ArrayList<File>();
        for(var row:rows){
            var live=current.get(new Location(row.repo(),row.path()));
            String state="missing";
            if(live!=null && row.instance().equals(enabled.get(row.repo()))){
                if(!row.sha256().equals(live.sha256()) || row.size()!=live.size()) state="changed";
                else if(present(live.sha256(),row.size())) state="available";
            }
            var file=new File(row.module(),row.repo(),row.path(),row.sha256(),row.size(),state,row.instance());
            (row.dependency()?dependencies:outputs).add(file);
        }
        var promotions=db.promotions(scope,id);
        boolean promotable=!outputs.isEmpty() && outputs.stream().allMatch(f->
                f.state.equals("available") && !ArtifactPath.snapshot(f.path));
        return new Detail(build,outputs,dependencies,promotions,promotable);
    }

    @Override
    public List<Link> links(Access.User user,Catalog.Repo source,Storage.Item item){
        return db.links(scope(user),reference(source,item));
    }

    private static BuildStore.Reference reference(Catalog.Repo source,Storage.Item item){
        return new BuildStore.Reference(source.key(),source.instanceId(),item.path(),item.sha256(),item.size());
    }

    public record Consumer(UUID id,String name,String number,Instant created,String actor){}
    public record Evidence(long count,List<Consumer> rows){}
    public Evidence evidence(Access.User user,Catalog.Repo source,Storage.Item file,String term,
                             boolean includeRows,int offset,int limit){
        return db.evidence(scope(user),reference(source,file),term,includeRows,offset,limit);
    }

    private boolean present(String sha,long size){
        var path=store.root().resolve(sha.substring(0,2)).resolve(sha);
        try{
            return Files.isRegularFile(path,LinkOption.NOFOLLOW_LINKS) && Files.size(path)==size && Files.isReadable(path);
        }catch(IOException e){return false;}
    }

    @Transactional
    Detail publish(Access.User user,BuildReport report){
        return publishLocked(lock(user),report);
    }

    // Build Info has already taken the publication lock before resolving file references.
    @Transactional(propagation=Propagation.MANDATORY)
    Detail publishLocked(Access.User user,BuildReport report){
        allow(!user.role().equals("read"));
        var repos=new TreeMap<String,Catalog.Repo>();
        for(var ref:report.files()){
            if(!ref.dependency()) user.checkPut(ref.repo(),ref.path());
            allow(user.rights().read(ref.repo(),ref.path()));
            repos.computeIfAbsent(ref.repo(),c::get);
        }
        for(var repo:repos.values()){
            require(!repo.virtual(),"Bitte das physische Repository angeben.");
            repo.checkEnabled();
            c.guard(repo,true);
        }
        var id=UUID.randomUUID();
        int inserted=db.create(id,report.name(),report.number(),user.name());
        conflict(inserted!=1,"Build-Name und Nummer sind bereits vergeben.");
        var locations=report.files().stream().map(f->new Location(f.repo(),f.path())).toList();
        var current=store.fingerprints(locations);
        var files=new ArrayList<BuildStore.File>();
        for(var ref:report.files()){
            var repo=repos.get(ref.repo());
            require(ref.dependency() || repo.local(),"Build-Ausgaben müssen lokal gespeichert sein.");
            allow(repo.options().accepts(ref.path()) && !(repo.remote() && c.internal(ref.path())));
            var item=current.get(new Location(ref.repo(),ref.path()));
            conflict(item==null || !ref.sha256().equals(item.sha256()) || !present(item.sha256(),item.size()),
                    "Datei fehlt oder SHA-256 stimmt nicht überein. "+ref.path());
            files.add(new BuildStore.File(ref.dependency(),ref.module(),ref.repo(),repo.instanceId(),ref.path(),
                    item.sha256(),item.size()));
        }
        db.addFiles(id,files);
        c.log(user.name(),"PUBLISH_BUILD","",report.name()+"/"+report.number());
        return detail(user,id);
    }
}
