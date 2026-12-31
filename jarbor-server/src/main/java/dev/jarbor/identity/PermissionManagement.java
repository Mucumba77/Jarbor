package dev.jarbor.identity;

import dev.jarbor.shared.AdminOnly;
import dev.jarbor.shared.AuditTrail;
import dev.jarbor.identity.internal.persistence.IdentityPersistence;
import dev.jarbor.artifactmodel.ArtifactPath;
import dev.jarbor.shared.Inputs;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import java.util.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;
import static dev.jarbor.shared.Inputs.require;

@AdminOnly
@Service
class PermissionManagement {
    private final IdentityPersistence store;
    private final IdentityAccess identities;
    private final PermissionTargets targets;
    private final AuditTrail audit;
    private final ArtifactPresence artifacts;
    PermissionManagement(IdentityPersistence store,IdentityAccess identities,AuditTrail audit,
                         PermissionTargets targets,ArtifactPresence artifacts){
        this.store=store;
        this.identities=identities;
        this.targets=targets;
        this.audit=audit;
        this.artifacts=artifacts;
    }

    private static final String GROUP_NAME="[a-zA-Z0-9][a-zA-Z0-9._-]{2,39}";
    static final String INVALID_GROUP_NAME="Ungültiger Gruppenname";
    record NewGroup(@NotNull @Pattern(regexp=GROUP_NAME) String name,String description,List<String> members){}
    record Group(String name,String description,List<String> members,long revision){}
    record Check(String username,String repo,String path){}
    record Decision(boolean read,boolean deploy,boolean overwrite,boolean remove,boolean manage,List<String> reasons,List<String> sources){}

    private List<Group> groups(String name){
        var result=new ArrayList<Group>();
        var members=new ArrayList<String>();
        IdentityPersistence.GroupRow previous=null;
        for(var row:store.groups(name)){
            if(previous!=null && !previous.name().equals(row.name())){
                result.add(new Group(previous.name(),previous.description(),List.copyOf(members),previous.revision()));
                members.clear();
            }
            if(row.username()!=null)members.add(row.username());
            previous=row;
        }
        if(previous!=null)result.add(new Group(previous.name(),previous.description(),List.copyOf(members),previous.revision()));
        return result;
    }
    private Group group(String name){
        require(name!=null && name.matches(GROUP_NAME),INVALID_GROUP_NAME);
        return groups(name).stream().findFirst().orElseThrow(()->new ResponseStatusException(NOT_FOUND,"Gruppe fehlt"));
    }
    private Group current(String name,long revision){
        var old=group(name);
        if(old.revision!=revision) throw new ResponseStatusException(CONFLICT,"Gruppe wurde geändert. Bitte neu laden.");
        return old;
    }
    private Group save(Access.User user,Group input,boolean create){
        String name=input.name;
        require(name!=null && name.matches(GROUP_NAME),INVALID_GROUP_NAME);
        String description=Objects.toString(input.description,"").strip();
        require(description.length()<=240 && description.indexOf(0)<0,"Ungültige Beschreibung");
        List<String> members=input.members;
        require(members!=null && members.size()<=500 && new HashSet<>(members).size()==members.size(),
                "Maximal 500 verschiedene Mitglieder sind möglich.");
        require(store.allExist(members),"Mindestens ein Benutzer fehlt.");
        if(create && store.groupExists(name))throw new ResponseStatusException(CONFLICT,"Schlüssel bereits vorhanden");
        store.saveGroup(name,description,members,create);
        audit.log(user.name(),create?"CREATE_GROUP":"UPDATE_GROUP","",name);
        return group(name);
    }
    List<Group> list(Access.User user){
        user.admin();
        return groups("");
    }
    @Transactional
    Group add(Access.User user,NewGroup input){
        identities.lockChanges(user);
        return save(user,new Group(input.name,input.description,input.members,0),true);
    }
    @Transactional
    Group edit(Access.User user,String name,Group input){
        identities.lockChanges(user);
        require(name.equals(input.name),"Gruppenname bleibt unverändert");
        current(name,input.revision);
        return save(user,input,false);
    }
    @Transactional
    void delete(Access.User user,String name,long revision){
        identities.lockChanges(user);
        current(name,revision);
        store.deleteGroup(name);
        audit.log(user.name(),"DELETE_GROUP","",name);
    }

