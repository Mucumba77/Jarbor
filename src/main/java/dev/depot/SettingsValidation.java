package dev.depot;

import com.fasterxml.jackson.databind.*;
import java.io.*;
import java.net.URI;
import java.util.*;
import static dev.depot.Catalog.require;
import static dev.depot.InstanceConfig.*;
import static org.springframework.http.HttpStatus.BAD_REQUEST;
import org.springframework.web.server.ResponseStatusException;

/** Validation is local. Preview never sends credentials or probes draft endpoints. */
final class SettingsValidation {
    private final Catalog c;
    private final InstanceConfig config;
    SettingsValidation(InstanceConfig config,Catalog c){this.config=config;this.c=c;}

    static List<String> list(String raw){
        return Arrays.stream(raw.split(",",-1)).map(String::strip).filter(s->!s.isEmpty()).distinct().toList();
    }
    static String normalize(String field,String input){
        require(FIELDS.contains(field),"Unbekannte Einstellung.");
        String s=input.strip();
        require(s.length()<=16384 && !s.contains("$"+"{") && !s.contains("#{") && !s.contains("-----BEGIN"),
                "Eingabe zu lang oder enthält unzulässige Daten.");
        if(field.equals("DEPOT_OIDC_GROUPS")){
            try{
                JsonNode map=Catalog.json.reader().with(DeserializationFeature.FAIL_ON_READING_DUP_TREE_KEY,
                        DeserializationFeature.FAIL_ON_TRAILING_TOKENS).readTree(s.isEmpty()?"{}":s);
                if(!map.isObject() || map.size()>100)throw new IOException();
                var entries=map.fields();
                while(entries.hasNext()){
                    var e=entries.next();
                    if(e.getKey().isBlank() || !e.getValue().isTextual() ||
                            !e.getValue().textValue().matches("[a-zA-Z0-9][a-zA-Z0-9._-]{2,39}"))throw new IOException();
                }
                return map.toString();
            }catch(IOException invalid){throw bad("Gruppen als JSON-Objekt mit eindeutigen Namen angeben.");}
        }
        require(s.chars().noneMatch(Character::isISOControl),"Steuerzeichen sind nicht erlaubt.");
        if(LISTS.contains(field)){
            var values=list(s);
            require(values.size()<=256 && (s.isEmpty() || s.split(",",-1).length==values.size()),
                    "Listen ohne leere oder doppelte Einträge angeben.");
            return String.join(",",values);
        }
        require(s.length()<=2048,"Eingabe ist zu lang.");
        return s;
    }
    static ResponseStatusException bad(String message){return new ResponseStatusException(BAD_REQUEST,message);}
    static void network(Map<String,String> values){
        for(String field:List.of("DEPOT_HOSTS","DEPOT_PRIVATE_HOSTS","DEPOT_WEBHOOK_HOSTS")){
            for(String target:list(values.get(field)))Webhooks.endpoint("https://"+target+"/",List.of(target));
        }
        var groups=list(values.get("DEPOT_PRIVATE_GROUPS"));
        require(!groups.isEmpty() && groups.stream().allMatch(g->g.matches("[a-zA-Z0-9_-]+([.][a-zA-Z0-9_-]+)*")),
                "Mindestens eine gültige interne Maven-Gruppe angeben.");
        for(String proxy:list(values.get("DEPOT_PROXIES"))){
            try{
                URI u=URI.create(proxy);
                require("http".equals(u.getScheme()) && u.getHost()!=null && u.getPort()>0 && u.getPort()<=65535 &&
                        u.getUserInfo()==null && u.getQuery()==null && u.getFragment()==null && u.getPath().isEmpty(),
                        "Proxy als http://host:port ohne Anmeldedaten angeben.");
            }catch(IllegalArgumentException e){throw bad("Proxy-Adresse prüfen.");}
        }
    }
    List<String> validate(State state){
        Map<String,String> values=config.values(state);
        var warnings=new ArrayList<String>();
        ServerConfig server;
        try{server=config.listener(state);}
        catch(IOException ex){throw bad("Bind-Adresse, Port und HTTPS prüfen. Außerhalb von Loopback ist HTTPS erforderlich.");}
        network(values);
        var targets=list(values.get("DEPOT_RELEASE_REPOS"));
        try{
            String days=values.get("DEPOT_SCAN_DAYS");
            require(days.matches("[1-9][0-9]{0,2}"),"Gültigkeit von 1 bis 365 Tagen angeben.");
            ReleaseChecks.validatePolicy(targets,list(values.get("DEPOT_DENIED_LICENSES")),Integer.parseInt(days));
        }catch(IllegalArgumentException e){throw bad("Freigabeziele, Lizenzkennungen und Gültigkeit (1 bis 365 Tage) prüfen.");}
        var active=config.values(config.active);
        var stored=config.values(config.entries().getFirst().state());
        for(String key:targets)if(!list(active.get("DEPOT_RELEASE_REPOS")).contains(key))
            require(c.db.queryForObject("select exists(select 1 from repos where key=? and type='local' and policy<>'snapshot')",
                    Boolean.class,key),"Für Freigaben ein vorhandenes lokales Repository für Releases auswählen.");
        var certs=new HashSet<>(c.connections.externalProfiles());
        certs.addAll(state.certificates().keySet());
        for(var e:state.certificates().entrySet())if(!e.getValue().equals(config.active.certificates().get(e.getKey())))
            SettingsCertificates.pem(e.getKey(),e.getValue());
        for(String name:c.db.queryForList("""
                select settings->>'certificate' from repos where coalesce(settings->>'certificate','')<>''
                union select certificate from webhooks where certificate<>''
                """,String.class)){
            require(certs.contains(name),"Ein benötigtes Zertifikat fehlt. Zuerst Quelle oder Webhook ändern.");
        }
        var proxies=list(values.get("DEPOT_PROXIES"));
        for(String p:c.db.queryForList("select settings->>'proxy' from repos where coalesce(settings->>'proxy','')<>''",String.class))
            require(proxies.contains(p),"Ein Proxy wird noch verwendet. Zuerst die Quelle ändern.");
        var hosts=list(values.get("DEPOT_HOSTS"));
        for(String url:c.db.queryForList("select url from repos where type='remote'",String.class)){
            var u=URI.create(url);
            if(!hosts.contains(u.getRawAuthority()) && !(u.getPort()==443 && hosts.contains(u.getHost()))){
                var previous=list(active.get("DEPOT_HOSTS"));
                require(!previous.contains(u.getRawAuthority()) && !(u.getPort()==443 && previous.contains(u.getHost())),
                        "Ein Maven-Ziel wird noch verwendet. Zuerst die Quelle ändern.");
                warnings.add("Eine vorhandene Maven-Quelle ist weiterhin nicht freigegeben.");
            }
        }
        for(String url:c.db.queryForList("select url from webhooks",String.class))
            require(list(values.get("DEPOT_WEBHOOK_HOSTS")).contains(URI.create(url).getRawAuthority()),
                    "Ein Webhook-Ziel wird noch verwendet.");
        if(!values.get(ISSUER).isEmpty()){
            require(values.get(PROFILE).isEmpty() || certs.contains(values.get(PROFILE)),"Zertifikat der Firmenanmeldung fehlt.");
            String secret=config.env.getOrDefault(SECRET,"");
            if(!config.env.containsKey(SECRET) && !state.cipher().isEmpty()){
                try{secret=c.connections.openSecret(state.cipher(),context(values));}
                catch(ResponseStatusException ex){throw bad("Client-Geheimnis für diesen Anbieter neu eintragen.");}
            }
            require(!secret.isBlank(),"Client-Geheimnis für die Firmenanmeldung erforderlich.");
            try{
                var mapping=Oidc.validate(server,values,true);
                var known=c.db.queryForList("select name from user_groups",String.class);
                require(known.containsAll(mapping.values()),"Für die Firmenanmeldung nur vorhandene lokale Gruppen auswählen.");
            }catch(IOException ex){throw bad("HTTPS-Issuer, Ursprung, Client-ID und Gruppenzuordnung prüfen.");}
            warnings.add("Firmenanmeldung lokal geprüft. Anmeldung beim Anbieter nach dem Neustart testen.");
        }
        if(!targets.containsAll(list(stored.get("DEPOT_RELEASE_REPOS"))) || !targets.containsAll(list(active.get("DEPOT_RELEASE_REPOS"))))
            warnings.add("Entfernte Freigabeziele erlauben nach dem Neustart wieder direkte Uploads gemäß den Benutzerrechten.");
        if(!list(values.get("DEPOT_PRIVATE_GROUPS")).containsAll(list(active.get("DEPOT_PRIVATE_GROUPS"))))
            warnings.add("Entfernte interne Maven-Gruppen können künftig bei externen Quellen angefragt werden.");
        if(!values.get("DEPOT_PRIVATE_HOSTS").equals(active.get("DEPOT_PRIVATE_HOSTS")))
            warnings.add("Die Freigabe interner Adressen ändert sich. Erreichbarkeit und Netzwerkzugriff separat prüfen.");
        if(!server.origin().equals(config.server.origin()))
            warnings.add("Geänderte Serveradresse nach dem Neustart. Bindung und Portbelegung vor Ort prüfen.");
        return List.copyOf(warnings);
    }
}
