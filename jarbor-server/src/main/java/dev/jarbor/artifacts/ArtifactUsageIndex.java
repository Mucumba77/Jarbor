package dev.jarbor.artifacts;

import dev.jarbor.shared.Inputs;
import dev.jarbor.artifacts.internal.persistence.UsagePersistence;
import dev.jarbor.artifacts.internal.persistence.PomQueries;
import dev.jarbor.artifactmodel.MavenCoordinates;
import dev.jarbor.repositories.PathVisibility;
import java.util.stream.Stream;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import tools.jackson.databind.JsonNode;

/** POM index reads share the caller’s snapshot. Parsing stays outside the worker write transaction. */
@Service
public class ArtifactUsageIndex {
    public record Update(String repo,String path,String sha256,long size,String state,JsonNode edges){}
    private final UsagePersistence usage;
    private final PomQueries queries;
    ArtifactUsageIndex(UsagePersistence usage,PomQueries queries){this.usage=usage;this.queries=queries;}

    public record Coverage(long total,long pending,long failed,long partial){}
    public record Project(String repo,String path,String sha256,String groupId,String artifactId,String version,List<String> scopes){}
    public record Page(long count,List<Project> rows){}
    public record Descriptor(int index,String repo,String path,String sha256){}
    public record Module(String groupId,String artifactId,String version){}
    public record Incoming(String repo,String path,String sha256,String groupId,String artifactId,String version,
                           boolean direct,byte[] json){}

    public Coverage globalCoverage(){return queries.coverage(Optional.empty());}
    public Coverage coverage(List<PathVisibility> paths){return queries.coverage(Optional.of(paths));}

    public Page consumers(List<PathVisibility> paths,MavenCoordinates target,String term,boolean includeRows,int offset,int limit){
        return queries.consumers(paths,target,term,includeRows,offset,limit);
    }

    public List<Descriptor> locate(List<PathVisibility> paths,List<MavenCoordinates> targets,String preferred){
        return targets.isEmpty()?List.of():queries.locate(paths,targets,preferred);
    }

    /** Close this stream inside the caller's transaction. Empty modules select the exact final dependency. */
    @Transactional(propagation=Propagation.MANDATORY,readOnly=true)
    public Stream<Incoming> incoming(List<PathVisibility> paths,MavenCoordinates exact,List<Module> modules,int limit){
        return queries.incoming(paths,exact,modules,limit);
    }

    public List<Storage.Item> pending(int limit){return usage.pending(limit);}

    @Transactional
    public void complete(List<Update> updates){
        if(!updates.isEmpty())usage.indexBatch(Inputs.json.writeValueAsString(updates));
    }

    @Transactional(propagation=Propagation.MANDATORY)
    public void retry(String sha256){usage.retry(sha256);}
}
