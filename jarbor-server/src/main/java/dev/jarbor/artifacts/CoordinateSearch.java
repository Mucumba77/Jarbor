package dev.jarbor.artifacts;

import dev.jarbor.shared.Inputs;
import dev.jarbor.artifactmodel.MavenCoordinates;
import org.springframework.boot.sql.init.dependency.DependsOnDatabaseInitialization;
import dev.jarbor.artifacts.internal.persistence.MavenIndexPersistence;
import org.springframework.stereotype.Component;

public final class CoordinateSearch {
    public static final String MAIN_POM="'{\"extension\":\"pom\",\"classifier\":\"\"}'";
    public static final String POMS="maven @> "+MAIN_POM;
    private CoordinateSearch() {}
    public static String json(String path){
        var coords=MavenCoordinates.of(path);
        return coords==null?"{}":Inputs.json.writeValueAsString(coords);
    }
}

/** Backups contain the paths. Rebuild only missing derived rows, in resumable batches. */
@Component
@DependsOnDatabaseInitialization
final class MavenIndex {
    MavenIndex(MavenIndexPersistence index){
        long total=0,last=System.nanoTime();
        int updated;
        while((updated=index.rebuildBatch())>0){
            total+=updated;
            if(total==updated || System.nanoTime()-last>=15_000_000_000L){
                if("windows-service".equals(System.getenv("DEPOT_SERVICE"))) System.out.println("DEPOT_MAVEN_INDEX_PROGRESS");
                System.out.println("Maven-Index · "+total+" Pfade verarbeitet");
                last=System.nanoTime();
            }
        }
        if(total>0) System.out.println("Maven-Index vollständig · "+total+" Pfade aktualisiert");
    }
}
