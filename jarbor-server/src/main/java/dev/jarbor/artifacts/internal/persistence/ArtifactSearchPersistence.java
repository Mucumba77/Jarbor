package dev.jarbor.artifacts.internal.persistence;

import dev.jarbor.shared.Inputs;
import dev.jarbor.artifacts.CoordinateSearch;
import dev.jarbor.artifacts.Storage;
import dev.jarbor.identity.Rights;
import dev.jarbor.repositories.Catalog;
import java.util.*;
import java.util.function.Predicate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;
import static dev.jarbor.shared.Inputs.require;

/** PostgreSQL JSONB and trigram predicates share the visibility filter for files,
 * module grouping and Artifactory-compatible queries. Values are always bound. */
@Repository
@Transactional(readOnly=true)
public class ArtifactSearchPersistence {
    private final ArtifactNative db;
    private final Catalog c;
    ArtifactSearchPersistence(ArtifactNative db,Catalog c){
        this.db=db;
        this.c=c;
    }

    private static String property(String name,String value,List<Object> args){
        if(value==null){
            args.add(name);
            // Keep the GIN-indexed existence operator: Hibernate unescapes each '?',
            // then pgjdbc turns '??' into one literal '?' and binds only the key.
            return " and properties \\?\\? ?";
        }
        args.add(Inputs.json.valueToTree(Map.of(name,List.of(value))).toString());
        return " and properties @> cast(? as jsonb)";
    }

    public Map<String,Object> search(Rights rights,Map<String,String> params,int offset,int limit,boolean modules){
        String q=params.getOrDefault("q",""),repo=params.getOrDefault("repo","");
        String property=params.get("property"),value=params.get("value");
        var args=new ArrayList<Object>();
        String where=" where "+PathFilter.visible(c,repo.isBlank()?null:c.get(repo),args,rights,params.get("source"));
        if(property!=null) where+=property(property,value,args);
        String match=params.getOrDefault("match","contains");
        require(match.equals("contains") || match.equals("exact"),"Suchmodus muss contains oder exact sein.");
        var fields=new LinkedHashMap<>(params);
        fields.keySet().removeAll(Set.of("repo","q","offset","limit","property","value","match","mainPom"));
        if(params.containsKey("mainPom")){
            require(Set.of("true","false").contains(params.get("mainPom")),"Ungültiger Haupt-POM-Filter.");
            if("true".equals(params.get("mainPom")))where+=" and "+CoordinateSearch.POMS;
        }
        String group=modules?fields.remove("moduleGroup"):null;
        String artifact=modules?fields.remove("moduleArtifact"):null;
        boolean exact=match.equals("exact");
        var advanced=AdvancedSearch.take(fields,args);
        where+=advanced.condition();
        where+=CoordinateFilters.condition(fields,exact,args);
        if(q.contains(":")){
            where+=CoordinateFilters.condition(CoordinateFilters.fragments(q),exact,args);
        }else if(!q.isBlank()){
            String term=q.strip().toLowerCase(Locale.ROOT);
            String pattern=CoordinateFilters.contains(term);
            where+=" and (lower(path) like ? escape '!' or lower(maven->>'groupId') like ? escape '!'";
            args.addAll(List.of(pattern,pattern));
            if(term.matches("[0-9a-f]{32}|[0-9a-f]{40}|[0-9a-f]{64}|[0-9a-f]{128}")){
                String hash=switch(term.length()){case 32->"md5";case 40->"sha1";case 64->"sha256";default->"sha512";};
                where+=" or "+hash+"=?";
                args.add(term);
            }
            where+=")";
        }
        // A generic plan cannot distinguish a rare trigram from a fragment matching the entire catalog.
        if(!exact && (!fields.isEmpty() || !q.isBlank()))db.customPlan();
        if(modules)return ModuleExplorer.list(db,where,args,group,artifact,offset,limit,advanced.order());
        var page=new ArrayList<>(args);
        page.add(limit+1);page.add(offset);
        var items=db.rows("select "+ArtifactNative.SUMMARY+" from artifacts"+where+
                " order by "+advanced.order().files+" limit ? offset ?",page).stream().map(ArtifactNative::item).toList();
        // The last non-empty page already gives the exact count in this snapshot.
        long total=items.size()<=limit && (offset==0 || !items.isEmpty()) ? (long)offset+items.size()
                : db.count("select count(*) from artifacts"+where,args);
        return Map.of("total",total,"items",items.size()>limit?items.subList(0,limit):items);
    }

    public record Hit(String repo,String path,Storage.Item item){}

    public List<Hit> exact(Rights rights,String repos,Map<String,String> criteria,boolean gavc,boolean info,
                           int limit,Predicate<String> matches){
        var args=new ArrayList<Object>();
        StringBuilder sql=new StringBuilder("select ").append(info?ArtifactNative.SUMMARY:"repo,path").append(" from artifacts where ");
        sql.append(PathFilter.visible(c,null,args,rights));
        if(repos!=null){
            sql.append(" and repo=any(string_to_array(?,','))");
            args.add(repos);
        }
        if(gavc){
            var names=Map.of("g","groupId","a","artifactId","v","version","c","classifier");
            var fields=new LinkedHashMap<String,String>();
            criteria.forEach((name,value)->fields.put(names.get(name),value));
            sql.append(CoordinateFilters.condition(fields,true,args));
        }else{
            criteria.forEach((key,value)->sql.append(property(key,value,args)));
        }
        sql.append(" order by repo,path");
        if(!gavc){
            sql.append(" limit ?");
            args.add(limit);
        }
        // GAVC applies the result limit after exact path verification. Stream potential
        // matches with a bounded fetch size and close the cursor before returning.
        try(var stream=db.stream(sql.toString(),args,500)){
            return stream.filter(row->!gavc || matches.test(row.get("path",String.class)))
                    .limit(limit).map(row->new Hit(row.get("repo",String.class),row.get("path",String.class),
                            info?ArtifactNative.item(row):null)).toList();
        }
    }
}
