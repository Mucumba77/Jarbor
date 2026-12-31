package dev.jarbor.artifacts;

import java.time.Instant;
import java.util.List;

/** Shared result contract for the artifact browser and its projections. */
public record ArtifactPage<T>(long total,List<T> items){
    public record Entry(String name,String path,boolean folder,Storage.Item item){}
    public record Related(String version,String path,String sha256,Instant created){}
    public record Variant(String repo,String path,String version,String sha256,Instant created){}
    public record ModuleFile(String repo,String path,String sha256,long size,Instant created,
                             String classifier,String extension){}
}
