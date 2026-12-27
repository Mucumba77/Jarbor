package dev.depot;

import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import static dev.depot.Catalog.require;

/** Group only the visible catalog matches. A virtual repository can expose multiple physical sources. */
final class ModuleExplorer {
    record Module(String groupId,String artifactId,long versions,long sources,long files,Instant created){}
    record Source(String version,String repo,long files,Instant created,String path,String sha256){}

    static Map<String,Object> list(JdbcTemplate db,String where,List<Object> args,String group,String artifact,
                                   int offset,int limit,AdvancedSearch.Order order){
        if(group==null && artifact==null){
            String query="""
                select maven->>'groupId' as g,maven->>'artifactId' as a,
                       count(distinct maven->>'version') as versions,count(distinct repo) as sources,
                       count(*) as files,max(created) as latest
                from artifacts
                """+where+" and maven->>'version' is not null group by 1,2";
            return page(db,query,order.modules,args,offset,limit,(r,i)->
                    new Module(r.getString("g"),r.getString("a"),r.getLong("versions"),r.getLong("sources"),
                            r.getLong("files"),r.getTimestamp("latest").toInstant()));
        }
        // Selectors come from indexed paths, which can be longer than a free-form search fragment.
        require(valid(group) && valid(artifact),"Modul mit vollständiger Group-ID und Artifact-ID angeben.");
        args.add(artifact);
        args.add(group);
        // 'latest' is the last matching write, not necessarily the timestamp of the preferred file.
        String query="""
            select distinct on (maven->>'version',repo) maven->>'version' as v,repo,path,sha256,
                   count(*) over source as files,max(created) over source as latest
            from artifacts
            """+where+"""
             and maven->>'artifactId'=? and maven->>'groupId'=?
            window source as (partition by maven->>'version',repo)
            order by maven->>'version',repo,
              case when maven->>'classifier'='' and maven->>'extension'='jar' then 0
                   when maven->>'classifier'='' and maven->>'extension'='pom' then 1 else 2 end,
              created desc,path
            """;
        return page(db,query,order.sources,args,offset,limit,(r,i)->
                new Source(r.getString("v"),r.getString("repo"),r.getLong("files"),
                        r.getTimestamp("latest").toInstant(),r.getString("path"),r.getString("sha256")));
    }

    private static boolean valid(String part){
        return part!=null && part.matches("[a-zA-Z0-9_+@.~\\-]{1,1500}") && !part.equals(".") && !part.equals("..");
    }

    private static <T> Map<String,Object> page(JdbcTemplate db,String query,String order,List<Object> args,
                                                int offset,int limit,RowMapper<T> mapper){
        var params=new ArrayList<>(args);
        params.add(limit);
        params.add(offset);
        var items=new ArrayList<T>();
        String from=" from ("+query+") grouped";
        long total=db.query("select *,count(*) over () as total"+from+" order by "+order+" limit ? offset ?",
                rs->{
                    long count=0;
                    while(rs.next()){
                        count=rs.getLong("total");
                        items.add(mapper.mapRow(rs,items.size()));
                    }
                    return count;
                },params.toArray());
        if(offset>0 && items.isEmpty()) total=db.queryForObject("select count(*)"+from,Long.class,args.toArray());
        return Map.of("total",total,"items",items);
    }
}
