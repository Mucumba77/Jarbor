package dev.depot;

import java.util.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;
import static dev.depot.Catalog.require;

@RestController
@RequestMapping("/api/v1")
class Permissions {
    private final Catalog c;
    private final Storage storage;
    private final ReleaseChecks checks;
    Permissions(Catalog c,Storage storage,ReleaseChecks checks){this.c=c;this.storage=storage;this.checks=checks;}

    record Group(String name,String description,List<String> members,long revision){}
    record Check(String username,String repo,String path){}
    record Decision(boolean read,boolean deploy,boolean overwrite,boolean remove,boolean manage,List<String> reasons,List<String> sources){}

    private void lock(Access.User user){
        user.admin();
        // Keep memberships, grants and account lifecycle changes in the same order.
        c.db.execute("lock table accounts in share row exclusive mode");
        user.refresh(c.db).admin();
    }
    private List<Group> groups(String name){
        return c.db.query("""
                select g.name,g.description,g.revision,string_agg(m.username,',' order by lower(m.username))
                from user_groups g left join memberships m on g.name=m.group_name
                where ?='' or g.name=? group by g.name order by lower(g.name)
                """,(r,i)->new Group(r.getString(1),r.getString(2),
                        r.getString(4)==null?List.of():List.of(r.getString(4).split(",")),r.getLong(3)),name,name);
    }
    private Group group(String name){
        require(name!=null && name.matches("[a-zA-Z0-9][a-zA-Z0-9._-]{2,39}"),"Ungültiger Gruppenname");
        return groups(name).stream().findFirst().orElseThrow(()->new ResponseStatusException(NOT_FOUND,"Gruppe fehlt"));
    }
    private Group current(String name,long revision){
        var old=group(name);
        if(old.revision!=revision) throw new ResponseStatusException(CONFLICT,"Gruppe wurde geändert. Bitte neu laden.");
        return old;
    }
    private Group save(Access.User user,Group input,boolean create){
        String name=input.name;
        require(name!=null && name.matches("[a-zA-Z0-9][a-zA-Z0-9._-]{2,39}"),"Ungültiger Gruppenname");
        String description=Objects.toString(input.description,"").strip();
        require(description.length()<=240 && description.indexOf(0)<0,"Ungültige Beschreibung");
        List<String> members=input.members;
        require(members!=null && members.size()<=500 && new HashSet<>(members).size()==members.size(),
                "Maximal 500 verschiedene Mitglieder sind möglich.");
        if(!members.isEmpty()){
            var existing=c.db.queryForList("select username from accounts where username in ("+
                    String.join(",",Collections.nCopies(members.size(),"?"))+")",String.class,members.toArray());
            require(existing.size()==members.size(),"Mindestens ein Benutzer fehlt.");
        }
        if(create) c.db.update("insert into user_groups(name,description) values(?,?)",name,description);
        else {
            c.db.update("update user_groups set description=?,revision=nextval('group_revision') where name=?",description,name);
            c.db.update("delete from memberships where group_name=?",name);
        }
        if(!members.isEmpty()) c.db.batchUpdate("insert into memberships(group_name,username) values(?,?)",
                members.stream().map(m->new Object[]{name,m}).toList());
        c.log(user.name(),create?"CREATE_GROUP":"UPDATE_GROUP","",name);
        return group(name);
    }
    @GetMapping("/groups")
    List<Group> list(@RequestAttribute Access.User user){
        user.admin();
        return groups("");
    }
    @PostMapping("/groups")
    @ResponseStatus(CREATED)
    @Transactional
    Group add(@RequestAttribute Access.User user,@RequestBody Group input){
        lock(user);
        return save(user,input,true);
    }
    @PutMapping("/groups/{name}")
    @Transactional
    Group edit(@RequestAttribute Access.User user,@PathVariable String name,@RequestBody Group input){
        lock(user);
        require(name.equals(input.name),"Gruppenname bleibt unverändert");
        current(name,input.revision);
        return save(user,input,false);
    }
    @DeleteMapping("/groups/{name}")
    @ResponseStatus(NO_CONTENT)
    @Transactional
    void delete(@RequestAttribute Access.User user,@PathVariable String name,@RequestParam long revision){
        lock(user);
        current(name,revision);
        c.db.update("delete from oidc_logins where ?=any(string_to_array(groups_csv,','))",name);
        c.db.update("delete from user_groups where name=?",name);
        c.log(user.name(),"DELETE_GROUP","",name);
    }

