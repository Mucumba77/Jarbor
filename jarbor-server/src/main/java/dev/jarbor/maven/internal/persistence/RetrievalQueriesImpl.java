package dev.jarbor.maven.internal.persistence;

import dev.jarbor.maven.Retrievals;
import dev.jarbor.maven.Retrievals.Metrics;
import dev.jarbor.maven.Retrievals.Slow;
import jakarta.persistence.EntityManager;
import jakarta.persistence.criteria.*;
import java.time.Instant;
import java.util.*;
import org.hibernate.Session;
import org.hibernate.SessionFactory;
import org.hibernate.query.criteria.HibernateCriteriaBuilder;

class RetrievalQueriesImpl implements RetrievalQueries {
    private final EntityManager em;
    private final HibernateCriteriaBuilder cb;

    RetrievalQueriesImpl(EntityManager em){
        this.em=em;
        this.cb=em.getEntityManagerFactory().unwrap(SessionFactory.class).getCriteriaBuilder();
    }

    // One PostgreSQL round trip. Use the actual generated ID, even across concurrent inserts or sequence gaps.
    @Override public void append(RetrievalStore.Capture event,int capacity){
        // Tell Hibernate exactly which table this native mutation affects.
        em.unwrap(Session.class).createNativeQuery("""
            with added as (
              insert into retrievals(request_id,time,actor,identity_kind,method,repo,virtual,path,checksum,
                                     status,duration_ms,source,outcome,rule,sha256,stale,sources,steps)
              values(:requestId,:time,:actor,:identity,:method,
                     :repo,:virtual,:path,:checksum,:status,:durationMs,:source,:outcome,:rule,:sha256,
                     :stale,cast(:sources as jsonb),cast(:steps as jsonb))
              returning id
            )
            delete from retrievals where id=(select id-:capacity from added)
            """,Void.class)
            .addSynchronizedQuerySpace("retrievals")
            .setParameter("requestId",event.requestId()).setParameter("time",event.time())
            .setParameter("actor",event.actor()).setParameter("identity",event.identity())
            .setParameter("method",event.method()).setParameter("repo",event.repo())
            .setParameter("virtual",event.virtual()).setParameter("path",event.path())
            .setParameter("checksum",event.checksum()).setParameter("status",event.status())
            .setParameter("durationMs",event.durationMs()).setParameter("source",event.source())
            .setParameter("outcome",event.outcome()).setParameter("rule",event.rule())
            .setParameter("sha256",event.sha256()).setParameter("stale",event.stale())
            .setParameter("sources",event.sources()).setParameter("steps",event.steps())
            .setParameter("capacity",capacity).executeUpdate();
    }

    // Hibernate 7.4 subtractDuration casts to timestamp without zone. Keep timestamptz through DST changes.
    // Use database calendar days and the global ID watermark, before any user or monitoring filters.
    private Predicate visible(CommonAbstractCriteria query,Root<RetrievalEntity> row){
        var highest=query.subquery(Long.class);
        var all=highest.from(RetrievalEntity.class);
        highest.select(cb.max(all.get("id")));
        var cutoff=cb.sql("current_timestamp - make_interval(days => ?)",Instant.class,cb.literal(Retrievals.DAYS));
        return cb.and(cb.greaterThanOrEqualTo(row.get("time"),cutoff),
                cb.gt(row.get("id"),cb.diff(highest,(long)Retrievals.MAX_ENTRIES)));
    }

    @Override public int expire(){
        var query=cb.createCriteriaDelete(RetrievalEntity.class);
        var row=query.from(RetrievalEntity.class);
        query.where(cb.not(visible(query,row)));
        return em.createQuery(query).executeUpdate();
    }

    private Root<RetrievalEntity> projection(CriteriaQuery<Row> query){
        var r=query.from(RetrievalEntity.class);
        query.select(cb.construct(Row.class,r.get("id"),r.get("requestId"),r.get("time"),r.get("actor"),
                r.get("identity"),r.get("method"),r.get("repo"),r.get("virtual"),r.get("path"),r.get("checksum"),
                r.get("status"),r.get("durationMs"),r.get("source"),r.get("outcome"),r.get("rule"),
                r.get("sha256"),r.get("stale"),r.get("steps")));
        return r;
    }

    @Override public Optional<Row> byRequest(UUID requestId){
        var query=cb.createQuery(Row.class);
        var row=projection(query);
        query.where(visible(query,row),cb.equal(row.get("requestId"),requestId));
        return em.createQuery(query).getResultList().stream().findFirst();
    }

