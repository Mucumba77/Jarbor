package dev.jarbor.builds.internal.persistence;

import dev.jarbor.builds.Builds;
import dev.jarbor.repositories.PathVisibility;
import java.util.*;
import org.springframework.transaction.annotation.*;

public interface BuildQueries {
    record File(boolean dependency,String module,String repo,UUID instance,String path,String sha256,long size){}
    record Scope(boolean admin,List<PathVisibility> paths,Map<String,UUID> instances){}
    record Reference(String repo,UUID instance,String path,String sha256,long size){}

    @Transactional(propagation=Propagation.MANDATORY)
    void addFiles(UUID build,List<File> files);
    @Transactional(propagation=Propagation.MANDATORY)
    Builds.Promotion promote(UUID build,String target,UUID instance,String actor,int count,long bytes);
    Builds.Page list(Scope access,String term,String name,int offset,int limit);
    Optional<Builds.Summary> summary(Scope access,UUID id);
    List<Builds.Promotion> promotions(Scope access,UUID id);
    List<Builds.Run> runs(Scope access,String name);
    List<Builds.Link> links(Scope access,Reference item);
    Builds.Evidence evidence(Scope access,Reference item,String term,boolean includeRows,int offset,int limit);
}
