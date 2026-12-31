package dev.jarbor.analysis;

import dev.jarbor.shared.Inputs;
import dev.jarbor.artifactmodel.MavenCoordinates;
import dev.jarbor.artifacts.ArtifactUsageIndex;
import dev.jarbor.artifacts.ObjectFiles;
import dev.jarbor.artifacts.Storage;
import java.io.IOException;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import jakarta.annotation.PreDestroy;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/** Rebuildable from the physical POMs. Never resolve a repository or fetch a module here. */
@Component
public class PomUsageIndex {
    private final PomWorkerControl control;
    private final ArtifactUsageIndex index;
    private final ObjectFiles files;
    private final SnapshotGate gate;
    private final ExecutorService worker=Executors.newSingleThreadExecutor(
            Thread.ofPlatform().name("depot-pom-index").factory());
    private final AtomicBoolean running=new AtomicBoolean();
    private static final int BATCH=64;

    PomUsageIndex(PomWorkerControl control,ObjectFiles files,SnapshotGate gate,ArtifactUsageIndex index){
        this.index=index;
        this.control=control;
        this.files=files;this.gate=gate;
    }

    record Declaration(MavenCoordinates target,String scope,boolean optional,List<String> exclusions){}
    record Result(String state,List<Declaration> entries){}

    private static boolean unresolved(String value){
        return value.isBlank() || value.contains("${") || value.chars().anyMatch(Character::isISOControl);
    }

    // Maven dependency types do not always match the extension of the published file.
    static MavenCoordinates target(PomModel.Edge edge){
        String version=edge.version();
        if(unresolved(edge.groupId()) || unresolved(edge.artifactId()) || unresolved(version)
                || version.startsWith("[") || version.startsWith("(") || version.equals("LATEST") || version.equals("RELEASE")
                || unresolved(edge.type()) || !edge.classifier().isEmpty() && unresolved(edge.classifier()))return null;
        String classifier=edge.classifier();
        if(classifier.isEmpty())classifier=switch(edge.type()){
            case "test-jar" -> "tests";
            case "java-source" -> "sources";
            case "javadoc" -> "javadoc";
            case "ejb-client" -> "client";
            default -> "";
        };
        String extension=switch(edge.type()){
            case "test-jar","java-source","javadoc","maven-plugin","ejb","ejb-client" -> "jar";
            default -> edge.type();
        };
        return new MavenCoordinates(edge.groupId(),edge.artifactId(),version,classifier,extension);
    }

    static Result declarations(PomModel model){
        boolean partial=!model.notes().isEmpty();
        Set<Declaration> entries=new LinkedHashSet<>();
        for(var edge:model.dependencies()){
            var target=target(edge);
            if(target==null){partial=true;continue;}
            boolean unknown=unresolved(edge.scope());
            partial|=unknown;
            entries.add(new Declaration(target,unknown?"unbekannt":edge.scope(),edge.optional(),edge.exclusions()));
        }
        return new Result(partial?"partial":"ok",List.copyOf(entries));
    }

    private Result read(Storage.Item item){
        try{
            return declarations(PomModel.read(files,item,MavenCoordinates.of(item.path())));
        }catch(IOException|ResponseStatusException e){
            // Report the coverage gap without leaking paths or parser messages.
            return new Result("failed",List.of());
        }
    }

    @PreDestroy
    synchronized void stop(){worker.close();}

    @Scheduled(initialDelay=1500,fixedDelay=2000)
    synchronized void populate(){
        // Poll while idle, drain a backlog without blocking backup and monitoring tasks.
        if(worker.isShutdown()||!running.compareAndSet(false,true))return;
        worker.execute(()->{
            try{
                while(!worker.isShutdown() && batch()){
                    if(Thread.currentThread().isInterrupted())break;
                }
            }finally{running.set(false);}
        });
    }

    private boolean batch(){
        if(control.paused())return false;
        var next=index.pending(BATCH);
        if(next.isEmpty())return false;
        // A repair may change the state of a corrupt blob without changing its expected hash.
        gate.beginSnapshot();
        try{
            var updates=new ArrayList<ArtifactUsageIndex.Update>(next.size());
            for(var item:next){
                if(worker.isShutdown())return false;
                var result=read(item);
                var edges=result.entries.isEmpty()?null:Inputs.json.valueToTree(result.entries);
                updates.add(new ArtifactUsageIndex.Update(item.repo(),item.path(),item.sha256(),item.size(),result.state,edges));
            }
            index.complete(updates);
        }finally{gate.endSnapshot();}
        return next.size()==BATCH;
    }
}
