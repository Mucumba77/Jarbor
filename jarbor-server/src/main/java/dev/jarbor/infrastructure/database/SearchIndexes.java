package dev.jarbor.infrastructure.database;

import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** Optional PostgreSQL DDL. CREATE / REINDEX CONCURRENTLY must run outside any JPA
 * transaction so upgrades do not block publication. No artifact data is read here. */
@Component
class SearchIndexes {
    private final JdbcTemplate db;
    SearchIndexes(JdbcTemplate db){this.db=db;}

    @EventListener(ApplicationReadyEvent.class)
    void start(){
        Thread.ofPlatform().daemon().name("jarbor-search-index").start(this::prepare);
    }

    private void prepare(){
        try{
            build(System.getenv("DEPOT_JDBC")==null);
        }catch(DataAccessException e){
            System.err.println("Jarbor: Suchindizes unvollständig. Suche bleibt verfügbar. Erneuter Versuch beim Start. "
                    +e.getClass().getSimpleName());
        }
    }

    void build(boolean embedded){
        boolean created=ensure("jarbor_artifact_exact","((maven->>'artifactId'))");
        if(embedded)db.execute("create extension if not exists pg_trgm");
        if(db.queryForObject("""
                select exists(select 1 from pg_opclass where opcname='gin_trgm_ops' and pg_opclass_is_visible(oid))
                """,Boolean.class)){
            created|=ensure("jarbor_artifact_fragment","using gin(lower(maven->>'artifactId') gin_trgm_ops)");
            created|=ensure("jarbor_group_fragment","using gin(lower(maven->>'groupId') gin_trgm_ops)");
            created|=ensure("jarbor_path_fragment","using gin(lower(path) gin_trgm_ops)");
        }else System.err.println("Jarbor: pg_trgm nicht verfügbar. Fragmentsuche ohne Trigramm-Indizes.");
        if(created)db.execute("analyze artifacts");
    }

    private boolean ensure(String name,String definition){
        var valid=db.queryForList("""
                select indisvalid from pg_index where indrelid='artifacts'::regclass and indexrelid=to_regclass(?)
                """,Boolean.class,name);
        if(valid.isEmpty())db.execute("create index concurrently "+name+" on artifacts "+definition);
        else if(!valid.getFirst())db.execute("reindex index concurrently "+name);
        else return false;
        return true;
    }
}
