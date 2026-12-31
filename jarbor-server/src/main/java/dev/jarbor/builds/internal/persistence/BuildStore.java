package dev.jarbor.builds.internal.persistence;

import java.util.*;
import org.springframework.transaction.annotation.*;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.Repository;

public interface BuildStore extends Repository<BuildEntity,UUID>,BuildQueries {
    // The unique key is authoritative even when two publishers race. A duplicate leaves the transaction usable.
    @Modifying
    @Query("insert into BuildEntity (id,name,number,actor) values (:id,:name,:number,:actor) on conflict do nothing")
    @Transactional(propagation=Propagation.MANDATORY)
    int create(UUID id,String name,String number,String actor);

    @Query("select b.id from BuildEntity b where b.name=:name and b.number=:number")
    Optional<UUID> findId(String name,String number);

    // Historical references outlive their repositories and files. Keep repeats in module order.
    @Query("""
            select new dev.jarbor.builds.internal.persistence.BuildQueries$File(
                f.dependency,f.module,f.repo,f.instance,f.path,f.sha256,f.size)
            from BuildFileEntity f where f.buildId=:build order by f.position
            """)
    List<File> files(UUID build);
}
