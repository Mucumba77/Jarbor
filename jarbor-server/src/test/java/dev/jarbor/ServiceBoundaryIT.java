package dev.jarbor;

import dev.jarbor.configuration.InstanceConfig;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.HexFormat;
import java.util.Map;
import java.util.UUID;
import java.util.function.BooleanSupplier;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.parallel.Execution;
import org.junit.jupiter.api.parallel.ExecutionMode;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.jdbc.autoconfigure.JdbcConnectionDetails;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.testcontainers.postgresql.PostgreSQLContainer;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import static org.junit.jupiter.api.Assertions.*;

/** Force a failure at PostgreSQL commit, after the audit INSERT has already returned. */
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
@Execution(ExecutionMode.SAME_THREAD)
class ServiceBoundaryIT extends JarborPostgresIT {
    @Autowired JdbcTemplate db;
    @Autowired JdbcConnectionDetails database;
    @Autowired InstanceConfig instance;
    @Autowired TestDirectory directory;
    @Autowired ObjectProvider<PostgreSQLContainer> containers;
    @LocalServerPort int port;
    private final JsonMapper json=JsonMapper.builder().build();
    private final HttpClient http=HttpClient.newBuilder().proxy(HttpClient.Builder.NO_PROXY)
            .followRedirects(HttpClient.Redirect.NEVER).connectTimeout(Duration.ofSeconds(10)).build();
    private String cookie;

    @BeforeAll void setup() throws Exception {
        // Never install a trigger unless both the object store and the actual connection belong to this fixture.
        var root=directory.path.toRealPath();
        assertTrue(root.getFileName().toString().startsWith("jarbor-it-"));
        assertTrue(Files.isSameFile(root,instance.dataDirectory()));
        var postgres=containers.getIfAvailable();
        if(postgres==null){
            var actual=Path.of(db.queryForObject("show data_directory",String.class));
            assertTrue(Files.isSameFile(root.resolve("postgres"),actual));
        }else{
            assertTrue(postgres.isRunning());
            try(var connection=db.getDataSource().getConnection()){
                assertEquals(postgres.getJdbcUrl().split("[?]",2)[0],connection.getMetaData().getURL().split("[?]",2)[0]);
                assertEquals(postgres.getDatabaseName(),connection.getCatalog());
            }
        }
        var admin=Map.of("username","it-boundary","password",UUID.randomUUID().toString());
        var setup=send("auth/setup",admin,204);
        cookie=setup.headers().allValues("Set-Cookie").stream().filter(c->c.startsWith("DEPOT_SESSION_IT="))
                .map(c->c.split(";",2)[0]).findFirst().orElseThrow();
    }

    @AfterAll void closeClient(){http.close();}

    private enum Action { CREATE_REPO, SETTINGS, BACKUP, CLEANUP }
    @FunctionalInterface private interface Probe {void run() throws Exception;}

    private void reject(Action action,Probe probe) throws Exception {
        // Unlike table writes, sequence increments survive a rollback and prove which failure path was hit.
        db.execute("create sequence it_audit_attempt");
        try{
            db.execute("""
                    create function it_reject_audit() returns trigger language plpgsql as $$
                    begin
                      if NEW.action = TG_ARGV[0] then
                        perform nextval('it_audit_attempt');
                        raise exception 'Integration test: rejected audit at commit %',NEW.action;
                      end if;
                      return NEW;
                    end; $$
                    """);
            try{
                db.execute("""
                        create constraint trigger it_late_audit_failure after insert on events
                        deferrable initially deferred for each row execute function it_reject_audit('%s')
                        """.formatted(action));
                try{
                    probe.run();
                    assertTrue(attempts()>0,"The deferred trigger must have rejected "+action);
                }finally{db.execute("drop trigger it_late_audit_failure on events");}
            }finally{db.execute("drop function it_reject_audit()");}
        }finally{db.execute("drop sequence it_audit_attempt");}
    }

    @Test void repositoryAndAuditRollbackTogether() throws Exception {
        var repo=Map.of("key","it-control","type","local","policy","release");
        String catalog="select count(*) from repos where key='it-control'";
        reject(Action.CREATE_REPO,()->{
            send("repositories",repo,500);
            assertEquals(0,number(catalog));
            assertEquals(0,events(Action.CREATE_REPO));
        });
        send("repositories",repo,201);
        assertEquals(1,number(catalog));
        assertEquals(1,events(Action.CREATE_REPO));
    }

