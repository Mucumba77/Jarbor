package dev.jarbor.artifacts;

import dev.jarbor.artifactmodel.MavenCoordinates;
import dev.jarbor.identity.Access;
import dev.jarbor.repositories.Catalog;
import dev.jarbor.shared.Inputs;
import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import static dev.jarbor.shared.Inputs.require;

/** One authorised physical Maven entry for browsing variants and comparing versions. */
public record ArtifactSelection(Catalog.Repo source,Storage.Item item,MavenCoordinates mv){
    public static void validate(HttpServletRequest request,String... fields){
        var params=request.getParameterMap();
        require(Set.of(fields).containsAll(params.keySet()) && params.values().stream().allMatch(v->v.length==1),
                "Nur bekannte, eindeutige Parameter angeben.");
    }

    public static ArtifactSelection load(Catalog c,Storage store,Access.User user,String repo,String path){
        Inputs.safePath(path);
        user.rights().requireVisible(repo);
        var source=c.get(repo);
        require(!source.virtual(),"Bitte die physische Quelle auswählen.");
        var file=store.selected(user,source,path);
        var mv=MavenCoordinates.of(path);
        require(mv!=null,"Keine Maven-Koordinaten für diese Datei.");
        return new ArtifactSelection(source,file,mv);
    }

    public Map<String,String> identity(){
        return Map.of("groupId",mv.groupId(),"artifactId",mv.artifactId(),
                "classifier",mv.classifier(),"extension",mv.extension());
    }

    public Map<String,List<String>> properties(){return ArtifactProperties.read(item);}
}
