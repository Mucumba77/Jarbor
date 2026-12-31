package dev.jarbor.artifacts.internal.persistence;

import dev.jarbor.identity.Rights;
import dev.jarbor.repositories.Catalog.Repo;
import dev.jarbor.repositories.Catalog;
import dev.jarbor.repositories.PathVisibility;
import java.util.*;

/** Bound predicates for PostgreSQL artifact searches. */
public final class PathFilter {
    private PathFilter(){}

    // Apply permissions before counting, ordering and paging. No wildcard interpretation of user prefixes.
    static String accessFilter(Rights rights,String key,List<Object> args){
        return accessFilter(PathVisibility.grants(rights,key),args);
    }
    private static String accessFilter(List<String> prefixes,List<Object> args){
        if(prefixes.contains("")) return "";
        var condition=new StringJoiner(" or "," and (",")").setEmptyValue(" and false");
        for(var prefix:prefixes){
            condition.add("starts_with(path,?)");
            args.add(prefix+"/");
        }
        return condition.toString();
    }
    private static String prefixes(List<String> groups,List<Object> args) {
        var clauses=new StringJoiner(" or ","(",")");
        for(String g:groups){
            String path=g.replace('.','/');
            clauses.add("path=? or starts_with(path,?)");
            args.add(path);
            args.add(path+"/");
        }
        return clauses.toString();
    }
    private static String rules(List<String> includes,List<String> excludes,List<Object> args){
        return (includes.isEmpty()?"":" and "+prefixes(includes,args))+
                (excludes.isEmpty()?"":" and not "+prefixes(excludes,args));
    }
    public static String visible(Catalog catalog,Repo target,List<Object> args,Rights rights){
        return visible(catalog,target,args,rights,null);
    }

    static String visible(Catalog catalog,Repo target,List<Object> args,Rights rights,String source){
        var rows=target!=null && !target.virtual()?List.of(target):catalog.routes();
        if(target!=null){
            rights.requireVisible(target.key());
            target.checkEnabled();
        }
        // Filter physical members only. Restrictions on the requested virtual route still apply.
        if(source!=null)rows=rows.stream().filter(row->source.equals(row.type())).toList();
        return visible(PathVisibility.physical(rows,catalog.groups,target,rights),args)
                +(target!=null && target.virtual()?accessFilter(rights,target.key(),args)
                +rules(target.options().includes(),target.options().excludes(),args):"");
    }

    static String visible(List<PathVisibility> paths,List<Object> args){
        var clauses=new StringJoiner(" or ","("," )").setEmptyValue("false");
        for(var scope:paths){
            args.add(scope.key());
            clauses.add("(repo=?"+accessFilter(scope.grants(),args)+rules(scope.includes(),scope.excludes(),args)+")");
        }
        return clauses.toString();
    }
}
