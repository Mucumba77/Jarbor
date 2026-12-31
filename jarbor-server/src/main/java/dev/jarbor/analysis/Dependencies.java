package dev.jarbor.analysis;

import dev.jarbor.shared.Inputs;
import dev.jarbor.artifacts.ArtifactUsageIndex;
import dev.jarbor.artifactmodel.MavenCoordinates;
import dev.jarbor.artifacts.ObjectFiles;
import dev.jarbor.artifacts.Storage;
import dev.jarbor.identity.Access;
import dev.jarbor.identity.Rights;
import dev.jarbor.repositories.Catalog;
import com.fasterxml.jackson.annotation.JsonUnwrapped;
import java.io.IOException;
import java.util.*;
import dev.jarbor.repositories.PathVisibility;
import org.springframework.transaction.annotation.*;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Service
class Dependencies {
    private final ArtifactUsageIndex index;
    private final Catalog c;
    private final Storage store;
    private final ObjectFiles files;
    Dependencies(ArtifactUsageIndex index,Catalog c,Storage store,ObjectFiles files){
        this.index=index;
        this.c=c;this.store=store;this.files=files;}

    record Location(String repo,String path,String sha256){}
    record Link(@JsonUnwrapped PomModel.Edge edge,List<Location> locations,boolean more){}
    record Node(String repo,String path,String sha256,String groupId,String artifactId,String version,
                List<Link> dependencies,List<String> notes){}

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    Node dependencies(Access.User user,String repo,String path){
        user.rights().requireVisible(repo);
        var source=c.get(repo);
        Inputs.require(!source.virtual(),"Bitte die physische Quelle auswählen.");
        var file=store.selected(user,source,Inputs.safePath(path));
        var mv=MavenCoordinates.of(path);
        Inputs.require(mv!=null,"Keine Maven-Koordinaten für diese Datei.");
        String descriptor=mv.pom(path);
        var pom=descriptor.equals(path)?file:store.selected(user,source,descriptor);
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
        var paths=PathVisibility.physical(c.routes(),c.groups,null,rights);
        for(var hit:index.locate(paths,coordinates,preferred)){
            var key=coordinates.get(hit.index());
            result.computeIfAbsent(key,k->new ArrayList<>()).add(new Location(hit.repo(),hit.path(),hit.sha256()));
        }
        return result;
    }
}
