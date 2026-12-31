package dev.jarbor.artifacts.internal.persistence;

import dev.jarbor.shared.Inputs;
import dev.jarbor.shared.PathCriteria;
import dev.jarbor.artifactmodel.MavenCoordinates;
import dev.jarbor.artifacts.ArtifactUsageIndex.*;
import dev.jarbor.artifacts.ArtifactUsageIndex.Module;
import dev.jarbor.artifacts.CoordinateSearch;
import dev.jarbor.repositories.PathVisibility;
import jakarta.persistence.EntityManager;
import jakarta.persistence.criteria.*;
import java.util.*;
import java.util.stream.Stream;
import org.hibernate.SessionFactory;
import org.hibernate.query.criteria.HibernateCriteriaBuilder;
import org.springframework.stereotype.Repository;

/** Read the derived POM index without loading artifact entities or their full dependency arrays. */
@Repository
public class PomQueries {
    private final EntityManager em;
    private final HibernateCriteriaBuilder cb;
    private final ArtifactNative db;

    PomQueries(EntityManager em,ArtifactNative db){
        this.em=em;
        this.cb=em.getEntityManagerFactory().unwrap(SessionFactory.class).getCriteriaBuilder();
        this.db=db;
    }

    private Predicate mainPom(Root<ArtifactEntity> a){
        // Keep the literal predicate of the partial coverage index.
        return cb.isTrue(cb.sql("(? @> "+CoordinateSearch.MAIN_POM+")",Boolean.class,a.get("maven")));
    }

    private Expression<Long> countIf(Predicate condition){
        return cb.count(cb.<Integer>selectCase().when(condition,1));
    }

    public Coverage coverage(Optional<List<PathVisibility>> paths){
        var query=cb.createQuery(Coverage.class);
        var a=query.from(ArtifactEntity.class);
        var scope=mainPom(a);
        if(paths.isPresent())scope=cb.and(scope,PathCriteria.visible(cb,a.get("repo"),a.get("path"),paths.get()));
        var state=a.<String>get("usageState");
        var format=a.<Short>get("usageFormat");
        var current=cb.equal(format,(short)2);
        query.select(cb.construct(Coverage.class,cb.count(a),
                countIf(cb.or(cb.isNull(state),cb.isNull(format))),
                countIf(cb.and(current,cb.equal(state,"failed"))),
                countIf(cb.and(current,cb.equal(state,"partial"))))).where(scope);
        return em.createQuery(query).getSingleResult();
    }

    private static String containsTarget(Object target){
        return Inputs.json.writeValueAsString(List.of(Map.of("target",target)));
    }

    private Expression<String> coordinate(Expression<?> maven,String key){
        return cb.function("jsonb_extract_path_text",String.class,maven,cb.literal(key));
    }

    private Predicate matches(Root<ArtifactEntity> a,List<PathVisibility> paths,String term){
        var edges=a.get("usageEdges");
        // Older declarations remain directly searchable while the worker rebuilds the transitive index.
        var predicate=cb.and(mainPom(a),PathCriteria.visible(cb,a.get("repo"),a.get("path"),paths),
                cb.isNotNull(edges),cb.isTrue(cb.sql("(? @> cast(? as jsonb))",Boolean.class,
                        edges,cb.parameter(String.class,"match"))));
        if(term.isEmpty())return predicate;
        var m=a.get("maven");
        var label=cb.concat(List.of(a.<String>get("repo"),cb.literal("/"),a.<String>get("path"),cb.literal(" "),
                coordinate(m,"groupId"),cb.literal(":"),coordinate(m,"artifactId"),cb.literal(":"),coordinate(m,"version")));
        return cb.and(predicate,cb.gt(cb.locate(cb.lower(label),term),0));
    }

    private record Row(String repo,String path,String sha256,String groupId,String artifactId,String version,String[] scopes){
        Project project(){return new Project(repo,path,sha256,groupId,artifactId,version,List.of(scopes));}
    }

