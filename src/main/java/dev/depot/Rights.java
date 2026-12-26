package dev.depot;

import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

/** Immutable grants for a single request. A directory grant never matches a sibling or a file of the same name. */
record Rights(String role,List<Rule> rules) {
    record Rule(UUID id,String subjectType,String subject,String repo,String prefix,String level){
        boolean applies(String key,String path){
            return key.equals(repo) && (prefix.isEmpty() || path.startsWith(prefix+"/"));
        }
        boolean publishes(){return level.equals("deploy") || level.equals("overwrite");}
        String label(){
            return (subjectType.equals("user")?"Direkt für ":"Gruppe ")+subject+" · "+repo+"/"+
                    (prefix.isEmpty()?"":prefix+"/")+"* · "+switch(level){
                case "remove" -> "Löschen und wiederherstellen";
                case "overwrite" -> "Snapshots ersetzen";
                case "deploy" -> "Veröffentlichen";
                default -> "Lesen";
            };
        }
    }
    static final String QUERY="""
        select id,case when username is null then 'group' else 'user' end,
               coalesce(username,group_name),repo,prefix,level from permissions
        """;
    static List<Rule> query(JdbcTemplate db,String filter,Object... args){
        return db.query(QUERY+filter+" order by repo,prefix,2,3",
                (r,i)->new Rule(r.getObject(1,UUID.class),r.getString(2),r.getString(3),
                        r.getString(4),r.getString(5),r.getString(6)),args);
    }
    static Rights load(JdbcTemplate db,String username,String role){
        return new Rights(role,role.equals("scoped")?query(db,
                "where username=? or group_name in (select group_name from memberships where username=?)",
                username,username):List.of());
    }
    boolean scoped(){return role.equals("scoped");}
    boolean visible(String key){
        return !scoped() || rules.stream().anyMatch(r->r.repo.equals(key));
    }
    boolean read(String key,String path){
        return !scoped() || rules.stream().anyMatch(r->r.applies(key,path));
    }
    boolean publish(String key,String path){
        if(!scoped()) return role.equals("admin") || role.equals("deploy");
        return rules.stream().anyMatch(r->r.publishes() && r.applies(key,path));
    }
    boolean remove(String key,String path){
        return role.equals("admin") || scoped() && rules.stream().anyMatch(r->r.level.equals("remove") &&
                (path==null ? r.repo.equals(key) : r.applies(key,path)));
    }
    boolean replace(String key,String path){
        if(!scoped()) return publish(key,path);
        return rules.stream().anyMatch(r->r.level.equals("overwrite") && r.applies(key,path));
    }
    boolean writable(String key,String limit){
        if(!scoped()) return publish(key,"");
        return rules.stream().anyMatch(r->r.repo.equals(key) && r.publishes() &&
                (limit.isEmpty() || r.prefix.isEmpty() || (limit+"/").startsWith(r.prefix+"/") ||
                        (r.prefix+"/").startsWith(limit+"/")));
    }
    void requireVisible(String key){
        if(!visible(key)) throw new ResponseStatusException(NOT_FOUND,"Repository nicht gefunden");
    }
    // Apply permissions before counting, ordering and paging. No wildcard interpretation of user prefixes.
    String sql(String key,List<Object> args){
        if(!scoped()) return "";
        var prefixes=rules.stream().filter(r->r.repo.equals(key)).map(Rule::prefix).distinct().toList();
        if(prefixes.contains("")) return "";
        var condition=new StringJoiner(" or "," and (",")").setEmptyValue(" and false");
        for(var prefix:prefixes){
            condition.add("starts_with(path,?)");
            args.add(prefix+"/");
        }
        return condition.toString();
    }
}
