package dev.depot;

import com.fasterxml.jackson.databind.*;
import com.nimbusds.jose.*;
import com.nimbusds.jose.crypto.RSASSAVerifier;
import com.nimbusds.jose.jwk.*;
import com.nimbusds.jwt.SignedJWT;
import jakarta.servlet.http.*;
import java.io.*;
import java.net.*;
import java.net.http.*;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import org.springframework.http.ResponseCookie;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.*;
import static java.nio.charset.StandardCharsets.UTF_8;

/** Single explicitly configured provider. Browser credentials never become Maven credentials. */
@RestController
@RequestMapping("/api/v1/auth/oidc")
class Oidc {
    static final String CALLBACK="/api/v1/auth/oidc/callback";
    private static final ObjectReader JSON=Catalog.json.reader()
            .with(DeserializationFeature.FAIL_ON_READING_DUP_TREE_KEY,DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
    private final Catalog c;
    private final Accounts accounts;
    private final TransactionTemplate tx;
    private final String origin,issuer,client,secret,profile;
    private final Map<String,String> groups=new HashMap<>();
    private final Semaphore permits=new Semaphore(8);
    private record Flow(Instant expires,String browser,String verifier,String nonce,URI token,URI jwks){}
    private final Map<String,Flow> flows=new HashMap<>();

    Oidc(Catalog catalog,Accounts accounts,TransactionTemplate tx,InstanceConfig config) throws IOException {
        this.c=catalog;
        this.accounts=accounts;
        this.tx=tx;
        var env=config.values(config.active);
        origin=origin(config.server,env);
        issuer=env.get(InstanceConfig.ISSUER);
        client=env.get(InstanceConfig.CLIENT);
        profile=env.get(InstanceConfig.PROFILE);
        secret=issuer.isEmpty()?"":config.env.containsKey(InstanceConfig.SECRET)?config.env.get(InstanceConfig.SECRET):
                config.active.cipher().isEmpty()?"":c.connections.openSecret(config.active.cipher(),InstanceConfig.context(env));
        groups.putAll(validate(config.server,env,!secret.isBlank()));
    }
    private static String origin(ServerConfig server,Map<String,String> env){
        String value=env.get(InstanceConfig.ORIGIN);
        return value.isEmpty()?server.origin().replace("[0:0:0:0:0:0:0:1]","[::1]"):value;
    }
    static Map<String,String> validate(ServerConfig server,Map<String,String> env,boolean hasSecret) throws IOException {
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
            mapping.fields().forEachRemaining(e->{
                String local=e.getValue().textValue();
                check(!e.getKey().isBlank() && local!=null && local.matches("[a-zA-Z0-9][a-zA-Z0-9._-]{2,39}"));
                groups.put(e.getKey(),local);
            });
            return groups;
        }catch(Exception invalid){throw new IOException("OIDC-Konfiguration prüfen.");}
    }

    private static void check(boolean valid){if(!valid)throw new IllegalArgumentException("OIDC");}
    boolean enabled(HttpServletRequest request){
        return !issuer.isEmpty() && Access.sameOrigin(request,origin);
    }
    private URI endpoint(String value){return endpoint(value,issuer);}
    private static URI endpoint(String value,String issuer){
        URI uri=URI.create(value);
        check("https".equals(uri.getScheme()) && uri.getHost()!=null && uri.getRawUserInfo()==null &&
                uri.getRawQuery()==null && uri.getFragment()==null && uri.normalize().equals(uri) &&
                uri.getRawAuthority().equals(URI.create(issuer).getRawAuthority()));
        return uri;
    }
    private static String encode(String raw){return URLEncoder.encode(raw,UTF_8);}
    private static String parameter(HttpServletRequest req,String key){
        var values=req.getParameterValues(key);
        check(values!=null && values.length==1 && !values[0].isBlank());
        return values[0];
    }
    private static String challenge(String verifier){
        return Base64.getUrlEncoder().withoutPadding().encodeToString(Storage.hash("sha256").digest(verifier.getBytes(UTF_8)));
    }
    private HttpClient client() throws IOException {
        var builder=HttpClient.newBuilder().proxy(HttpClient.Builder.NO_PROXY)
                .connectTimeout(Duration.ofSeconds(5)).followRedirects(HttpClient.Redirect.NEVER);
        if(!profile.isEmpty())builder.sslContext(c.connections.trust(profile));
        return builder.build();
    }
    private JsonNode fetch(HttpClient http,URI location,String body) throws IOException,InterruptedException {
        c.connections.checkAddress(location);
        var req=HttpRequest.newBuilder(location).header("Accept","application/json").timeout(Duration.ofSeconds(10));
        if(body!=null){
            String basic=Base64.getEncoder().encodeToString((encode(client)+":"+encode(secret)).getBytes(UTF_8));
            req.header("Authorization","Basic "+basic).header("Content-Type","application/x-www-form-urlencoded")
                    .POST(HttpRequest.BodyPublishers.ofString(body,UTF_8));
        }
        var result=http.send(req.build(),HttpResponse.BodyHandlers.ofInputStream());
        try(var in=result.body()){
            check(result.statusCode()==200);
            // ofInputStream completes when headers arrive. Bound the body separately.
            var read=new FutureTask<byte[]>(()->in.readNBytes(524289));
            Thread.ofVirtual().start(read);
            byte[] data;
            try{data=read.get(10,TimeUnit.SECONDS);}
            catch(TimeoutException | ExecutionException e){throw new IOException("OIDC response incomplete",e);}
            finally{read.cancel(true);}
            check(data.length<=524288);
            JsonNode parsed=JSON.readTree(data);
            check(parsed.isObject());
            return parsed;
        }
    }

