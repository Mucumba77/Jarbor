package dev.jarbor.webhooks.internal.persistence;

import dev.jarbor.configuration.WebhookReferences;
import dev.jarbor.repositories.RepositoryWebhooks;
import java.time.Instant;
import java.util.*;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.Repository;
import org.springframework.transaction.annotation.*;

public interface WebhookStore extends Repository<WebhookEntity,UUID>,WebhookReferences,RepositoryWebhooks {
    record Target(String repo,boolean enabled,String url){}
    record Overview(UUID id,String name,String repo,String url,String certificate,boolean enabled,
                    UUID eventId,String kind,String path,Instant created,String state,Integer attempts,
                    Instant due,Integer status,String error){}

    @Override @Query("select count(h)>0 from WebhookEntity h")
    boolean hasWebhooks();

    @Override @Query("select exists(select 1 from WebhookEntity h where h.repo=:key)")
    boolean hasWebhookForRepository(String key);

    @Override @Query("select distinct h.certificate from WebhookEntity h where h.certificate<>''")
    List<String> certificates();

    @Override @Query("select h.url from WebhookEntity h")
    List<String> urls();

    // Serialize the global 20-destination limit, including concurrent creation of the first hook.
    @Transactional(propagation=Propagation.MANDATORY)
    @Modifying @NativeQuery("lock table webhooks in share row exclusive mode")
    void lockCreation();

    long count();

    @Transactional(propagation=Propagation.MANDATORY)
    @Modifying
    @Query("""
            insert into WebhookEntity (id,name,repo,url,certificate,credential,enabled)
            values (:id,:name,:repo,:url,:certificate,:credential,true)
            on conflict (repo,url) do nothing
            """)
    int create(UUID id,String name,String repo,String url,String certificate,String credential);

    // Keep an explicit PostgreSQL FOR UPDATE on the narrow, credential-free projection.
    @Transactional(propagation=Propagation.MANDATORY)
    @NativeQuery("select repo,enabled,url from webhooks where id=:id for update")
    Optional<Target> lock(UUID id);

    @Transactional(propagation=Propagation.MANDATORY)
    @Modifying @Query("update WebhookEntity h set h.enabled=:enabled where h.id=:id and h.enabled<>:enabled")
    int toggle(UUID id,boolean enabled);

    @Transactional(propagation=Propagation.MANDATORY)
    @Modifying @Query("delete from WebhookEntity h where h.id=:id")
    int remove(UUID id);

    // Concurrent publications can read the same destinations. A pause or deletion waits for commit.
    @Transactional(propagation=Propagation.MANDATORY)
    @Lock(jakarta.persistence.LockModeType.PESSIMISTIC_READ)
    @Query("select h.id from WebhookEntity h where h.enabled and h.repo=:repo order by h.id")
    List<UUID> subscribers(String repo);

    // Include empty histories and limit each hook separately. Never select credentials or payloads.
    @Query("""
            select new dev.jarbor.webhooks.internal.persistence.WebhookStore$Overview(
                h.id,h.name,h.repo,h.url,h.certificate,h.enabled,
                d.eventId,d.kind,d.path,d.created,d.state,d.attempts,d.due,d.status,d.error)
            from WebhookEntity h
            left join lateral (
                select e.id as eventId,e.kind as kind,e.path as path,e.created as created,
                       e.state as state,e.attempts as attempts,e.due as due,e.status as status,e.error as error
                from WebhookEventEntity e
                where e.hook=h.id and e.created>timestampadd(day,-30,offset_datetime)
                order by e.created desc,e.id desc limit 50
            ) d on true
            order by lower(h.name),h.id,d.created desc,d.eventId desc
            """)
    List<Overview> overview();
}
