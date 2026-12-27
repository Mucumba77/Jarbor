package dev.depot;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.time.Instant;
import java.util.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static dev.depot.Catalog.require;
import static dev.depot.InstanceConfig.*;
import static dev.depot.SettingsValidation.*;
import static org.springframework.http.HttpStatus.*;

@RestController
@RequestMapping("/api/v1/settings")
class Settings {
    private final Catalog c;
    private final InstanceConfig config;
    private final SettingsValidation validation;
    private final Map<String,Ticket> tickets=new HashMap<>();
    private record Ticket(String session,String revision,Instant expires,State state,List<Change> changes){}
    record Values(Map<String,String> values,boolean hasSecret,List<SettingsCertificates.Profile> certificates){}
    record History(String revision,String time,String actor,List<String> fields){}
    record View(String revision,boolean pending,Values active,Values saved,Set<String> locked,
                boolean https,Instant tlsExpires,List<String> groups,List<String> repositories,List<History> history){}
    record Change(String field,String before,String after){}
    record Preview(String ticket,List<Change> changes,List<String> warnings,boolean pending){}

    Settings(Catalog c,InstanceConfig config){
        this.c=c;
        this.config=config;
        validation=new SettingsValidation(config,c);
    }

    private String session(HttpServletRequest request,Access.User user){
        user.admin();
        var session=request.getSession(false);
        if(session==null || request.getHeader("Authorization")!=null || !"1".equals(request.getHeader("X-Depot-UI")) ||
                !user.revision().equals(session.getAttribute("revision")))
            throw new ResponseStatusException(FORBIDDEN,"Mit einem lokalen Administratorkonto im Browser anmelden.");
        return Access.digest(session.getId()+"\n"+user.revision());
    }
    private boolean secret(State state){
        return config.env.containsKey(SECRET)?!config.env.get(SECRET).isBlank():!state.cipher().isEmpty();
    }
    private Values describe(State state){
        return new Values(config.values(state),secret(state),SettingsCertificates.profiles(c.connections,state));
    }
    private List<Change> diff(State from,State to){
        var changes=new ArrayList<Change>();
        var a=config.values(from);
        var b=config.values(to);
        for(String key:FIELDS)if(!a.get(key).equals(b.get(key)))changes.add(new Change(key,a.get(key),b.get(key)));
        if(!config.locked.contains(SECRET) && !from.cipher().equals(to.cipher()))
            changes.add(new Change(SECRET,secret(from)?"Hinterlegt":"",secret(to)?"Neu hinterlegt":"Entfernt"));
        var names=new TreeSet<>(from.certificates().keySet());
        names.addAll(to.certificates().keySet());
        for(String name:names){
            String old=from.certificates().get(name),next=to.certificates().get(name);
            if(!Objects.equals(old,next))
                changes.add(new Change(name,SettingsCertificates.fingerprint(old),SettingsCertificates.fingerprint(next)));
        }
        return List.copyOf(changes);
    }
    private View view(){
        var entries=config.entries();
        var head=entries.getFirst();
        var active=describe(config.active);
        boolean pending=!diff(config.active,head.state()).isEmpty();
        return new View(head.revision(),pending,active,pending?describe(head.state()):active,config.locked,
                config.server.https(),config.server.expires,
                c.db.queryForList("select name from user_groups order by name",String.class),
                c.db.queryForList("select key from repos where type='local' and policy<>'snapshot' order by key",String.class),
                entries.stream().map(e->new History(e.revision(),e.time(),e.actor(),e.fields())).toList());
    }
    @GetMapping
    View get(@RequestAttribute Access.User user){
        user.admin();
        return view();
    }

