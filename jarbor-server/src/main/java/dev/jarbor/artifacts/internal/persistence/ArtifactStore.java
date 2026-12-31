package dev.jarbor.artifacts.internal.persistence;

import dev.jarbor.artifacts.Storage.Item;
import dev.jarbor.artifacts.Storage.Fingerprint;
import java.util.*;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.Repository;

interface ArtifactStore extends Repository<ArtifactEntity,ArtifactId> {
    String ITEM="select new dev.jarbor.artifacts.Storage$Item(a.repo,a.path,a.size,a.sha256,a.sha1,a.md5,a.sha512,a.created,";
    String SUMMARY=ITEM+"'{}',a.propertyRevision) from ArtifactEntity a ";
    String KEY="where a.repo=:repo and a.path=:path";

    @Query("""
            select new dev.jarbor.artifacts.Storage$Fingerprint(a.repo,a.path,a.sha256,a.size)
            from ArtifactEntity a where id(a) in :keys
            """)
    List<Fingerprint> fingerprints(List<ArtifactId> keys);

    @Query(ITEM+"a.properties,a.propertyRevision) from ArtifactEntity a "+KEY)
    Optional<Item> annotated(String repo,String path);

    @Query(SUMMARY+"where a.path in (:path,:metadata)")
    List<Item> preview(String path,String metadata);

    @Query("select new dev.jarbor.artifacts.internal.persistence.RepositoryTotal(a.repo,count(a),sum(a.size)) "+
            "from ArtifactEntity a where :key is null or a.repo=:key group by a.repo")
    List<RepositoryTotal> totals(String key);

    // Keep the content check and write atomic even for concurrent remote fetches.
    @Modifying
    // Excluded carries the DB defaults for a new timestamp, empty properties and a fresh revision.
    @Query("""
            insert into ArtifactEntity as a (repo,path,size,sha256,sha1,md5,sha512,maven)
            values (:repo,:path,:size,:sha256,:sha1,:md5,:sha512,:maven)
            on conflict (repo,path) do update set
              size=excluded.size,sha256=excluded.sha256,sha1=excluded.sha1,md5=excluded.md5,
              usageState=case when a.sha256=excluded.sha256 and a.usageState<>'failed' then a.usageState end,
              usageEdges=case when a.sha256=excluded.sha256 then a.usageEdges end,
              properties=case when a.sha256=excluded.sha256 then a.properties else excluded.properties end,
              propertyRevision=case when a.sha256=excluded.sha256 then a.propertyRevision else excluded.propertyRevision end,
              sha512=excluded.sha512,created=excluded.created
            where :mutable=true or a.sha256=excluded.sha256
            """)
    int publish(String repo,String path,long size,String sha256,String sha1,String md5,String sha512,String maven,boolean mutable);

    // PostgreSQL expands only the bounded receipt array of the requested metadata file.
    @NativeQuery("""
            select exists(select 1 from artifacts, lateral jsonb_array_elements(submitted_hashes) receipt
              where repo=:repo and path=:path and receipt->>'actor'=:actor
              and cast(receipt->>'time' as bigint)>=:since and receipt->'hashes'->>cast(:algorithm as text)=:value)
            """)
    boolean accepts(String repo,String path,String actor,long since,String algorithm,String value);

    @Modifying
    @NativeQuery("""
            update artifacts set submitted_hashes=(
              select jsonb_agg(entry order by n) from jsonb_array_elements(
                jsonb_build_array(cast(:receipt as jsonb)) || submitted_hashes
              ) with ordinality as items(entry,n) where n<=32 and cast(entry->>'time' as bigint)>=:since
            ) where repo=:repo and path=:path
            """)
    int remember(String repo,String path,String receipt,long since);
}

record RepositoryTotal(String repo,long count,long bytes){}
