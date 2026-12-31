package dev.jarbor.repositories;

import dev.jarbor.shared.Inputs;
import dev.jarbor.shared.AdminOnly;
import dev.jarbor.identity.IdentityAccess;
import dev.jarbor.repositories.internal.persistence.RepositoryPersistence;
import dev.jarbor.identity.Access;
import org.springframework.context.ApplicationEventPublisher;
import tools.jackson.databind.JsonNode;
import java.util.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;
import static dev.jarbor.shared.Inputs.require;
import static dev.jarbor.repositories.RepoOptions.*;

@AdminOnly
@Service
public class RepositoryManagement {
    private final Catalog c;
    private final RepositoryProbe resolver;
    private final ApplicationEventPublisher events;
    private final RepositoryPersistence store;
    private final IdentityAccess access;

    RepositoryManagement(Catalog c,RepositoryProbe resolver,ApplicationEventPublisher events,RepositoryPersistence store,IdentityAccess access){
        this.events=events;
        this.c=c;
        this.resolver=resolver;
        this.store=store;
        this.access=access;
    }

    private static void conflict(boolean conflict,String reason){
        if(conflict) throw new ResponseStatusException(CONFLICT,reason);
    }
    static void revision(Catalog.Repo old,JsonNode body){
        JsonNode number=body.path("revision");
        require(number.isIntegralNumber() && number.canConvertToLong(),"Revision fehlt");
        conflict(number.longValue()!=old.revision(),"Repository wurde geändert. Bitte neu laden.");
    }
    private Catalog.Repo locked(String key){
        store.lockCatalog();
        var repo=c.get(key);
        c.guard(repo,true);
        return c.get(key,true);
    }
    static List<String> members(JsonNode input,Collection<Catalog.Repo> repositories){
        require(input.isArray() && input.size()>0 && input.size()<=32,"1 bis 32 Mitglieder erforderlich");
        var available=new HashSet<String>();
        for(var r:repositories) if(!r.virtual()) available.add(r.key());
        var members=new ArrayList<String>();
        for(var node:input){
            require(node.isString() && available.remove(node.stringValue()),"Mitglied fehlt, ist doppelt oder selbst eine Gruppe");
            members.add(node.stringValue());
        }
        return List.copyOf(members);
    }
    private Catalog.Repo parse(JsonNode body,Catalog.Repo old,boolean probe){
        require(body.isObject(),"Repository fehlt");
        String key=text(body,"key",""), type=text(body,"type","");
        if(probe && key.isBlank()) key="probe";
        require(key.matches("[a-z][a-z0-9-]{0,62}") && !key.equals("api") && (!key.equals("test") || old!=null),
                "Ungültiger oder reservierter Schlüssel");
        require(Set.of("local","remote","virtual").contains(type),"Ungültiger Typ");
        if(old!=null) require(old.key().equals(key) && old.type().equals(type),"Schlüssel und Typ bleiben unverändert");
        boolean remote=type.equals("remote");
        var opts=RepoOptions.parse(body,remote);
        String url="",policy="mixed";
        List<String> members=List.of();
        if(type.equals("local")){
            policy=text(body,"policy","");
            require(Set.of("release","snapshot","mixed").contains(policy),"Ungültige Versionsregel");
        } else if(remote){
            url=c.endpoint(text(body,"url","")).toString();
            if(!url.endsWith("/")) url+="/";
            c.connections.validate(opts);
        } else members=members(body.path("members"),c.list(false));
        boolean offline=remote && flag(body,"offline",false);
        boolean enabled=flag(body,"enabled",true);
        var draft=new Catalog.Repo(key,type,policy,url,members,offline,0,0,enabled,0,opts,"",null);
        boolean same=old!=null && draft.context().equals(old.context());
        if(remote && old!=null && !probe) conflict(!same && old.count()>0,
                "Der Cache enthält Dateien. Für eine andere Quelle oder Identität ein neues Repository anlegen.");
        String secret=text(body,"secret",""), credential="";
        if(!opts.auth().equals("none")){
            if(secret.isEmpty()){
                require(same && old.hasSecret(),"Zugangsdaten der Quelle erneut eingeben");
                credential=old.credential();
            } else {
                require(!secret.isBlank() && secret.length()<=4096 && secret.chars().noneMatch(Character::isISOControl)
                        && (!opts.auth().equals("bearer") || secret.matches("[!-~]+")),"Ungültige Zugangsdaten");
                credential=c.connections.seal(secret,draft.context());
            }
        }
        return new Catalog.Repo(key,type,policy,url,members,offline,0,0,enabled,0,opts,credential,null);
    }

