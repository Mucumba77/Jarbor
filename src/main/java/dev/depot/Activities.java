package dev.depot;

import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import java.util.stream.Collectors;
import java.util.regex.Pattern;
import org.springframework.http.*;
import org.springframework.transaction.annotation.*;
import org.springframework.util.MultiValueMap;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static dev.depot.Catalog.require;
import static java.util.Map.entry;
import static dev.depot.HistoryFilters.*;

@RestController
@RequestMapping("/api/v1/activities")
@Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
class Activities {
    private static final int EXPORT_LIMIT=10_000;
    private static final Set<String> FILTERS=Set.of("q","repo","actor","action","path","from","to");
    private static final Set<String> PUBLIC_ACTIONS=Set.of("CACHE","UPLOAD","COPY","MOVE","DELETE_ARTIFACT","RESTORE","PROPERTIES");
    private static final Map<String,String> LABELS=Map.ofEntries(
        entry("SETTINGS","Systemeinstellungen gespeichert"),
        entry("UPLOAD","Hochgeladen"),
        entry("CACHE","Gespeichert"),
        entry("CREATE_REPO","Repository angelegt"),
        entry("OFFLINE","Nur Cache"),
        entry("ONLINE","Proxy aktiviert"),
        entry("CREATE_TOKEN","Token erstellt"),
        entry("REVOKE_TOKEN","Token widerrufen"),
        entry("CREATE_USER","Benutzer angelegt"),
        entry("DELETE_USER","Benutzer gelöscht"),
        entry("CHANGE_PASSWORD","Passwort geändert"),
        entry("UPDATE_REPO","Repository geändert"),
        entry("DELETE_REPO","Repository gelöscht"),
        entry("ENABLE","Aktiviert"),
        entry("DISABLE","Deaktiviert"),
        entry("CREATE_GROUP","Gruppe angelegt"),
        entry("UPDATE_GROUP","Gruppe geändert"),
        entry("DELETE_GROUP","Gruppe gelöscht"),
        entry("GRANT","Freigabe erteilt"),
        entry("REVOKE","Freigabe widerrufen"),
        entry("UPDATE_ROLE","Rolle geändert"),
        entry("COPY","Kopiert"),
        entry("MOVE","Verschoben"),
        entry("DELETE_ARTIFACT","In den Papierkorb verschoben"),
        entry("RESTORE","Wiederhergestellt"),
        entry("UPDATE_METADATA","Metadaten aktualisiert"),
        entry("QUOTA","Speicherquote geändert"),
        entry("RETENTION","Aufbewahrung geändert"),
        entry("PURGE","Papierkorb bereinigt"),
        entry("CLEANUP","Binärspeicher bereinigt"),
        entry("INTEGRITY_START","Integritätsprüfung gestartet"),
        entry("INTEGRITY_SCHEDULE","Prüfplan geändert"),
        entry("INTEGRITY_MISSED","Geplante Integritätsprüfung ausgefallen"),
        entry("INTEGRITY_CANCEL","Abbruch der Integritätsprüfung angefordert"),
        entry("INTEGRITY_END","Integritätsprüfung beendet"),
        entry("REPAIR_REQUEST","Objektreparatur bestätigt"),
        entry("REPAIR_OBJECT","Binärobjekt repariert"),
        entry("REPAIR_FAILED","Objektreparatur fehlgeschlagen"),
        entry("REPAIR_UNCONFIRMED","Objekt ersetzt, Abschluss unbestätigt"),
        entry("BACKUP","Sicherung erstellt"),
        entry("VERIFY_BACKUP","Sicherung geprüft"),
        entry("RESTORE_BACKUP","Sicherung wiederhergestellt"),
        entry("BACKUP_SCHEDULE","Sicherungsplan geändert"),
        entry("BACKUP_FAILED","Sicherungsauftrag fehlgeschlagen"),
        entry("MONITOR_SETTINGS","Monitoring-Grenzwerte geändert"),
        entry("PAUSE_INDEX","POM-Index pausiert"),
        entry("RESUME_INDEX","POM-Index fortgesetzt"),
        entry("CREATE_WEBHOOK","Webhook eingerichtet"),
        entry("PAUSE_WEBHOOK","Webhook pausiert"),
        entry("RESUME_WEBHOOK","Webhook aktiviert"),
        entry("DELETE_WEBHOOK","Webhook entfernt"),
        entry("TEST_WEBHOOK","Testereignis angefordert"),
        entry("RETRY_WEBHOOK","Erneute Zustellung angefordert"),
        entry("ACK_ALERT","Meldung quittiert"),
        entry("PUBLISH_BUILD","Build registriert"),
        entry("SCAN_BUILD","Prüfbericht übernommen"),
        entry("BLOCK_RELEASE","Freigabe gesperrt"),
        entry("UNBLOCK_RELEASE","Manuelle Sperre aufgehoben"),
        entry("OIDC_LOGIN","Firmenkonto angemeldet"),
        entry("OIDC_REVOKE","Firmenzugriff entzogen"),
        entry("PROMOTE_BUILD","Build freigegeben"),
        entry("PROPERTIES","Eigenschaften geändert"));
    private static final Map<String,String> FILE_LABELS=PUBLIC_ACTIONS.stream()
            .collect(Collectors.toUnmodifiableMap(k->k,LABELS::get));

    private final Catalog c;
    Activities(Catalog c){this.c=c;}

    record Event(String id,Instant time,String actor,String action,String repo,String path){}
    record Page(List<Event> items,String next,Map<String,String> actions){}

