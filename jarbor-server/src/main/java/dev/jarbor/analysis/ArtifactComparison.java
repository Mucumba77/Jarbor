package dev.jarbor.analysis;

import dev.jarbor.artifactmodel.MavenCoordinates;
import dev.jarbor.artifacts.ArtifactSelection;
import dev.jarbor.artifacts.Storage;
import dev.jarbor.artifacts.ObjectFiles;
import dev.jarbor.identity.Access;
import dev.jarbor.repositories.Catalog;
import com.fasterxml.jackson.annotation.JsonUnwrapped;
import java.io.IOException;
import java.time.Instant;
import java.util.*;
import org.springframework.transaction.annotation.*;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import static dev.jarbor.shared.Inputs.require;
import static org.springframework.http.HttpStatus.*;

/** Compare two explicit catalog entries, never resolve a virtual path or fetch missing content. */
@Service
@Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
class ArtifactComparison {
    private final Catalog c;
    private final Storage store;
    private final ObjectFiles files;
    ArtifactComparison(Catalog c,Storage store,ObjectFiles files){
        this.c=c;this.store=store;this.files=files;
    }

    record Descriptor(String status,String path,String sha256,List<String> notes){}
    record Side(String repo,String path,String sha256,long size,Instant created,
                @JsonUnwrapped MavenCoordinates coordinates,Descriptor pom){}
    record Comparison(Side base,Side target,String order,boolean sameContent,long sizeDelta,
                      List<MavenDiff.Property> properties,List<MavenDiff.Dependency> dependencies){}
    private static Side describe(ArtifactSelection selection,Descriptor pom){
        var item=selection.item();
        return new Side(item.repo(),item.path(),item.sha256(),item.size(),item.created(),selection.mv(),pom);
    }
    private record Pom(Descriptor info,List<PomModel.Edge> edges){
        static Pom missing(){return new Pom(new Descriptor("unavailable",null,null,List.of()),null);}
        static Pom error(String status,Storage.Item pom){
            return new Pom(new Descriptor(status,pom.path(),pom.sha256(),List.of()),null);
        }
    }

    PomSource pomSource(Access.User user,String repo,String path,String sha256){
        require(sha256.matches("[0-9a-f]{64}"),"Ungültige SHA-256.");
        var pom=ArtifactSelection.load(c,store,user,repo,path);
        require(pom.mv().extension().equals("pom"),"Bitte eine POM-Datei auswählen.");
        if(!sha256.equals(pom.item().sha256()))
            throw new ResponseStatusException(CONFLICT,"Die POM wurde ersetzt. Bitte neu auswählen.");
        return PomSource.read(files,pom.item());
    }

    private Pom descriptor(Access.User user,ArtifactSelection entry){
        var path=entry.mv().pom(entry.item().path());
        var repo=entry.source();
        if(!user.rights().read(repo.key(),path) || !repo.options().accepts(path)
                || repo.remote() && c.internal(path))return Pom.missing();
        var pom=path.equals(entry.item().path())?entry.item():store.find(repo.key(),path);
        if(pom==null)return Pom.missing();
        try{
            var model=PomModel.read(files,pom,entry.mv());
            return new Pom(new Descriptor("ok",path,pom.sha256(),model.notes()),model.dependencies());
        }catch(IOException e){
            return Pom.error("unreadable",pom);
        }catch(ResponseStatusException e){
            if(e.getStatusCode().equals(CONTENT_TOO_LARGE))return Pom.error("tooLarge",pom);
            if(e.getStatusCode().equals(BAD_REQUEST))return Pom.error("invalid",pom);
            throw e;
        }
    }

    Comparison compare(Access.User user,String repo,String path,String sha256,
                       String otherRepo,String otherPath,String otherSha256){
        require(sha256.matches("[0-9a-f]{64}") && otherSha256.matches("[0-9a-f]{64}"),"Ungültige SHA-256.");
        require(!repo.equals(otherRepo)||!path.equals(otherPath),"Bitte zwei verschiedene Dateien auswählen.");
        var base=ArtifactSelection.load(c,store,user,repo,path);
        var target=ArtifactSelection.load(c,store,user,otherRepo,otherPath);
        require(base.identity().equals(target.identity()),"Modul, Classifier und Dateiendung müssen übereinstimmen.");
        if(!base.item().sha256().equals(sha256)||!target.item().sha256().equals(otherSha256))
            throw new ResponseStatusException(CONFLICT,"Eine Datei wurde ersetzt. Bitte die Auswahl aktualisieren.");
        var a=descriptor(user,base);
        var b=descriptor(user,target);
        return new Comparison(describe(base,a.info),describe(target,b.info),
                MavenDiff.order(base.mv().version(),target.mv().version()),sha256.equals(otherSha256),
                target.item().size()-base.item().size(),
                MavenDiff.properties(base.properties(),target.properties()),
                a.edges==null||b.edges==null?null:MavenDiff.dependencies(a.edges,b.edges));
    }
}
