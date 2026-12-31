package dev.jarbor.identity;

import java.util.*;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

/** Immutable grants for a single request. A directory grant never matches a sibling or a file of the same name. */
public record Rights(String role,List<Rule> rules) {
    public record Rule(UUID id,String subjectType,String subject,String repo,String prefix,String level){
        public boolean applies(String key,String path){
            return key.equals(repo) && (prefix.isEmpty() || path.startsWith(prefix+"/"));
        }
        boolean publishes(){return level.equals("deploy") || level.equals("overwrite");}
        public String label(){
            return (subjectType.equals("user")?"Direkt für ":"Gruppe ")+subject+" · "+repo+"/"+
                    (prefix.isEmpty()?"":prefix+"/")+"* · "+switch(level){
                case "remove" -> "Löschen und wiederherstellen";
                case "overwrite" -> "Snapshots ersetzen";
                case "deploy" -> "Veröffentlichen";
                default -> "Lesen";
            };
        }
    }
    public boolean scoped(){return role.equals("scoped");}
    public boolean visible(String key){
        return !scoped() || rules.stream().anyMatch(r->r.repo.equals(key));
    }
    public boolean read(String key,String path){
        return !scoped() || rules.stream().anyMatch(r->r.applies(key,path));
    }
    public boolean publish(String key,String path){
        if(!scoped()) return role.equals("admin") || role.equals("deploy");
        return rules.stream().anyMatch(r->r.publishes() && r.applies(key,path));
    }
    public boolean remove(String key,String path){
        return role.equals("admin") || scoped() && rules.stream().anyMatch(r->r.level.equals("remove") &&
                (path==null ? r.repo.equals(key) : r.applies(key,path)));
    }
    public boolean replace(String key,String path){
        if(!scoped()) return publish(key,path);
        return rules.stream().anyMatch(r->r.level.equals("overwrite") && r.applies(key,path));
    }
    boolean writable(String key,String limit){
        if(!scoped()) return publish(key,"");
        return rules.stream().anyMatch(r->r.repo.equals(key) && r.publishes() &&
                (limit.isEmpty() || r.prefix.isEmpty() || (limit+"/").startsWith(r.prefix+"/") ||
                        (r.prefix+"/").startsWith(limit+"/")));
    }
    public void requireVisible(String key){
        if(!visible(key)) throw new ResponseStatusException(NOT_FOUND,"Repository nicht gefunden");
    }
    public List<String> readablePrefixes(String key){
        return rules.stream().filter(r->r.repo.equals(key)).map(Rule::prefix).distinct().toList();
    }
}
