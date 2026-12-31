package dev.jarbor.operations.internal.persistence;

import java.util.*;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.Repository;
import org.springframework.transaction.annotation.*;

public interface IntegrityHistoryStore extends Repository<IntegrityHistoryEntity,Long> {
    record Summary(UUID id,String status,String started,String finished,long total,long checked,
                   long bytesRead,long errors,String message,boolean scheduled){}

    @Query("select count(h)>0 from IntegrityHistoryEntity h where h.id=:id")
    boolean archived(UUID id);

    @Query("select h.report from IntegrityHistoryEntity h where h.id=:id")
    Optional<String> report(UUID id);

    // PostgreSQL allocates the ordering key and handles recovery of a previously committed ID atomically.
    @Transactional(propagation=Propagation.MANDATORY)
    @Modifying @Query("""
            insert into IntegrityHistoryEntity(id,scheduled,report) values(:id,:scheduled,:report)
            on conflict(id) do nothing
            """)
    int archive(UUID id,boolean scheduled,String report);

    @Transactional(propagation=Propagation.MANDATORY)
    @Modifying @Query("""
            delete from IntegrityHistoryEntity h where h.position in
            (select old.position from IntegrityHistoryEntity old order by old.position desc offset 30 rows)
            """)
    void trim();

    // Project the JSONB summary only. Do not fetch thousands of issue paths for the history list.
    @Query("""
            select new dev.jarbor.operations.internal.persistence.IntegrityHistoryStore$Summary(
                   h.id,function(jsonb_extract_path_text as String,h.report,'status'),
                   function(jsonb_extract_path_text as String,h.report,'started'),
                   function(jsonb_extract_path_text as String,h.report,'finished'),
                   cast(function(jsonb_extract_path_text as String,h.report,'total') as Long),
                   cast(function(jsonb_extract_path_text as String,h.report,'checked') as Long),
                   cast(function(jsonb_extract_path_text as String,h.report,'bytesRead') as Long),
                   cast(function(jsonb_extract_path_text as String,h.report,'errors') as Long),
                   function(jsonb_extract_path_text as String,h.report,'message'),h.scheduled)
            from IntegrityHistoryEntity h order by h.position desc
            """)
    List<Summary> summaries();
}
