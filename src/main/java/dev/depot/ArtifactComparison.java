package dev.depot;

import com.fasterxml.jackson.annotation.JsonUnwrapped;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.time.Instant;
import java.util.*;
import org.springframework.http.*;
import org.springframework.transaction.annotation.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import static dev.depot.Catalog.require;
import static org.springframework.http.HttpStatus.*;

/** Compare two explicit catalog entries, never resolve a virtual path or fetch missing content. */
@RestController
@RequestMapping("/api/v1/artifacts")
@Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
class ArtifactComparison {
    private final Catalog c;
    private final Storage store;
    private final ObjectFiles files;
    ArtifactComparison(Catalog c,Storage store,ObjectFiles files){
        this.c=c;this.store=store;this.files=files;
    }

    record Variant(String repo,String path,String version,String sha256,Instant created){}
    record Page(long total,List<Variant> items){}
    record ModuleFile(String repo,String path,String sha256,long size,Instant created,
                      String classifier,String extension){}
    record ModulePage(long total,List<ModuleFile> items){}
    record Descriptor(String status,String path,String sha256,List<String> notes){}
    record Side(String repo,String path,String sha256,long size,Instant created,
                @JsonUnwrapped MavenCoordinates coordinates,Descriptor pom){}
    record Comparison(Side base,Side target,String order,boolean sameContent,long sizeDelta,
                      List<MavenDiff.Property> properties,List<MavenDiff.Dependency> dependencies){}
    private record Selected(Catalog.Repo source,Storage.Item item,MavenCoordinates mv){
        Side describe(Descriptor pom){
            return new Side(item.repo(),item.path(),item.sha256(),item.size(),item.created(),mv,pom);
        }
        Map<String,String> identity(){
            return Map.of("groupId",mv.groupId(),"artifactId",mv.artifactId(),
                    "classifier",mv.classifier(),"extension",mv.extension());
        }
    }
    private record Pom(Descriptor info,List<PomModel.Edge> edges){
        static Pom missing(){return new Pom(new Descriptor("unavailable",null,null,List.of()),null);}
        static Pom error(String status,Storage.Item pom){
            return new Pom(new Descriptor(status,pom.path(),pom.sha256(),List.of()),null);
        }
    }

    private static void validate(HttpServletRequest request,String... fields){
        var params=request.getParameterMap();
        require(Set.of(fields).containsAll(params.keySet()) && params.values().stream().allMatch(v->v.length==1),
                "Nur bekannte, eindeutige Parameter angeben.");
    }

    private Selected selected(Access.User user,String repo,String path){
        Catalog.safePath(path);
        user.rights().requireVisible(repo);
        var source=c.get(repo);
        require(!source.virtual(),"Bitte die physische Quelle auswählen.");
        var file=ArtifactBrowser.selected(user,source,path,c,store);
        var mv=MavenCoordinates.of(path);
        require(mv!=null,"Keine Maven-Koordinaten für diese Datei.");
        return new Selected(source,file,mv);
    }

    private static void validatePage(String q,int offset,int limit){
        require(offset>=0 && limit>=1 && limit<=100 && q.length()<512 && q.codePoints().noneMatch(Character::isISOControl),
                "Ungültige Suche oder Seitengröße.");
    }

    @GetMapping(value="/pom-source",produces=MediaType.APPLICATION_JSON_VALUE)
    PomSource pomSource(@RequestAttribute Access.User user,HttpServletRequest request,
            @RequestParam String repo,@RequestParam String path,@RequestParam String sha256){
        validate(request,"repo","path","sha256");
        require(sha256.matches("[0-9a-f]{64}"),"Ungültige SHA-256.");
        var pom=selected(user,repo,path);
        require(pom.mv.extension().equals("pom"),"Bitte eine POM-Datei auswählen.");
        if(!sha256.equals(pom.item.sha256()))
            throw new ResponseStatusException(CONFLICT,"Die POM wurde ersetzt. Bitte neu auswählen.");
        return PomSource.read(files,pom.item);
    }

    @GetMapping("/module-files")
    ModulePage moduleFiles(@RequestAttribute Access.User user,HttpServletRequest request,
            @RequestParam String repo,@RequestParam String path,@RequestParam String sha256,
            @RequestParam(required=false) String scope,@RequestParam(defaultValue="") String q,
            @RequestParam(defaultValue="0") int offset,@RequestParam(defaultValue="10") int limit){
        validate(request,"repo","path","sha256","scope","q","offset","limit");
        validatePage(q,offset,limit);
        require(scope==null||scope.equals("all")||scope.equals("build"),"Ungültiger Suchbereich.");
        require(sha256.matches("[0-9a-f]{64}"),"Ungültige SHA-256.");
        var basis=selected(user,repo,path);
        if(!sha256.equals(basis.item.sha256()))
            throw new ResponseStatusException(CONFLICT,"Die Ausgangsdatei wurde ersetzt. Bitte neu auswählen.");
        var mv=basis.mv;
        var gav=Map.of("groupId",mv.groupId(),"artifactId",mv.artifactId(),"version",mv.version());
        var args=new ArrayList<Object>();
        args.add(Catalog.json.valueToTree(gav).toString());
        boolean all="all".equals(scope);
        String where=" from artifacts where maven @> ?::jsonb and "+c.visible(all?null:basis.source,args,user.rights());
        if(!all){
            // Same stem as MavenCoordinates.buildPath, including directory and full snapshot stamp.
            // Strip only the parsed suffix, so build -1 never includes -10 or an unstamped snapshot.
            where+="""
                     and left(path, -(1 + length(maven->>'extension') +
                       case when maven->>'classifier'='' then 0 else 1 + length(maven->>'classifier') end))=?
                    """;
            args.add(mv.buildPath(path));
        }
        if(!q.isBlank()){
            String term=q.strip().toLowerCase(Locale.ROOT);
            where+=" and (strpos(lower(repo),?)>0 or strpos(lower(reverse(split_part(reverse(path),'/',1))),?)>0)";
            args.add(term);
            args.add(term);
        }
        long total=c.db.queryForObject("select count(*)"+where,Long.class,args.toArray());
        args.add(repo);
        args.add(limit);
        args.add(offset);
        var items=c.db.query("select repo,path,sha256,size,created,maven->>'classifier',maven->>'extension'"+where+
                " order by (repo=?) desc,repo,path limit ? offset ?",
                (r,i)->new ModuleFile(r.getString(1),r.getString(2),r.getString(3),r.getLong(4),
                        r.getTimestamp(5).toInstant(),r.getString(6),r.getString(7)),args.toArray());
        return new ModulePage(total,items);
    }

