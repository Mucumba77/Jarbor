package dev.jarbor.webhooks;

import dev.jarbor.artifacts.ArtifactPublication;
import dev.jarbor.artifacts.ArtifactInventory;
import dev.jarbor.webhooks.internal.persistence.EventStore.Destination;
import dev.jarbor.artifacts.Storage;
import dev.jarbor.artifacts.internal.persistence.ArtifactPersistence;
import dev.jarbor.webhooks.internal.persistence.EventStore;
import dev.jarbor.webhooks.internal.persistence.WebhookStore;
import jakarta.persistence.EntityManagerFactory;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.orm.jpa.JpaTransactionManager;
import org.springframework.transaction.IllegalTransactionStateException;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

/** PostgreSQL contract of the webhook stores in OrphanRetention's disposable Flyway cluster. */
public final class WebhookJpa {
    private static final String REPO="libs-release-local",OTHER="libs-snapshot-local";
    private static final String URL="https://qa.invalid/events",CERT="qa.pem",CREDENTIAL="fixture";
    private static final String PATH="org/qa/demo/1/demo-1.jar",KIND="artifact.deployed";
    private static final String BODY="{ \"message\": \"Grüße\", \"n\": 1 }\n";
    private final UUID hook=UUID.randomUUID(),sibling=UUID.randomUUID(),foreign=UUID.randomUUID();
    private final JdbcTemplate db;
    private final WebhookStore hooks;
    private final EventStore events;
    private final Webhooks listener;
    private final WebhookDispatch dispatch;
    private final TransactionTemplate tx,peer;
    private final Statistics stats;

    private WebhookJpa(AnnotationConfigApplicationContext context){
        db=context.getBean(JdbcTemplate.class);
        hooks=context.getBean(WebhookStore.class);
        events=context.getBean(EventStore.class);
        listener=context.getBean(Webhooks.class);
        dispatch=context.getBean(WebhookDispatch.class);
        stats=context.getBean(EntityManagerFactory.class).unwrap(SessionFactory.class).getStatistics();
        var manager=context.getBean(JpaTransactionManager.class);
        tx=new TransactionTemplate(manager);
        peer=new TransactionTemplate(manager);
        peer.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    }

    private static void check(boolean ok,String message){
        if(!ok)throw new AssertionError(message);
    }

    private Instant now(){return db.queryForObject("select now()",Timestamp.class).toInstant();}

    private void create(){
        hooks.lockCreation();
        check(db.queryForObject("""
                select exists(select 1 from pg_locks where pid=pg_backend_pid() and granted
                    and relation='webhooks'::regclass and mode='ShareRowExclusiveLock')
                """,Boolean.class),"Serialize webhook count and creation");
        check(hooks.create(hook,"Beta",REPO,URL,CERT,CREDENTIAL)==1,"New hook");
    }

    public static void registerListener(AnnotationConfigApplicationContext context){
        context.registerBean(Webhooks.class,()->new Webhooks(context.getBean(WebhookStore.class),
                context.getBean(EventStore.class),context.getBean(ArtifactInventory.class),List.of()));
        context.registerBean(WebhookDispatch.class);
    }

    private List<UUID> ready(){
        return dispatch.ready().stream().map(Destination::hook).toList();
    }

    private void publication(AnnotationConfigApplicationContext context){
        var files=context.getBean(ArtifactPersistence.class);
        var item=new Storage.Item(REPO,PATH,12,"a".repeat(64),"b".repeat(40),"c".repeat(32),"d".repeat(128),Instant.EPOCH);
        var published=new ArtifactPublication(REPO,PATH,item.sha256(),item.size());
        try{
            context.publishEvent(published);
            throw new AssertionError("Publication without upload transaction");
        }catch(IllegalTransactionStateException expected){ /* synchronous listener */ }
        tx.executeWithoutResult(status->create());
        try{
            tx.executeWithoutResult(status->{
                status.setRollbackOnly();
                context.publishEvent(published);
                check(files.publish(item,false)==1,"Publish artifact in same transaction as webhook");
                context.publishEvent(published);
                var rows=hooks.overview();
                check(ready().equals(List.of(hook)) && rows.size()==1 && KIND.equals(rows.getFirst().kind()),
                        "Identical redeployment schedules no duplicate");
                peer.executeWithoutResult(other->check(hooks.hasWebhooks() && files.find(REPO,PATH)==null &&
                        db.queryForObject("select count(*) from webhook_events where hook=?",Long.class,hook)==0,
                        "Only the previously committed destination is visible to another connection"));
            });
            check(files.find(REPO,PATH)==null && hooks.hasWebhooks() &&
                    db.queryForObject("select count(*) from webhook_events",Long.class)==0,
                    "Rollback must discard the artifact and its notification together");
        }finally{
            tx.executeWithoutResult(status->hooks.remove(hook));
        }
    }