    // Strict session cookies stay unchanged. Only the transient browser binding
    // must return on a top-level navigation from the identity provider.
    private String cookieName(){return origin.startsWith("https:")?"__Host-JarborLogin":"JarborLogin";}
    private void cookie(HttpServletResponse res,String value){
        res.addHeader("Set-Cookie",ResponseCookie.from(cookieName(),value).httpOnly(true)
                .secure(origin.startsWith("https:")).sameSite("Lax").path("/").maxAge(value.isEmpty()?0:300).build().toString());
    }
    private static void redirect(HttpServletResponse res,String url){
        res.setHeader("Referrer-Policy","no-referrer");
        res.setHeader("Location",url);
        res.setStatus(302);
    }
    private static final String ERROR="/?oidc=error";

    @GetMapping("/start")
    void start(HttpServletRequest req,HttpServletResponse res){
        if(!enabled(req) || accounts.needsSetup()){res.setStatus(404);return;}
        if(!permits.tryAcquire()){res.setStatus(429);return;}
        try(var http=client()){
            check("GET".equals(req.getMethod()));
            var discovery=fetch(http,endpoint(issuer+"/.well-known/openid-configuration"),null);
            check(issuer.equals(discovery.path("issuer").textValue()));
            var authorize=endpoint(discovery.path("authorization_endpoint").textValue());
            String state=Depot.randomToken();
            var flow=new Flow(Instant.now().plusSeconds(300),Depot.randomToken(),Depot.randomToken(),Depot.randomToken(),
                    endpoint(discovery.path("token_endpoint").textValue()),endpoint(discovery.path("jwks_uri").textValue()));
            synchronized(flows){
                flows.values().removeIf(f->!f.expires.isAfter(Instant.now()));
                check(flows.size()<1024);
                flows.put(state,flow);
            }
            cookie(res,flow.browser);
            redirect(res,authorize.toASCIIString()+"?response_type=code&client_id="+encode(client)+
                    "&scope=openid%20groups&redirect_uri="+encode(origin+CALLBACK)+"&state="+state+"&nonce="+flow.nonce+
                    "&code_challenge_method=S256&code_challenge="+challenge(flow.verifier));
        }catch(Exception e){
            if(e instanceof InterruptedException)Thread.currentThread().interrupt();
            redirect(res,ERROR);
        }finally{permits.release();}
    }

