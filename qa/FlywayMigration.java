package dev.jarbor.configuration;

import dev.jarbor.infrastructure.database.DatabaseMigrations;
import dev.jarbor.infrastructure.UpdateDatabase;
import java.io.IOException;
import dev.jarbor.infrastructure.database.SearchIndexesTest;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.UUID;
import org.flywaydb.core.api.FlywayException;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import org.springframework.util.FileSystemUtils;

/** Run only via qa/flyway.py. No connection parameters from the environment. */
public class FlywayMigration {
    private final Path data;
    private final DriverManagerDataSource source;
    private final JdbcTemplate db;
    private final boolean pg17;

    private FlywayMigration(Path data,String url,String password)throws Exception{
        this.data=data;
        source=new DriverManagerDataSource(url,"depot",password);
        db=new JdbcTemplate(source);
        pg17="17".equals(value("select current_setting('server_version_num')::integer / 10000"));
        check(Files.isSameFile(data.resolve("postgres"),Path.of(db.queryForObject("show data_directory",String.class))));
    }

    private static void check(boolean ok){
        if(!ok)throw new AssertionError("Unexpected migration result");
    }
    private void migrate(){DatabaseMigrations.migrate(source,data);}
    private void reject(){
        try{migrate();}
        catch(IllegalStateException|FlywayException expected){return;}
        throw new AssertionError("Unexpected migration success");
    }
    private String value(String sql){return db.queryForObject(sql,String.class);}
    private void noHistory(){
        check(value("select to_regclass('flyway_schema_history')::text")==null);
    }

    private void missingSetup(boolean hasHistory){
        String repos="select jsonb_agg(to_jsonb(r) order by key)::text from repos r";
        String history="select jsonb_agg(to_jsonb(h) order by installed_rank)::text from flyway_schema_history h";
        var before=value(repos);
        var versions=hasHistory?value(history):null;
        // A different step is not evidence that repository setup has completed.
        check(db.update("update depot_setup set step='qa-other' where step='repositories'")==1);
        reject();
        check("qa-other".equals(value("select step from depot_setup")));
        check(before.equals(value(repos)));
        if(hasHistory)check(versions.equals(value(history)));
        else noHistory();
        check(db.update("update depot_setup set step='repositories' where step='qa-other'")==1);
    }

    private void rejectUpdate(int port,String password)throws Exception{
        if(!pg17)return;
        try{DatabaseMigrations.verifyUpdate(data,port,password);}
        catch(IllegalStateException|FlywayException expected){return;}
        throw new AssertionError("Invalid database accepted for offline update");
    }

    private void test(String url,String password,int port)throws Exception{
        rejectUpdate(port,password);
        noHistory();
        db.execute("create table foreign_data (id int)");
        rejectUpdate(port,password);
        reject();
        noHistory();
        check(value("select to_regclass('repos')::text")==null);
        db.execute("drop table foreign_data");

        // Historical SQL is confined to this test classpath.
        try(var con=source.getConnection()){
            ScriptUtils.executeSqlScript(con,new ClassPathResource("legacy/schema-3.9.sql"));
        }
        db.execute("alter table accounts alter column role drop not null");
        rejectUpdate(port,password);
        reject();
        noHistory();
        db.execute("alter table accounts alter column role set not null");
        db.execute("create unique index jarbor_artifact_exact on artifacts(path)");
        reject();
        noHistory();
        db.execute("drop index jarbor_artifact_exact");
        db.execute("create index jarbor_artifact_exact on artifacts((maven->>'artifactId'))");
        db.execute("delete from pom_worker");
        rejectUpdate(port,password);
        reject();
        noHistory();
        db.execute("insert into pom_worker default values");
        db.execute("insert into accounts values ('admin','admin','fixture',gen_random_uuid())");
        rejectUpdate(port,password);
        db.execute("update storage_policy set bound=true");
        Path marker=Files.createDirectories(data.resolve("objects")).resolve(".depot-store");
        Files.writeString(marker,UUID.randomUUID().toString());
        rejectUpdate(port,password);
        reject();
        noHistory();
        Files.writeString(marker,value("select store_id::text from storage_policy"));
        String revision=value("select revision::text from accounts");
        db.execute("delete from repos where key='central-proxy'");
        missingSetup(false);
        if(pg17)DatabaseMigrations.verifyUpdate(data,port,password);
        noHistory();
        migrate();
        missingSetup(true);
        var history=value("select jsonb_agg(to_jsonb(h) order by installed_rank)::text from flyway_schema_history h");
        if(pg17)DatabaseMigrations.verifyUpdate(data,port,password);
        check(history.equals(value("select jsonb_agg(to_jsonb(h) order by installed_rank)::text from flyway_schema_history h")));
        db.update("update flyway_schema_history set description='unknown'");
        rejectUpdate(port,password);
        db.update("update flyway_schema_history set description='Jarbor 3.9 schema'");
        migrate();
        check(revision.equals(value("select revision::text from accounts")));
        check("3".equals(value("select count(*) from repos")));
        check("BASELINE:2".equals(value("select type||':'||version from flyway_schema_history")));
        System.out.println("3.9 baseline, preserved rows, marker binding and schema rejection OK");

        db.execute("create schema fresh");
        var fresh=new FlywayMigration(data,url+"?currentSchema=fresh",password);
        fresh.migrate();
        fresh.missingSetup(true);
        fresh.migrate();
        check("1,2".equals(fresh.value("select string_agg(version,',' order by installed_rank) from flyway_schema_history")));
        check("4".equals(fresh.value("select count(*) from repos")));
        System.out.println("Missing repository setup rejected before baseline and with baseline or SQL history, no reseeding OK");
        SearchIndexesTest.verify(fresh.db);
        fresh.db.execute("update flyway_schema_history set checksum=checksum+1 where version='1'");
        fresh.reject();
        fresh.db.execute("update flyway_schema_history set checksum=checksum-1 where version='1'");
        fresh.db.execute("update flyway_schema_history set version='99' where version='2'");
        fresh.reject();
        fresh.db.execute("update flyway_schema_history set version='2' where version='99'");
        fresh.db.execute("""
                insert into flyway_schema_history(installed_rank,version,description,type,script,checksum,installed_by,execution_time,success)
                values(3,'99','future','SQL','V99__future.sql',42,'fixture',1,true)
                """);
        fresh.reject();
        System.out.println("Fresh schema, restart, altered checksum and future version rejected OK");

        db.execute("create schema interrupted");
        var partial=new FlywayMigration(data,url+"?currentSchema=interrupted",password);
        DatabaseMigrations.prepareRestore(partial.source,6);
        partial.reject();
        check(partial.value("select to_regclass('pom_worker')::text")==null);
        db.execute("create schema foreign_history");
        var foreign=new FlywayMigration(data,url+"?currentSchema=foreign_history",password);
        foreign.db.execute("create table flyway_schema_history (like public.flyway_schema_history including all)");
        foreign.reject();
        check(foreign.value("select to_regclass('repos')::text")==null);
        System.out.println("Incomplete restore and unknown history rejected OK");
    }

