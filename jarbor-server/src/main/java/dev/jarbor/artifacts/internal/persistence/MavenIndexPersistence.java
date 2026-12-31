package dev.jarbor.artifacts.internal.persistence;

import dev.jarbor.shared.Inputs;
import dev.jarbor.artifactmodel.MavenCoordinates;
import java.util.*;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.Repository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

interface MavenIndexStore extends Repository<ArtifactEntity,ArtifactId> {
    interface Missing {
        String getRepo();
        String getPath();
    }

    List<Missing> findFirst500ByMavenIsNullOrderByRepoAscPathAsc();

    // One bound JSON batch avoids a round trip for every path. Preserve concurrent publications.
    @Modifying
    @NativeQuery("""
            update artifacts a set maven=b.coordinates
            from jsonb_to_recordset(cast(:batch as jsonb)) as b(repo text,path text,coordinates jsonb)
            where a.repo=b.repo and a.path=b.path and a.maven is null
            """)
    int updateMissing(String batch);
}

/** Each transaction commits one restartable batch of the derived Maven index. */
@Service
public class MavenIndexPersistence {
    private final MavenIndexStore index;
    MavenIndexPersistence(MavenIndexStore index){this.index=index;}

    @Transactional
    public int rebuildBatch(){
        var rows=index.findFirst500ByMavenIsNullOrderByRepoAscPathAsc();
        if(rows.isEmpty())return 0;
        var batch=Inputs.json.createArrayNode();
        for(var row:rows){
            var record=batch.addObject().put("repo",row.getRepo()).put("path",row.getPath());
            var coordinates=MavenCoordinates.of(row.getPath());
            record.set("coordinates",coordinates==null?Inputs.json.createObjectNode():Inputs.json.valueToTree(coordinates));
        }
        index.updateMissing(batch.toString());
        return rows.size();
    }
}