    record Principal(String name,List<String> groups,Instant expires){}
    static Principal verify(String token,JsonNode keys,String issuer,String client,String nonce,Instant now) throws Exception {
        check(token!=null && token.length()<65536);
        var jwt=SignedJWT.parse(token);
        var header=jwt.getHeader();
        check(JWSAlgorithm.RS256.equals(header.getAlgorithm()) && header.getKeyID()!=null && !header.getKeyID().isBlank());
        var matching=JWKSet.parse(keys.toString()).getKeys().stream()
                .filter(key->header.getKeyID().equals(key.getKeyID())).toList();
        check(matching.size()==1 && matching.getFirst() instanceof RSAKey);
        RSAKey key=(RSAKey)matching.getFirst();
        check(!key.isPrivate() && key.size()>=2048 && (key.getKeyUse()==null || KeyUse.SIGNATURE.equals(key.getKeyUse()))
                && (key.getAlgorithm()==null || JWSAlgorithm.RS256.equals(key.getAlgorithm()))
                && (key.getKeyOperations()==null || key.getKeyOperations().contains(KeyOperation.VERIFY)));
        check(jwt.verify(new RSASSAVerifier(key.toRSAPublicKey())));
        JsonNode claims=JSON.readTree(jwt.getPayload().toBytes());
        check(issuer.equals(claims.path("iss").textValue()) && nonce.equals(claims.path("nonce").textValue()));
        JsonNode aud=claims.path("aud");
        check(client.equals(aud.textValue()) || (aud.isArray() && aud.size()==1 && client.equals(aud.path(0).textValue())));
        check(!claims.has("azp") || client.equals(claims.path("azp").textValue()));
        long issued=seconds(claims,"iat"),expires=seconds(claims,"exp"),time=now.getEpochSecond();
        check(issued>=time-300 && issued<=time+30 && expires>time && expires>issued);
        check(!claims.has("nbf") || seconds(claims,"nbf")<=time);
        String sub=claims.path("sub").textValue();
        check(sub!=null && sub.matches("[ -~]{1,255}") && !sub.isBlank());
        var names=new ArrayList<String>();
        JsonNode values=claims.path("groups");
        if(values.isArray() && values.size()<=1000){
            for(var item:values){
                if(!item.isTextual()){names.clear();break;}
                names.add(item.textValue());
            }
        }
        // Never link accounts by preferred_username or email.
        return new Principal("oidc:"+challenge(issuer+"\n"+sub),List.copyOf(names),Instant.ofEpochSecond(Math.min(expires,time+900)));
    }
    private static long seconds(JsonNode claims,String key){
        JsonNode v=claims.path(key);
        check(v.isIntegralNumber() && v.canConvertToLong());
        return v.longValue();
    }

    private UUID login(Principal principal){
        return tx.execute(status->{
            c.db.execute("lock table accounts in share row exclusive mode");
            var mapped=principal.groups.stream().map(groups::get).filter(Objects::nonNull).distinct().sorted().toList();
            var active=c.db.queryForList("select name from user_groups where name=any(string_to_array(?,','))",
                    String.class,String.join(",",mapped));
            c.db.update("delete from oidc_logins where principal=? or expires<=now()",principal.name);
            if(active.isEmpty()){
                c.log(principal.name,"OIDC_REVOKE","","");
                return null;
            }
            UUID revision=UUID.randomUUID();
            c.db.update("insert into oidc_logins(principal,revision,expires,groups_csv) values(?,?,?,?)",
                    principal.name,revision,Timestamp.from(principal.expires),String.join(",",active));
            c.log(principal.name,"OIDC_LOGIN","","");
            return revision;
        });
    }

    static Access.User user(JdbcTemplate db,UUID revision){
        var names=db.queryForList("select principal from oidc_logins where revision=? and expires>clock_timestamp()",
                String.class,revision);
        if(names.isEmpty())return null;
        var rules=Rights.query(db,"""
                where group_name=any(string_to_array((select groups_csv from oidc_logins
                  where revision=? and expires>clock_timestamp()),','))
                """,revision);
        return new Access.User(names.getFirst(),"scoped","","",new Rights("scoped",rules),revision,null);
    }
    void logout(UUID revision){
        if(!issuer.isEmpty())c.db.update("delete from oidc_logins where revision=?",revision);
    }

    @GetMapping("/callback")
    void callback(HttpServletRequest req,HttpServletResponse res){
        if(!enabled(req) || accounts.needsSetup()){res.setStatus(404);return;}
        if(!permits.tryAcquire()){res.setStatus(429);return;}
        try{
            check("GET".equals(req.getMethod()));
            String state=parameter(req,"state");
            Flow flow;
            synchronized(flows){
                flow=flows.get(state);
                check(flow!=null && flow.expires.isAfter(Instant.now()) && req.getCookies()!=null);
                var binding=Arrays.stream(req.getCookies()).filter(v->cookieName().equals(v.getName())).toList();
                check(binding.size()==1 && flow.browser.equals(binding.getFirst().getValue()));
                flows.remove(state);
            }
            cookie(res,"");
            check(req.getParameter("error")==null);
            check(req.getParameter("iss")==null || issuer.equals(parameter(req,"iss")));
            String code=parameter(req,"code");
            Principal principal;
            try(var http=client()){
                var response=fetch(http,flow.token,"grant_type=authorization_code&code="+encode(code)+
                        "&code_verifier="+flow.verifier+"&redirect_uri="+encode(origin+CALLBACK));
                check(!response.has("error"));
                principal=verify(response.path("id_token").textValue(),fetch(http,flow.jwks,null),issuer,client,flow.nonce,Instant.now());
            }
            UUID revision=login(principal);
            check(revision!=null);
            var prior=req.getSession(false);
            if(prior!=null)prior.invalidate();
            req.getSession(true).setAttribute("revision",revision);
            redirect(res,"/");
        }catch(Exception e){
            if(e instanceof InterruptedException)Thread.currentThread().interrupt();
            redirect(res,ERROR);
        }finally{permits.release();}
    }
}