    @Override public List<Row> search(Filter f,int limit){
        var query=cb.createQuery(Row.class);
        var r=projection(query);
        var conditions=new ArrayList<Predicate>();
        conditions.add(visible(query,r));
        if(f.before()!=null)conditions.add(cb.lt(r.get("id"),f.before()));
        if(f.requestId()!=null)conditions.add(cb.equal(r.get("requestId"),f.requestId()));
        if(!f.repo().isEmpty())conditions.add(cb.equal(r.get("repo"),f.repo()));
        if(!f.source().isEmpty()){
            // GIN-backed containment. Only actual contributors are in sources, not every attempted step.
            conditions.add(cb.isTrue(cb.sql("(? @> jsonb_build_array(cast(? as text)))",Boolean.class,
                    r.get("sources"),cb.parameter(String.class,"source"))));
        }
        if(!f.path().isEmpty())conditions.add(cb.equal(r.get("path"),f.path()));
        if(!f.method().isEmpty())conditions.add(cb.equal(r.get("method"),f.method()));
        if(f.status()!=null)conditions.add(cb.equal(r.get("status"),f.status()));
        if(!f.outcome().isEmpty())conditions.add(cb.equal(r.get("outcome"),f.outcome()));
        if(!f.actor().isEmpty())conditions.add(cb.gt(cb.locate(cb.lower(r.get("actor")),
                cb.lower(cb.parameter(String.class,"actor"))),0));
        if(f.start()!=null)conditions.add(cb.greaterThanOrEqualTo(r.get("time"),f.start()));
        if(f.end()!=null)conditions.add(cb.lessThan(r.get("time"),f.end()));
        if(!f.text().isEmpty()){
            var text=cb.parameter(String.class,"text");
            conditions.add(cb.or(cb.gt(cb.locate(cb.lower(r.get("actor")),text),0),
                    cb.gt(cb.locate(cb.lower(r.get("path")),text),0),
                    cb.gt(cb.locate(r.get("requestId").cast(String.class),text),0),
                    cb.gt(cb.locate(r.get("repo"),text),0),
                    cb.isTrue(cb.sql("exists(select 1 from jsonb_array_elements_text(?) s(name) where strpos(s.name,?)>0)",
                            Boolean.class,r.get("sources"),text))));
        }
        query.where(conditions).orderBy(cb.desc(r.get("id")));
        var result=em.createQuery(query).setMaxResults(limit);
        if(!f.source().isEmpty())result.setParameter("source",f.source());
        if(!f.actor().isEmpty())result.setParameter("actor",f.actor());
        if(!f.text().isEmpty())result.setParameter("text",f.text());
        return result.getResultList();
    }

    private Predicate window(CriteriaQuery<?> query,Root<RetrievalEntity> r){
        var start=cb.sql("current_timestamp - make_interval(mins => ?)",Instant.class,cb.literal(Retrievals.WINDOW_MINUTES));
        return cb.and(visible(query,r),cb.greaterThanOrEqualTo(r.get("time"),start),r.get("method").in("GET","HEAD"));
    }

    private Expression<Long> countIf(Predicate condition){
        return cb.count(cb.<Integer>selectCase().when(condition,1));
    }

    private Expression<Long> successes(Root<RetrievalEntity> r,String outcome){
        return countIf(cb.and(cb.equal(r.get("outcome"),outcome),cb.between(r.get("status"),200,299)));
    }

    private record Counts(long requests,long slowCount,long hits,long remote,long offline,long stale){}

    @Override public Metrics performance(){
        var query=cb.createQuery(Counts.class);
        var r=query.from(RetrievalEntity.class);
        query.select(cb.construct(Counts.class,cb.count(r),countIf(cb.ge(r.get("durationMs"),Retrievals.SLOW_THRESHOLD_MS)),
                successes(r,"CACHE"),successes(r,"REMOTE"),successes(r,"OFFLINE"),successes(r,"STALE")))
                .where(window(query,r));
        var n=em.createQuery(query).getSingleResult();
        return new Metrics(n.requests(),n.slowCount(),n.hits(),n.remote(),n.offline(),n.stale(),
                n.slowCount()==0?List.of():slowest());
    }

    private List<Slow> slowest(){
        var query=cb.createQuery(Slow.class);
        var r=query.from(RetrievalEntity.class);
        query.select(cb.construct(Slow.class,r.get("requestId"),r.get("time"),r.get("repo"),r.get("method"),
                r.get("status"),r.get("durationMs"),r.get("outcome")))
                .where(window(query,r),cb.ge(r.get("durationMs"),Retrievals.SLOW_THRESHOLD_MS))
                .orderBy(cb.desc(r.get("durationMs")),cb.desc(r.get("id")));
        return em.createQuery(query).setMaxResults(5).getResultList();
    }
}
