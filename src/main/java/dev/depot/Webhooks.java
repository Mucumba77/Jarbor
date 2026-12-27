package dev.depot;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.net.URI;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static dev.depot.Catalog.require;
import static org.springframework.http.HttpStatus.*;

@RestController
@RequestMapping("/api/v1/webhooks")
@Transactional
class Webhooks {
    record Hook(UUID id,String name,String repo,String url,String certificate,boolean enabled,List<Delivery> deliveries){}
    record Delivery(UUID id,String type,String path,Instant created,String state,int attempts,Instant nextAttempt,
                    Integer status,String error){}
    private final Catalog c;
    private final List<String> hosts;

    Webhooks(Catalog c,@Value("${depot.webhook-hosts}") List<String> hosts){
        this.c=c;
        this.hosts=hosts.stream().map(String::strip).filter(s->!s.isEmpty()).distinct().sorted().toList();
        for(String host:this.hosts) endpoint("https://"+host+"/",this.hosts);
    }

    static URI endpoint(String url,List<String> allowed){
        URI u;
        try{u=URI.create(url);}catch(IllegalArgumentException ex){throw new ResponseStatusException(BAD_REQUEST,"Ungültige HTTPS-Adresse.");}
        require(url.length()<=2048 && "https".equals(u.getScheme()) && u.getHost()!=null &&
                u.getRawUserInfo()==null && u.getRawQuery()==null && u.getRawFragment()==null &&
                u.getPort()!=0 && u.getPort()<=65535 && !u.getRawAuthority().endsWith(":") &&
                allowed.contains(u.getRawAuthority()) && u.getRawPath().matches("[a-zA-Z0-9_+@.~/\\-]*") &&
                !Arrays.asList(u.getPath().split("/")).contains("..") && u.normalize().equals(u),
                "Freigegebenes HTTPS-Ziel ohne Zugangsdaten, Parameter und Fragment angeben.");
        return u;
    }
    URI endpoint(String url){return endpoint(url,hosts);}
    static String context(UUID id,String repo,String url,String certificate){
        return String.join("\n","webhook",id.toString(),repo,url,certificate);
    }

    // Only the upload transaction can enqueue an artifact. Do not emit notifications
    // for equivalent re-deployments, metadata merging, checksums or proxy caching.
    static void deployed(JdbcTemplate db,Storage.Item item) throws IOException {
        var ids=db.queryForList("""
                select id from webhooks where enabled and repo=? and not exists
                    (select 1 from artifacts where repo=? and path=? and sha256=?)
                order by id for share
                """,UUID.class,item.repo(),item.repo(),item.path(),item.sha256());
        for(UUID hook:ids) enqueue(db,hook,"artifact.deployed",item.repo(),item.path(),item.sha256(),item.size());
    }

    private record Event(UUID id,String type,String created,String repo,String path,String sha256,long size){}
    private static UUID enqueue(JdbcTemplate db,UUID hook,String type,String repo,String path,String sha,long size) throws IOException {
        var id=UUID.randomUUID();
        var now=Instant.now().truncatedTo(java.time.temporal.ChronoUnit.MICROS);
        var body=Catalog.json.writeValueAsString(new Event(id,type,now.toString(),repo,path,sha,size));
        db.update("insert into webhook_events(id,hook,kind,path,created,payload) values(?,?,?,?,?,?)",
                id,hook,type,path,Timestamp.from(now),body);
        return id;
    }

    private List<Delivery> history(UUID hook){
        return c.db.query("""
                select id,kind,path,created,state,attempts,due,status,error from webhook_events
                where hook=? and created>now()-interval '30 days' order by created desc,id desc limit 50
                """,(r,n)->new Delivery(r.getObject(1,UUID.class),r.getString(2),r.getString(3),
                r.getTimestamp(4).toInstant(),r.getString(5),r.getInt(6),
                "pending".equals(r.getString(5))?r.getTimestamp(7).toInstant():null,
                r.getObject(8,Integer.class),r.getString(9)),hook);
    }

    @GetMapping
    Map<String,Object> list(@RequestAttribute Access.User user){
        user.lockAdmin(c.db);
        var hooks=c.db.query("select id,name,repo,url,certificate,enabled from webhooks order by lower(name),id",
                (r,n)->new Hook(r.getObject(1,UUID.class),r.getString(2),r.getString(3),r.getString(4),
                        r.getString(5),r.getBoolean(6),history(r.getObject(1,UUID.class))));
        return Map.of("hosts",hosts,"certificates",c.connections.certificates(),"hooks",hooks);
    }

