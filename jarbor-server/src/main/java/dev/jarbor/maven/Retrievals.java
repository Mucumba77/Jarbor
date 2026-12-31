package dev.jarbor.maven;

import dev.jarbor.shared.Inputs;
import dev.jarbor.maven.internal.persistence.RetrievalQueries;
import dev.jarbor.maven.internal.persistence.RetrievalStore;
import dev.jarbor.identity.Access;
import tools.jackson.databind.JsonNode;
import java.time.Instant;
import java.util.*;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.util.MultiValueMap;
import org.springframework.web.server.ResponseStatusException;
import static dev.jarbor.shared.Inputs.require;
import static dev.jarbor.audit.HistoryFilters.*;

@Service
public class Retrievals {
    public static final int DAYS=30, MAX_ENTRIES=100_000;
    public static final int WINDOW_MINUTES=60, SLOW_THRESHOLD_MS=1000;
    private static final Set<String> FILTERS=Set.of("requestId","q","actor","method","repo","source",
            "path","status","outcome","from","to","before","limit");
    private static final Set<String> OUTCOMES=Set.of("LOCAL","CACHE","OFFLINE","REMOTE","STALE","MERGED","MISS","DENIED","ERROR");
    private final RetrievalStore store;
    Retrievals(RetrievalStore store){this.store=store;}

    public record Slow(UUID requestId,Instant time,String repo,String method,int status,long durationMs,String outcome){}
    public record Metrics(long requests,long slowCount,long hits,long remote,long offline,long stale,List<Slow> slow){}

    public Metrics performance(){return store.performance();}

    record Entry(String id,UUID requestId,Instant time,String actor,String identity,String method,String repo,
                 boolean virtual,String path,String checksum,int status,long durationMs,String source,
                 String outcome,String rule,String sha256,boolean stale,JsonNode steps){}
    record Page(List<Entry> items,String next,int retentionDays,int maxEntries){}

    // One statement after resolution. No transaction or connection held during a network transfer.
    void record(Resolution trace,String requestId,int status){
        try{
            long duration=Math.max(0,System.nanoTime()-trace.start)/1_000_000;
            store.append(new RetrievalStore.Capture(UUID.fromString(requestId),trace.time,trace.actor,trace.identity,
                    trace.method,trace.repo,trace.virtual,trace.path,trace.checksum,status,duration,trace.source,
                    trace.outcome(status),trace.rule,trace.sha256,trace.stale,
                    Inputs.json.writeValueAsString(trace.sources()),Inputs.json.writeValueAsString(trace.steps)),
                    MAX_ENTRIES);
        }catch(RuntimeException failure){
            // Keep client input and database diagnostics out of this warning.
            LoggerFactory.getLogger(Retrievals.class).warn("Abrufdiagnose nicht gespeichert ({})",failure.getClass().getSimpleName());
        }
    }

    @Scheduled(fixedDelay=3600000)
    void expire(){store.expire();}

    private static Entry entry(RetrievalQueries.Row r){
        try{
            return new Entry(r.id().toString(),r.requestId(),r.time(),r.actor(),r.identity(),r.method(),r.repo(),
                    r.virtual(),r.path(),r.checksum(),r.status(),r.durationMs(),r.source(),r.outcome(),r.rule(),
                    r.sha256(),r.stale(),Inputs.json.readTree(r.steps()));
        }catch(tools.jackson.core.JacksonException e){
            throw new IllegalStateException("Abrufdiagnose nicht lesbar.");
        }
    }

    static UUID uuid(String text){
        require(text.matches("(?i)[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}"),"Ungültige Vorgangs-ID.");
        return UUID.fromString(text);
    }

    private static String key(Map<String,String> fields,String name){
        String key=text(fields,name,63);
        require(key.isEmpty()||key.matches("[a-z][a-z0-9-]*"),"Ungültiger Repository-Schlüssel.");
        return key;
    }

    Page list(Access.User user,MultiValueMap<String,String> params){
        user.admin();
        params.forEach((key,values)->require(values.size()==1 && FILTERS.contains(key),
                "Unbekannter oder mehrfach angegebener Filter."));
        var fields=params.toSingleValueMap();
        long limit=positive(fields.getOrDefault("limit","30"),"limit");
        require(limit<=100,"Es sind höchstens 100 Einträge pro Seite möglich.");
        Long before=fields.containsKey("before")?positive(fields.get("before"),"before"):null;
        String id=text(fields,"requestId",36);
        UUID requestId=id.isEmpty()?null:uuid(id);
        String repo=key(fields,"repo"),source=key(fields,"source");
        String path=text(fields,"path",1500);
        if(!path.isEmpty())path=Inputs.safePath(path);
        String method=text(fields,"method",4);
        require(method.isEmpty()||method.equals("GET")||method.equals("HEAD"),"GET oder HEAD auswählen.");
        String status=text(fields,"status",3);
        require(status.isEmpty()||status.matches("[1-5][0-9]{2}"),"Ungültiger HTTP-Status.");
        String outcome=text(fields,"outcome",16);
        require(outcome.isEmpty()||OUTCOMES.contains(outcome),"Unbekanntes Abrufresultat.");
        String actor=text(fields,"actor",128).strip();
        Instant start=instant(text(fields,"from",48)),end=instant(text(fields,"to",48));
        require(start==null||end==null||start.isBefore(end),"Das Ende muss nach dem Beginn liegen.");
        String q=text(fields,"q",511).strip().toLowerCase(Locale.ROOT);
        var filter=new RetrievalQueries.Filter(before,requestId,repo,source,path,method,
                status.isEmpty()?null:Integer.valueOf(status),outcome,actor,start,end,q);
        var rows=store.search(filter,(int)limit+1);
        var items=rows.stream().limit(limit).map(Retrievals::entry).toList();
        return new Page(items,rows.size()>limit?items.getLast().id():null,DAYS,MAX_ENTRIES);
    }

    Entry export(Access.User user,String requestId){
        user.admin();
        return store.byRequest(uuid(requestId)).map(Retrievals::entry)
                .orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"Abruf nicht gefunden."));
    }
}
