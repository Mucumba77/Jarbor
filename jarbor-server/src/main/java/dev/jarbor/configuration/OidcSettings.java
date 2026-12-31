package dev.jarbor.configuration;

import dev.jarbor.shared.Inputs;
import tools.jackson.databind.*;
import java.io.IOException;
import java.net.URI;
import java.util.*;

/** Shared validation for offline setup, settings changes and live OIDC login. */
public final class OidcSettings {
    private OidcSettings() {}

    private static final ObjectReader JSON=Inputs.json.reader()
            .with(DeserializationFeature.FAIL_ON_READING_DUP_TREE_KEY,DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
    public static String origin(ServerConfig server,Map<String,String> env){
        String value=env.get(InstanceConfig.ORIGIN);
        return value.isEmpty()?server.origin().replace("[0:0:0:0:0:0:0:1]","[::1]"):value;
    }
    public static Map<String,String> validate(ServerConfig server,Map<String,String> env,boolean hasSecret) throws IOException {
        String issuer=env.get(InstanceConfig.ISSUER),origin=origin(server,env),
                client=env.get(InstanceConfig.CLIENT),profile=env.get(InstanceConfig.PROFILE);
        var groups=new HashMap<String,String>();
        if(issuer.isEmpty())return groups;
        try{
            var base=URI.create(origin);
            check(base.getHost()!=null && origin.equals(base.getScheme()+"://"+base.getRawAuthority()) && base.getUserInfo()==null);
            check(server.https()?"https".equals(base.getScheme()):"http".equals(base.getScheme()) &&
                    Set.of("127.0.0.1","localhost","[::1]").contains(base.getHost()));
            endpoint(issuer,issuer);
            check(!issuer.endsWith("/") && !client.isBlank() && hasSecret);
            check(profile.isEmpty() || profile.matches("[a-zA-Z0-9._-]+[.]pem"));
            JsonNode mapping=JSON.readTree(env.getOrDefault("DEPOT_OIDC_GROUPS","{}"));
            check(mapping.isObject() && mapping.size()>0 && mapping.size()<=100);
            mapping.properties().forEach(e->{
                String local=e.getValue().stringValue(null);
                check(!e.getKey().isBlank() && local!=null && local.matches("[a-zA-Z0-9][a-zA-Z0-9._-]{2,39}"));
                groups.put(e.getKey(),local);
            });
            return groups;
        }catch(Exception invalid){throw new IOException("OIDC-Konfiguration prüfen.");}
    }

    private static void check(boolean valid){if(!valid)throw new IllegalArgumentException("OIDC");}
    public static URI endpoint(String value,String issuer){
        URI uri=URI.create(value);
        check("https".equals(uri.getScheme()) && uri.getHost()!=null && uri.getRawUserInfo()==null &&
                uri.getRawQuery()==null && uri.getFragment()==null && uri.normalize().equals(uri) &&
                uri.getRawAuthority().equals(URI.create(issuer).getRawAuthority()));
        return uri;
    }
}
