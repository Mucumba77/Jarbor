package dev.jarbor.audit;

import dev.jarbor.audit.internal.persistence.AuditQueries;
import dev.jarbor.audit.internal.persistence.AuditQueries.Filter;
import dev.jarbor.identity.Access;
import dev.jarbor.repositories.Catalog;
import dev.jarbor.repositories.PathVisibility;
import java.time.Instant;
import java.util.*;
import java.util.stream.Collectors;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.*;
import org.springframework.util.MultiValueMap;
import org.springframework.web.server.ResponseStatusException;
import static dev.jarbor.shared.Inputs.require;
import static java.util.Map.entry;
import static dev.jarbor.audit.HistoryFilters.*;

@Service
@Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
public class AuditHistory {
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

    private final AuditQueries queries;
    private final Catalog catalog;

    AuditHistory(AuditQueries queries,Catalog catalog){
        this.queries=queries;
        this.catalog=catalog;
    }

    record Event(String id,Instant time,String actor,String action,String repo,String path){}
    record Page(List<Event> items,String next,Map<String,String> actions){}

    public record Recent(Instant time,String actor,String action,String repo,String path){}
    public record Origin(String actor,String action){}

    private AuditQueries.Visibility visibility(Access.User user){
        if(user.role().equals("admin"))return AuditQueries.Visibility.all();
        var paths=PathVisibility.physical(catalog.routes(),catalog.groups,null,user.rights());
        return new AuditQueries.Visibility(false,PUBLIC_ACTIONS,paths);
    }

    public List<Recent> recent(Access.User user){
        return queries.recent(visibility(user));
    }

    /** Called after the artifact was selected with the caller's current read permissions. */
    public Origin origin(String repo,String path){
        return queries.origin(repo,path);
    }

    Page list(Access.User user,MultiValueMap<String,String> params){
        return search(user,params,false);
    }

    List<Event> export(Access.User user,MultiValueMap<String,String> params){
        user.admin();
        return search(user,params,true).items();
    }

    private Page search(Access.User user,MultiValueMap<String,String> params,boolean export){
        params.forEach((key,values)->require(values.size()==1 && (FILTERS.contains(key) ||
                !export && (key.equals("before")||key.equals("limit"))),"Unbekannter oder mehrfach angegebener Filter."));
        var fields=params.toSingleValueMap();
        long limit=export?EXPORT_LIMIT:positive(fields.getOrDefault("limit","30"),"limit");
        require(export||limit<=100,"Es sind höchstens 100 Einträge pro Seite möglich.");
        var labels=user.role().equals("admin")?LABELS:FILE_LABELS;
        Long before=fields.containsKey("before")?positive(fields.get("before"),"before"):null;
        String repo=text(fields,"repo",63);
        require(repo.isEmpty() || repo.matches("[a-z][a-z0-9-]*"),"Ungültiger Repository-Schlüssel.");
        String path=text(fields,"path",1500);
        String action=text(fields,"action",64);
        require(action.isEmpty() || LABELS.containsKey(action),"Unbekannte Aktion.");
        String actor=text(fields,"actor",128).strip();
        Instant start=instant(text(fields,"from",48)),end=instant(text(fields,"to",48));
        require(start==null||end==null||start.isBefore(end),"Das Ende muss nach dem Beginn liegen.");
        String q=text(fields,"q",511).strip().toLowerCase(Locale.ROOT);
        var matches=labels.entrySet().stream().filter(e->!q.isEmpty() && e.getValue().toLowerCase(Locale.ROOT).contains(q))
                .map(Map.Entry::getKey).toList();
        var filter=new Filter(before,repo,path,action,actor,start,end,q,matches);
        var rows=queries.find(visibility(user),filter,(int)limit+1);
        if(export && rows.size()>limit)throw new ResponseStatusException(HttpStatus.CONTENT_TOO_LARGE,
                "Mehr als 10.000 Treffer. Bitte Zeitraum oder Filter für den Export eingrenzen.");
        var items=rows.stream().limit(limit)
                .map(r->new Event(r.id().toString(),r.time(),r.actor(),r.action(),r.repo(),r.path())).toList();
        return new Page(items,rows.size()>limit?items.getLast().id():null,labels);
    }
}