    @Transactional
    Catalog.Repo add(Access.User user,JsonNode body){
        access.lockAdmin(user);
        store.lockCatalog();
        var repo=parse(body,null,false);
        store.create(repo);
        c.log(user.name(),"CREATE_REPO",repo.key(),"");
        return c.get(repo.key());
    }
    @Transactional
    Catalog.Repo edit(Access.User user,String key,JsonNode body){
        access.lockAdmin(user);
        var old=locked(key);
        revision(old,body);
        var repo=parse(body,old,false);
        store.edit(repo);
        c.log(user.name(),"UPDATE_REPO",key,"");
        return c.get(key,true);
    }
    @Transactional
    Catalog.Repo toggle(Access.User user,String key,JsonNode body){
        access.lockAdmin(user);
        var old=locked(key);
        boolean enabled=body.has("enabled");
        require(body.isObject() && enabled!=body.has("offline") && body.size()==(body.has("revision")?2:1),
                "Genau einen Status angeben");
        if(enabled || body.has("revision")) revision(old,body);
        require(enabled || old.remote(),"Nur Remote-Quellen unterstützen den Offline-Modus");
        boolean value=flag(body,enabled?"enabled":"offline",false);
        store.toggle(key,enabled,value);
        c.log(user.name(),enabled?(value?"ENABLE":"DISABLE"):(value?"OFFLINE":"ONLINE"),key,"");
        return c.get(key,true);
    }
    @Transactional
    void remove(Access.User user,String key,long revision){
        access.lockAdmin(user);
        var old=locked(key);
        conflict(old.revision()!=revision,"Repository wurde geändert. Bitte neu laden.");
        store.remove(old);
        c.log(user.name(),"DELETE_REPO",key,"");
        events.publishEvent(new RepositoryRemoved(old.instanceId()));
    }
    @Transactional
    public void quota(Access.User user,String key,long limit,String revision){
        access.lockAdmin(user);
        store.lockCatalog();
        var repo=c.get(key);
        require(repo.local(),"Quoten sind nur für lokale Repositories verfügbar.");
        c.guard(repo,true);
        conflict(!revision.equals(store.quotaRevision(key).toString()),
                "Der Stand hat sich geändert. Bitte neu laden und prüfen.");
        conflict(limit>0 && c.get(key,true).bytes()>limit,"Die Quote liegt unter der aktuellen Belegung.");
        store.quota(key,limit);
        c.log(user.name(),"QUOTA",key,limit==0?"Unbegrenzt":limit+" Bytes");
    }

    RepositoryProbe.Probe test(Access.User user,JsonNode request){
        user.admin();
        JsonNode body=request.path("repository");
        require(text(body,"type","").equals("remote"),"Nur Remote-Quellen können getestet werden");
        Catalog.Repo old=null;
        if(body.has("revision")){
            old=c.get(text(body,"key",""));
            revision(old,body);
        }
        var repo=parse(body,old,true);
        var path=Inputs.safePath(text(request,"path",""));
        require(!c.internal(path) && repo.options().accepts(path),"Prüfpfad ist intern oder durch Filter gesperrt");
        return resolver.probe(repo,path);
    }
}