    List<Rights.Rule> rules(Access.User user){
        user.admin();
        return store.rules();
    }
    private String role(String name){
        require(name!=null && !name.isBlank(),"Benutzer fehlt");
        return store.role(name)
                .orElseThrow(()->new ResponseStatusException(NOT_FOUND,"Benutzer fehlt"));
    }
    @Transactional
    Rights.Rule grant(Access.User user,Rights.Rule input){
        identities.lockChanges(user);
        boolean direct="user".equals(input.subjectType());
        require(direct || "group".equals(input.subjectType()),"Unbekannter Empfängertyp");
        if(direct) require(role(input.subject()).equals("scoped"),"Nur für Konten mit individuellen Freigaben");
        else group(input.subject());
        var kind=targets.lockForRule(input.repo());
        require("read".equals(input.level()) || kind==PermissionTargets.Kind.LOCAL &&
                ("deploy".equals(input.level()) || "overwrite".equals(input.level()) || "remove".equals(input.level())),"Ungültige Berechtigung für dieses Ziel");
        require(input.prefix()!=null,"Pfadpräfix fehlt. Für alle Pfade einen leeren Wert übergeben.");
        if(!input.prefix().isEmpty()) Inputs.safePath(input.prefix());
        var rule=new Rights.Rule(UUID.randomUUID(),input.subjectType(),input.subject(),input.repo(),input.prefix(),input.level());
        if(!store.grant(rule)) throw new ResponseStatusException(CONFLICT,"Für diesen Empfänger, dieses Repository und diesen Pfad existiert bereits eine Regel.");
        audit.log(user.name(),"GRANT",input.repo(),input.label());
        return rule;
    }
    @Transactional
    void revoke(Access.User user,UUID id){
        identities.lockChanges(user);
        var rule=store.revoke(id)
                .orElseThrow(()->new ResponseStatusException(NOT_FOUND,"Regel fehlt"));
        audit.log(user.name(),"REVOKE",rule.repo(),rule.label());
    }

    private boolean readable(Rights rights,PermissionTargets.Target repo,String path,List<String> reasons){
        if(!rights.read(repo.key(),path)){
            reasons.add(repo.key()+" · Keine passende Lesefreigabe");
            return false;
        }
        rights.rules().stream().filter(r->r.applies(repo.key(),path)).map(Rights.Rule::label).forEach(reasons::add);
        switch(repo.restriction()){
            case NONE -> {return true;}
            case DISABLED -> reasons.add(repo.key()+" · Repository deaktiviert");
            case FILTERED -> reasons.add(repo.key()+" · Durch Gruppenfilter gesperrt");
            case INTERNAL -> reasons.add(repo.key()+" · Interner Namensraum");
        }
        return false;
    }

    Decision check(Access.User user,Check input){
        user.admin();
        String raw="/"+Inputs.safePath(input.path());
        String ext=ArtifactPath.sidecar(raw);
        String path=Inputs.artifactPath(raw,ext);
        String role=role(input.username());
        var rights=identities.rights(input.username(),role);
        var repo=targets.resolve(input.repo(),path);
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
                for(String key:repo.members()) if(readable(rights,targets.resolve(key,path),path,reasons)) sources.add(key);
                if(sources.isEmpty()) reasons.add("Kein Mitglied erlaubt den Lesezugriff.");
            } else sources.add(repo.key());
        }
        boolean read=!sources.isEmpty();
        boolean deploy=read && repo.local() && rights.publish(repo.key(),path);
        boolean snapshot=ArtifactPath.snapshot(path);
        if(!repo.local()) reasons.add("Veröffentlichen ist nur in lokalen Repositories möglich.");
        else if(deploy && !repo.acceptsVersion()){
            reasons.add("Die Versionsregel des Repositories schließt diesen Pfad aus.");
            deploy=false;
        } else if(read && !deploy) reasons.add("Kein Veröffentlichungsrecht für diesen Pfad.");
        if(repo.local() && repo.protectedRelease()){
            reasons.add("Nur geprüfte Releases über Builds. Direkter Upload und Wiederherstellung sind gesperrt.");
            if(snapshot || !ext.isEmpty() || ArtifactPath.metadata(path))deploy=false;
        }
        boolean overwrite=deploy && ext.isEmpty() && snapshot && !ArtifactPath.metadata(path) && rights.replace(repo.key(),path);
        if(deploy && !ext.isEmpty()) reasons.add("Prüfsummen werden gegen die zugehörige Datei geprüft.");
        else if(deploy && !ArtifactPath.metadata(path)){
            if(!snapshot) reasons.add("Veröffentlichte Releases bleiben unveränderlich.");
            else if(!overwrite) reasons.add("Für das Ersetzen von Snapshot-Dateien fehlt die Freigabe.");
            if(!overwrite && artifacts.exists(repo.key(),path))
                reasons.add("Die Datei existiert bereits. Nur identische Inhalte sind zulässig.");
        } else if(deploy) reasons.add("Für Maven-Metadaten gelten die Zusammenführungs- und Versionsregeln.");
        boolean remove=read && repo.local() && ext.isEmpty() && !ArtifactPath.metadata(path) && rights.remove(repo.key(),path);
        if(read && repo.local() && !remove)
            reasons.add(!ext.isEmpty() || ArtifactPath.metadata(path)?"Metadaten und Prüfsummen werden von Jarbor verwaltet.":
                    "Keine Freigabe zum Löschen und Wiederherstellen.");
        return new Decision(read,deploy,overwrite,remove,manage,reasons,sources);
    }
}
