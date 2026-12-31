package dev.jarbor.repositories.internal.persistence;

import dev.jarbor.repositories.Catalog.Repo;
import dev.jarbor.repositories.RepositoryInventory;
import dev.jarbor.repositories.RepositoryWebhooks;
import dev.jarbor.identity.DeploymentReferences;
import jakarta.persistence.EntityManager;
import java.util.*;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Repository
public class RepositoryPersistence {
    private final RepositoryStore repos;
    private final DeletedRepositoryStore deleted;
    private final RepositoryInventory inventory;
    private final RepositoryWebhooks hooks;
    private final DeploymentReferences deployments;
    private final EntityManager em;

    RepositoryPersistence(RepositoryStore repos,DeletedRepositoryStore deleted,RepositoryInventory inventory,
                          RepositoryWebhooks hooks,DeploymentReferences deployments,EntityManager em){
        this.repos=repos;
        this.deleted=deleted;
        this.inventory=inventory;
        this.hooks=hooks;
        this.deployments=deployments;
        this.em=em;
    }

    public List<Repo> list(){
        return repos.findAllProjectedByOrderByKeyAsc().stream().map(RepositoryRow::snapshot).toList();
    }
    public List<Repo> routes(){
        return repos.routes().stream().map(RepositoryRow::snapshot).toList();
    }
    private static ResponseStatusException missing(){
        return new ResponseStatusException(NOT_FOUND,"Repository nicht gefunden");
    }
    public Repo get(String key){
        var row=em.createQuery("""
                select new dev.jarbor.repositories.internal.persistence.RepositoryRow(
                    r.key,r.type,r.policy,r.url,r.members,r.offline,r.enabled,r.revision,r.settings,r.credential,r.instanceId)
                from RepositoryEntity r where r.key=:key
                """,RepositoryRow.class).setParameter("key",key).getSingleResultOrNull();
        if(row==null)throw missing();
        return row.snapshot();
    }
    public List<Repo> members(List<String> keys){
        if(keys.isEmpty())return List.of();
        if(keys.size()==1)return List.of(get(keys.getFirst()));
        var rows=new HashMap<String,RepositoryRow>();
        for(var row:repos.findAllProjectedByKeyIn(keys))rows.put(row.key(),row);
        // SQL IN does not preserve routing priority. A missing member must still fail before any transfer.
        return keys.stream().map(key->{
            var row=rows.get(key);
            if(row==null)throw missing();
            return row.snapshot();
        }).toList();
    }
    public boolean hasCredentials(){return repos.existsByCredentialNot("");}
    public List<String> releaseTargets(){return repos.releaseTargets();}
    public List<String> remoteUrls(){return repos.remoteUrls();}
    public List<String> certificates(){return repos.certificates();}
    public List<String> proxies(){return repos.proxies();}
    public UUID quotaRevision(String key){return repos.quotaRevision(key);}
    // The preflight needs one snapshot for both reads.
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public boolean exceedsQuota(String key,String replaced,long incoming){
        long limit=repos.quotaBytes(key).orElse(0L);
        return limit>0 && (incoming>limit || inventory.bytesExcept(key,replaced)>limit-incoming);
    }

    @Transactional(propagation=Propagation.MANDATORY)
    public long guard(Repo repo,boolean exclusive){
        var locked=exclusive?repos.lockExclusive(repo.key(),repo.instanceId(),repo.revision()):
                repos.lockShared(repo.key(),repo.instanceId(),repo.revision());
        return locked.orElseThrow(()->new ResponseStatusException(CONFLICT,"Repository wurde geändert. Bitte neu laden."));
    }

    @Transactional(propagation=Propagation.MANDATORY)
    public void lockCatalog(){repos.lockCatalog();}

    @Transactional(propagation=Propagation.MANDATORY)
    public void create(Repo draft){
        if(repos.existsById(draft.key()))throw new ResponseStatusException(CONFLICT,"Repository existiert bereits");
        long previous=deleted.findById(draft.key()).map(d->d.revision).orElse(0L);
        em.persist(new RepositoryEntity(draft,previous));
        em.flush();
    }

    @Transactional(propagation=Propagation.MANDATORY)
    public void edit(Repo draft){
        repos.getReferenceById(draft.key()).edit(draft);
        repos.flush();
    }

    @Transactional(propagation=Propagation.MANDATORY)
    public void toggle(String key,boolean enabled,boolean value){
        var entry=repos.findById(key).orElseThrow();
        if(enabled)entry.enabled=value;
        else entry.offline=value;
        entry.revision=Math.incrementExact(entry.revision);
        repos.flush();
    }

    @Transactional(propagation=Propagation.MANDATORY)
    public void quota(String key,long limit){
        var entry=repos.findById(key).orElseThrow();
        entry.quotaBytes=limit;
        entry.quotaRevision=UUID.randomUUID();
        repos.flush();
    }

    @Transactional(propagation=Propagation.MANDATORY)
    public void remove(Repo old){
        // The catalog and repository locks prevent new references while the owners are consulted.
        if(inventory.hasTrash(old.key()))throw new ResponseStatusException(CONFLICT,"Im Papierkorb liegen noch Dateien dieses Repositories.");
        if(old.count()>0)throw new ResponseStatusException(CONFLICT,"Nur leere Repositories können gelöscht werden.");
        if(hooks.hasWebhookForRepository(old.key()))throw new ResponseStatusException(CONFLICT,"Bitte zuerst die Webhooks dieses Repositories entfernen.");
        if(repos.member(old.key()))throw new ResponseStatusException(CONFLICT,"Repository ist Mitglied einer Gruppe.");
        if(deployments.hasDeploymentToken(old.key()))throw new ResponseStatusException(CONFLICT,"Aktiver Schreibzugang verweist auf dieses Repository.");
        deleted.save(new DeletedRepository(old.key(),old.revision()));
        repos.deleteById(old.key());
        repos.flush();
    }
}
