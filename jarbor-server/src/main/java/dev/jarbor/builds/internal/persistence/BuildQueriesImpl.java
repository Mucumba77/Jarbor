package dev.jarbor.builds.internal.persistence;

import dev.jarbor.shared.PathCriteria;
import dev.jarbor.builds.Builds;
import jakarta.persistence.EntityManager;
import jakarta.persistence.Tuple;
import jakarta.persistence.criteria.*;
import java.time.Instant;
import java.util.*;
import org.hibernate.Session;
import org.hibernate.SessionFactory;
import org.hibernate.query.criteria.HibernateCriteriaBuilder;

class BuildQueriesImpl implements BuildQueries {
    private final EntityManager em;
    private final HibernateCriteriaBuilder cb;

    BuildQueriesImpl(EntityManager em){
        this.em=em;
        cb=em.getEntityManagerFactory().unwrap(SessionFactory.class).getCriteriaBuilder();
    }

    @Override public void addFiles(UUID build,List<File> files){
        // Batch this append only. The session also serves the enclosing publication and audit.
        var session=em.unwrap(Session.class);
        var previous=session.getJdbcBatchSize();
        try{
            session.setJdbcBatchSize(50);
            int position=0;
            for(var file:files)em.persist(new BuildFileEntity(build,position++,file));
            em.flush();
        }finally{
            session.setJdbcBatchSize(previous);
        }
    }

    @Override public Builds.Promotion promote(UUID build,String target,UUID instance,String actor,int count,long bytes){
        var row=new PromotionEntity(build,target,instance,actor,count,bytes);
        em.persist(row);
        em.flush();
        return new Builds.Promotion(row.target,row.actor,row.created,row.files,row.bytes);
    }

    // A replacement repository with the same key must not grant access to historical references.
    private Predicate readable(Scope scope,Path<String> repo,Path<UUID> instance,Path<String> path){
        var allowed=new ArrayList<Predicate>();
        for(var route:scope.paths()){
            var current=scope.instances().get(route.key());
            if(current==null)continue;
            allowed.add(cb.and(cb.equal(instance,current),
                    PathCriteria.visible(cb,repo,path,List.of(route))));
        }
        return allowed.isEmpty()?cb.disjunction():cb.or(allowed);
    }

    private Predicate visible(CommonAbstractCriteria query,Root<BuildEntity> build,Scope scope){
        if(scope.admin())return cb.conjunction();
        var hidden=query.subquery(Integer.class);
        var f=hidden.from(BuildFileEntity.class);
        hidden.select(cb.literal(1)).where(cb.equal(f.get("buildId"),build.get("id")),
                cb.not(readable(scope,f.get("repo"),f.get("instance"),f.get("path"))));
        return cb.not(cb.exists(hidden));
    }

    // Promotions have independent visibility. Every output must also be readable at the destination.
    private Predicate target(CommonAbstractCriteria query,Root<PromotionEntity> p,Scope scope){
        if(scope.admin())return cb.conjunction();
        if(scope.paths().isEmpty())return cb.disjunction();
        var hidden=query.subquery(Integer.class);
        var f=hidden.from(BuildFileEntity.class);
        hidden.select(cb.literal(1)).where(cb.equal(f.get("buildId"),p.get("buildId")),cb.isFalse(f.get("dependency")),
                cb.not(readable(scope,p.get("target"),p.get("instance"),f.get("path"))));
        return cb.not(cb.exists(hidden));
    }

    private Expression<String> label(Root<BuildEntity> b){
        return cb.concat(cb.concat(b.get("name")," "),b.get("number"));
    }

    private Predicate contains(Expression<String> field,String term){
        return cb.gt(cb.locate(cb.lower(field),term),0);
    }

    private Predicate matches(CriteriaQuery<?> query,Root<BuildEntity> b,Scope scope,String term,String name){
        var match=visible(query,b,scope);
        if(!name.isEmpty())match=cb.and(match,cb.equal(b.get("name"),name));
        if(term.isEmpty())return match;
        var files=query.subquery(Integer.class);
        var f=files.from(BuildFileEntity.class);
        var location=cb.concat(cb.concat(f.get("repo"),"/"),f.get("path"));
        var description=cb.concat(cb.concat(f.get("module")," "),cb.concat(location,cb.concat(" ",f.get("sha256"))));
        files.select(cb.literal(1)).where(cb.equal(f.get("buildId"),b.get("id")),contains(description,term));
        return cb.and(match,cb.or(contains(label(b),term),cb.exists(files)));
    }

    private Subquery<Long> total(CriteriaQuery<?> query,Root<BuildEntity> build,boolean dependency,boolean bytes){
        var sum=query.subquery(Long.class);
        var f=sum.from(BuildFileEntity.class);
        sum.select(bytes?cb.coalesce(cb.sum(f.<Long>get("size")),0L):cb.count(f))
                .where(cb.equal(f.get("buildId"),build.get("id")),cb.equal(f.get("dependency"),dependency));
        return sum;
    }

    private Root<BuildEntity> summaries(CriteriaQuery<Builds.Summary> query,Scope scope){
        var b=query.from(BuildEntity.class);
        var promotions=query.subquery(Long.class);
        var p=promotions.from(PromotionEntity.class);
        promotions.select(cb.count(p)).where(cb.equal(p.get("buildId"),b.get("id")),target(promotions,p,scope));
        query.select(cb.construct(Builds.Summary.class,b.get("id"),b.get("name"),b.get("number"),b.get("created"),
                b.get("actor"),total(query,b,false,false),total(query,b,true,false),total(query,b,false,true),promotions));
        return b;
    }

