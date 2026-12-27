package dev.depot;

import jakarta.annotation.PreDestroy;
import java.io.IOException;
import java.net.*;
import java.net.http.*;
import java.security.GeneralSecurityException;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import static java.nio.charset.StandardCharsets.UTF_8;

@Component
class WebhookSender {
    private final Webhooks hooks;
    private final Connections connections;
    private final JdbcTemplate db;
    private final Set<UUID> running=ConcurrentHashMap.newKeySet();
    private final ExecutorService executor=Executors.newVirtualThreadPerTaskExecutor();

    WebhookSender(Webhooks hooks,Catalog catalog){
        this.hooks=hooks;
        connections=catalog.connections;
        db=catalog.db;
    }

    private record Job(UUID id,UUID lease,int attempts,String body,UUID hook,String repo,
                       String url,String certificate,String credential){}
    private record Result(Integer status,String error,boolean retry){}

    // Claim in one short, committed statement. A lost process leaves a lease, not
    // an open transaction. A late worker cannot overwrite another worker's result.
    private Optional<Job> claim(UUID hook){
        return db.query("""
                with ready as (
                  select e.id from webhook_events e join webhooks h on h.id=e.hook join repos r on r.key=h.repo
                  where h.id=? and h.enabled and r.enabled and e.due<=now() and e.created>now()-interval '30 days'
                  order by e.due,e.created,e.id limit 1 for update of e skip locked
                )
                update webhook_events e set state='sending',lease=gen_random_uuid(),due=now()+interval '60 seconds'
                from ready,webhooks h where e.id=ready.id and h.id=e.hook
                returning e.id,e.lease,e.attempts,e.payload,h.id,h.repo,h.url,h.certificate,h.credential
                """,(r,n)->new Job(r.getObject(1,UUID.class),r.getObject(2,UUID.class),r.getInt(3),
                r.getString(4),r.getObject(5,UUID.class),r.getString(6),r.getString(7),r.getString(8),r.getString(9)),
                hook).stream().findFirst();
    }

    static String signature(String secret,long timestamp,UUID id,String body){
        try{
            var mac=Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(UTF_8),"HmacSHA256"));
            return "sha256="+HexFormat.of().formatHex(mac.doFinal((timestamp+"."+id+"."+body).getBytes(UTF_8)));
        }catch(GeneralSecurityException ex){throw new IllegalStateException(ex);}
    }

    private Result send(Job job) throws InterruptedException {
        try{
            URI uri=hooks.endpoint(job.url);
            connections.checkAddress(uri);
            var builder=HttpClient.newBuilder().proxy(HttpClient.Builder.NO_PROXY)
                    .followRedirects(HttpClient.Redirect.NEVER).version(HttpClient.Version.HTTP_1_1)
                    .connectTimeout(Duration.ofSeconds(4));
            if(!job.certificate.isEmpty()) builder.sslContext(connections.trust(job.certificate));
            var context=Webhooks.context(job.hook,job.repo,job.url,job.certificate);
            String key=connections.openSecret(job.credential,context);
            long now=Instant.now().getEpochSecond();
            var request=HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(8))
                    .header("Content-Type","application/json")
                    .header("X-Jarbor-Event-Id",job.id.toString())
                    .header("X-Jarbor-Timestamp",Long.toString(now))
                    .header("X-Jarbor-Signature",signature(key,now,job.id,job.body))
                    .POST(HttpRequest.BodyPublishers.ofString(job.body,UTF_8)).build();
            // The status is enough. Never retain or present remote body/headers.
            try(var client=builder.build()){
                var response=client.send(request,HttpResponse.BodyHandlers.ofInputStream());
                try(var ignored=response.body()){
                    int code=response.statusCode();
                    if(code>=200 && code<300) return new Result(code,"",false);
                    return new Result(code,code>=300 && code<400?"Weiterleitung abgelehnt.":"HTTP "+code,
                            code==408 || code==429 || code>=500);
                }
            }
        }catch(ResponseStatusException|IllegalArgumentException ex){
            return new Result(null,"Ziel oder Schlüssel prüfen.",false);
        }catch(IOException ex){
            return new Result(null,"Verbindung oder TLS fehlgeschlagen.",true);
        }
    }

    private void deliver(Job job){
        try{
            Result result=send(job);
            int attempts=job.attempts+1;
            boolean retry=result.retry && attempts<3;
            String state=result.error.isEmpty()?"delivered":retry?"pending":"failed";
            db.update("""
                    update webhook_events set state=?,attempts=?,status=?,error=?,lease=null,
                    due=case when ? then now()+make_interval(secs=>?) else null end
                    where id=? and lease=?
                    """,state,attempts,result.status,result.error,retry,attempts==1?5:30,job.id,job.lease);
        }catch(InterruptedException ex){
            Thread.currentThread().interrupt(); // Recover the lease on restart.
        }catch(RuntimeException ex){
            System.getLogger("Jarbor").log(System.Logger.Level.WARNING,"Webhook-Auftrag konnte nicht abgeschlossen werden: "+job.id);
        }
    }

    @Scheduled(initialDelay=1500,fixedDelay=500)
    void dispatch(){
        // One independent sender per configured destination. A slow endpoint must
        // not block other pipelines, the scheduler, or accumulate tasks in memory.
        var ready=db.queryForList("""
                select h.id from webhooks h join repos r on r.key=h.repo
                where h.enabled and r.enabled and exists (select 1 from webhook_events e
                    where e.hook=h.id and e.due<=now() and e.created>now()-interval '30 days')
                """,UUID.class);
        for(var id:ready){
            if(!running.add(id)) continue;
            executor.execute(()->{
                try{
                    while(!Thread.currentThread().isInterrupted() && !executor.isShutdown()){
                        var job=claim(id);
                        if(job.isEmpty()) return;
                        deliver(job.get());
                    }
                }finally{running.remove(id);}
            });
        }
    }
    @Scheduled(initialDelay=60000,fixedDelay=3600000)
    void expire(){
        db.update("delete from webhook_events where created<=now()-interval '30 days'");
    }
    @PreDestroy void close(){executor.shutdownNow();}
}
