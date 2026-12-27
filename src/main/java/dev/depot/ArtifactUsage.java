package dev.depot;

import jakarta.servlet.http.HttpServletRequest;
import java.time.Instant;
import java.util.*;
import org.springframework.transaction.annotation.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import static dev.depot.Catalog.require;
import static org.springframework.http.HttpStatus.CONFLICT;

/** Evidence of consumption of one file versus possible consumers of its coordinates. */
@RestController
@Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
class ArtifactUsage {
    record Build(UUID id,String name,String number,Instant created,String actor){}
    record Project(String repo,String path,String sha256,String groupId,String artifactId,String version,List<String> scopes){}
    record Coverage(long total,long pending,long failed,long partial){}
    static Coverage coverage(org.springframework.jdbc.core.JdbcTemplate db,String visible,List<Object> args){
        return db.queryForObject("""
                select count(*), count(*) filter(where usage_state is null or usage_format is null),
                  count(*) filter(where usage_format=2 and usage_state='failed'),
                  count(*) filter(where usage_format=2 and usage_state='partial')
                """+visible,(r,i)->new Coverage(r.getLong(1),r.getLong(2),r.getLong(3),r.getLong(4)),args.toArray());
    }
    @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
    record Usage(long buildCount,long pomCount,Coverage coverage,List<Build> builds,List<Project> poms,
                 Integer transitiveCount,Boolean truncated,List<TransitiveUsage.Chain> transitive){}

    private final Catalog c;
    private final Storage store;
    private final Builds builds;
    ArtifactUsage(Catalog c,Storage store,Builds builds){
        this.c=c;this.store=store;this.builds=builds;
    }

    @GetMapping("/api/v1/artifacts/usage")
    Usage usage(@RequestAttribute Access.User user,HttpServletRequest request,
                @RequestParam String repo,@RequestParam String path,@RequestParam String sha256,
                @RequestParam(required=false) String view,@RequestParam(required=false) String transitive,
                @RequestParam(defaultValue="") String q,
                @RequestParam(defaultValue="0") int offset,@RequestParam(defaultValue="10") int limit){
        var params=request.getParameterMap();
        require(Set.of("repo","path","sha256","view","transitive","q","offset","limit").containsAll(params.keySet())
                && params.values().stream().allMatch(v->v.length==1),"Nur bekannte, eindeutige Parameter angeben.");
        require(view==null||Set.of("builds","poms","transitive").contains(view),"Unbekannte Ansicht.");
        boolean indirect="transitive".equals(view);
        require(transitive==null||"true".equals(transitive)||!indirect&&"false".equals(transitive),
                "Ungültige Auswahl der transitiven Analyse.");
        boolean expand=indirect||"true".equals(transitive);
        require(offset>=0&&limit>=1&&limit<=100&&q.length()<=511&&q.chars().noneMatch(Character::isISOControl),
                "Ungültige Suche oder Seitengröße.");
        require(sha256.matches("[0-9a-f]{64}"),"Ungültige SHA-256.");
        user.rights().requireVisible(repo);
        var source=c.get(repo);
        require(!source.virtual(),"Bitte die physische Quelle auswählen.");
        var file=ArtifactBrowser.selected(user,source,Catalog.safePath(path),c,store);
        if(!sha256.equals(file.sha256()))
            throw new ResponseStatusException(CONFLICT,"Die Datei wurde ersetzt. Bitte neu auswählen.");

        boolean projects="poms".equals(view);
        String term=q.strip().toLowerCase(Locale.ROOT);
        var evidence=evidence(user,source,file,term,!projects&&!indirect,offset,limit);
        long count=evidence.count();
        var reports=evidence.rows();
        var args=new ArrayList<Object>();
        String visible=" from artifacts where "+PomUsageIndex.POMS+" and "+c.visible(null,args,user.rights());
        var coverage=coverage(c.db,visible,args);
        var coordinates=MavenCoordinates.of(path);
        if(coordinates==null)return new Usage(count,0,coverage,reports,List.of(),
                expand?0:null,expand?false:null,expand?List.of():null);
        var graph=expand?new TransitiveUsage(c,visible,args,coordinates):null;

        String match=Catalog.json.valueToTree(coordinates).toString();
        String consumers=visible+" and usage_edges is not null and usage_edges @> ?::jsonb";
        args.add("[{\"target\":"+match+"}]");
        if(!term.isEmpty()){
            consumers+=" and strpos(lower(repo||'/'||path||' '||(maven->>'groupId')||':'||(maven->>'artifactId')||':'||(maven->>'version')),?)>0";
            args.add(term);
        }
        long matches=c.db.queryForObject("select count(*)"+consumers,Long.class,args.toArray());
        List<Project> poms=List.of();
        if(projects&&offset<matches){
            args.addFirst(match);
            args.add(limit);
            args.add(offset);
            poms=c.db.query("""
                    select repo,path,sha256,maven->>'groupId',maven->>'artifactId',maven->>'version',
                      array(select distinct edge->>'scope' from jsonb_array_elements(usage_edges) edge
                            where edge->'target'=?::jsonb order by 1)
                    """+consumers+" order by repo,path limit ? offset ?",
                    (r,i)->new Project(r.getString(1),r.getString(2),r.getString(3),r.getString(4),
                            r.getString(5),r.getString(6),List.of((String[])r.getArray(7).getArray())),args.toArray());
        }
        var page=expand?graph.find(term,offset,indirect?limit:0):null;
        return new Usage(count,matches,coverage,reports,poms,
                expand?page.count():null,expand?page.truncated():null,expand?page.rows():null);
    }

    record Evidence(long count,List<Build> rows){}
    Evidence evidence(Access.User user,Catalog.Repo source,Storage.Item file,String term,
                      boolean includeRows,int offset,int limit){
        String repo=source.key(),path=file.path(),sha256=file.sha256();
        // A report may list the same input for more than one module. Count the report once.
        var args=new ArrayList<Object>(List.of(repo,source.instanceId(),path,sha256,file.size()));
        String where="""
                 from builds b where exists (
                   select 1 from build_files f where f.build_id=b.id and f.dependency
                     and f.repo=? and f.instance_id=? and f.path=? and f.sha256=? and f.size=?
                 ) and
                """+builds.visible(user,args);
        if(!term.isEmpty()){
            where+=" and strpos(lower(b.name||' '||b.number),?)>0";
            args.add(term);
        }
        long count=c.db.queryForObject("select count(*)"+where,Long.class,args.toArray());
        List<Build> reports=List.of();
        if(includeRows&&offset<count){
            args.add(limit);
            args.add(offset);
            reports=c.db.query("select b.id,b.name,b.number,b.created,b.actor"+where+
                    " order by b.created desc,b.id limit ? offset ?",
                    (r,i)->new Build(r.getObject(1,UUID.class),r.getString(2),r.getString(3),
                            r.getTimestamp(4).toInstant(),r.getString(5)),args.toArray());
        }

        return new Evidence(count,reports);
    }
}
