package dev.jarbor.artifacts;

import dev.jarbor.artifacts.internal.persistence.LookupQueries;
import dev.jarbor.identity.Rights;
import dev.jarbor.repositories.Catalog;
import dev.jarbor.repositories.PathVisibility;
import java.util.*;
import org.springframework.stereotype.Service;

/** Bounded, permission-aware reads shared by Maven, build imports and POM resolution. */
@Service
public class ArtifactLookup {
    private final LookupQueries queries;
    private final Catalog catalog;

    ArtifactLookup(LookupQueries queries,Catalog catalog){
        this.queries=queries;
        this.catalog=catalog;
    }

    public record Location(String repo,String path){}
    public record Child(String uri,boolean folder){}

    private List<PathVisibility> routes(Rights rights){
        return PathVisibility.physical(catalog.routes(),catalog.groups,null,rights);
    }

    public Optional<Storage.Item> checksum(Rights rights,String sha256,String sha1){
        return queries.checksum(routes(rights),sha256,sha1);
    }

    // Reuse a single visibility snapshot for all files of a build.
    public interface BuildFiles {
        List<Location> matching(String sha,boolean dependency,String repo,String path,String name);
    }

    public BuildFiles buildFiles(Rights rights){
        var rows=catalog.routes();
        var all=PathVisibility.physical(rows,catalog.groups,null,rights);
        var local=PathVisibility.physical(rows.stream().filter(Catalog.Repo::local).toList(),catalog.groups,null,rights);
        return (sha,dependency,repo,path,name)->queries.matching(dependency?all:local,sha,repo,path,name);
    }

    public List<String> versions(Rights rights,Map<String,String> fields){
        return queries.versions(rights,fields);
    }
    public List<Storage.Item> poms(Rights rights,Map<String,String> fields,String filename,String preferred){
        return queries.poms(rights,fields,filename,preferred);
    }
    public List<Child> children(Rights rights,Catalog.Repo target,String prefix,String pinned){
        return queries.children(rights,target,prefix,pinned);
    }
    public List<Location> search(Rights rights,String field,String value,String repos){
        return queries.search(routes(rights),field,value,repos);
    }
}
