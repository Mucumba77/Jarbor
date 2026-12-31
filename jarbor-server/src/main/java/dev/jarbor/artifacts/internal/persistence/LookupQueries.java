package dev.jarbor.artifacts.internal.persistence;

import dev.jarbor.shared.Inputs;
import dev.jarbor.shared.PathCriteria;
import dev.jarbor.artifacts.ArtifactLookup.*;
import dev.jarbor.repositories.PathVisibility;
import jakarta.persistence.EntityManager;
import jakarta.persistence.criteria.*;
import dev.jarbor.artifacts.CoordinateSearch;
import dev.jarbor.artifacts.Storage;
import dev.jarbor.identity.Rights;
import dev.jarbor.repositories.Catalog;
import java.util.*;
import org.springframework.stereotype.Repository;

@Repository
public class LookupQueries {
    private final ArtifactNative db;
    private final Catalog catalog;
    private final EntityManager em;
    LookupQueries(ArtifactNative db,Catalog catalog,EntityManager em){
        this.db=db;
        this.catalog=catalog;
        this.em=em;
    }

    public Optional<Storage.Item> checksum(List<PathVisibility> paths,String sha256,String sha1){
        var cb=em.getCriteriaBuilder();
        var query=cb.createQuery(Storage.Item.class);
        var a=query.from(ArtifactEntity.class);
        String hash=sha256==null?sha1:sha256;
        query.select(cb.construct(Storage.Item.class,a.get("repo"),a.get("path"),a.get("size"),a.get("sha256"),
                a.get("sha1"),a.get("md5"),a.get("sha512"),a.get("created"),cb.literal("{}"),a.get("propertyRevision")))
                .where(cb.equal(a.get(sha256==null?"sha1":"sha256"),hash.toLowerCase(Locale.ROOT)),
                        PathCriteria.visible(cb,a.get("repo"),a.get("path"),paths));
        return em.createQuery(query).setMaxResults(1).getResultList().stream().findFirst();
    }

    private static Expression<String> filename(CriteriaBuilder cb,Root<ArtifactEntity> file){
        return cb.function("split_part",String.class,file.get("path"),cb.literal("/"),cb.literal(-1));
    }

    public List<Location> matching(List<PathVisibility> paths,String sha,String repo,String path,String name){
        var cb=em.getCriteriaBuilder();
        var query=cb.createQuery(Location.class);
        var file=query.from(ArtifactEntity.class);
        var conditions=new ArrayList<Predicate>();
        conditions.add(PathCriteria.visible(cb,file.get("repo"),file.get("path"),paths));
        conditions.add(cb.equal(file.get("sha256"),sha));
        if(repo!=null)conditions.add(cb.equal(file.get("repo"),repo));
        if(path!=null)conditions.add(cb.equal(file.get("path"),path));
        if(name!=null)conditions.add(cb.equal(filename(cb,file),name));
        query.select(cb.construct(Location.class,file.get("repo"),file.get("path"))).where(conditions);
        return em.createQuery(query).setMaxResults(2).getResultList();
    }

    private String pomFilter(Rights rights,Map<String,String> fields,List<Object> args){
        args.add(Inputs.json.valueToTree(fields).toString());
        return " from artifacts where "+CoordinateSearch.POMS+" and maven @> cast(? as jsonb) and "+
                PathFilter.visible(catalog,null,args,rights);
    }

    public List<String> versions(Rights rights,Map<String,String> fields){
        var args=new ArrayList<Object>();
        return db.rows("select distinct maven->>'version' as version"+pomFilter(rights,fields,args)+
                " order by 1 limit 2049",args).stream().map(t->t.get(0,String.class)).toList();
    }

    public List<Storage.Item> poms(Rights rights,Map<String,String> fields,String filename,String preferred){
        var args=new ArrayList<Object>();
        String where=pomFilter(rights,fields,args);
        if(filename!=null){
            where+=" and split_part(reverse(path),'/',1)=reverse(?)";
            args.add(filename);
        }
        args.add(preferred);
        return db.rows("select * from (select distinct on (repo) "+ArtifactNative.SUMMARY+where+
                " order by repo,created desc,path) p order by (repo=?) desc,repo",args)
                .stream().map(ArtifactNative::item).toList();
    }

    public List<Child> children(Rights rights,Catalog.Repo target,String prefix,String pinned){
        var args=new ArrayList<Object>(List.of(prefix.length()+1,prefix));
        String visible=PathFilter.visible(catalog,target,args,rights);
        if(pinned!=null){visible+=" and repo=?";args.add(pinned);}
        return db.rows("""
                select split_part(relative,'/',1),bool_or(strpos(relative,'/')>0)
                from (select substr(path,?) as relative from artifacts where starts_with(path,?) and
                """+visible+") a group by 1 order by 1",args).stream()
                .map(t->new Child("/"+t.get(0,String.class),t.get(1,Boolean.class))).toList();
    }

    public List<Location> search(List<PathVisibility> paths,String field,String value,String repos){
        var cb=em.getCriteriaBuilder();
        var query=cb.createQuery(Location.class);
        var file=query.from(ArtifactEntity.class);
        var conditions=new ArrayList<Predicate>();
        conditions.add(switch(field){
            case "name" -> cb.gt(cb.locate(cb.lower(filename(cb,file)),value),0);
            case "sha256","sha1","md5" -> cb.equal(file.get(field),value);
            default -> throw new IllegalArgumentException("Unbekanntes Suchfeld");
        });
        if(!repos.isEmpty())conditions.add(file.get("repo").in(Arrays.asList(repos.split(",",-1))));
        conditions.add(PathCriteria.visible(cb,file.get("repo"),file.get("path"),paths));
        query.select(cb.construct(Location.class,file.get("repo"),file.get("path"))).where(conditions)
                .orderBy(cb.asc(file.get("repo")),cb.asc(file.get("path")));
        return em.createQuery(query).setMaxResults(1000).getResultList();
    }
}