    private static String text(JsonNode body,String field){
        require(body.path(field).isTextual(),"Textfeld fehlt oder ist ungültig.");
        return body.path(field).textValue();
    }
    @PostMapping(consumes="application/json")
    @ResponseStatus(CREATED)
    Hook create(@RequestAttribute Access.User user,HttpServletRequest request) throws IOException {
        user.admin();
        JsonNode body=JsonInput.body(request);
        String name=text(body,"name").strip(),repo=text(body,"repo"),url=text(body,"url"),
                cert=body.has("certificate")?text(body,"certificate"):"",secret=text(body,"secret");
        require(body.size()==(body.has("certificate")?5:4) && name.matches("[^\\p{Cntrl}]{1,64}") && !repo.isBlank(),
                "Name, lokales Repository und Ziel angeben.");
        require(secret.matches("[!-~]{32,128}"),"Signaturschlüssel mit 32 bis 128 sichtbaren ASCII-Zeichen verwenden.");
        endpoint(url);
        require(cert.isEmpty() || c.connections.certificates().contains(cert),"Zertifikatsprofil nicht verfügbar.");
        user.lockAdmin(c.db);
        var target=c.get(repo);
        require(target.local() && target.enabled(),"Aktives lokales Repository auswählen.");
        c.guard(target,false);
        c.db.execute("lock table webhooks in share row exclusive mode");
        if(c.db.queryForObject("select count(*) from webhooks",Integer.class)>=20)
            throw new ResponseStatusException(CONFLICT,"Maximal 20 Webhooks möglich.");
        var id=UUID.randomUUID();
        c.db.update("insert into webhooks(id,name,repo,url,certificate,credential) values(?,?,?,?,?,?)",
                id,name,repo,url,cert,c.connections.seal(secret,context(id,repo,url,cert)));
        c.log(user.name(),"CREATE_WEBHOOK",repo,id.toString());
        return new Hook(id,name,repo,url,cert,true,List.of());
    }

    private String lock(Access.User user,UUID id,boolean active){
        user.lockAdmin(c.db);
        return c.db.query("select repo,enabled,url from webhooks where id=? for update",(r,i)->{
            if(active){
                if(!r.getBoolean(2))throw new ResponseStatusException(CONFLICT,"Webhook ist pausiert.");
                endpoint(r.getString(3));
                c.get(r.getString(1)).checkEnabled();
            }
            return r.getString(1);
        },id).stream().findFirst().orElseThrow(()->new ResponseStatusException(NOT_FOUND,"Webhook nicht gefunden."));
    }

    @PutMapping(value="/{id}",consumes="application/json")
    @ResponseStatus(NO_CONTENT)
    void toggle(@RequestAttribute Access.User user,@PathVariable UUID id,HttpServletRequest request) throws IOException {
        user.admin();
        JsonNode body=JsonInput.body(request);
        require(body.size()==1 && body.path("enabled").isBoolean(),"Aktivierung angeben.");
        boolean enabled=body.path("enabled").booleanValue();
        String repo=lock(user,id,false);
        if(enabled){
            endpoint(c.db.queryForObject("select url from webhooks where id=?",String.class,id));
            c.get(repo).checkEnabled();
        }
        if(c.db.update("update webhooks set enabled=? where id=? and enabled<>?",enabled,id,enabled)>0)
            c.log(user.name(),enabled?"RESUME_WEBHOOK":"PAUSE_WEBHOOK",repo,id.toString());
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(NO_CONTENT)
    void delete(@RequestAttribute Access.User user,@PathVariable UUID id){
        String repo=lock(user,id,false);
        c.db.update("delete from webhooks where id=?",id);
        c.log(user.name(),"DELETE_WEBHOOK",repo,id.toString());
    }

    @PostMapping("/{id}/test")
    @ResponseStatus(ACCEPTED)
    Map<String,UUID> test(@RequestAttribute Access.User user,@PathVariable UUID id) throws IOException {
        String repo=lock(user,id,true);
        var event=enqueue(c.db,id,"webhook.test",repo,"","",0);
        c.log(user.name(),"TEST_WEBHOOK",repo,id+"/"+event);
        return Map.of("id",event);
    }

    @PostMapping("/{id}/retry/{eventId}")
    @ResponseStatus(ACCEPTED)
    Map<String,UUID> retry(@RequestAttribute Access.User user,@PathVariable UUID id,@PathVariable UUID eventId){
        String repo=lock(user,id,true);
        int changed=c.db.update("""
                update webhook_events set attempts=0,state='pending',due=now(),status=null,error=''
                where hook=? and id=? and state in ('delivered','failed') and created>now()-interval '30 days'
                """,id,eventId);
        if(changed==0){
            if(!c.db.queryForList("select id from webhook_events where hook=? and id=? and created>now()-interval '30 days'",
                    UUID.class,id,eventId).isEmpty())throw new ResponseStatusException(CONFLICT,"Zustellung läuft bereits.");
            throw new ResponseStatusException(NOT_FOUND,"Ereignis nicht gefunden.");
        }
        c.log(user.name(),"RETRY_WEBHOOK",repo,id+"/"+eventId);
        return Map.of("id",eventId);
    }
}
