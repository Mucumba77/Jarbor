package dev.jarbor;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.boot.webmvc.actuate.endpoint.web.WebMvcEndpointHandlerMapping;
import org.springframework.context.ApplicationContext;
import org.springframework.test.context.TestPropertySource;
import tools.jackson.databind.json.JsonMapper;
import static java.net.http.HttpRequest.BodyPublishers.*;
import static java.nio.charset.StandardCharsets.UTF_8;
import static org.junit.jupiter.api.Assertions.*;

/** One installation from first sign-in to a published, audited release. No shared admin fixture. */
@TestPropertySource(properties={"management.endpoints.web.exposure.include=*","management.server.port=0"})
class PostgresHttpIT extends JarborPostgresIT {
    private static final String API="/api/v1/";
    private static final String REPO="it-releases";
    private static final String PATH="dev/jarbor/sample/1.0/sample-1.0.pom";
    private static final String ARTIFACT="/artifactory/"+REPO+"/"+PATH;
    private static final byte[] POM="""
            <project xmlns="http://maven.apache.org/POM/4.0.0">
              <modelVersion>4.0.0</modelVersion>
              <groupId>dev.jarbor</groupId><artifactId>sample</artifactId><version>1.0</version>
            </project>
            """.getBytes(UTF_8);

    @LocalServerPort private int port;
    private final JsonMapper json=JsonMapper.builder().build();
    private final HttpClient http=HttpClient.newBuilder().proxy(HttpClient.Builder.NO_PROXY)
            .followRedirects(HttpClient.Redirect.NEVER).connectTimeout(Duration.ofSeconds(10)).build();

    @AfterEach void closeClient(){http.close();}

    @Test void actuatorCannotAddWebMappingsOrASecondListener(
            @org.springframework.beans.factory.annotation.Autowired ApplicationContext context){
        assertTrue(context.getBeansOfType(WebMvcEndpointHandlerMapping.class).isEmpty());
        assertFalse(context.getEnvironment().containsProperty("local.management.port"));
    }

    @Test void firstRunThroughReleaseAndAudit() throws Exception {
        var admin=Map.of("username","it-admin","password",UUID.randomUUID().toString());
        var reader=Map.of("username","it-reader","password",UUID.randomUUID().toString(),"role","read");
        var initial=json.readTree(send(request(API+"auth/status"),200).body());
        assertTrue(initial.get("local").booleanValue());
        assertTrue(initial.get("setup").booleanValue());
        assertFalse(initial.get("authenticated").booleanValue());
        send(request(API+"users"),401);
        send(post("auth/setup",admin),403); // Missing browser write protection header.
        var setup=session(send(ui("auth/setup",admin),204));
        send(ui("auth/setup",reader),409);
        var status=json.readTree(send(request(API+"auth/status").header("Cookie",setup),200).body());
        assertFalse(status.get("setup").booleanValue());
        assertTrue(status.get("authenticated").booleanValue());
        var csrf=csrf(setup);
        send(ui("auth/logout",Map.of()).header("Cookie",setup),403);
        send(ui("auth/logout",Map.of()).header("Cookie",setup).header("X-CSRF-TOKEN",csrf),204);
        send(request(API+"users").header("Cookie",setup),401);

        var cookie=session(send(ui("auth/login",admin),204));
        var metrics=new String(send(request(API+"monitoring/metrics").header("Cookie",cookie),200).body(),UTF_8);
        assertTrue(metrics.contains("depot_up 1\n"));
        assertTrue(metrics.contains("depot_database_connections_max "));
        assertTrue(metrics.contains("depot_database_connection_acquire_count_total "));
        assertFalse(metrics.contains("HikariPool"));
        send(ui("users",reader).header("Cookie",cookie),201);
        send(ui("repositories",Map.of("key",REPO,"type","local","policy","release")).header("Cookie",cookie),201);
        send(basic(API+"users",reader),403);
        var challenge=send(request(ARTIFACT),401);
        assertTrue(challenge.headers().firstValue("WWW-Authenticate").orElseThrow().startsWith("Basic "));
        send(basic(ARTIFACT,reader).PUT(ofByteArray(POM)),403);

        var sha=HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(POM));
        var upload=send(basic(ARTIFACT,admin).header("X-Checksum-Sha256",sha).PUT(ofByteArray(POM)),201);
        var receipt=json.readTree(upload.body());
        assertEquals(REPO,receipt.path("repo").asString());
        assertEquals("/"+PATH,receipt.path("path").asString());
        assertEquals(sha,receipt.path("checksums").path("sha256").asString());
        send(basic(ARTIFACT,admin).PUT(ofString(new String(POM,UTF_8)+"\n")),409);
        var download=send(basic(ARTIFACT,reader),200);
        assertEquals(REPO,download.headers().firstValue("X-Depot-Source").orElseThrow());
        assertEquals(sha,download.headers().firstValue("X-Checksum-Sha256").orElseThrow());
        assertArrayEquals(POM,download.body());
        assertEquals(sha,new String(send(basic(ARTIFACT+".sha256",reader),200).body(),UTF_8));