    // Share the permission predicate with the legacy overview. A reused key denotes a new repository.
    static String visible(Catalog c,Access.User user,List<Object> args){
        if(user.role().equals("admin"))return "true";
        args.addAll(PUBLIC_ACTIONS);
        return "action in ("+String.join(",",Collections.nCopies(PUBLIC_ACTIONS.size(),"?"))+") and "+
                c.visible(null,args,user.rights())+
                " and not exists (select 1 from events old where old.action='DELETE_REPO' and old.repo=events.repo and old.id>events.id)";
    }

    private Page search(Access.User user,MultiValueMap<String,String> params,boolean export){
        params.forEach((key,values)->require(values.size()==1 && (FILTERS.contains(key) ||
                !export && (key.equals("before")||key.equals("limit"))),"Unbekannter oder mehrfach angegebener Filter."));
        var fields=params.toSingleValueMap();
        long limit=export?EXPORT_LIMIT:positive(fields.getOrDefault("limit","30"),"limit");
        require(export||limit<=100,"Es sind höchstens 100 Einträge pro Seite möglich.");
        var labels=user.role().equals("admin")?LABELS:FILE_LABELS;
        var args=new ArrayList<Object>();
        String where=visible(c,user,args);
        if(fields.containsKey("before")){
            where+=" and id<?";
            args.add(positive(fields.get("before"),"before"));
        }
        String repo=text(fields,"repo",63);
        if(!repo.isEmpty()){
            require(repo.matches("[a-z][a-z0-9-]*"),"Ungültiger Repository-Schlüssel.");
            where+=" and repo=?";
            args.add(repo);
        }
        String path=text(fields,"path",1500);
        if(!path.isEmpty()){
            where+=" and path=?";
            args.add(path);
        }
        String action=text(fields,"action",64);
        if(!action.isEmpty()){
            require(LABELS.containsKey(action),"Unbekannte Aktion.");
            where+=" and action=?";
            args.add(action);
        }
        String actor=text(fields,"actor",128).strip();
        if(!actor.isEmpty()){
            where+=" and strpos(lower(actor),lower(?))>0";
            args.add(actor);
        }
        Instant start=instant(text(fields,"from",48)),end=instant(text(fields,"to",48));
        require(start==null||end==null||start.isBefore(end),"Das Ende muss nach dem Beginn liegen.");
        if(start!=null){where+=" and time>=?";args.add(Timestamp.from(start));}
        if(end!=null){where+=" and time<?";args.add(Timestamp.from(end));}
        String q=text(fields,"q",511).strip().toLowerCase(Locale.ROOT);
        if(!q.isEmpty()){
            where+=" and (strpos(lower(actor),?)>0 or strpos(lower(path),?)>0 or strpos(lower(action),?)>0 or strpos(lower(repo),?)>0";
            args.addAll(Collections.nCopies(4,q));
            for(var label:labels.entrySet()){
                if(label.getValue().toLowerCase(Locale.ROOT).contains(q)){
                    where+=" or action=?";
                    args.add(label.getKey());
                }
            }
            where+=")";
        }
        args.add(limit+1);
        var rows=c.db.query("select id,time,actor,action,repo,path from events where "+where+" order by id desc limit ?",
                (r,i)->new Event(r.getString(1),r.getTimestamp(2).toInstant(),r.getString(3),
                        r.getString(4),r.getString(5),r.getString(6)),args.toArray());
        if(rows.size()<=limit)return new Page(rows,null,labels);
        if(export)throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE,
                "Mehr als 10.000 Treffer. Bitte Zeitraum oder Filter für den Export eingrenzen.");
        var items=rows.subList(0,(int)limit);
        return new Page(items,items.getLast().id(),labels);
    }

    @GetMapping
    Page list(@RequestAttribute Access.User user,@RequestParam MultiValueMap<String,String> params){
        return search(user,params,false);
    }

    private static final Pattern INVISIBLE=Pattern.compile("[\\p{Cc}\\p{Cf}\\p{Zl}\\p{Zp}]");
    static String cell(String value){
        String clean=INVISIBLE.matcher(value).replaceAll(" ");
        int offset=0;
        while(offset<clean.length() && Character.isSpaceChar(clean.charAt(offset)))offset++;
        int first=offset<clean.length()?clean.codePointAt(offset):0;
        String prefix="=+-@＝＋－＠".indexOf(first)>=0?"'":"";
        return "\""+prefix+clean.replace("\"","\"\"")+"\"";
    }

    @GetMapping("/export.csv")
    ResponseEntity<byte[]> export(@RequestAttribute Access.User user,@RequestParam MultiValueMap<String,String> params){
        user.admin();
        var rows=search(user,params,true).items();
        var csv=new StringBuilder("\ufeff\"ID\";\"Zeitpunkt (UTC)\";\"Aktion\";\"Repository\";\"Ziel\";\"Ausgeführt von\"\r\n");
        for(var event:rows){
            csv.append(cell(event.id())).append(';').append(cell(event.time().toString())).append(';')
                    .append(cell(event.action())).append(';').append(cell(event.repo())).append(';')
                    .append(cell(event.path())).append(';').append(cell(event.actor())).append("\r\n");
        }
        return ResponseEntity.ok().contentType(new MediaType("text","csv",StandardCharsets.UTF_8))
                .header(HttpHeaders.CONTENT_DISPOSITION,"attachment; filename=\"depot-aktivitaeten.csv\"")
                .body(csv.toString().getBytes(StandardCharsets.UTF_8));
    }
}