    public static void main(String[] args)throws Exception{
        if(!"1".equals(System.getenv("DEPOT_QA_FIXTURE"))||args.length!=0)
            throw new IllegalStateException("Private QA fixture required");
        var tmp=Path.of(System.getProperty("java.io.tmpdir")).toRealPath();
        var data=InstanceFiles.createPrivate(tmp.resolve("jarbor-flyway with spaces "+UUID.randomUUID()),true);
        var pg=new LocalDatabase(data);
        try{
            int port;
            try(var socket=new ServerSocket(0,1,InetAddress.getByName("127.0.0.1"))){port=socket.getLocalPort();}
            String password=pg.start(port,false);
            String url="jdbc:postgresql://127.0.0.1:"+port+"/postgres";
            var fixture=new FlywayMigration(data,url,password);
            fixture.test(url,password,port);
            pg.close();
            var home=Path.of(System.getenv("DEPOT_PG_HOME")).toRealPath();
            var pid=data.resolve("postgres/postmaster.pid");
            check(Files.notExists(pid));
            if(!fixture.pg17){
                try{
                    UpdateDatabase.verify(data,home);
                    throw new AssertionError("Wrong PostgreSQL major accepted by offline update");
                }catch(IOException expected){
                    check(expected.getMessage().contains("PostgreSQL-17") && Files.notExists(pid));
                }
                System.out.println("Offline preflight rejected another PostgreSQL major. Positive tests require PG17.");
                return;
            }
            var config=data.resolve("postgres/postgresql.conf");
            var original=Files.readAllBytes(config);
            var other=Files.createDirectory(data.resolve("wrong cluster"));
            try{
                var location=other.toString().replace('\\','/').replace("'","''");
                Files.writeString(config,"\ndata_directory = '"+location+"'\n",java.nio.file.StandardOpenOption.APPEND);
                try{
                    UpdateDatabase.verify(data,home);
                    throw new AssertionError("Redirected PostgreSQL cluster accepted");
                }catch(IOException expected){
                    check(expected.getMessage().contains("PostgreSQL-Konfiguration"));
                }
                check(Files.notExists(pid) && Files.notExists(other.resolve("postmaster.pid")));
            }finally{Files.write(config,original);}
            UpdateDatabase.verify(data,home);
            check(Files.notExists(pid));
            var marker=data.resolve("objects/.depot-store");
            String wrong=UUID.randomUUID().toString();
            Files.writeString(marker,wrong);
            try{
                UpdateDatabase.verify(data,home);
                throw new AssertionError("Mismatched object store accepted by offline update");
            }catch(IOException expected){
                check(expected.getCause() instanceof IllegalStateException);
            }
            check(Files.notExists(pid) && Files.readString(marker).equals(wrong));
            System.out.println("Offline PG17 preflight: legacy, history, schema, binding and shutdown on rejection passed");
        }finally{
            pg.close();
            if(!Files.notExists(data.resolve("postgres/postmaster.pid"),java.nio.file.LinkOption.NOFOLLOW_LINKS)
                    ||!data.getParent().equals(tmp)||!data.toRealPath().equals(data))
                throw new IllegalStateException("Review private QA cluster before removal: "+data);
            FileSystemUtils.deleteRecursively(data);
        }
    }
}