    @GetMapping("/variants")
    Page variants(@RequestAttribute Access.User user,HttpServletRequest request,
                  @RequestParam String repo,@RequestParam String path,@RequestParam(defaultValue="") String q,
                  @RequestParam(defaultValue="0") int offset,@RequestParam(defaultValue="10") int limit){
        validate(request,"repo","path","q","offset","limit");
        validatePage(q,offset,limit);
        var basis=selected(user,repo,path);
        var args=new ArrayList<Object>(List.of(Catalog.json.valueToTree(basis.identity()).toString(),repo,path));
        String where=" from artifacts where maven @> ?::jsonb and (repo,path)<>(?,?) and "+c.visible(null,args,user.rights());
        if(!q.isBlank()){
            var term=q.strip().toLowerCase(Locale.ROOT);
            where+=" and (strpos(lower(repo),?)>0 or strpos(lower(maven->>'version'),?)>0"
                    +" or strpos(lower(reverse(split_part(reverse(path),'/',1))),?)>0)";
            args.addAll(List.of(term,term,term));
        }
        long total=c.db.queryForObject("select count(*)"+where,Long.class,args.toArray());
        args.add(limit);
        args.add(offset);
        var items=c.db.query("select repo,path,maven->>'version',sha256,created"+where+
                " order by created desc,repo,path limit ? offset ?",
                (r,i)->new Variant(r.getString(1),r.getString(2),r.getString(3),r.getString(4),
                        r.getTimestamp(5).toInstant()),args.toArray());
        return new Page(total,items);
    }

    private Pom descriptor(Access.User user,Selected entry){
        var path=entry.mv.pom(entry.item.path());
        var repo=entry.source;
        if(!user.rights().read(repo.key(),path) || !repo.options().accepts(path)
                || repo.remote() && c.internal(path))return Pom.missing();
        var pom=path.equals(entry.item.path())?entry.item:store.find(repo.key(),path);
        if(pom==null)return Pom.missing();
        try{
            var model=PomModel.read(files,pom,entry.mv);
            return new Pom(new Descriptor("ok",path,pom.sha256(),model.notes()),model.dependencies());
        }catch(IOException e){
            return Pom.error("unreadable",pom);
        }catch(ResponseStatusException e){
            if(e.getStatusCode().equals(PAYLOAD_TOO_LARGE))return Pom.error("tooLarge",pom);
            if(e.getStatusCode().equals(BAD_REQUEST))return Pom.error("invalid",pom);
            throw e;
        }
    }

    @GetMapping({"/compare","/compare.json"})
    ResponseEntity<Comparison> compare(@RequestAttribute Access.User user,HttpServletRequest request,
            @RequestParam String repo,@RequestParam String path,@RequestParam String sha256,
            @RequestParam String otherRepo,@RequestParam String otherPath,@RequestParam String otherSha256){
        validate(request,"repo","path","sha256","otherRepo","otherPath","otherSha256");
        require(sha256.matches("[0-9a-f]{64}") && otherSha256.matches("[0-9a-f]{64}"),"Ungültige SHA-256.");
        require(!repo.equals(otherRepo)||!path.equals(otherPath),"Bitte zwei verschiedene Dateien auswählen.");
        var base=selected(user,repo,path);
        var target=selected(user,otherRepo,otherPath);
        require(base.identity().equals(target.identity()),"Modul, Classifier und Dateiendung müssen übereinstimmen.");
        if(!base.item.sha256().equals(sha256)||!target.item.sha256().equals(otherSha256))
            throw new ResponseStatusException(CONFLICT,"Eine Datei wurde ersetzt. Bitte die Auswahl aktualisieren.");
        var a=descriptor(user,base);
        var b=descriptor(user,target);
        var result=new Comparison(base.describe(a.info),target.describe(b.info),
                MavenDiff.order(base.mv.version(),target.mv.version()),sha256.equals(otherSha256),
                target.item.size()-base.item.size(),
                MavenDiff.properties(ArtifactProperties.read(base.item),ArtifactProperties.read(target.item)),
                a.edges==null||b.edges==null?null:MavenDiff.dependencies(a.edges,b.edges));
        var response=ResponseEntity.ok().contentType(MediaType.APPLICATION_JSON);
        if(request.getRequestURI().endsWith("/compare.json"))
            response.header(HttpHeaders.CONTENT_DISPOSITION,"attachment; filename=\"depot-maven-compare.json\"");
        return response.body(result);
    }
}
