package dev.jarbor.operations;

import dev.jarbor.maven.MavenTransfer;
import dev.jarbor.repositories.RepositoryRemoved;
import org.springframework.transaction.event.TransactionalEventListener;
import jakarta.servlet.*;
import jakarta.servlet.http.*;
import java.io.IOException;
import java.time.Instant;
import java.util.*;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/** In-memory counters. Never retain a request, URI, response body or exception. */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE+10)
public class Traffic extends OncePerRequestFilter {
    private static final Set<String> METHODS=Set.of("GET","HEAD","PUT","DELETE","POST","OPTIONS","PATCH");
    record Error(Instant time,String requestId,String area,String method,int status,String repo,String message,long durationMs){}
    record Minute(Instant time,long requests,long errors4xx,long errors5xx){}
    record Snapshot(Map<String,Long> totals,Map<UUID,Map<String,Long>> repositories,List<Minute> series,List<Error> errors){}
    private static class Counts {
        long requests,errors4xx,errors5xx,downloads,uploads,sentBytes,receivedBytes;
        void add(int status,MavenTransfer route){
            requests++;
            if(status>=500) errors5xx++;
            else if(status>=400) errors4xx++;
            else if(status>=200 && status<300 && route!=null){
                if(route.sent()>=0){downloads++;sentBytes+=route.sent();}
                if(route.received()>=0){uploads++;receivedBytes+=route.received();}
            }
        }
        Map<String,Long> data(){
            return Map.of("requests",requests,"errors4xx",errors4xx,"errors5xx",errors5xx,
                    "downloads",downloads,"uploads",uploads,"sentBytes",sentBytes,"receivedBytes",receivedBytes);
        }
    }
    private final Counts all=new Counts();
    private final Map<UUID,Counts> repos=new HashMap<>();
    private final NavigableMap<Long,Counts> minutes=new TreeMap<>();
    record Window(long requests,long failures){}
    private final NavigableMap<Long,Counts> seconds=new TreeMap<>();
    private final Deque<Error> errors=new ArrayDeque<>();

    @Override protected boolean shouldNotFilter(HttpServletRequest req){
        String path=req.getRequestURI();
        return !(path.startsWith("/api/v1/") || path.startsWith("/artifactory/"))
                || path.equals("/api/v1/monitoring") || path.startsWith("/api/v1/monitoring/")
                || path.startsWith("/api/v1/health/");
    }

    @Override protected void doFilterInternal(HttpServletRequest req,HttpServletResponse res,FilterChain chain)
            throws ServletException, IOException {
        long start=System.nanoTime();
        boolean completed=false;
        try{
            chain.doFilter(req,res);
            completed=true;
        }finally{
            String path=req.getRequestURI();
            String area=path.startsWith("/api/v1/auth/")?"auth":path.startsWith("/artifactory/")?"maven":"api";
            record(Instant.now(),MavenTransfer.from(req),completed?res.getStatus():500,
                    res.getHeader("X-Request-Id"),area,req.getMethod(),(System.nanoTime()-start)/1_000_000);
        }
    }

    synchronized void record(Instant now,MavenTransfer route,int status,String requestId,String area,String method,long duration){
        long second=now.getEpochSecond(), minute=second/60;
        all.add(status,route);
        if(route!=null) repos.computeIfAbsent(route.instance(),k->new Counts()).add(status,route);
        minutes.computeIfAbsent(minute,k->new Counts()).add(status,null);
        minutes.headMap(minute-59,false).clear();
        seconds.computeIfAbsent(second,k->new Counts()).add(status,null);
        seconds.headMap(second-299,false).clear();
        if(status>=400){
            errors.addFirst(new Error(now,requestId,area,METHODS.contains(method)?method:"OTHER",status,
                    route==null?"":route.key(),description(status),duration));
            if(errors.size()>200) errors.removeLast();
        }
    }
    synchronized Window recent(Instant now){
        long second=now.getEpochSecond();
        long requests=0,failures=0;
        for(var counts:seconds.subMap(second-299,true,second,true).values()){
            requests+=counts.requests;
            failures+=counts.errors5xx;
        }
        return new Window(requests,failures);
    }

    synchronized Map<String,Long> totals(){return all.data();}
    synchronized Snapshot snapshot(Instant now,Set<UUID> instances){
        var rows=new HashMap<UUID,Map<String,Long>>();
        for(var id:instances) rows.put(id,repos.getOrDefault(id,new Counts()).data());
        var series=new ArrayList<Minute>();
        long current=now.getEpochSecond()/60;
        for(long t=current-59;t<=current;t++){
            var c=minutes.getOrDefault(t,new Counts());
            series.add(new Minute(Instant.ofEpochSecond(t*60),c.requests,c.errors4xx,c.errors5xx));
        }
        return new Snapshot(all.data(),rows,series,List.copyOf(errors));
    }
    @TransactionalEventListener
    synchronized void forget(RepositoryRemoved event){repos.remove(event.instanceId());}

    private static String description(int status){
        return switch(status){
            case 400 -> "Ungültige Anfrage";
            case 401 -> "Anmeldung erforderlich oder abgelaufen";
            case 403 -> "Zugriff verweigert";
            case 404 -> "Ressource nicht gefunden";
            case 405 -> "Methode nicht erlaubt";
            case 409 -> "Konflikt mit dem aktuellen Stand";
            case 413 -> "Datei zu groß";
            case 429 -> "Zu viele Anfragen";
            case 502 -> "Fehler der Gegenstelle";
            case 503 -> "Dienst oder Repository nicht verfügbar";
            case 504 -> "Zeitüberschreitung der Gegenstelle";
            default -> status>=500?"Serverfehler":"Anfrage abgelehnt";
        };
    }
}
