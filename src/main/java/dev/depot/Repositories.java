package dev.depot;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;
import static dev.depot.Catalog.require;
import static dev.depot.RepoOptions.*;

@RestController
@RequestMapping("/api/v1/repositories")
class Repositories {
    private final Catalog c;
    private final Resolver resolver;
    private final Traffic traffic;
    private final RepositoryPreview preview;
    Repositories(Catalog c,Resolver resolver,Traffic traffic,RepositoryPreview preview){
        this.traffic=traffic;this.c=c;this.resolver=resolver;this.preview=preview;
    }

    private void lock(){
        // Serialize changes to membership and references, never network transfers.
        c.db.execute("lock table repos in share row exclusive mode");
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
        lock();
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
            require(node.isTextual() && available.remove(node.textValue()),"Mitglied fehlt, ist doppelt oder selbst eine Gruppe");
            members.add(node.textValue());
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

    @PostMapping
    @Transactional
    @ResponseStatus(CREATED)
    Catalog.Repo add(@RequestAttribute Access.User user,@RequestBody JsonNode body){
        user.lockAdmin(c.db);
        lock();
        var repo=parse(body,null,false);
        int changed=c.db.update("""
             insert into repos(key,type,policy,url,members,enabled,offline,settings,credential,revision)
             values(?,?,?,?,?,?,?,?::jsonb,?,coalesce((select revision+1 from deleted_repos where key=?),1))
             on conflict do nothing
             """,repo.key(),repo.type(),repo.policy(),repo.url(),String.join(",",repo.members()),repo.enabled(),
                repo.offline(),Catalog.json.valueToTree(repo.options()).toString(),repo.credential(),repo.key());
        conflict(changed==0,"Repository existiert bereits");
        c.log(user.name(),"CREATE_REPO",repo.key(),"");
        return c.get(repo.key());
    }
    @PutMapping("/{key}")
    @Transactional
    Catalog.Repo edit(@RequestAttribute Access.User user,@PathVariable String key,@RequestBody JsonNode body){
        user.lockAdmin(c.db);
        var old=locked(key);
        revision(old,body);
        var repo=parse(body,old,false);
        c.db.update("""
             update repos set policy=?,url=?,members=?,enabled=?,offline=?,settings=?::jsonb,credential=?,
                 revision=revision+1 where key=?
             """,repo.policy(),repo.url(),String.join(",",repo.members()),repo.enabled(),repo.offline(),
                Catalog.json.valueToTree(repo.options()).toString(),repo.credential(),key);
        c.log(user.name(),"UPDATE_REPO",key,"");
        return c.get(key,true);
    }
    @PatchMapping("/{key}")
    @Transactional
    Catalog.Repo toggle(@RequestAttribute Access.User user,@PathVariable String key,@RequestBody JsonNode body){
        user.lockAdmin(c.db);
        var old=locked(key);
        boolean enabled=body.has("enabled");
        require(body.isObject() && enabled!=body.has("offline") && body.size()==(body.has("revision")?2:1),
                "Genau einen Status angeben");
        if(enabled || body.has("revision")) revision(old,body);
        require(enabled || old.remote(),"Nur Remote-Quellen unterstützen den Offline-Modus");
        boolean value=flag(body,enabled?"enabled":"offline",false);
        c.db.update("update repos set revision=revision+1,"+(enabled?"enabled":"offline")+"=? where key=?",value,key);
        c.log(user.name(),enabled?(value?"ENABLE":"DISABLE"):(value?"OFFLINE":"ONLINE"),key,"");
        return c.get(key,true);
    }
    @DeleteMapping("/{key}")
    @Transactional
    @ResponseStatus(NO_CONTENT)
    void remove(@RequestAttribute Access.User user,@PathVariable String key,@RequestParam long revision){
        user.lockAdmin(c.db);
        var old=locked(key);
        conflict(old.revision()!=revision,"Repository wurde geändert. Bitte neu laden.");
        conflict(c.db.queryForObject("select exists(select 1 from trash_batches where repo=?)",Boolean.class,key),
                "Im Papierkorb liegen noch Dateien dieses Repositories.");
        conflict(old.count()>0,"Nur leere Repositories können gelöscht werden.");
        conflict(c.db.queryForObject("select exists(select 1 from webhooks where repo=?)",Boolean.class,key),
                "Bitte zuerst die Webhooks dieses Repositories entfernen.");
        conflict(c.db.queryForObject("select exists(select 1 from repos where ?=any(string_to_array(members,',')))",
                Boolean.class,key),"Repository ist Mitglied einer Gruppe.");
        conflict(c.db.queryForObject("select exists(select 1 from tokens where repo=? and role='deploy' and expires>now())",
                Boolean.class,key),"Aktiver Schreibzugang verweist auf dieses Repository.");
        c.db.update("insert into deleted_repos values(?,?) on conflict(key) do update set revision=excluded.revision",key,revision);
        c.db.update("delete from repos where key=?",key);
        c.log(user.name(),"DELETE_REPO",key,"");
        traffic.forget(old.instanceId());
    }
    @PostMapping(value="/preview",consumes="application/json")
    RepositoryPreview.Report preview(@RequestAttribute Access.User user,jakarta.servlet.http.HttpServletRequest request)
            throws java.io.IOException {
        user.admin();
        require(request.getQueryString()==null,"Die Vorschau akzeptiert keine URL-Parameter.");
        return preview.compare(user,JsonInput.body(request));
    }
    @PostMapping("/test")
    Resolver.Probe test(@RequestAttribute Access.User user,@RequestBody JsonNode request){
        user.admin();
        JsonNode body=request.path("repository");
        require(text(body,"type","").equals("remote"),"Nur Remote-Quellen können getestet werden");
        Catalog.Repo old=null;
        if(body.has("revision")){
            old=c.get(text(body,"key",""));
            revision(old,body);
        }
        var repo=parse(body,old,true);
        var path=Catalog.safePath(text(request,"path",""));
        require(!c.internal(path) && repo.options().accepts(path),"Prüfpfad ist intern oder durch Filter gesperrt");
        return resolver.probe(repo,path);
    }
}
