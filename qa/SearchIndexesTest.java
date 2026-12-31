package dev.jarbor.infrastructure.database;

import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;

/** Optional concurrent DDL on FlywayMigration's private, freshly migrated schema. */
public final class SearchIndexesTest {
    private record Index(String name,long oid,long file,boolean valid,String method,String expression){}

    private static List<Index> indexes(JdbcTemplate db){
        return db.query("""
                select c.relname,c.oid,c.relfilenode,i.indisvalid and i.indisready and not i.indisunique,
                       m.amname,pg_get_indexdef(c.oid,1,true)
                from pg_index i join pg_class c on c.oid=i.indexrelid join pg_am m on m.oid=c.relam
                where i.indrelid='fresh.artifacts'::regclass and c.relname in
                  ('jarbor_artifact_exact','jarbor_artifact_fragment','jarbor_group_fragment','jarbor_path_fragment')
                order by c.relname
                """,(r,n)->new Index(r.getString(1),r.getLong(2),r.getLong(3),r.getBoolean(4),r.getString(5),r.getString(6)));
    }

    private static void expect(List<Index> rows,String name,String method,String field){
        if(rows.stream().noneMatch(i->i.name().equals(name) && i.valid() && i.method().equals(method)
                && i.expression().contains(field)))
            throw new AssertionError("Unexpected search index "+name+" in "+rows);
    }

    public static void verify(JdbcTemplate db){
        if(!"1".equals(System.getenv("DEPOT_QA_FIXTURE")) ||
                !"fresh".equals(db.queryForObject("select current_schema()",String.class)) || !indexes(db).isEmpty())
            throw new IllegalStateException("Expected a fresh private schema without optional search indexes");
        boolean trigram=db.queryForObject("""
                select exists(select 1 from pg_opclass where opcname='gin_trgm_ops' and pg_opclass_is_visible(oid))
                """,Boolean.class);
        String extension="select count(*) from pg_extension where extname='pg_trgm'";
        int before=db.queryForObject(extension,Integer.class);
        var search=new SearchIndexes(db);
        search.build(false);
        var first=indexes(db);
        expect(first,"jarbor_artifact_exact","btree","artifactId");
        if(trigram){
            expect(first,"jarbor_artifact_fragment","gin","artifactId");
            expect(first,"jarbor_group_fragment","gin","groupId");
            expect(first,"jarbor_path_fragment","gin","path");
        }
        search.build(false);
        if(first.size()!=(trigram?4:1) || !first.equals(indexes(db)) || db.queryForObject(extension,Integer.class)!=before)
            throw new AssertionError("External index initialization must preserve valid indexes and installed extensions");
        System.out.println("External search indexes: "+first.size()+" valid, unchanged on second run, pg_trgm unchanged");
    }
}