    @GetMapping("/permissions")
    List<Rights.Rule> rules(@RequestAttribute Access.User user){
        user.admin();
        return Rights.query(c.db,"");
    }
    private String role(String name){
        require(name!=null && !name.isBlank(),"Benutzer fehlt");
        return c.db.queryForList("select role from accounts where username=?",String.class,name).stream().findFirst()
                .orElseThrow(()->new ResponseStatusException(NOT_FOUND,"Benutzer fehlt"));
    }
    @PostMapping("/permissions")
    @ResponseStatus(CREATED)
    @Transactional
    Rights.Rule grant(@RequestAttribute Access.User user,@RequestBody Rights.Rule input){
        lock(user);
        boolean direct="user".equals(input.subjectType());
        require(direct || "group".equals(input.subjectType()),"Unbekannter Empfängertyp");
        if(direct) require(role(input.subject()).equals("scoped"),"Nur für Konten mit individuellen Freigaben");
        else group(input.subject());
        var repo=c.get(input.repo());
        c.guard(repo,false);
        require("read".equals(input.level()) || repo.local() &&
                ("deploy".equals(input.level()) || "overwrite".equals(input.level()) || "remove".equals(input.level())),"Ungültige Berechtigung für dieses Ziel");
        require(input.prefix()!=null,"Pfadpräfix fehlt. Für alle Pfade einen leeren Wert übergeben.");
        if(!input.prefix().isEmpty()) Catalog.safePath(input.prefix());
        UUID id=UUID.randomUUID();
        int n=c.db.update("""
             insert into permissions(id,username,group_name,repo,prefix,level)
             values(?,?,?,?,?,?) on conflict do nothing
             """,id,direct?input.subject():null,direct?null:input.subject(),input.repo(),input.prefix(),input.level());
        if(n==0) throw new ResponseStatusException(CONFLICT,"Für diesen Empfänger, dieses Repository und diesen Pfad existiert bereits eine Regel.");
        c.log(user.name(),"GRANT",input.repo(),input.label());
        return Rights.query(c.db,"where id=?",id).getFirst();
    }
    @DeleteMapping("/permissions/{id}")
    @Transactional
    @ResponseStatus(NO_CONTENT)
    void revoke(@RequestAttribute Access.User user,@PathVariable UUID id){
        lock(user);
        var rule=Rights.query(c.db,"where id=?",id).stream().findFirst()
                .orElseThrow(()->new ResponseStatusException(NOT_FOUND,"Regel fehlt"));
        c.db.update("delete from permissions where id=?",id);
        c.log(user.name(),"REVOKE",rule.repo(),rule.label());
    }

    private boolean readable(Rights rights,Catalog.Repo repo,String path,List<String> reasons){
        if(!rights.read(repo.key(),path)){
            reasons.add(repo.key()+" · Keine passende Lesefreigabe");
            return false;
        }
        rights.rules().stream().filter(r->r.applies(repo.key(),path)).map(Rights.Rule::label).forEach(reasons::add);
        if(!repo.enabled()) reasons.add(repo.key()+" · Repository deaktiviert");
        else if(!repo.options().accepts(path)) reasons.add(repo.key()+" · Durch Gruppenfilter gesperrt");
        else if(repo.remote() && c.internal(path)) reasons.add(repo.key()+" · Interner Namensraum");
        else return true;
        return false;
    }

    @PostMapping("/permissions/check")
    Decision check(@RequestAttribute Access.User user,@RequestBody Check input){
        user.admin();
        String raw="/"+Catalog.safePath(input.path());
        String ext=MavenController.sidecar(raw);
        String path=MavenController.base(raw,ext);
        String role=role(input.username());
        var rights=Rights.load(c.db,input.username(),role);
        var repo=c.get(input.repo());
        var reasons=new ArrayList<String>();
        var sources=new ArrayList<String>();
        if(!ext.isEmpty()) reasons.add("Die Prüfsumme folgt dem Zugriff auf "+path+".");
        boolean manage=role.equals("admin");
        if(!rights.scoped()) reasons.add(switch(role){
            case "admin" -> "Administrator mit globalen Rechten";
            case "deploy" -> "Globales Lese- und Veröffentlichungsrecht";
            default -> "Globales Leserecht";
        });
        if(readable(rights,repo,path,reasons)){
            if(repo.virtual()){
                for(String key:repo.members()) if(readable(rights,c.get(key),path,reasons)) sources.add(key);
                if(sources.isEmpty()) reasons.add("Kein Mitglied erlaubt den Lesezugriff.");
            } else sources.add(repo.key());
        }
        boolean read=!sources.isEmpty();
        boolean deploy=read && repo.local() && rights.publish(repo.key(),path);
        boolean snapshot=Storage.snapshot(path);
        if(!repo.local()) reasons.add("Veröffentlichen ist nur in lokalen Repositories möglich.");
        else if(deploy && !MavenController.acceptsVersion(repo,path)){
            reasons.add("Die Versionsregel des Repositories schließt diesen Pfad aus.");
            deploy=false;
        } else if(read && !deploy) reasons.add("Kein Veröffentlichungsrecht für diesen Pfad.");
        if(repo.local() && checks.protectedTarget(repo.key())){
            reasons.add("Nur geprüfte Releases über Builds. Direkter Upload und Wiederherstellung sind gesperrt.");
            if(snapshot || !ext.isEmpty() || Storage.metadata(path))deploy=false;
        }
        boolean overwrite=deploy && ext.isEmpty() && snapshot && !Storage.metadata(path) && rights.replace(repo.key(),path);
        if(deploy && !ext.isEmpty()) reasons.add("Prüfsummen werden gegen die zugehörige Datei geprüft.");
        else if(deploy && !Storage.metadata(path)){
            if(!snapshot) reasons.add("Veröffentlichte Releases bleiben unveränderlich.");
            else if(!overwrite) reasons.add("Für das Ersetzen von Snapshot-Dateien fehlt die Freigabe.");
            if(!overwrite && storage.find(repo.key(),path)!=null)
                reasons.add("Die Datei existiert bereits. Nur identische Inhalte sind zulässig.");
        } else if(deploy) reasons.add("Für Maven-Metadaten gelten die Zusammenführungs- und Versionsregeln.");
        boolean remove=read && repo.local() && ext.isEmpty() && !Storage.metadata(path) && rights.remove(repo.key(),path);
        if(read && repo.local() && !remove)
            reasons.add(!ext.isEmpty() || Storage.metadata(path)?"Metadaten und Prüfsummen werden von Jarbor verwaltet.":
                    "Keine Freigabe zum Löschen und Wiederherstellen.");
        return new Decision(read,deploy,overwrite,remove,manage,reasons,sources);
    }
}