    @Test void rejectedSettingsStayUnchangedInMemoryAndOnDisk() throws Exception {
        var before=get("settings");
        var file=directory.path.resolve("settings.json");
        byte[] original=Files.exists(file)?Files.readAllBytes(file):null;
        var change=Map.of("revision",before.path("revision").asString(),"changes",Map.of("DEPOT_SCAN_DAYS","12"));
        assertFalse(before.get("pending").booleanValue());
        assertEquals("30",reloadedDays());
        reject(Action.SETTINGS,()->{
            var preview=post("settings/preview",change,200);
            send("settings/apply",Map.of("ticket",preview.path("ticket").asString()),500);
            assertEquals(before,get("settings"));
            if(original==null)assertTrue(Files.notExists(file));
            else assertArrayEquals(original,Files.readAllBytes(file));
            assertEquals("30",reloadedDays());
            assertEquals(0,events(Action.SETTINGS));
        });
        var retry=post("settings/preview",change,200);
        var after=post("settings/apply",Map.of("ticket",retry.path("ticket").asString()),200);
        assertNotEquals(before.get("revision"),after.get("revision"));
        assertTrue(after.get("pending").booleanValue());
        assertEquals("30",after.path("active").path("values").path("DEPOT_SCAN_DAYS").asString());
        assertEquals("12",after.path("saved").path("values").path("DEPOT_SCAN_DAYS").asString());
        assertEquals(after,get("settings"));
        assertEquals("12",reloadedDays());
        assertEquals(1,events(Action.SETTINGS));
        assertEquals(1,number("select count(*) from events where action='SETTINGS' and path=?",after.path("revision").asString()));

        // Recreate the first-save crash window: the receipt was committed but the final rename did not run.
        assertNull(original,"Recovery fixture must start without a journal");
        var confirmed=Files.readAllBytes(file);
        var stamp=HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(confirmed));
        var pending=directory.path.resolve(".settings-none-"+stamp+".pending");
        try(var connection=db.getDataSource().getConnection()){
            // Both the local fixture and the container's @ServiceConnection publish these details.
            assertTrue(database.getJdbcUrl().split("[?]",2)[0].equals(connection.getMetaData().getURL().split("[?]",2)[0]),
                    "Recovery must use the isolated test database");
        }
        Files.move(file,pending);
        assertTrue(Files.notExists(file));
        for(int run=0;run<2;run++){
            InstanceConfig.recover(directory.path,
                    "--spring.datasource.url="+database.getJdbcUrl(),
                    "--spring.datasource.username="+database.getUsername(),
                    "--spring.datasource.password="+database.getPassword());
            assertTrue(Files.notExists(pending));
            assertArrayEquals(confirmed,Files.readAllBytes(file));
            assertEquals("12",reloadedDays());
            assertEquals(1,events(Action.SETTINGS));
        }
    }

    private String reloadedDays() throws Exception {
        var reloaded=new InstanceConfig(directory.path,Map.of());
        return reloaded.values(reloaded.active).get("DEPOT_SCAN_DAYS");
    }

    @Test void backupCompletionRetriesWithoutRepeatingArchiveCreation() throws Exception {
        var job=new UUID[2];
        reject(Action.BACKUP,()->{
            var accepted=post("backups",Map.of(),202);
            job[0]=UUID.fromString(accepted.path("id").asString());
            job[1]=UUID.fromString(accepted.path("backupId").asString());
            until(()->attempts()>=3,"Rejected backup completions");
            assertEquals(1,number("select count(*) from backup_jobs where id=? and status='running'",job[0]));
            assertEquals(1,number("select count(*) from backup_files where id=?",job[1]));
            assertEquals(0,events(Action.BACKUP));
        });
        until(()->number("select count(*) from backup_jobs where id=? and status='success'",job[0])==1,"Backup completion");
        assertEquals(1,number("select count(*) from backup_jobs"));
        assertEquals(1,number("select count(*) from backup_files"));
        assertEquals(1,events(Action.BACKUP));
        assertEquals(1,number("select count(*) from events where action='BACKUP' and path=?",job[1].toString()));

        // The archive pair still exists. Only the dedicated backup catalog may rediscover it.
        assertEquals(1,db.update("delete from backup_files where id=?",job[1]));
        get("operations");
        assertEquals(0,number("select count(*) from backup_files"));
        get("backups");
        assertEquals(1,number("select count(*) from backup_files where id=?",job[1]));
    }

    @Test void cleanupCompletionRetriesWithoutRepeatingCleanup() throws Exception {
        var plan=post("storage/preview",Map.of("mode","orphans","repo","","days",0),200);
        assertEquals(0,plan.get("objects").asInt());
        assertEquals(0,plan.get("count").asInt());
        var action=Map.of("mode","orphans","repo","","days",0,"confirm","LÖSCHEN","revision",plan.path("revision").asString());
        String runs="select count(*) from maintenance_runs where task='cleanup'";
        reject(Action.CLEANUP,()->{
            send("storage/apply",action,503);
            assertTrue(attempts()>=3);
            assertEquals(1,number(runs+" and status='running'"));
            assertEquals(0,events(Action.CLEANUP));
        });
        until(()->number(runs+" and status='success'")==1,"Cleanup completion");
        assertEquals(1,number(runs));
        assertEquals(1,events(Action.CLEANUP));
    }

    private void until(BooleanSupplier done,String message) throws InterruptedException {
        long deadline=System.nanoTime()+Duration.ofSeconds(40).toNanos();
        while(!done.getAsBoolean()){
            if(System.nanoTime()>=deadline)fail(message+" timed out");
            Thread.sleep(100);
        }
    }
    private long number(String sql,Object... params){return db.queryForObject(sql,Long.class,params);}
    private long attempts(){return number("select case when is_called then last_value else 0 end from it_audit_attempt");}
    private long events(Action action){return number("select count(*) from events where action=?",action.name());}
    private JsonNode get(String path) throws Exception {return json.readTree(send(path,null,200).body());}
    private JsonNode post(String path,Map<String,?> body,int status) throws Exception {
        return json.readTree(send(path,body,status).body());
    }
    private HttpResponse<byte[]> send(String path,Map<String,?> body,int status) throws Exception {
        var origin="http://127.0.0.1:"+port;
        var request=HttpRequest.newBuilder(URI.create(origin+"/api/v1/"+path)).timeout(Duration.ofSeconds(30));
        if(cookie!=null)request.header("Cookie",cookie);
        if(body!=null)request.header("Content-Type","application/json").header("Origin",origin).header("X-Depot-UI","1")
                .POST(HttpRequest.BodyPublishers.ofByteArray(json.writeValueAsBytes(body)));
        var response=http.send(request.build(),HttpResponse.BodyHandlers.ofByteArray());
        assertEquals(status,response.statusCode(),path);
        return response;
    }
}
