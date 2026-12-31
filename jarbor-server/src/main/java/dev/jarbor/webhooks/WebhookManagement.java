package dev.jarbor.webhooks;

import dev.jarbor.shared.AdminOnly;
import dev.jarbor.identity.IdentityAccess;
import dev.jarbor.identity.Access;
import dev.jarbor.repositories.Catalog;
import dev.jarbor.webhooks.internal.persistence.EventStore;
import dev.jarbor.webhooks.internal.persistence.WebhookStore;
import tools.jackson.databind.JsonNode;
import java.time.Instant;
import java.util.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import static dev.jarbor.shared.Inputs.require;
import static org.springframework.http.HttpStatus.*;

@Service
@AdminOnly
@Transactional
class WebhookManagement {
    record Hook(UUID id,String name,String repo,String url,String certificate,boolean enabled,List<Delivery> deliveries){}
    record Delivery(UUID id,String type,String path,Instant created,String state,int attempts,Instant nextAttempt,
                    Integer status,String error){}
    private final IdentityAccess identities;
    private final WebhookStore store;
    private final EventStore events;
    private final Catalog c;
    private final Webhooks hooks;

    WebhookManagement(IdentityAccess identities,WebhookStore store,EventStore events,Catalog c,Webhooks hooks){
        this.identities=identities;
        this.store=store;
        this.events=events;
        this.c=c;
        this.hooks=hooks;
    }

    Map<String,Object> list(Access.User user){
        identities.lockAdmin(user);
        var result=new LinkedHashMap<UUID,Hook>();
        for(var row:store.overview()){
            var hook=result.computeIfAbsent(row.id(),id->new Hook(id,row.name(),row.repo(),row.url(),
                    row.certificate(),row.enabled(),new ArrayList<>()));
            if(row.eventId()!=null)
                hook.deliveries().add(new Delivery(row.eventId(),row.kind(),row.path(),row.created(),row.state(),
                        row.attempts(),"pending".equals(row.state())?row.due():null,row.status(),row.error()));
        }
        return Map.of("hosts",hooks.hosts(),"certificates",c.connections.certificates(),"hooks",List.copyOf(result.values()));
    }

    private static String text(JsonNode body,String field){
        require(body.path(field).isString(),"Textfeld fehlt oder ist ungültig.");
        return body.path(field).stringValue();
    }
    Hook create(Access.User user,JsonNode body){
        String name=text(body,"name").strip(),repo=text(body,"repo"),url=text(body,"url"),
                cert=body.has("certificate")?text(body,"certificate"):"",secret=text(body,"secret");
        require(body.size()==(body.has("certificate")?5:4) && name.matches("[^\\p{Cntrl}]{1,64}") && !repo.isBlank(),
                "Name, lokales Repository und Ziel angeben.");
        require(secret.matches("[!-~]{32,128}"),"Signaturschlüssel mit 32 bis 128 sichtbaren ASCII-Zeichen verwenden.");
        hooks.endpoint(url);
        require(cert.isEmpty() || c.connections.certificates().contains(cert),"Zertifikatsprofil nicht verfügbar.");
        identities.lockAdmin(user);
        var target=c.get(repo);
        require(target.local() && target.enabled(),"Aktives lokales Repository auswählen.");
        c.guard(target,false);
        store.lockCreation();
        if(store.count()>=20)
            throw new ResponseStatusException(CONFLICT,"Maximal 20 Webhooks möglich.");
        var id=UUID.randomUUID();
        var credential=c.connections.seal(secret,Webhooks.context(id,repo,url,cert));
        if(store.create(id,name,repo,url,cert,credential)==0)
            throw new ResponseStatusException(CONFLICT,"Schlüssel bereits vorhanden");
        c.log(user.name(),"CREATE_WEBHOOK",repo,id.toString());
        return new Hook(id,name,repo,url,cert,true,List.of());
    }

    private WebhookStore.Target lock(Access.User user,UUID id){
        identities.lockAdmin(user);
        return store.lock(id).orElseThrow(()->new ResponseStatusException(NOT_FOUND,"Webhook nicht gefunden."));
    }

    private void checkTarget(WebhookStore.Target target){
        hooks.endpoint(target.url());
        c.get(target.repo()).checkEnabled();
    }

    private String activeRepo(Access.User user,UUID id){
        var target=lock(user,id);
        if(!target.enabled()) throw new ResponseStatusException(CONFLICT,"Webhook ist pausiert.");
        checkTarget(target);
        return target.repo();
    }

    void toggle(Access.User user,UUID id,JsonNode body){
        require(body.size()==1 && body.path("enabled").isBoolean(),"Aktivierung angeben.");
        boolean enabled=body.path("enabled").booleanValue();
        var target=lock(user,id);
        if(enabled) checkTarget(target);
        if(store.toggle(id,enabled)>0)
            c.log(user.name(),enabled?"RESUME_WEBHOOK":"PAUSE_WEBHOOK",target.repo(),id.toString());
    }

    void delete(Access.User user,UUID id){
        String repo=lock(user,id).repo();
        store.remove(id);
        c.log(user.name(),"DELETE_WEBHOOK",repo,id.toString());
    }

    Map<String,UUID> test(Access.User user,UUID id){
        String repo=activeRepo(user,id);
        var event=hooks.enqueue(id,"webhook.test",repo,"","",0);
        c.log(user.name(),"TEST_WEBHOOK",repo,id+"/"+event);
        return Map.of("id",event);
    }

    Map<String,UUID> retry(Access.User user,UUID id,UUID eventId){
        String repo=activeRepo(user,id);
        if(events.retry(id,eventId)==0){
            if(events.recent(id,eventId)) throw new ResponseStatusException(CONFLICT,"Zustellung läuft bereits.");
            throw new ResponseStatusException(NOT_FOUND,"Ereignis nicht gefunden.");
        }
        c.log(user.name(),"RETRY_WEBHOOK",repo,id+"/"+eventId);
        return Map.of("id",eventId);
    }
}
