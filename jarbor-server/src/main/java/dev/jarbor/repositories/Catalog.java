package dev.jarbor.repositories;

import dev.jarbor.artifactmodel.ArtifactPath;
import dev.jarbor.configuration.Connections;
import dev.jarbor.identity.Rights;
import com.fasterxml.jackson.annotation.*;
import static dev.jarbor.shared.Inputs.require;
import java.net.URI;
import dev.jarbor.shared.AuditTrail;
import dev.jarbor.repositories.RepositoryInventory.Totals;
import dev.jarbor.repositories.internal.persistence.RepositoryPersistence;
import java.util.*;
import dev.jarbor.shared.DepotProperties;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Service
public class Catalog {
    public record Repo(String key,String type,String policy,String url,List<String> members,boolean offline,long count,long bytes,
                boolean enabled,long revision,@JsonUnwrapped RepoOptions options,
                @JsonIgnore String credential,@JsonIgnore UUID instanceId) implements Connections.Target {
        @JsonProperty("hasSecret") public boolean hasSecret(){return !credential.isEmpty();}
        public String context(){return String.join("\n",key,url,options.auth(),options.username());}
        Repo counted(Totals totals){
            return new Repo(key,type,policy,url,members,offline,totals.count(),totals.bytes(),enabled,revision,options,credential,instanceId);
        }
        Repo publicView(Rights rights,long visibleCount,long visibleBytes){
            return new Repo(key,type,policy,url,members.stream().filter(rights::visible).toList(),offline,
                    visibleCount,visibleBytes,enabled,revision,options.publicView(),"",instanceId);
        }
        public void checkEnabled(){
            if(!enabled) throw new ResponseStatusException(SERVICE_UNAVAILABLE,"Repository ist deaktiviert");
        }
        public boolean local(){return type.equals("local");}
        public boolean remote(){return type.equals("remote");}
        public boolean virtual(){return type.equals("virtual");}
    }
    private final RepositoryPersistence store;
    private final RepositoryInventory artifacts;
    private final AuditTrail audit;
    public final RepositoryConfiguration configuration;
    public final Connections connections;
    public final List<String> hosts,groups;
    @Autowired
    Catalog(RepositoryPersistence store,RepositoryInventory artifacts,AuditTrail audit,
            RepositoryConfiguration configuration,DepotProperties settings,Connections connections){
        this(store,artifacts,audit,configuration,settings.hosts(),settings.privateGroups(),connections);
    }

    public Catalog(RepositoryPersistence store,RepositoryInventory artifacts,AuditTrail audit,RepositoryConfiguration configuration,
                   List<String> hosts,List<String> groups,Connections connections){
        this.connections=connections;
        this.store=store;
        this.artifacts=artifacts;
        this.audit=audit;
        this.configuration=configuration;
        this.hosts=hosts;
        this.groups=groups;
        if(groups.isEmpty() || groups.stream().anyMatch(g->!g.matches("[a-zA-Z0-9_-]+([.][a-zA-Z0-9_-]+)*")))
            throw new IllegalArgumentException("DEPOT_PRIVATE_GROUPS");
    }
    public static boolean acceptsVersion(Catalog.Repo repo,String path){
        return (ArtifactPath.metadata(path) && !ArtifactPath.snapshot(path)) || repo.policy().equals("mixed") ||
                ArtifactPath.snapshot(path)==repo.policy().equals("snapshot");
    }

    public boolean internal(String path){
        return groups.stream().map(g->g.replace('.','/')).anyMatch(g->path.startsWith(g+"/")||path.equals(g));
    }
    public List<Repo> list(boolean counts){
        var rows=store.list();
        if(!counts)return rows;
        var totals=artifacts.totals(null);
        return rows.stream().map(r->r.counted(totals.getOrDefault(r.key,Totals.EMPTY))).toList();
    }
    public List<Repo> routes(){return store.routes();}
    public List<Repo> members(Repo target,Rights rights){
        return store.members(target.members().stream().filter(rights::visible).toList());
    }
    public Repo get(String key){return get(key,false);}
    public Repo get(String key,boolean counts){
        var row=store.get(key);
        return counts?row.counted(artifacts.totals(key).getOrDefault(key,Totals.EMPTY)):row;
    }
    // Quotas have a separate revision. The returned limit is current only while this row stays locked.
    public long guard(Repo repo,boolean exclusive){return store.guard(repo,exclusive);}
    public boolean exceedsLockedQuota(String key,long limit){return limit>0 && artifacts.bytesExcept(key,"")>limit;}
    public UUID quotaRevision(String key){return store.quotaRevision(key);}
    public boolean exceedsQuota(String key,String replaced,long incoming){return store.exceedsQuota(key,replaced,incoming);}

    public List<Repo> inventory(Rights rights,boolean admin){
        if(admin) return list(true);
        var rows=store.list();
        var totals=artifacts.visibleTotals(PathVisibility.physical(rows,groups,null,rights));
        return rows.stream().filter(r->rights.visible(r.key)).map(r->{
            var count=totals.getOrDefault(r.key,Totals.EMPTY);
            return r.publicView(rights,count.count(),count.bytes());
        }).toList();
    }

    public URI endpoint(String url){
        URI uri;
        try { uri=URI.create(url); } catch (RuntimeException e) { throw new ResponseStatusException(BAD_REQUEST,"Ungültige URL"); }
        require("https".equals(uri.getScheme()) && uri.getHost()!=null && url.length()<=2048 &&
                (hosts.contains(uri.getRawAuthority()) || (uri.getPort()==443 && hosts.contains(uri.getHost()))) &&
                uri.getRawUserInfo()==null && uri.getRawFragment()==null && uri.getRawQuery()==null &&
                uri.getPort()<=65535 && uri.getPort()!=0 && uri.getRawPath().matches("[a-zA-Z0-9_+@.~/\\-]*") &&
                !Arrays.asList(uri.getPath().split("/")).contains("..") && uri.normalize().equals(uri),
                "Nur freigegebene HTTPS-Quellen ohne Zugangsdaten sind zulässig");
        return uri;
    }
    public void log(String actor,String action,String repo,String path){
        audit.log(actor,action,repo,path);
    }
}
