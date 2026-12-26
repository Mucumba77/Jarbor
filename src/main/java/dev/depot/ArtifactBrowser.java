package dev.depot;

import java.io.IOException;
import java.util.*;
import java.time.Instant;
import org.springframework.transaction.annotation.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static dev.depot.Catalog.require;
import static org.springframework.http.HttpStatus.*;

@RestController
@RequestMapping("/api/v1/artifacts")
class ArtifactBrowser {
    private final Catalog c;
    private final Storage store;
    private final Resolver resolver;

    private final Builds builds;
    private final ArtifactLocations locations;

    ArtifactBrowser(Catalog c,Storage store,Resolver resolver,Builds builds,ArtifactLocations locations){
        this.builds=builds;
        this.locations=locations;
        this.c=c;
        this.store=store;
        this.resolver=resolver;
    }

    record Entry(String name,String path,boolean folder,Storage.Item item){}
    record Detail(Storage.Item item,String actor,String action,boolean canCopy,boolean canRemove,
                  String versionPath,String coordinates,boolean versionOnly,
                  Map<String,List<String>> properties,UUID propertyRevision,boolean canAnnotate,
                  MavenCoordinates maven,String pomPath,String pomSha256,
                  List<ArtifactLocations.Location> locations,List<Builds.Link> buildLinks){}

    @GetMapping("/tree")
    Map<String,Object> tree(@RequestAttribute Access.User user,@RequestParam String repo,
            @RequestParam(defaultValue="") String path,@RequestParam(defaultValue="0") int offset,
            @RequestParam(defaultValue="100") int limit) throws IOException {
        require(offset>=0 && limit>0 && limit<=200,"Ungültiger Seitenbereich");
        String prefix=path.isEmpty()?"":Catalog.safePath(path)+"/";
        var target=c.get(repo);
        var args=new ArrayList<Object>(List.of(prefix.length()+1,prefix));
        String visible=c.visible(target,args,user.rights());
        if(target.virtual() && path.endsWith("-SNAPSHOT")){
            var meta=resolver.cached(target,prefix+"maven-metadata.xml",user.rights());
            if(meta!=null){
                visible+=" and repo=?";
                args.add(meta.item().repo());
            } else {
                visible+=" and strpos(substr(path,?),'-SNAPSHOT')>0";
                args.add(prefix.length()+1);
            }
        }
        // Select one physical file per child in repository order before applying pagination.
        String query="""
            with files as (
               select %s,substr(path,?) as rel from artifacts where starts_with(path,?) and
            """.formatted(Storage.SUMMARY)+visible+"""
            ), children as (
               select *,split_part(rel,'/',1) as name, strpos(rel,'/')>0 as folder from files
            ), chosen as (
               select distinct on (folder,name) * from children
               order by folder,name,array_position(string_to_array(?,','),repo),repo
            )
            """;
        args.add(String.join(",",target.members()));
        var total=c.db.queryForObject(query+"select count(*) from chosen",Long.class,args.toArray());
        args.add(limit);
        args.add(offset);
        var items=c.db.query(query+"select * from chosen order by folder desc,name limit ? offset ?",(r,i)->{
            String name=r.getString("name");
            boolean folder=r.getBoolean("folder");
            return new Entry(name,prefix+name,folder,folder?null:Storage.row(r,i));
        },args.toArray());
        return Map.of("total",total,"items",items);
    }

    @GetMapping("/detail")
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    Detail detail(@RequestAttribute Access.User user,@RequestParam String repo,@RequestParam String path){
        var source=c.get(repo);
        require(!source.virtual(),"Bitte die physische Quelle auswählen");
        var item=selected(user,source,Catalog.safePath(path),c,store);
        var event=c.db.query("select actor,action from events where repo=? and path=? "+
                "and action in ('UPLOAD','CACHE','COPY','MOVE','RESTORE','UPDATE_METADATA') order by id desc limit 1",
                (r,i)->Map.entry(r.getString(1),r.getString(2)),repo,path).stream().findFirst().orElse(Map.entry("",""));
        var version=Versions.of(path);
        boolean editable=!Storage.metadata(path);
        boolean only=Storage.snapshot(path) && store.find(repo,Versions.parent(path)+"/maven-metadata.xml")!=null;
        var repos=c.list(false);
        var maven=MavenCoordinates.of(path);
        String pom=maven==null?null:maven.pom(path);
        Storage.Item descriptor=null;
        if(pom!=null && user.rights().read(repo,pom) && source.options().accepts(pom)
                && !(source.remote() && c.internal(pom))) descriptor=pom.equals(path)?item:store.find(repo,pom);
        boolean copy=editable && repos.stream().anyMatch(t->t.enabled() && t.local() && user.writable(t.key()));
        return new Detail(item,event.getKey(),event.getValue(),copy,
                editable && source.local() && user.remove(repo,path),version==null?"":version.directory(),
                version==null?"":version.coordinates(),only,ArtifactProperties.read(item),
                item.propertyRevision(),ArtifactProperties.editable(source,path) && user.canPut(repo,path),
                maven,descriptor==null?null:descriptor.path(),descriptor==null?null:descriptor.sha256(),
                locations.list(user,item,repos),builds.links(user,source,item));
    }

    record Related(String version,String path,String sha256,Instant created){}

    @GetMapping("/versions")
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    Map<String,Object> versions(@RequestAttribute Access.User user,@RequestParam String repo,@RequestParam String path,
            @RequestParam(defaultValue="0") int offset,@RequestParam(defaultValue="10") int limit){
        require(offset>=0 && limit>=1 && limit<=100,"Ungültiger Seitenbereich.");
        var source=c.get(repo);
        require(!source.virtual(),"Bitte die physische Quelle auswählen.");
        selected(user,source,Catalog.safePath(path),c,store);
        var mv=MavenCoordinates.of(path);
        require(mv!=null,"Keine Maven-Koordinaten für diese Datei.");
        var match=Map.of("groupId",mv.groupId(),"artifactId",mv.artifactId(),
                "classifier",mv.classifier(),"extension",mv.extension());
        var args=new ArrayList<Object>(List.of(Catalog.json.valueToTree(match).toString(),mv.version()));
        String where=" from artifacts where maven @> ?::jsonb and maven->>'version'<>? and "+c.visible(source,args,user.rights());
        var total=c.db.queryForObject("select count(distinct maven->>'version')"+where,Long.class,args.toArray());
        args.add(limit);
        args.add(offset);
        var rows=c.db.query("select * from (select distinct on (maven->>'version') maven->>'version' as v,path,sha256,created"
                +where+" order by maven->>'version',created desc,path) versions order by created desc,path limit ? offset ?",
                (r,i)->new Related(r.getString(1),r.getString(2),r.getString(3),r.getTimestamp(4).toInstant()),args.toArray());
        return Map.of("total",total,"items",rows);
    }

    static Storage.Item selected(Access.User user,Catalog.Repo source,String path,Catalog c,Storage store){
        if(!user.rights().read(source.key(),path) || !source.options().accepts(path)
                || source.remote() && c.internal(path)) throw missing();
        source.checkEnabled();
        var item=store.annotated(source.key(),path);
        if(item==null) throw missing();
        return item;
    }
    private static ResponseStatusException missing(){
        return new ResponseStatusException(NOT_FOUND,"Datei nicht gefunden");
    }
}