    private void subscriptions(){
        create();
        check(hooks.create(UUID.randomUUID(),"Duplicate",REPO,URL,CERT,CREDENTIAL)==0,
                "Duplicate destination must not abort the transaction");
        check(hooks.create(sibling,"alpha",REPO,URL+"/two","paused.pem","other")==1 &&
                hooks.create(foreign,"Gamma",OTHER,URL,"",CREDENTIAL)==1 && hooks.count()==3,
                "Destination uniqueness is scoped to the repository");
        String old="a".repeat(64),fresh="b".repeat(64);
        var ids=db.queryForList("select id from webhooks where repo=? order by id",UUID.class,REPO);
        check(listener.subscribers(REPO,PATH,fresh).equals(ids),"Stable subscriber lock order");
        db.update("""
                insert into artifacts(repo,path,size,sha256,sha1,md5,sha512)
                values(?,?,12,?,'','','')
                """,REPO,PATH,old);
        check(listener.subscribers(REPO,PATH,old).isEmpty() && listener.subscribers(REPO,PATH,fresh).equals(ids),
                "Only equivalent re-deployments are suppressed");
        check(hooks.toggle(sibling,false)==1 && hooks.toggle(sibling,false)==0 &&
                !hooks.lock(sibling).orElseThrow().enabled() && listener.subscribers(REPO,PATH,fresh).equals(List.of(hook)),
                "Idempotent pause and immediate visibility");
        check(Set.copyOf(hooks.urls()).equals(Set.of(URL,URL+"/two")) &&
                Set.copyOf(hooks.certificates()).equals(Set.of(CERT,"paused.pem")),
                "Configuration retains paused URLs and profiles but excludes system trust");
        events.enqueue(UUID.randomUUID(),hook,KIND,PATH,now(),BODY);
        check(ready().equals(List.of(hook)),"Enqueued event visible in upload transaction");
    }

    private void history(){
        create();
        hooks.create(sibling,"alpha",REPO,URL+"/two","","other");
        db.update("""
                insert into webhook_events(id,hook,kind,path,created,payload)
                select cast(lpad(to_hex(n),32,'0') as uuid),?,'webhook.test','',now(),'{}'
                from generate_series(1,52) n
                """,hook);
        var boundary=UUID.randomUUID();
        var inside=UUID.randomUUID();
        db.update("""
                insert into webhook_events(id,hook,kind,path,created,payload,state,attempts,due,status,error)
                values(?,?,'webhook.test','',now()-interval '30 days','{}','failed',3,null,503,'HTTP 503'),
                      (?,?,'webhook.test','',now()-interval '30 days'+interval '1 microsecond','{}','failed',3,null,503,'HTTP 503')
                """,boundary,sibling,inside,sibling);
        stats.clear();
        var rows=hooks.overview();
        check(stats.getPrepareStatementCount()==1 && rows.size()==51,"Bounded history per hook without N+1");
        var first=rows.getFirst();
        check(first.id().equals(sibling) && first.eventId().equals(inside) && first.attempts()==3 &&
                first.status()==503 && first.due()==null && first.error().equals("HTTP 503"),
                "Case-insensitive hook order and strict retention boundary");
        check(rows.get(1).eventId().equals(new UUID(0,52)) && rows.getLast().eventId().equals(new UUID(0,3)),
                "Newest 50 events, UUID tie-breaker");
        check(!events.recent(sibling,boundary) && events.retry(sibling,boundary)==0 &&
                events.recent(sibling,inside) && events.retry(hook,inside)==0 && !events.recent(hook,inside),
                "Retry must respect age and hook ownership");
        check(events.expire()==1 && events.retry(sibling,inside)==1 && events.retry(sibling,inside)==0,
                "Expire exact boundary, retry failed only once");
        check(hooks.remove(sibling)==1 && hooks.lock(sibling).isEmpty() &&
                db.queryForObject("select count(*) from webhook_events where hook=?",Long.class,sibling)==0,
                "Delete hook cascades to deliveries");
    }

