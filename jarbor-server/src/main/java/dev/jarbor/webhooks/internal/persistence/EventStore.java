package dev.jarbor.webhooks.internal.persistence;

import java.time.Instant;
import java.util.*;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.Repository;
import org.springframework.transaction.annotation.*;

public interface EventStore extends Repository<WebhookEventEntity,UUID> {
    record Job(UUID id,UUID lease,int attempts,String body,UUID hook,String repo,
               String url,String certificate,String credential){
        @Override public String toString(){return "Job[id="+id+", hook="+hook+", attempts="+attempts+"]";}
    }

    @Transactional(propagation=Propagation.MANDATORY)
    @Modifying
    @Query("""
            insert into WebhookEventEntity (id,hook,kind,path,created,payload)
            values (:id,:hook,:kind,:path,:created,:payload)
            """)
    void enqueue(UUID id,UUID hook,String kind,String path,Instant created,String payload);

    @Transactional(propagation=Propagation.MANDATORY)
    @Modifying
    @Query("""
            update WebhookEventEntity e set e.attempts=0,e.state='pending',e.due=instant,e.status=null,e.error=''
            where e.hook=:hook and e.id=:id and e.state in ('delivered','failed')
              and e.created>timestampadd(day,-30,offset_datetime)
            """)
    int retry(UUID hook,UUID id);

    @Query("""
            select count(e)>0 from WebhookEventEntity e where e.hook=:hook and e.id=:id
              and e.created>timestampadd(day,-30,offset_datetime)
            """)
    boolean recent(UUID hook,UUID id);

    record Destination(UUID hook,String repo){}
    @Query("""
            select new dev.jarbor.webhooks.internal.persistence.EventStore$Destination(h.id,h.repo)
            from WebhookEntity h where h.enabled and exists (select 1 from WebhookEventEntity e
                where e.hook=h.id and e.due<=instant and e.created>timestampadd(day,-30,offset_datetime))
            """)
    List<Destination> due();

    // PostgreSQL SKIP LOCKED + UPDATE RETURNING atomically claim one event and its credential.
    // WebhookDispatch holds the repository lock for this exact key until the lease commits.
    // The lock can take longer than a lease. Start the clock at this statement, not at transaction start.
    @Transactional(propagation=Propagation.MANDATORY)
    @NativeQuery("""
            with ready as (
              select e.id from webhook_events e join webhooks h on h.id=e.hook
              where h.id=:hook and h.repo=:repo and h.enabled and e.due<=statement_timestamp()
                and e.created>statement_timestamp()-interval '30 days'
              order by e.due,e.created,e.id limit 1 for update of e skip locked
            )
            update webhook_events e set state='sending',lease=gen_random_uuid(),due=statement_timestamp()+interval '60 seconds'
            from ready,webhooks h where e.id=ready.id and h.id=e.hook
            returning e.id,e.lease,e.attempts,e.payload as body,h.id as hook,h.repo,h.url,h.certificate,h.credential
            """)
    Optional<Job> claim(UUID hook,String repo);

    @Transactional
    @Modifying
    @Query("""
            update WebhookEventEntity e set e.state=:state,e.attempts=:attempts,e.status=:status,e.error=:error,
                e.lease=null,e.due=timestampadd(second,:delay,instant)
            where e.id=:id and e.lease=:lease
            """)
    int finish(UUID id,UUID lease,int attempts,String state,Integer status,String error,Integer delay);

    @Transactional
    @Modifying @Query("delete from WebhookEventEntity e where e.created<=timestampadd(day,-30,offset_datetime)")
    int expire();
}
