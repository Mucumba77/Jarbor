package dev.jarbor.artifacts.internal.persistence;

import java.time.Instant;
import java.util.*;
import jakarta.persistence.Tuple;
import java.util.function.Function;
import static dev.jarbor.artifacts.internal.persistence.ArtifactNative.instant;
import static dev.jarbor.shared.Inputs.require;

/** Group only the visible catalog matches. A virtual repository can expose multiple physical sources. */
final class ModuleExplorer {
    record Module(String groupId,String artifactId,long versions,long sources,long files,Instant created){}
    record Source(String version,String repo,long files,Instant created,String path,String sha256){}

    static Map<String,Object> list(ArtifactNative db,String where,List<Object> args,String group,String artifact,
                                   int offset,int limit,AdvancedSearch.Order order){
        if(group==null && artifact==null){
            String query="""
                select maven->>'groupId' as g,maven->>'artifactId' as a,
                       count(distinct maven->>'version') as versions,count(distinct repo) as sources,
                       count(*) as files,max(created) as latest
                from artifacts
                """+where+" and maven->>'version' is not null group by 1,2";
            return page(db,query,order.modules,args,offset,limit,r->
                    new Module(r.get("g",String.class),r.get("a",String.class),
                            r.get("versions",Number.class).longValue(),r.get("sources",Number.class).longValue(),
                            r.get("files",Number.class).longValue(),instant(r.get("latest"))));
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
        return page(db,query,order.sources,args,offset,limit,r->
                new Source(r.get("v",String.class),r.get("repo",String.class),r.get("files",Number.class).longValue(),
                        instant(r.get("latest")),r.get("path",String.class),r.get("sha256",String.class)));
    }

    private static boolean valid(String part){
        return part!=null && part.matches("[a-zA-Z0-9_+@.~\\-]{1,1500}") && !part.equals(".") && !part.equals("..");
    }

    private static <T> Map<String,Object> page(ArtifactNative db,String query,String order,List<Object> args,
                                                int offset,int limit,Function<Tuple,T> mapper){
        var params=new ArrayList<>(args);
        params.add(limit);
        params.add(offset);
        String from=" from ("+query+") grouped";
        var rows=db.rows("select *,count(*) over () as total"+from+" order by "+order+" limit ? offset ?",params);
        long total=rows.isEmpty()?0:rows.getFirst().get("total",Number.class).longValue();
        if(offset>0 && rows.isEmpty()) total=db.count("select count(*)"+from,args);
        return Map.of("total",total,"items",rows.stream().map(mapper).toList());
    }
}
