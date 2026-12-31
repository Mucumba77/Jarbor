package dev.jarbor;

import org.springframework.stereotype.Service;
import dev.jarbor.audit.AuditHistory;
import dev.jarbor.identity.Access;
import dev.jarbor.repositories.Catalog;
import dev.jarbor.repositories.ReleasePolicy;
import java.util.*;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
class OverviewService {
    private final AuditHistory history;
    private final Catalog c;
    private final ReleasePolicy checks;
    OverviewService(AuditHistory history,Catalog c,ReleasePolicy checks){
        this.history=history;
        this.c=c;
        this.checks=checks;
    }

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    Map<String,Object> overview(Access.User user){
        boolean admin=user.role().equals("admin");
        var repositories=c.inventory(user.rights(),admin);
        var result=new LinkedHashMap<String,Object>(Map.of("name",user.name(),"role",user.role(),"repositories",repositories,
                "removable",repositories.stream().filter(r->r.local() && r.enabled() && user.remove(r.key(),null))
                        .map(Catalog.Repo::key).toList(),
                "writable",repositories.stream().filter(r->r.local() && r.enabled() && user.writable(r.key()) && !checks.protectedTarget(r.key()))
                        .map(Catalog.Repo::key).toList(),
                "proxies",admin?c.connections.proxies:List.of(),"certificates",admin?c.connections.certificates():List.of(),
                "privateGroups",c.groups,"allowedHosts",admin?c.hosts:List.of(),
                "events",history.recent(user)));
        var ids=new LinkedHashMap<String,UUID>();
        if(admin) for(var repo:repositories) ids.put(repo.key(),repo.instanceId());
        result.put("repositoryIds",ids);
        result.put("releaseProtected",repositories.stream().filter(r->r.local() && checks.protectedTarget(r.key()))
                .map(Catalog.Repo::key).toList());
        result.put("releaseWritable",repositories.stream().filter(r->r.local() && r.enabled() && user.writable(r.key())
                && checks.protectedTarget(r.key())).map(Catalog.Repo::key).toList());
        result.put("federated",user.tokenId()==null && user.name().startsWith("oidc:"));
        return result;
    }
}