    private void delivery(){
        create();
        var empty=hooks.overview().getFirst();
        check(empty.id().equals(hook) && empty.eventId()==null && empty.attempts()==null,"Hook without events");
        var id=UUID.randomUUID();
        var now=now();
        events.enqueue(id,hook,KIND,PATH,now,BODY);
        var row=hooks.overview().getFirst();
        check(row.eventId().equals(id) && row.created().equals(now) && row.due().equals(now) &&
                row.state().equals("pending") && row.attempts()==0 && row.status()==null,"Database queue defaults");
        var polled=dispatch.ready().getFirst();
        check(polled.equals(new Destination(hook,REPO)),"Poll identifies the owning repository");
        check(dispatch.claim(new Destination(hook,OTHER)).isEmpty(),"A lease cannot use a different enabled repository");
        hooks.toggle(hook,false);
        check(ready().isEmpty() && dispatch.claim(new Destination(hook,REPO)).isEmpty(),"Paused destination");
        hooks.toggle(hook,true);
        db.update("update repos set enabled=false where key=?",REPO);
        check(ready().isEmpty() && dispatch.claim(polled).isEmpty(),"Repository disabled between poll and claim");
        db.update("update repos set enabled=true where key=?",REPO);
        // Model a job becoming due after the transaction began, as during a repository lock wait.
        db.update("update webhook_events set due=statement_timestamp() where id=?",id);
        var earliest=db.queryForObject("select statement_timestamp()+interval '60 seconds'",Timestamp.class);
        stats.clear();
        var job=dispatch.claim(new Destination(hook,REPO)).orElseThrow();
        var latest=db.queryForObject("select statement_timestamp()+interval '60 seconds'",Timestamp.class);
        check(stats.getPrepareStatementCount()==2 && job.id().equals(id) && job.hook().equals(hook) &&
                job.lease()!=null && job.attempts()==0 && job.body().equals(BODY) && job.repo().equals(REPO) &&
                job.url().equals(URL) && job.certificate().equals(CERT) && job.credential().equals(CREDENTIAL),
                "One repository lock plus atomic claim preserves exact UTF-8 payload and destination");
        check(ready().isEmpty() && dispatch.claim(new Destination(hook,REPO)).isEmpty() && events.retry(hook,id)==0 &&
                db.queryForObject("select state='sending' and due between ? and ? from webhook_events where id=?",
                        Boolean.class,earliest,latest,id),"Full 60-second lease from claim time must suppress competing delivery");
        db.update("update webhook_events set due=now() where id=?",id);
        var recovered=dispatch.claim(new Destination(hook,REPO)).orElseThrow();
        check(!job.lease().equals(recovered.lease()) && events.finish(id,job.lease(),1,"delivered",204,"",null)==0,
                "Late sender must not overwrite a recovered lease");
        check(events.finish(id,recovered.lease(),1,"pending",503,"HTTP 503",5)==1 &&
                ready().isEmpty() && hooks.overview().getFirst().due().equals(now.plusSeconds(5)),
                "Retry after five seconds");
        db.update("update webhook_events set due=now() where id=?",id);
        var retry=dispatch.claim(new Destination(hook,REPO)).orElseThrow();
        check(retry.attempts()==1 && retry.body().equals(BODY) && events.finish(id,retry.lease(),2,"delivered",204,"",null)==1 &&
                events.finish(id,retry.lease(),2,"failed",null,"late",null)==0,"Terminal delivery clears lease");
        check(events.retry(hook,id)==1 && db.queryForObject("""
                select state='pending' and attempts=0 and status is null and error='' and due=now()
                    and lease is null and payload=? from webhook_events where id=?
                """,Boolean.class,BODY,id),"Manual retry resets result and retains the signed body");
    }