        var history=send(request(API+"activities?repo="+REPO+"&action=UPLOAD").header("Cookie",cookie),200);
        var events=json.readTree(history.body()).get("items");
        assertTrue(events.isArray());
        assertEquals(1,events.size(),"Only the successful publish should be audited as an upload");
        var event=events.get(0);
        assertEquals(admin.get("username"),event.path("actor").asString());
        assertEquals("UPLOAD",event.path("action").asString());
        assertEquals(REPO,event.path("repo").asString());
        assertEquals(PATH,event.path("path").asString());
        for(String route:new String[]{"activities","retrievals"}){
            send(basic(API+route+"?limit=100",admin),200);
            send(basic(API+route+"?limit=101",admin),400);
            send(basic(API+route+"?limit=4294967297",admin),400);
        }

        // A fresh tab with a revoked account cookie must still be able to sign in again.
        var stale=session(send(ui("auth/login",Map.of("username",reader.get("username"),
                "password",reader.get("password"))),204));
        csrf(stale);
        send(basic(API+"users/"+reader.get("username"),admin).DELETE(),204);
        var revoked=send(request(API+"auth/status").header("Cookie",stale),200);
        assertFalse(json.readTree(revoked.body()).get("authenticated").booleanValue());
        String renewed=session(send(ui("auth/login",admin).header("Cookie",stale)
                .header("X-CSRF-TOKEN",csrf(stale)),204));
        assertNotEquals(stale,renewed);
        send(ui("auth/logout",Map.of()).header("Cookie",renewed).header("X-CSRF-TOKEN",csrf),403);
        send(ui("auth/logout",Map.of()).header("Cookie",renewed).header("X-CSRF-TOKEN",csrf(renewed)),204);
    }

    private String csrf(String cookie) throws Exception {
        return send(request(API+"auth/status").header("Cookie",cookie).header("X-Depot-CSRF","fetch"),200)
                .headers().firstValue("X-CSRF-TOKEN").orElseThrow();
    }

    private String origin(){return "http://127.0.0.1:"+port;}
    private HttpRequest.Builder request(String path){
        return HttpRequest.newBuilder(URI.create(origin()+path)).timeout(Duration.ofSeconds(30));
    }
    private HttpRequest.Builder post(String path,Map<String,String> body){
        return request(API+path).header("Content-Type","application/json").header("Origin",origin())
                .POST(ofByteArray(json.writeValueAsBytes(body)));
    }
    private HttpRequest.Builder ui(String path,Map<String,String> body){
        return post(path,body).header("X-Depot-UI","1");
    }
    private HttpRequest.Builder basic(String path,Map<String,String> account){
        var credentials=account.get("username")+":"+account.get("password");
        return request(path).header("Authorization","Basic "+Base64.getEncoder().encodeToString(credentials.getBytes(UTF_8)));
    }
    private String session(HttpResponse<byte[]> response){
        return response.headers().allValues("Set-Cookie").stream().filter(c->c.startsWith("DEPOT_SESSION_"))
                .map(c->c.split(";",2)[0]).findFirst().orElseThrow();
    }
    private HttpResponse<byte[]> send(HttpRequest.Builder builder,int expected) throws Exception {
        var request=builder.build();
        var response=http.send(request,HttpResponse.BodyHandlers.ofByteArray());
        assertEquals(expected,response.statusCode(),()->request.method()+" "+request.uri().getPath());
        return response;
    }
}
