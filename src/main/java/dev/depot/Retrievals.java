package dev.depot;

import com.fasterxml.jackson.databind.JsonNode;
import java.sql.*;
import java.time.Instant;
import java.util.*;
import org.slf4j.LoggerFactory;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.util.MultiValueMap;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static dev.depot.Catalog.require;
import static dev.depot.HistoryFilters.*;

@RestController
@RequestMapping("/api/v1/retrievals")
class Retrievals {
    static final int DAYS=30, MAX_ENTRIES=100_000;
    private static final String RETAINED="time >= now() - interval '"+DAYS+" days'";
    private static final String VISIBLE=RETAINED+" and id > (select coalesce(max(id),0)-"+MAX_ENTRIES+" from retrievals)";
    private static final Set<String> FILTERS=Set.of("requestId","q","actor","method","repo","source",
            "path","status","outcome","from","to","before","limit");
    private static final Set<String> OUTCOMES=Set.of("LOCAL","CACHE","OFFLINE","REMOTE","STALE","MERGED","MISS","DENIED","ERROR");
    private final JdbcTemplate db;
    Retrievals(JdbcTemplate db){this.db=db;}

    record Entry(String id,UUID requestId,Instant time,String actor,String identity,String method,String repo,
                 boolean virtual,String path,String checksum,int status,long durationMs,String source,
                 String outcome,String rule,String sha256,boolean stale,JsonNode steps){}
    record Page(List<Entry> items,String next,int retentionDays,int maxEntries){}

    // One statement after resolution. No transaction or connection held during a network transfer.
    void record(Resolution trace,String requestId,int status){
        try{
            long duration=Math.max(0,System.nanoTime()-trace.start)/1_000_000;
            db.update("""
                with added as (
                  insert into retrievals(request_id,time,actor,identity_kind,method,repo,virtual,path,checksum,
                                         status,duration_ms,source,outcome,rule,sha256,stale,sources,steps)
                  values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?::jsonb,?::jsonb) returning id
                )
                delete from retrievals where id=(select id-? from added)
                """,UUID.fromString(requestId),Timestamp.from(trace.time),trace.actor,trace.identity,trace.method,
                    trace.repo,trace.virtual,trace.path,trace.checksum,status,duration,trace.source,
                    trace.outcome(status),trace.rule,trace.sha256,trace.stale,
                    Catalog.json.valueToTree(trace.sources()).toString(),Catalog.json.valueToTree(trace.steps).toString(),
                    MAX_ENTRIES);
        }catch(RuntimeException failure){
            // No client input or JDBC diagnostic text in the application log.
            LoggerFactory.getLogger(Retrievals.class).warn("Abrufdiagnose nicht gespeichert ({})",failure.getClass().getSimpleName());
        }
    }

    @Scheduled(fixedDelay=3600000)
    void expire(){
        db.update("delete from retrievals where not ("+RETAINED+") or id <= (select max(id)-? from retrievals)",MAX_ENTRIES);
    }

    private static Entry row(ResultSet rs,int i)throws SQLException{
        try{
            return new Entry(rs.getString("id"),rs.getObject("request_id",UUID.class),
                    rs.getTimestamp("time").toInstant(),rs.getString("actor"),rs.getString("identity_kind"),
                    rs.getString("method"),rs.getString("repo"),rs.getBoolean("virtual"),rs.getString("path"),
                    rs.getString("checksum"),rs.getInt("status"),rs.getLong("duration_ms"),rs.getString("source"),
                    rs.getString("outcome"),rs.getString("rule"),rs.getString("sha256"),rs.getBoolean("stale"),
                    Catalog.json.readTree(rs.getString("steps")));
        }catch(com.fasterxml.jackson.core.JsonProcessingException e){
            throw new SQLException("Abrufdiagnose nicht lesbar.");
        }
    }

    static UUID uuid(String text){
        require(text.matches("(?i)[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}"),"Ungültige Vorgangs-ID.");
        return UUID.fromString(text);
    }

    @GetMapping
    Page list(@RequestAttribute Access.User user,@RequestParam MultiValueMap<String,String> params){
        user.admin();
        params.forEach((key,values)->require(values.size()==1 && FILTERS.contains(key),
                "Unbekannter oder mehrfach angegebener Filter."));
        var fields=params.toSingleValueMap();
        long limit=positive(fields.getOrDefault("limit","30"),"limit");
        require(limit<=100,"Es sind höchstens 100 Einträge pro Seite möglich.");
        var args=new ArrayList<Object>();
        String where=VISIBLE;
        if(fields.containsKey("before")){
            where+=" and id<?";
            args.add(positive(fields.get("before"),"before"));
        }
        String id=text(fields,"requestId",36);
        if(!id.isEmpty()){
            where+=" and request_id=?";
            args.add(uuid(id));
        }
        for(String name:List.of("repo","source")){
            String key=text(fields,name,63);
            if(key.isEmpty())continue;
            require(key.matches("[a-z][a-z0-9-]*"),"Ungültiger Repository-Schlüssel.");
            if(name.equals("repo")){
                where+=" and repo=?";
                args.add(key);
            }else{
                where+=" and sources @> ?::jsonb";
                args.add(Catalog.json.valueToTree(List.of(key)).toString());
            }
        }
        String path=text(fields,"path",1500);
        if(!path.isEmpty()){
            where+=" and path=?";
            args.add(Catalog.safePath(path));
        }
        String method=text(fields,"method",4);
        if(!method.isEmpty()){
            require(method.equals("GET")||method.equals("HEAD"),"GET oder HEAD auswählen.");
            where+=" and method=?";
            args.add(method);
        }
        String status=text(fields,"status",3);
        if(!status.isEmpty()){
            require(status.matches("[1-5][0-9]{2}"),"Ungültiger HTTP-Status.");
            where+=" and status=?";
            args.add(Integer.parseInt(status));
        }
        String outcome=text(fields,"outcome",16);
        if(!outcome.isEmpty()){
            require(OUTCOMES.contains(outcome),"Unbekanntes Abrufresultat.");
            where+=" and outcome=?";
            args.add(outcome);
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
            where+=" and (strpos(lower(actor),?)>0 or strpos(lower(path),?)>0 or strpos(request_id::text,?)>0"
                    +" or strpos(repo,?)>0 or exists(select 1 from jsonb_array_elements_text(sources) s(name) where strpos(s.name,?)>0))";
            args.addAll(Collections.nCopies(5,q));
        }
        args.add(limit+1);
        var rows=db.query("select * from retrievals where "+where+" order by id desc limit ?",Retrievals::row,args.toArray());
        if(rows.size()<=limit)return new Page(rows,null,DAYS,MAX_ENTRIES);
        var items=rows.subList(0,(int)limit);
        return new Page(items,items.getLast().id(),DAYS,MAX_ENTRIES);
    }

    @GetMapping("/{requestId}/export.json")
    ResponseEntity<Entry> export(@RequestAttribute Access.User user,@PathVariable String requestId){
        user.admin();
        var id=uuid(requestId);
        var row=db.query("select * from retrievals where request_id=? and "+VISIBLE,Retrievals::row,id)
                .stream().findFirst().orElseThrow(()->new ResponseStatusException(HttpStatus.NOT_FOUND,"Abruf nicht gefunden."));
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_JSON)
                .header(HttpHeaders.CONTENT_DISPOSITION,"attachment; filename=\"depot-abruf-"+id+".json\"").body(row);
    }
}
