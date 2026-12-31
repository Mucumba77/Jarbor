package dev.jarbor.configuration;

import dev.jarbor.shared.AccountPrincipal;
import dev.jarbor.shared.AdminOnly;
import tools.jackson.databind.JsonNode;
import java.io.IOException;
import java.time.Instant;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import static dev.jarbor.shared.Inputs.require;
import static dev.jarbor.configuration.InstanceConfig.*;
import static dev.jarbor.configuration.SettingsValidation.*;
import static org.springframework.http.HttpStatus.*;

@Service
class Settings {
    private final Connections connections;
    private final SettingsCommit commit;
    private final InstanceConfig config;
    private final SettingsReferences references;
    private final SettingsValidation validation;
    private final Map<String,Ticket> tickets=new HashMap<>();
    private record Ticket(String session,String revision,Instant expires,State state,List<Change> changes){}
    record Values(Map<String,String> values,boolean hasSecret,List<SettingsCertificates.Profile> certificates){}
    record History(String revision,String time,String actor,List<String> fields){}
    record View(String revision,boolean pending,Values active,Values saved,Set<String> locked,
                boolean https,Instant tlsExpires,List<String> groups,List<String> repositories,List<History> history){}
    record Change(String field,String before,String after){}
    record Preview(String ticket,List<Change> changes,List<String> warnings,boolean pending){}

    Settings(SettingsReferences references,Connections connections,SettingsCommit commit,InstanceConfig config){
        this.connections=connections;
        this.commit=commit;
        this.config=config;
        this.references=references;
        validation=new SettingsValidation(config,connections);
    }

    private boolean secret(State state){
        return config.env.containsKey(SECRET)?!config.env.get(SECRET).isBlank():!state.cipher().isEmpty();
    }
    private Values describe(State state){
        return new Values(config.values(state),secret(state),SettingsCertificates.profiles(connections,state));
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
    private View view(List<Entry> entries,SettingsReferences.Options options){
        var head=entries.getFirst();
        var active=describe(config.active);
        boolean pending=!diff(config.active,head.state()).isEmpty();
        return new View(head.revision(),pending,active,pending?describe(head.state()):active,config.locked,
                config.server.https(),config.server.expires,
                options.groups(),options.repositories(),
                entries.stream().map(e->new History(e.revision(),e.time(),e.actor(),e.fields())).toList());
    }
    @AdminOnly
    View get(AccountPrincipal user){
        user.admin();
        return view(config.entries(),references.options());
    }

    private static String text(JsonNode node){
        require(node.isString(),"Textfeld fehlt oder ist ungültig.");
        return node.stringValue();
    }
    private static void only(JsonNode obj,String... names){
        var allowed=Set.of(names);
        obj.propertyNames().forEach(k->require(allowed.contains(k),"Unbekanntes Feld."));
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
        changes.properties().forEach(pair->{
            String key=pair.getKey();
            require(!config.locked.contains(key),"Vorgabe aus der Dienstumgebung kann hier nicht geändert werden.");
            overrides.put(key,normalize(key,text(pair.getValue())));
        });
        if(input.has("addCertificates")){
            var added=input.get("addCertificates");
            require(added.isObject() && added.size()<=16,"Höchstens 16 Zertifikatsprofile angeben.");
            var reserved=new TreeSet<>(String.CASE_INSENSITIVE_ORDER);
            reserved.addAll(connections.certificates());
            reserved.addAll(certs.keySet());
            added.properties().forEach(pair->{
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
            cipher=secret.isEmpty()?"":connections.seal(secret,context(values));
        }else if(values.get(ISSUER).isEmpty() && !config.locked.contains(SECRET))cipher="";
        return new State(overrides,certs,cipher);
    }

    private void checkProfiles(State state){
        // A rollback must not substitute a different trust anchor for a live profile.
        var external=connections.externalProfiles();
        for(var e:state.certificates().entrySet()){
            String name=e.getKey();
            String active=config.active.certificates().get(name);
            if(e.getValue().equals(active))continue;
            require(active==null && external.stream().noneMatch(n->n.equalsIgnoreCase(name)),
                    "Das Zertifikatsprofil ist bereits anderweitig belegt.");
            require(!name.equals(config.env.get(PROFILE)),"Das Profil ist für die Dienstumgebung reserviert.");
        }
    }

    @AdminOnly
    Preview preview(AccountPrincipal user,String session,JsonNode input) throws IOException {
        user.admin();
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
        var warnings=validation.validate(state,references.dependencies());
        var changes=diff(head.state(),state);
        boolean pending=!diff(config.active,state).isEmpty();
        if(changes.isEmpty())return new Preview("",changes,warnings,pending);
        String id=InstanceFiles.randomToken();
        synchronized(tickets){
            Instant now=Instant.now();
            tickets.values().removeIf(t->!t.expires().isAfter(now));
            if(tickets.size()>=64)throw new ResponseStatusException(TOO_MANY_REQUESTS,"Zu viele offene Vorschauen.");
            tickets.put(id,new Ticket(session,head.revision(),now.plusSeconds(600),state,changes));
        }
        return new Preview(id,changes,warnings,pending);
    }

    @AdminOnly
    View apply(AccountPrincipal user,String session,JsonNode input) throws IOException {
        user.admin();
        only(input,"ticket");
        String id=text(input.path("ticket"));
        require(!id.isBlank(),"Vorschau fehlt.");
        Ticket ticket;
        synchronized(tickets){
            ticket=tickets.get(id);
            if(ticket==null || !ticket.session().equals(session))throw conflict();
            tickets.remove(id);
        }
        var entry=new Entry(UUID.randomUUID().toString(),Instant.now().toString(),user.getName(),
                ticket.changes().stream().map(Change::field).toList(),ticket.state());
        return commit.apply(user,ticket.revision(),entry,()->{
            if(!ticket.expires().isAfter(Instant.now()) ||
                    !config.entries().getFirst().revision().equals(ticket.revision()))throw conflict();
            checkProfiles(ticket.state());
            var current=references.dependencies();
            validation.validate(ticket.state(),current);
            return view(config.withEntry(entry),current.options());
        });
    }
}
