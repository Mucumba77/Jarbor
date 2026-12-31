package dev.jarbor.artifacts.internal.persistence;

import dev.jarbor.artifacts.Storage;
import jakarta.persistence.EntityManager;
import jakarta.persistence.Query;
import jakarta.persistence.Tuple;
import java.time.*;
import java.util.*;
import java.util.stream.Stream;
import org.springframework.stereotype.Repository;

/** PostgreSQL projections for JSONB, ranked virtual routes and windowed search results. */
@Repository
class ArtifactNative {
    private static final String COLUMNS="repo,path,size,sha256,sha1,md5,sha512,created,property_revision,";
    static final String SUMMARY=COLUMNS+"'{}' as properties";
    static final String ANNOTATED=COLUMNS+"cast(properties as text) as properties";

    private final EntityManager em;
    ArtifactNative(EntityManager em){this.em=em;}

    private static <T extends Query> T bind(T query,List<?> args){
        for(int pos=0;pos<args.size();pos++)query.setParameter(pos+1,args.get(pos));
        return query;
    }

    @SuppressWarnings("unchecked")
    List<Tuple> rows(String sql,List<?> args){
        return bind(em.createNativeQuery(sql,Tuple.class),args).getResultList();
    }

    @SuppressWarnings("unchecked")
    Stream<Tuple> stream(String sql,List<?> args,int fetchSize){
        return bind(em.createNativeQuery(sql,Tuple.class),args)
                .unwrap(org.hibernate.query.NativeQuery.class).setFetchSize(fetchSize).getResultStream();
    }

    long count(String sql,List<?> args){
        return ((Number)bind(em.createNativeQuery(sql,Long.class),args).getSingleResult()).longValue();
    }

    void customPlan(){
        em.createNativeQuery("set local plan_cache_mode=force_custom_plan").executeUpdate();
    }

    static Instant instant(Object value){
        return switch(value){
            case Instant t -> t;
            case OffsetDateTime t -> t.toInstant();
            case Date t -> t.toInstant();
            default -> throw new IllegalArgumentException("Unbekannter Zeitstempeltyp");
        };
    }

    static Storage.Item item(Tuple row){
        return new Storage.Item(row.get("repo",String.class),row.get("path",String.class),
                row.get("size",Number.class).longValue(),row.get("sha256",String.class),
                row.get("sha1",String.class),row.get("md5",String.class),row.get("sha512",String.class),
                instant(row.get("created")),row.get("properties",String.class),row.get("property_revision",UUID.class));
    }
}