    public Page consumers(List<PathVisibility> paths,MavenCoordinates target,String term,boolean includeRows,int offset,int limit){
        var match=containsTarget(target);
        var count=cb.createQuery(Long.class);
        var all=count.from(ArtifactEntity.class);
        count.select(cb.count(all)).where(matches(all,paths,term));
        long total=em.createQuery(count).setParameter("match",match).getSingleResult();
        if(!includeRows || offset>=total)return new Page(total,List.of());

        var query=cb.createQuery(Row.class);
        var a=query.from(ArtifactEntity.class);
        var m=a.get("maven");
        var scopes=cb.sql("""
                array(select distinct edge->>'scope' from jsonb_array_elements(?) edge
                      where edge->'target'=cast(? as jsonb) order by 1)
                """,String[].class,a.get("usageEdges"),cb.parameter(String.class,"target"));
        query.select(cb.construct(Row.class,a.get("repo"),a.get("path"),a.get("sha256"),
                coordinate(m,"groupId"),coordinate(m,"artifactId"),coordinate(m,"version"),scopes))
                .where(matches(a,paths,term)).orderBy(cb.asc(a.get("repo")),cb.asc(a.get("path")));
        var rows=em.createQuery(query).setParameter("match",match)
                .setParameter("target",Inputs.json.writeValueAsString(target))
                .setFirstResult(offset).setMaxResults(limit).getResultList();
        return new Page(total,rows.stream().map(Row::project).toList());
    }

    // One ranked query for the entire dependency list. The ninth descriptor signals further locations.
    public List<Descriptor> locate(List<PathVisibility> paths,List<MavenCoordinates> targets,String preferred){
        var args=new ArrayList<Object>();
        args.add(preferred);
        args.add(Inputs.json.writeValueAsString(targets));
        String sql="""
                select idx,repo,path,sha256 from (
                  select idx,hit.*,row_number() over(partition by idx order by (hit.repo=?) desc,hit.repo) as priority
                  from jsonb_array_elements(cast(? as jsonb)) with ordinality as target(coords,idx)
                  cross join lateral (
                    select distinct on (repo) repo,path,sha256
                    from artifacts where maven @> target.coords and %s
                    order by repo,created desc,path
                  ) hit
                ) ordered where priority<=9 order by idx,priority
                """.formatted(PathFilter.visible(paths,args));
        return db.rows(sql,args).stream().map(r->new Descriptor(r.get("idx",Number.class).intValue()-1,
                r.get("repo",String.class),r.get("path",String.class),r.get("sha256",String.class))).toList();
    }

    public Stream<Incoming> incoming(List<PathVisibility> paths,MavenCoordinates exact,List<Module> modules,int limit){
        var args=new ArrayList<Object>();
        args.add(containsTarget(exact));
        String visible=PathFilter.visible(paths,args);
        List<?> targets=modules.isEmpty()?List.of(exact):modules;
        var candidates=new StringJoiner(" or ","(",")");
        var edges=new StringJoiner(" or ","(",")");
        for(var target:targets){
            candidates.add("usage_edges @> cast(? as jsonb)");
            args.add(containsTarget(target));
            edges.add("e.edge->'target' @> cast(? as jsonb)");
        }
        for(var target:targets)args.add(Inputs.json.writeValueAsString(target));
        args.add(limit);
        // Apply GIN containment and permissions before expanding the arrays. Preserve edge order and UTF-8 byte cost.
        String sql="""
                select p.repo,p.path,p.sha256,p.maven->>'groupId' as group_id,
                       p.maven->>'artifactId' as artifact_id,p.maven->>'version' as version,
                       p.direct,convert_to(cast(e.edge as text),'UTF8') as declaration
                from (select repo,path,sha256,maven,usage_edges,usage_edges @> cast(? as jsonb) as direct
                      from artifacts where %s and %s and usage_format=2 and usage_edges is not null and %s
                ) p cross join lateral jsonb_array_elements(p.usage_edges) with ordinality as e(edge,ord)
                where %s order by p.repo,p.path,e.ord limit ?
                """.formatted(CoordinateSearch.POMS,visible,candidates,edges);
        return db.stream(sql,args,16).map(r->new Incoming(r.get("repo",String.class),r.get("path",String.class),
                r.get("sha256",String.class),r.get("group_id",String.class),r.get("artifact_id",String.class),
                r.get("version",String.class),r.get("direct",Boolean.class),r.get("declaration",byte[].class)));
    }
}
