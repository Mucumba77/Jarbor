package dev.jarbor.webhooks;

import dev.jarbor.configuration.Connections;
import dev.jarbor.repositories.Catalog;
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
import dev.jarbor.webhooks.internal.persistence.EventStore;
import dev.jarbor.webhooks.internal.persistence.EventStore.Job;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import static java.nio.charset.StandardCharsets.UTF_8;

@Component
class WebhookSender {
    private final Webhooks hooks;
    private final Connections connections;
    private final EventStore events;
    private final WebhookDispatch queue;
    private final Set<UUID> running=ConcurrentHashMap.newKeySet();
    private final ExecutorService executor=Executors.newVirtualThreadPerTaskExecutor();

    WebhookSender(EventStore events,WebhookDispatch queue,Webhooks hooks,Catalog catalog){
        this.hooks=hooks;
        connections=catalog.connections;
        this.events=events;
        this.queue=queue;
    }

    private record Result(Integer status,String error,boolean retry){}

    static String signature(String secret,long timestamp,UUID id,String body){
        try{
            var mac=Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(UTF_8),"HmacSHA256"));
            return "sha256="+HexFormat.of().formatHex(mac.doFinal((timestamp+"."+id+"."+body).getBytes(UTF_8)));
        }catch(GeneralSecurityException ex){throw new IllegalStateException(ex);}
    }

    private Result send(Job job) throws InterruptedException {
        try{
            URI uri=hooks.endpoint(job.url());
            connections.checkAddress(uri);
            var builder=HttpClient.newBuilder().proxy(HttpClient.Builder.NO_PROXY)
                    .followRedirects(HttpClient.Redirect.NEVER).version(HttpClient.Version.HTTP_1_1)
                    .connectTimeout(Duration.ofSeconds(4));
            if(!job.certificate().isEmpty()) builder.sslContext(connections.trust(job.certificate()));
            var context=Webhooks.context(job.hook(),job.repo(),job.url(),job.certificate());
            String key=connections.openSecret(job.credential(),context);
            long now=Instant.now().getEpochSecond();
            var request=HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(8))
                    .header("Content-Type","application/json")
                    .header("X-Jarbor-Event-Id",job.id().toString())
                    .header("X-Jarbor-Timestamp",Long.toString(now))
                    .header("X-Jarbor-Signature",signature(key,now,job.id(),job.body()))
                    .POST(HttpRequest.BodyPublishers.ofString(job.body(),UTF_8)).build();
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
            int attempts=job.attempts()+1;
            boolean retry=result.retry && attempts<3;
            String state=result.error.isEmpty()?"delivered":retry?"pending":"failed";
            Integer delay=retry?(attempts==1?5:30):null;
            events.finish(job.id(),job.lease(),attempts,state,result.status,result.error,delay);
        }catch(InterruptedException ex){
            Thread.currentThread().interrupt(); // Recover the lease on restart.
        }catch(RuntimeException ex){
            System.getLogger("Jarbor").log(System.Logger.Level.WARNING,"Webhook-Auftrag konnte nicht abgeschlossen werden: "+job.id());
        }
    }

    @Scheduled(initialDelay=1500,fixedDelay=500)
    void dispatch(){
        // One independent sender per configured destination. A slow endpoint must
        // not block other pipelines, the scheduler, or accumulate tasks in memory.
        for(var target:queue.ready()){
            var id=target.hook();
            if(!running.add(id)) continue;
            executor.execute(()->{
                try{
                    while(!Thread.currentThread().isInterrupted() && !executor.isShutdown()){
                        var job=queue.claim(target);
                        if(job.isEmpty()) return;
                        deliver(job.get());
                    }
                }finally{running.remove(id);}
            });
        }
    }
    @Scheduled(initialDelay=60000,fixedDelay=3600000)
    void expire(){
        events.expire();
    }
    @PreDestroy void close(){executor.shutdownNow();}
}
