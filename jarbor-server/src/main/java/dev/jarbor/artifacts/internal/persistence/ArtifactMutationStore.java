package dev.jarbor.artifacts.internal.persistence;

import dev.jarbor.artifacts.Storage;
import java.util.*;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.Repository;

interface ArtifactMutationStore extends Repository<ArtifactEntity,ArtifactId> {
    String DIRECT_CHILD="""
            a.repo=:repo and locate(:prefix,a.path)=1
            and locate('/',substring(a.path,length(:prefix)+1))=0
            """;

    @Query(ArtifactStore.ITEM+"a.properties,a.propertyRevision) from ArtifactEntity a where "+DIRECT_CHILD+" order by a.path")
    List<Storage.Item> directory(String repo,String prefix);

    @Query("select exists(select 1 from ArtifactEntity a where "+DIRECT_CHILD+")")
    boolean hasFiles(String repo,String prefix);

    @Modifying
    @Query("""
            delete from ArtifactEntity a where a.repo=:repo and a.path=:path and a.sha256=:hash
                and a.propertyRevision=:revision
            """)
    int remove(String repo,String path,String hash,UUID revision);

    @Modifying
    @Query("""
            update ArtifactEntity a set a.properties=:json,a.propertyRevision=:next
            where a.repo=:repo and a.path=:path and a.propertyRevision=:revision
            """)
    int updateProperties(String repo,String path,UUID revision,String json,UUID next);

    @Modifying
    @Query("""
            update ArtifactEntity a set a.size=:size,a.sha256=:sha256,a.sha1=:sha1,a.md5=:md5,a.sha512=:sha512,
                a.created=instant,a.submittedHashes=:receipts
            where a.repo=:repo and a.path=:path and a.propertyRevision=:revision and a.sha256=:previous
            """)
    int updateIndex(String repo,String path,UUID revision,String previous,long size,String sha256,String sha1,
                    String md5,String sha512,String receipts);
}