    private static String text(JsonNode node){
        require(node.isTextual(),"Textfeld fehlt oder ist ungültig.");
        return node.textValue();
    }
    private static void only(JsonNode obj,String... names){
        var allowed=Set.of(names);
        obj.fieldNames().forEachRemaining(k->require(allowed.contains(k),"Unbekanntes Feld."));
    }
    private static ResponseStatusException conflict(){
        return new ResponseStatusException(CONFLICT,"Konfiguration oder Vorschau ist nicht mehr aktuell. Bitte neu laden.");
    }
    private State patch(State before,JsonNode input){
        only(input,"revision","changes","addCertificates","removeCertificates","secret");
        var changes=input.path("changes");
        require(changes.isObject(),"Einstellungen als Objekt angeben.");
        var overrides=new HashMap<>(before.values());
        var certs=new HashMap<>(before.certificates());
        changes.fields().forEachRemaining(pair->{
            String key=pair.getKey();
            require(!config.locked.contains(key),"Vorgabe aus der Dienstumgebung kann hier nicht geändert werden.");
            overrides.put(key,normalize(key,text(pair.getValue())));
        });
        if(input.has("addCertificates")){
            var added=input.get("addCertificates");
            require(added.isObject() && added.size()<=16,"Höchstens 16 Zertifikatsprofile angeben.");
            var reserved=new TreeSet<>(String.CASE_INSENSITIVE_ORDER);
            reserved.addAll(c.connections.certificates());
            reserved.addAll(certs.keySet());
            added.fields().forEachRemaining(pair->{
                String name=pair.getKey();
                require(reserved.add(name),"Zertifikat existiert bereits. Bitte einen neuen Namen verwenden.");
                certs.put(name,SettingsCertificates.pem(name,text(pair.getValue())));
            });
        }
        if(input.has("removeCertificates")){
            var removed=input.get("removeCertificates");
            require(removed.isArray(),"Zu entfernende Zertifikate als Liste angeben.");
            for(var item:removed){
                String name=text(item);
                require(before.certificates().containsKey(name) && certs.remove(name)!=null,
                        "Nur gespeicherte, hier verwaltete Zertifikate lassen sich entfernen.");
            }
        }
        require(certs.size()<=16,"Höchstens 16 verwaltete Zertifikatsprofile möglich.");
        var values=config.values(new State(overrides,certs,""));
        if(values.get(ISSUER).isEmpty() && changes.has(ORIGIN) && !values.get(ORIGIN).isEmpty()){
            try{
                var uri=java.net.URI.create(values.get(ORIGIN));
                require(uri.getHost()!=null && uri.getUserInfo()==null && values.get(ORIGIN).equals(uri.getScheme()+"://"+uri.getRawAuthority()) &&
                        Set.of("https","http").contains(uri.getScheme()),"Ungültige Jarbor-Adresse.");
            }catch(IllegalArgumentException ex){throw bad("Ungültige Jarbor-Adresse.");}
        }
        String cipher=before.cipher();
        if(input.has("secret")){
            require(!config.locked.contains(SECRET),"Client-Geheimnis aus der Dienstumgebung ist gesperrt.");
            String secret=text(input.get("secret"));
            require(secret.isEmpty() || !secret.isBlank() && secret.length()<=4096 && !values.get(ISSUER).isEmpty(),
                    "Geheimnis nur für eine eingerichtete Firmenanmeldung angeben.");
            cipher=secret.isEmpty()?"":c.connections.seal(secret,context(values));
        }else if(values.get(ISSUER).isEmpty() && !config.locked.contains(SECRET))cipher="";
        return new State(overrides,certs,cipher);
    }

    private void checkProfiles(State state){
        // A rollback must not substitute a different trust anchor for a live profile.
        var external=c.connections.externalProfiles();
        for(var e:state.certificates().entrySet()){
            String name=e.getKey();
            String active=config.active.certificates().get(name);
            if(e.getValue().equals(active))continue;
            require(active==null && external.stream().noneMatch(n->n.equalsIgnoreCase(name)),
                    "Das Zertifikatsprofil ist bereits anderweitig belegt.");
            require(!name.equals(config.env.get(PROFILE)),"Das Profil ist für die Dienstumgebung reserviert.");
        }
    }

    @PostMapping(value="/preview",consumes="application/json")
    Preview preview(@RequestAttribute Access.User user,HttpServletRequest request) throws IOException {
        String session=session(request,user);
        var input=JsonInput.body(request);
        var entries=config.entries();
        var head=entries.getFirst();
        if(!head.revision().equals(text(input.path("revision"))))throw conflict();
        State state;
        if(input.has("restore")){
            only(input,"revision","restore");
            String id=text(input.get("restore"));
            state=entries.stream().filter(e->e.revision().equals(id)).findFirst().orElseThrow(Settings::conflict).state();
        }else state=patch(head.state(),input);
        checkProfiles(state);
        var warnings=validation.validate(state);
        var changes=diff(head.state(),state);
        boolean pending=!diff(config.active,state).isEmpty();
        if(changes.isEmpty())return new Preview("",changes,warnings,pending);
        String id=Depot.randomToken();
        synchronized(tickets){
            Instant now=Instant.now();
            tickets.values().removeIf(t->!t.expires().isAfter(now));
            if(tickets.size()>=64)throw new ResponseStatusException(TOO_MANY_REQUESTS,"Zu viele offene Vorschauen.");
            tickets.put(id,new Ticket(session,head.revision(),now.plusSeconds(600),state,changes));
        }
        return new Preview(id,changes,warnings,pending);
    }

    @PostMapping(value="/apply",consumes="application/json")
    @Transactional(rollbackFor=IOException.class)
    View apply(@RequestAttribute Access.User user,HttpServletRequest request) throws IOException {
        String session=session(request,user);
        var input=JsonInput.body(request);
        only(input,"ticket");
        String id=text(input.path("ticket"));
        require(!id.isBlank(),"Vorschau fehlt.");
        Ticket ticket;
        synchronized(tickets){
            ticket=tickets.get(id);
            if(ticket==null || !ticket.session().equals(session))throw conflict();
            tickets.remove(id);
        }
        user.lockAdmin(c.db);
        synchronized(config){
            if(!ticket.expires().isAfter(Instant.now()) ||
                    !config.entries().getFirst().revision().equals(ticket.revision()))throw conflict();
            checkProfiles(ticket.state());
            validation.validate(ticket.state());
            var entry=new Entry(UUID.randomUUID().toString(),Instant.now().toString(),user.name(),
                    ticket.changes().stream().map(Change::field).toList(),ticket.state());
            c.log(user.name(),"SETTINGS","",entry.revision());
            try{config.save(ticket.revision(),entry);}
            catch(IOException e){throw new ResponseStatusException(INTERNAL_SERVER_ERROR,"Konfiguration konnte nicht gespeichert werden.");}
            return view();
        }
    }
}