    private void competingSenders(){
        var first=new UUID(0,1);
        var second=new UUID(0,2);
        // Two separate connections need committed jobs, removed with their parent in finally.
        tx.executeWithoutResult(status->{
            create();
            hooks.toggle(hook,false);
            events.enqueue(first,hook,KIND,PATH,now(),BODY);
            events.enqueue(second,hook,KIND,PATH,now(),BODY);
        });
        try{
            check(hooks.hasWebhooks(),"Startup without transaction must detect a paused destination");
            tx.executeWithoutResult(status->check(hooks.toggle(hook,true)==1,"Resume destination"));
            tx.executeWithoutResult(status->{
                check(listener.subscribers(REPO,PATH,"a".repeat(64)).equals(List.of(hook)),"Active subscriber");
                peer.executeWithoutResult(other->{
                    check(db.queryForList("select id from webhooks where id=? for share skip locked",UUID.class,hook)
                            .equals(List.of(hook)),"Concurrent upload may share the hook lock");
                    check(db.queryForList("select id from webhooks where id=? for update skip locked",UUID.class,hook)
                            .isEmpty(),"Upload keeps the destination stable until commit");
                });
            });
            tx.executeWithoutResult(status->{
                check(hooks.lock(hook).orElseThrow().enabled(),"Administrative lock");
                peer.executeWithoutResult(other->check(
                        db.queryForList("select id from webhooks where id=? for share skip locked",UUID.class,hook).isEmpty(),
                        "Administrative edit excludes concurrent subscribers"));
            });
            tx.executeWithoutResult(status->{
                status.setRollbackOnly();
                check(dispatch.claim(new Destination(hook,REPO)).orElseThrow().id().equals(first),"Claim order for tied timestamps");
                peer.executeWithoutResult(other->{
                    db.execute("set local lock_timeout='2s'");
                    check(db.queryForList("select key from repos where key=? for update skip locked",String.class,REPO)
                            .isEmpty(),"A lease holds the repository enablement lock until commit");
                    check(dispatch.claim(new Destination(hook,REPO)).orElseThrow().id().equals(second),"Skip a job held by another sender");
                });
            });
            var job=dispatch.claim(new Destination(hook,REPO)).orElseThrow();
            check(job.id().equals(first) && dispatch.claim(new Destination(hook,REPO)).isEmpty(),
                    "Rollback releases the first job, peer and standalone claims commit independently");
            check(events.finish(first,job.lease(),1,"failed",null,"TLS",null)==1 &&
                    db.queryForObject("select state='failed' and status is null and due is null from webhook_events where id=?",
                            Boolean.class,first),"Standalone failure with nullable HTTP status commits");
        }finally{
            db.update("delete from webhooks where id=?",hook);
        }
        check(!hooks.hasWebhooks(),"Startup after deletion");
    }

    public static void verify(AnnotationConfigApplicationContext context){
        if(!"1".equals(System.getenv("DEPOT_QA_FIXTURE")))throw new IllegalStateException("QA fixture required");
        var test=new WebhookJpa(context);
        check(test.db.queryForObject("select count(*) from webhooks",Long.class)==0,"Empty hook fixture required");
        try{
            test.hooks.lockCreation();
            throw new AssertionError("Creation lock outside transaction");
        }catch(IllegalTransactionStateException expected){ /* requires the administrative transaction */ }
        try{
            test.events.claim(test.hook,REPO);
            throw new AssertionError("Raw claim outside a repository-guarded transaction");
        }catch(IllegalTransactionStateException expected){ /* the dispatch service owns this transaction */ }
        for(Runnable scenario:List.<Runnable>of(test::subscriptions,test::history,test::delivery)){
            test.tx.executeWithoutResult(status->{status.setRollbackOnly();scenario.run();});
            check(test.db.queryForObject("select count(*) from webhooks",Long.class)==0 &&
                    test.db.queryForObject("select count(*) from webhook_events",Long.class)==0,"Hook and event rollback");
        }
        test.publication(context);
        test.competingSenders();
        System.out.println("Webhook JPA: subscriptions, history, retention, retries, lease recovery, SKIP LOCKED and rollback passed");
    }
}
