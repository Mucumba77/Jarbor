package dev.depot;

import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import org.springframework.jdbc.core.ResultSetExtractor;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import static dev.depot.Catalog.require;

/** Exact, local index searches. Never contact an upstream or resolve a missing file here. */
@RestController
@RequestMapping("/artifactory/api/search")
class ArtifactSearch {
    private static final int LIMIT=1000;
    private final Catalog c;
    ArtifactSearch(Catalog c){this.c=c;}

    static boolean matches(String path,Map<String,String> params){
        var v=MavenCoordinates.of(path);
        return v!=null && v.groupId().equals(params.getOrDefault("g",v.groupId()))
                && v.artifactId().equals(params.getOrDefault("a",v.artifactId()))
                && v.version().equals(params.getOrDefault("v",v.version()))
                && v.classifier().equals(params.getOrDefault("c",v.classifier()));
    }

    @GetMapping({"/gavc","/prop"})
    @Transactional(readOnly=true)
    Map<String,Object> search(@RequestAttribute Access.User user,@RequestParam Map<String,String> filters,
                              HttpServletRequest request){
        boolean gavc=request.getRequestURI().endsWith("/gavc");
        var criteria=new LinkedHashMap<>(filters);
        String specific=gavc?criteria.remove("specific"):null;
        require(specific==null || specific.equals("true") || specific.equals("false"),"specific muss true oder false sein.");
        boolean compact="true".equals(specific);
        var detail=Collections.list(request.getHeaders("X-Result-Detail"));
        boolean info=gavc && !detail.isEmpty();
        require(!info || !compact && detail.equals(List.of("info")),"Nur X-Result-Detail: info ohne specific=true möglich.");
        String repos=criteria.remove("repos");
        require(!criteria.isEmpty() && criteria.size()<=32 &&
                request.getParameterMap().values().stream().allMatch(v->v.length==1),"Eindeutige Suchkriterien erforderlich.");
        var args=new ArrayList<Object>();
        StringBuilder sql=new StringBuilder("select ").append(info?Storage.SUMMARY:"repo,path").append(" from artifacts where ");
        sql.append(c.visible(null,args,user.rights()));
        if(repos!=null){
            require(!repos.isBlank(),"Repository fehlt.");
            sql.append(" and repo=any(string_to_array(?,','))");
            args.add(repos);
        }
        if(gavc){
            require(Set.of("g","a","v","c").containsAll(criteria.keySet()),"Nur g, a, v, c und repos sind zulässig.");
            var names=Map.of("g","groupId","a","artifactId","v","version","c","classifier");
            var fields=new LinkedHashMap<String,String>();
            criteria.forEach((name,value)->fields.put(names.get(name),value));
            sql.append(MavenCoordinates.condition(fields,true,args));
        }else{
            criteria.forEach((key,value)->sql.append(ArtifactProperties.condition(key,
                    value.isEmpty() || value.equals("*")?null:value,args)));
        }
        sql.append(" order by repo,path");
        if(!gavc) sql.append(" limit ").append(LIMIT);
        String root=MavenController.root(request);
        // A cursor keeps broad classifier queries bounded in application memory.
        var results=c.db.query(conn->{
            var stmt=conn.prepareStatement(sql.toString());
            stmt.setFetchSize(500);
            for(int i=0;i<args.size();i++) stmt.setObject(i+1,args.get(i));
            return stmt;
        },(ResultSetExtractor<List<Map<String,?>>>)rs->{
            var rows=new ArrayList<Map<String,?>>();
            while(rows.size()<LIMIT && rs.next()){
                String path=rs.getString("path");
                if(gavc && !matches(path,criteria)) continue;
                String suffix="/"+rs.getString("repo")+"/"+path;
                if(info) rows.add(MavenController.info(Storage.row(rs,0),request));
                else if(compact){
                    var m=MavenCoordinates.of(path);
                    rows.add(Map.of("downloadUrl",root+suffix,"ext",m.extension(),"version",m.version(),"classifier",m.classifier()));
                }else rows.add(Map.of("uri",root+"/api/storage"+suffix));
            }
            return rows;
        });
        return Map.of("results",results);
    }
}
