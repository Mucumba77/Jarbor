package dev.depot;

import com.fasterxml.jackson.annotation.JsonUnwrapped;
import java.io.IOException;
import java.util.*;
import org.springframework.jdbc.core.RowCallbackHandler;
import org.springframework.transaction.annotation.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@RestController
class Dependencies {
    private final Catalog c;
    private final Storage store;
    private final ObjectFiles files;
    Dependencies(Catalog c,Storage store,ObjectFiles files){this.c=c;this.store=store;this.files=files;}

    record Location(String repo,String path,String sha256){}
    record Link(@JsonUnwrapped PomModel.Edge edge,List<Location> locations,boolean more){}
    record Node(String repo,String path,String sha256,String groupId,String artifactId,String version,
                List<Link> dependencies,List<String> notes){}

    @GetMapping("/api/v1/artifacts/dependencies")
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    Node dependencies(@RequestAttribute Access.User user,@RequestParam String repo,@RequestParam String path){
        user.rights().requireVisible(repo);
        var source=c.get(repo);
        Catalog.require(!source.virtual(),"Bitte die physische Quelle auswählen.");
        var file=ArtifactBrowser.selected(user,source,Catalog.safePath(path),c,store);
        var mv=MavenCoordinates.of(path);
        Catalog.require(mv!=null,"Keine Maven-Koordinaten für diese Datei.");
        String descriptor=mv.pom(path);
        var pom=descriptor.equals(path)?file:ArtifactBrowser.selected(user,source,descriptor,c,store);
        PomModel model;
        try{
            model=PomModel.read(files,pom,mv);
        }catch(IOException e){
            throw new ResponseStatusException(SERVICE_UNAVAILABLE,"POM ist derzeit nicht lesbar.");
        }
        var found=locate(model.dependencies(),user.rights(),repo);
        var links=model.dependencies().stream().map(edge->{
            var locations=found.getOrDefault(coordinates(edge),List.of());
            return new Link(edge,locations.stream().limit(8).toList(),locations.size()>8);
        }).toList();
        return new Node(repo,descriptor,pom.sha256(),mv.groupId(),mv.artifactId(),mv.version(),links,model.notes());
    }

    private static MavenCoordinates coordinates(PomModel.Edge edge){
        return new MavenCoordinates(edge.groupId(),edge.artifactId(),edge.version(),"","pom");
    }

    // One bounded query per expanded node. A location proves a descriptor exists, never a JAR or a build resolution.
    private Map<MavenCoordinates,List<Location>> locate(List<PomModel.Edge> edges,Rights rights,String preferred){
        var coordinates=edges.stream().map(Dependencies::coordinates)
                .filter(m->!m.groupId().isBlank()&&!m.artifactId().isBlank()&&!m.version().isBlank()
                        && !m.groupId().contains("$")&&!m.artifactId().contains("$")&&!m.version().contains("$"))
                .distinct().toList();
        var result=new HashMap<MavenCoordinates,List<Location>>();
        if(coordinates.isEmpty())return result;
        var args=new ArrayList<Object>();
        args.add(Catalog.json.valueToTree(coordinates).toString());
        String visible=c.visible(null,args,rights);
        args.add(0,preferred);
        String sql="""
                select idx, hit.repo, hit.path, hit.sha256
                  from jsonb_array_elements(?::jsonb) with ordinality as target(coords,idx)
                  cross join lateral (
                    select distinct on (repo) repo,path,sha256,created
                    from artifacts where maven @> target.coords and %s
                    order by repo, created desc, path
                  ) hit
                """.formatted(visible);
        c.db.query("""
                select idx,repo,path,sha256 from (
                  select *,row_number() over(partition by idx order by (repo=?) desc,repo) as priority
                  from (
                """+sql+"""
                  ) choices
                ) ordered where priority<=9 order by idx,priority
                """,(RowCallbackHandler)rs->{
            var key=coordinates.get(rs.getInt(1)-1);
            result.computeIfAbsent(key,k->new ArrayList<>()).add(new Location(rs.getString(2),rs.getString(3),rs.getString(4)));
        },args.toArray());
        return result;
    }
}
