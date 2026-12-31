package dev.jarbor.artifacts;

import dev.jarbor.shared.Inputs;
import dev.jarbor.artifacts.internal.persistence.ArtifactBrowsePersistence;
import dev.jarbor.artifacts.ArtifactPage.*;
import dev.jarbor.artifactmodel.ArtifactPath;
import dev.jarbor.artifactmodel.MavenCoordinates;
import dev.jarbor.audit.AuditHistory;
import dev.jarbor.identity.Access;
import dev.jarbor.repositories.Catalog;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.CONFLICT;
import java.io.IOException;
import java.util.*;
import org.springframework.transaction.annotation.*;
import org.springframework.stereotype.Service;
import static dev.jarbor.shared.Inputs.require;

@Service
class ArtifactBrowser {
    private final ArtifactBrowsePersistence queries;
    private final Catalog c;
    private final Storage store;
    private final CachedResolver resolver;

    private final AuditHistory history;
    private final BuildLinks builds;
    private final ArtifactLocations locations;

    ArtifactBrowser(ArtifactBrowsePersistence queries,Catalog c,Storage store,CachedResolver resolver,BuildLinks builds,
                    ArtifactLocations locations,AuditHistory history){
        this.history=history;
        this.queries=queries;
        this.builds=builds;
        this.locations=locations;
        this.c=c;
        this.store=store;
        this.resolver=resolver;
    }

    record Detail(Storage.Item item,String actor,String action,boolean canCopy,boolean canRemove,
                  String versionPath,String coordinates,boolean versionOnly,
                  Map<String,List<String>> properties,UUID propertyRevision,boolean canAnnotate,
                  MavenCoordinates maven,String pomPath,String pomSha256,
                  List<ArtifactLocations.Location> locations,List<BuildLinks.Link> buildLinks){}

    ArtifactPage<Entry> tree(Access.User user,String repo,String path,int offset,int limit) throws IOException {
        require(offset>=0 && limit>0 && limit<=200,"Ungültiger Seitenbereich");
        String prefix=path.isEmpty()?"":Inputs.safePath(path)+"/";
        var target=c.get(repo);
        boolean snapshot=target.virtual() && path.endsWith("-SNAPSHOT");
        String owner=null;
        if(snapshot){
            user.rights().requireVisible(repo);
            target.checkEnabled();
            var meta=resolver.cached(target,prefix+"maven-metadata.xml",user.rights());
            if(meta!=null) owner=meta.item().repo();
        }
        return queries.tree(target,user.rights(),prefix,snapshot,owner,offset,limit);
    }

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    Detail detail(Access.User user,String repo,String path){
        var source=c.get(repo);
        require(!source.virtual(),"Bitte die physische Quelle auswählen");
        var item=store.selected(user,source,Inputs.safePath(path));
        var event=history.origin(repo,path);
        var version=ArtifactPath.version(path);
        boolean editable=!ArtifactPath.metadata(path);
        boolean only=ArtifactPath.snapshot(path) && store.find(repo,ArtifactPath.parent(path)+"/maven-metadata.xml")!=null;
        var repos=c.list(false);
        var maven=MavenCoordinates.of(path);
        String pom=maven==null?null:maven.pom(path);
        Storage.Item descriptor=null;
        if(pom!=null && user.rights().read(repo,pom) && source.options().accepts(pom)
                && !(source.remote() && c.internal(pom))) descriptor=pom.equals(path)?item:store.find(repo,pom);
        boolean copy=editable && repos.stream().anyMatch(t->t.enabled() && t.local() && user.writable(t.key()));
        return new Detail(item,event.actor(),event.action(),copy,
                editable && source.local() && user.remove(repo,path),version==null?"":version.directory(),
                version==null?"":version.coordinates(),only,ArtifactProperties.read(item),
                item.propertyRevision(),ArtifactProperties.editable(source,path) && user.canPut(repo,path),
                maven,descriptor==null?null:descriptor.path(),descriptor==null?null:descriptor.sha256(),
                locations.list(user,item,repos),builds.links(user,source,item));
    }

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    ArtifactPage<Related> versions(Access.User user,String repo,String path,
            int offset,int limit){
        require(offset>=0 && limit>=1 && limit<=100,"Ungültiger Seitenbereich.");
        var source=c.get(repo);
        require(!source.virtual(),"Bitte die physische Quelle auswählen.");
        store.selected(user,source,Inputs.safePath(path));
        var mv=MavenCoordinates.of(path);
        require(mv!=null,"Keine Maven-Koordinaten für diese Datei.");
        return queries.versions(source,user.rights(),mv,offset,limit);
    }

    private static void validatePage(String q,int offset,int limit){
        require(offset>=0 && limit>=1 && limit<=100 && q.length()<512 && q.codePoints().noneMatch(Character::isISOControl),
                "Ungültige Suche oder Seitengröße.");
    }

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    ArtifactPage<ModuleFile> moduleFiles(Access.User user,String repo,String path,String sha256,
                                         String scope,String q,int offset,int limit){
        validatePage(q,offset,limit);
        require(scope==null||scope.equals("all")||scope.equals("build"),"Ungültiger Suchbereich.");
        require(sha256.matches("[0-9a-f]{64}"),"Ungültige SHA-256.");
        var basis=ArtifactSelection.load(c,store,user,repo,path);
        if(!sha256.equals(basis.item().sha256()))
            throw new ResponseStatusException(CONFLICT,"Die Ausgangsdatei wurde ersetzt. Bitte neu auswählen.");
        return queries.moduleFiles(basis.source(),user.rights(),basis.mv(),path,"all".equals(scope),q,offset,limit);
    }

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    ArtifactPage<Variant> variants(Access.User user,String repo,String path,String q,int offset,int limit){
        validatePage(q,offset,limit);
        var basis=ArtifactSelection.load(c,store,user,repo,path);
        return queries.variants(user.rights(),basis.identity(),repo,path,q,offset,limit);
    }
}
