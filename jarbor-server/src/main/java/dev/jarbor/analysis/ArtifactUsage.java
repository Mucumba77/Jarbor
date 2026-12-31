package dev.jarbor.analysis;

import dev.jarbor.shared.Inputs;
import dev.jarbor.artifacts.ArtifactUsageIndex;
import dev.jarbor.artifacts.ArtifactUsageIndex.Coverage;
import dev.jarbor.artifacts.ArtifactUsageIndex.Project;
import dev.jarbor.artifactmodel.MavenCoordinates;
import dev.jarbor.repositories.PathVisibility;
import dev.jarbor.artifacts.Storage;
import dev.jarbor.builds.Builds;
import dev.jarbor.identity.Access;
import dev.jarbor.repositories.Catalog;
import java.util.*;
import org.springframework.transaction.annotation.*;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import static dev.jarbor.shared.Inputs.require;
import static org.springframework.http.HttpStatus.CONFLICT;

/** Evidence of consumption of one file versus possible consumers of its coordinates. */
@Service
@Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
public class ArtifactUsage {
    @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
    record Usage(long buildCount,long pomCount,Coverage coverage,List<Builds.Consumer> builds,List<Project> poms,
                 Integer transitiveCount,Boolean truncated,List<TransitiveUsage.Chain> transitive){}

    private final ArtifactUsageIndex index;
    private final Catalog c;
    private final Storage store;
    private final Builds builds;
    ArtifactUsage(ArtifactUsageIndex index,Catalog c,Storage store,Builds builds){
        this.index=index;
        this.c=c;this.store=store;this.builds=builds;
    }

    Usage usage(Access.User user,String repo,String path,String sha256,String view,String transitive,
                String q,int offset,int limit){
        require(view==null||Set.of("builds","poms","transitive").contains(view),"Unbekannte Ansicht.");
        boolean indirect="transitive".equals(view);
        require(transitive==null||"true".equals(transitive)||!indirect&&"false".equals(transitive),
                "Ungültige Auswahl der transitiven Analyse.");
        boolean expand=indirect||"true".equals(transitive);
        require(offset>=0&&limit>=1&&limit<=100&&q.length()<=511&&q.chars().noneMatch(Character::isISOControl),
                "Ungültige Suche oder Seitengröße.");
        require(sha256.matches("[0-9a-f]{64}"),"Ungültige SHA-256.");
        user.rights().requireVisible(repo);
        var source=c.get(repo);
        require(!source.virtual(),"Bitte die physische Quelle auswählen.");
        var file=store.selected(user,source,Inputs.safePath(path));
        if(!sha256.equals(file.sha256()))
            throw new ResponseStatusException(CONFLICT,"Die Datei wurde ersetzt. Bitte neu auswählen.");

        boolean projects="poms".equals(view);
        String term=q.strip().toLowerCase(Locale.ROOT);
        var evidence=builds.evidence(user,source,file,term,!projects&&!indirect,offset,limit);
        long count=evidence.count();
        var reports=evidence.rows();
        var paths=PathVisibility.physical(c.routes(),c.groups,null,user.rights());
        var coverage=index.coverage(paths);
        var coordinates=MavenCoordinates.of(path);
        if(coordinates==null)return new Usage(count,0,coverage,reports,List.of(),
                expand?0:null,expand?false:null,expand?List.of():null);
        var projectsPage=index.consumers(paths,coordinates,term,projects,offset,limit);
        var page=expand?new TransitiveUsage(index,paths,coordinates).find(term,offset,indirect?limit:0):null;
        return new Usage(count,projectsPage.count(),coverage,reports,projectsPage.rows(),
                expand?page.count():null,expand?page.truncated():null,expand?page.rows():null);
    }
}