    @Override public Builds.Page list(Scope access,String term,String name,int offset,int limit){
        var count=cb.createQuery(Long.class);
        var all=count.from(BuildEntity.class);
        count.select(cb.count(all)).where(matches(count,all,access,term,name));
        long total=em.createQuery(count).getSingleResult();
        if(offset>=total)return new Builds.Page(total,List.of());
        var query=cb.createQuery(Builds.Summary.class);
        var b=summaries(query,access);
        query.where(matches(query,b,access,term,name)).orderBy(cb.desc(b.get("created")),cb.asc(b.get("id")));
        return new Builds.Page(total,em.createQuery(query).setFirstResult(offset).setMaxResults(limit).getResultList());
    }

    @Override public Optional<Builds.Summary> summary(Scope access,UUID id){
        var query=cb.createQuery(Builds.Summary.class);
        var b=summaries(query,access);
        query.where(cb.equal(b.get("id"),id),visible(query,b,access));
        return em.createQuery(query).getResultList().stream().findFirst();
    }

    @Override public List<Builds.Promotion> promotions(Scope access,UUID id){
        var query=cb.createQuery(Builds.Promotion.class);
        var p=query.from(PromotionEntity.class);
        query.select(cb.construct(Builds.Promotion.class,p.get("target"),p.get("actor"),p.get("created"),
                        p.get("files"),p.get("bytes")))
                .where(cb.equal(p.get("buildId"),id),target(query,p,access))
                .orderBy(cb.desc(p.get("created")),cb.asc(p.get("id")));
        return em.createQuery(query).getResultList();
    }

    @Override public List<Builds.Run> runs(Scope access,String name){
        var query=cb.createQuery(Builds.Run.class);
        var b=query.from(BuildEntity.class);
        var key=b.<String>get(name==null?"name":"number");
        var latest=cb.greatest(b.<Instant>get("created"));
        var allowed=visible(query,b,access);
        query.select(cb.construct(Builds.Run.class,key,latest))
                .where(name==null?allowed:cb.and(allowed,cb.equal(b.get("name"),name)))
                .groupBy(key).orderBy(cb.desc(latest),cb.asc(key));
        return em.createQuery(query).setMaxResults(1000).getResultList();
    }

    private Predicate content(Root<BuildFileEntity> f,Reference item){
        return cb.and(cb.equal(f.get("path"),item.path()),cb.equal(f.get("sha256"),item.sha256()),
                cb.equal(f.get("size"),item.size()));
    }

    private Predicate reference(Root<BuildFileEntity> f,Reference item){
        return cb.and(content(f,item),cb.equal(f.get("repo"),item.repo()),cb.equal(f.get("instance"),item.instance()));
    }

    @Override public List<Builds.Link> links(Scope access,Reference item){
        var query=cb.createQuery(Builds.Link.class);
        var direct=query.subquery(Tuple.class);
        var f=direct.from(BuildFileEntity.class);
        var role=cb.<String>selectCase().when(cb.isTrue(f.get("dependency")),"dependency").otherwise("output");
        direct.multiselect(f.get("buildId").alias("id"),role.alias("role")).where(reference(f,item));

        var promoted=query.subquery(Tuple.class);
        var p=promoted.from(PromotionEntity.class);
        var output=promoted.from(BuildFileEntity.class);
        promoted.multiselect(p.get("buildId").alias("id"),cb.literal("promotion").alias("role"))
                .where(cb.equal(p.get("target"),item.repo()),cb.equal(p.get("instance"),item.instance()),
                        cb.equal(output.get("buildId"),p.get("buildId")),cb.isFalse(output.get("dependency")),
                        content(output,item),target(promoted,p,access));

        // UNION removes repeated module references before ordering and limiting the visible links.
        var refs=query.from(cb.union(false,direct,promoted));
        var b=query.from(BuildEntity.class);
        query.select(cb.construct(Builds.Link.class,b.get("id"),b.get("name"),b.get("number"),refs.get("role")))
                .where(cb.equal(b.get("id"),refs.get("id")),visible(query,b,access))
                .orderBy(cb.desc(b.get("created")),cb.asc(b.get("id")),cb.asc(refs.get("role")));
        return em.createQuery(query).setMaxResults(10).getResultList();
    }

    private Predicate consumes(CriteriaQuery<?> query,Root<BuildEntity> b,Scope scope,Reference item,String term){
        var files=query.subquery(Integer.class);
        var f=files.from(BuildFileEntity.class);
        files.select(cb.literal(1)).where(cb.equal(f.get("buildId"),b.get("id")),
                cb.isTrue(f.get("dependency")),reference(f,item));
        var match=cb.and(cb.exists(files),visible(query,b,scope));
        return term.isEmpty()?match:cb.and(match,contains(label(b),term));
    }

    @Override public Builds.Evidence evidence(Scope access,Reference item,String term,boolean includeRows,int offset,int limit){
        var count=cb.createQuery(Long.class);
        var all=count.from(BuildEntity.class);
        count.select(cb.count(all)).where(consumes(count,all,access,item,term));
        long total=em.createQuery(count).getSingleResult();
        if(!includeRows || offset>=total)return new Builds.Evidence(total,List.of());
        var query=cb.createQuery(Builds.Consumer.class);
        var b=query.from(BuildEntity.class);
        query.select(cb.construct(Builds.Consumer.class,b.get("id"),b.get("name"),b.get("number"),b.get("created"),b.get("actor")))
                .where(consumes(query,b,access,item,term)).orderBy(cb.desc(b.get("created")),cb.asc(b.get("id")));
        var rows=em.createQuery(query).setFirstResult(offset).setMaxResults(limit).getResultList();
        return new Builds.Evidence(total,rows);
    }
}
