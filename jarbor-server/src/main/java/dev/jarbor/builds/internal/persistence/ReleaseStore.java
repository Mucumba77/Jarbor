package dev.jarbor.builds.internal.persistence;

import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.Repository;
import org.springframework.transaction.annotation.*;

/** Locks and evidence must live in the enclosing decision or promotion transaction. */
@Transactional(propagation=Propagation.MANDATORY)
public interface ReleaseStore extends Repository<ReleaseCheckEntity,ReleaseCheckEntity.Key> {
    record Latest(String sha256,long generation,UUID revision,String report,String blockReason){}

    // Row locks cannot serialize the first revision. Parallel approvals may share the read lock.
    @Modifying @NativeQuery("lock table release_checks in share row exclusive mode")
    void lockForUpdate();

    @Modifying @NativeQuery("lock table release_checks in share mode")
    void lockForApproval();

    @Modifying
    @Query("""
            insert into ReleaseCheckEntity (sha256,generation,revision,report,blockReason,actor)
            values (:sha256,:generation,:revision,:report,:blockReason,:actor)
            """)
    void append(String sha256,long generation,UUID revision,String report,String blockReason,String actor);

    // One descending index lookup per distinct output hash, regardless of report history length.
    @Query("""
            select new dev.jarbor.builds.internal.persistence.ReleaseStore$Latest(
                hashes.sha,r.generation,r.revision,r.report,r.blockReason)
            from (select distinct f.sha256 as sha from BuildFileEntity f
                  where f.buildId=:build and f.dependency=false) hashes
            join lateral (select c.generation as generation,c.revision as revision,
                                 c.report as report,c.blockReason as blockReason
                          from ReleaseCheckEntity c where c.sha256=hashes.sha
                          order by c.generation desc limit 1) r on true
            """)
    List<Latest> latest(UUID build);

    // The existing append-only proof table has no primary key and therefore no entity identity.
    @Modifying
    @NativeQuery("""
            insert into release_proofs(build_id,target_instance,sha256,revision,actor,policy)
            values(:build,:instance,:sha256,:revision,:actor,:policy)
            """)
    void proof(UUID build,UUID instance,String sha256,UUID revision,String actor,String policy);
}
