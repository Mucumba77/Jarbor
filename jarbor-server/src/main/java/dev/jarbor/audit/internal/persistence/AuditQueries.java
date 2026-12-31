package dev.jarbor.audit.internal.persistence;

import dev.jarbor.shared.PathCriteria;
import dev.jarbor.audit.AuditHistory.Origin;
import dev.jarbor.audit.AuditHistory.Recent;
import dev.jarbor.repositories.PathVisibility;
import jakarta.persistence.EntityManager;
import jakarta.persistence.criteria.*;
import java.time.Instant;
import java.util.*;
import org.springframework.stereotype.Repository;

@Repository
public class AuditQueries {
    private static final Set<String> PUBLICATIONS=Set.of("UPLOAD","CACHE","COPY","MOVE","RESTORE","UPDATE_METADATA");
    private final EntityManager em;
    private final AuditStore events;

    AuditQueries(EntityManager em,AuditStore events){
        this.em=em;
        this.events=events;
    }

    public record Row(Long id,Instant time,String actor,String action,String repo,String path){}
    public record Filter(Long before,String repo,String path,String action,String actor,Instant start,Instant end,
                         String text,List<String> labels){}
    public record Visibility(boolean admin,Set<String> actions,List<PathVisibility> paths){
        public static Visibility all(){return new Visibility(true,Set.of(),List.of());}
    }

    public Origin origin(String repo,String path){
        return events.findFirstByRepoAndPathAndActionInOrderByIdDesc(repo,path,PUBLICATIONS).orElse(new Origin("",""));
    }

    public List<Recent> recent(Visibility access){
        var cb=em.getCriteriaBuilder();
        var query=cb.createQuery(Recent.class);
        var e=query.from(AuditEvent.class);
        query.select(cb.construct(Recent.class,e.get("time"),e.get("actor"),e.get("action"),e.get("repo"),e.get("path")))
                .where(visible(cb,query,e,access)).orderBy(cb.desc(e.get("id")));
        return em.createQuery(query).setMaxResults(60).getResultList();
    }

    public List<Row> find(Visibility access,Filter f,int maxRows){
        var cb=em.getCriteriaBuilder();
        var query=cb.createQuery(Row.class);
        var e=query.from(AuditEvent.class);
        var conditions=new ArrayList<Predicate>();
        conditions.add(visible(cb,query,e,access));
        if(f.before!=null)conditions.add(cb.lt(e.get("id"),f.before));
        if(!f.repo.isEmpty())conditions.add(cb.equal(e.get("repo"),f.repo));
        if(!f.path.isEmpty())conditions.add(cb.equal(e.get("path"),f.path));
        if(!f.action.isEmpty())conditions.add(cb.equal(e.get("action"),f.action));
        if(!f.actor.isEmpty())conditions.add(cb.gt(cb.locate(cb.lower(e.get("actor")),cb.lower(cb.parameter(String.class,"actor"))),0));
        if(f.start!=null)conditions.add(cb.greaterThanOrEqualTo(e.get("time"),f.start));
        if(f.end!=null)conditions.add(cb.lessThan(e.get("time"),f.end));
        if(!f.text.isEmpty()){
            var matches=new ArrayList<Predicate>();
            for(String field:List.of("actor","path","action","repo"))
                matches.add(cb.gt(cb.locate(cb.lower(e.get(field)),f.text),0));
            if(!f.labels.isEmpty())matches.add(e.get("action").in(f.labels));
            conditions.add(cb.or(matches));
        }
        query.select(cb.construct(Row.class,e.get("id"),e.get("time"),e.get("actor"),e.get("action"),e.get("repo"),e.get("path")))
                .where(conditions).orderBy(cb.desc(e.get("id")));
        var result=em.createQuery(query).setMaxResults(maxRows);
        if(!f.actor.isEmpty())result.setParameter("actor",f.actor);
        return result.getResultList();
    }

    // A deleted repository's history must never become visible when the same key is reused.
    private static Predicate visible(CriteriaBuilder cb,CriteriaQuery<?> query,Root<AuditEvent> e,Visibility access){
        if(access.admin)return cb.conjunction();
        if(access.paths.isEmpty())return cb.disjunction();
        var deleted=query.subquery(Long.class);
        var later=deleted.from(AuditEvent.class);
        deleted.select(later.get("id")).where(cb.equal(later.get("action"),cb.literal("DELETE_REPO")),
                cb.equal(later.get("repo"),e.get("repo")),cb.gt(later.get("id"),e.get("id")));
        return cb.and(e.get("action").in(access.actions),
                PathCriteria.visible(cb,e.get("repo"),e.get("path"),access.paths),cb.not(cb.exists(deleted)));
    }
}
