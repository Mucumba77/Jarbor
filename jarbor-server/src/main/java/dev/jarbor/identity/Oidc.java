package dev.jarbor.identity;

import dev.jarbor.shared.AuditTrail;
import dev.jarbor.configuration.Connections;
import dev.jarbor.configuration.InstanceConfig;
import dev.jarbor.configuration.InstanceFiles;
import dev.jarbor.configuration.OidcSettings;
import dev.jarbor.identity.internal.persistence.IdentityPersistence;
import java.io.*;
import java.time.*;
import java.util.*;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.stereotype.Service;

/** Single explicitly configured provider. Browser credentials never become Maven credentials. */
@Service
class Oidc {
    static final String CALLBACK="/api/v1/auth/oidc/callback";
    private final IdentityPersistence store;
    private final OidcClient oauth;
    private final AuditTrail audit;
    private final Accounts accounts;
    private final TransactionTemplate tx;
    private final String origin,issuer;
    private final Map<String,String> groups=new HashMap<>();
    private record Flow(Instant expires,String browser,OidcClient.Authorization authorization){}
    private final Map<String,Flow> flows=new HashMap<>();

    Oidc(IdentityPersistence store,Connections connections,AuditTrail audit,Accounts accounts,
         TransactionTemplate tx,InstanceConfig config) throws IOException {
        this.store=store;
        this.audit=audit;
        this.accounts=accounts;
        this.tx=tx;
        var env=config.values(config.active);
        origin=OidcSettings.origin(config.server,env);
        issuer=env.get(InstanceConfig.ISSUER);
        String client=env.get(InstanceConfig.CLIENT);
        String profile=env.get(InstanceConfig.PROFILE);
        String secret=issuer.isEmpty()?"":config.env.containsKey(InstanceConfig.SECRET)?config.env.get(InstanceConfig.SECRET):
                config.active.cipher().isEmpty()?"":connections.openSecret(config.active.cipher(),InstanceConfig.context(env));
        groups.putAll(OidcSettings.validate(config.server,env,!secret.isBlank()));
        oauth=new OidcClient(connections,issuer,client,secret,profile,origin+CALLBACK);
    }
    private static void check(boolean valid){if(!valid)throw new IllegalArgumentException("OIDC");}
    String origin(){return origin;}
    boolean enabled(){return !issuer.isEmpty();}
    boolean available(){return enabled() && !accounts.needsSetup();}
    boolean secure(){return origin.startsWith("https:");}

    record Start(String binding,String location){}

    Start start(OidcClient.Browser browser) throws IOException,InterruptedException {
        var authorization=oauth.start(browser);
        var flow=new Flow(Instant.now().plusSeconds(300),InstanceFiles.randomToken(),authorization);
        synchronized(flows){
            flows.values().removeIf(f->!f.expires.isAfter(Instant.now()));
            check(flows.size()<1024);
            flows.put(authorization.request().getState(),flow);
        }
        return new Start(flow.browser,authorization.request().getAuthorizationRequestUri());
    }

    OidcClient.Authorization consume(String state,String binding){
        synchronized(flows){
            var flow=flows.get(state);
            check(flow!=null && flow.expires.isAfter(Instant.now()) && flow.browser.equals(binding));
            flows.remove(state);
            return flow.authorization;
        }
    }

    UUID complete(OidcClient.Authorization authorization,String state,String provider,String code) throws IOException {
        check(provider==null || issuer.equals(provider));
        var revision=login(oauth.exchange(authorization,state,code));
        check(revision!=null);
        return revision;
    }

    private UUID login(OidcTokens.Principal principal){
        return tx.execute(status->{
            store.lockChanges();
            var mapped=principal.groups().stream().map(groups::get).filter(Objects::nonNull).distinct().sorted().toList();
            var revision=store.login(principal.name(),principal.expires(),mapped);
            audit.log(principal.name(),revision==null?"OIDC_REVOKE":"OIDC_LOGIN","","");
            return revision;
        });
    }

    void logout(UUID revision){
        if(!issuer.isEmpty())store.logout(revision);
    }
}
