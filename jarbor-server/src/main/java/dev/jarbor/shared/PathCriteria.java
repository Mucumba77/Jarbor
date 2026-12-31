package dev.jarbor.shared;

import jakarta.persistence.criteria.*;
import java.util.*;

/** Shared JPA predicate for physical artifact paths and their audit history. */
public final class PathCriteria {
    private PathCriteria(){}

    public interface Scope {
        String key();
        List<String> grants();
        List<String> includes();
        List<String> excludes();
    }

    public static Predicate visible(CriteriaBuilder cb,Path<String> repo,Path<String> path,List<? extends Scope> paths){
        if(paths.isEmpty())return cb.disjunction();
        var allowed=new ArrayList<Predicate>();
        for(var scope:paths){
            var route=cb.equal(repo,scope.key());
            if(!scope.grants().contains("")){
                var prefixes=scope.grants().stream().map(p->below(cb,path,p)).toList();
                route=cb.and(route,cb.or(prefixes));
            }
            if(!scope.includes().isEmpty())route=cb.and(route,groups(cb,path,scope.includes()));
            if(!scope.excludes().isEmpty())route=cb.and(route,cb.not(groups(cb,path,scope.excludes())));
            allowed.add(route);
        }
        return cb.or(allowed);
    }

    private static Predicate groups(CriteriaBuilder cb,Path<String> path,List<String> groups){
        return cb.or(groups.stream().map(g->g.replace('.','/'))
                .map(p->cb.or(cb.equal(path,p),below(cb,path,p))).toList());
    }

    private static Predicate below(CriteriaBuilder cb,Path<String> path,String directory){
        return cb.equal(cb.locate(path,directory+"/"),1);
    }
}
