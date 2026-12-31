package dev.jarbor.infrastructure.database;

import dev.jarbor.configuration.InstanceConfig;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.util.Set;
import java.util.TreeSet;
import javax.sql.DataSource;
import org.flywaydb.core.Flyway;
import org.flywaydb.core.api.MigrationVersion;
import org.springframework.boot.flyway.autoconfigure.FlywayMigrationInitializer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

/** One migration policy for the service and isolated logical restores. */
@Configuration(proxyBeanMethods=false)
public class DatabaseMigrations {
    private static final String BASELINE="2";
    private static final String DESCRIPTION="Jarbor 3.9 schema";

    @Bean
    Flyway flyway(DataSource source){
        return configure(source,MigrationVersion.LATEST);
    }

    @Bean
    FlywayMigrationInitializer flywayInitializer(Flyway flyway,InstanceConfig config){
        return new FlywayMigrationInitializer(flyway,f->migrate(f,config.dataDirectory()));
    }

    private static Flyway configure(DataSource source,MigrationVersion target){
        return Flyway.configure().dataSource(source).locations("classpath:db/migration")
                .baselineOnMigrate(false).baselineVersion(BASELINE).baselineDescription(DESCRIPTION)
                .cleanDisabled(true).createSchemas(false).group(true)
                .failOnMissingLocations(true).validateMigrationNaming(true).validateOnMigrate(true)
                .ignoreMigrationPatterns(new String[0]).target(target).load();
    }

    public static void migrate(DataSource source,Path data){
        migrate(configure(source,MigrationVersion.LATEST),data);
    }

    /** Offline installer preflight. Neither an empty database nor a partial restore is an update target. */
    public static void verifyUpdate(Path data,int port,String password) throws IOException {
        var source=new DriverManagerDataSource("jdbc:postgresql://127.0.0.1:"+port+
                "/postgres?connectTimeout=5&socketTimeout=30&options=-c%20default_transaction_read_only%3Don",
                "depot",password);
        var db=new JdbcTemplate(source);
        if(!"on".equals(db.queryForObject("show transaction_read_only",String.class)) ||
                db.queryForObject("select current_setting('server_version_num')::integer / 10000",Integer.class)!=17 ||
                !Files.isSameFile(data.resolve("postgres"),Path.of(db.queryForObject("show data_directory",String.class))))
            throw new IOException("Die Prüfverbindung verweist nicht auf den lokalen PostgreSQL-17-Datenbestand.");
        if(history(db)){
            requireHistory(db);
            configure(source,MigrationVersion.LATEST).validate();
        }
        check39(db,structure(db));
        verifyStore(db,data,true);
    }

    // Only the COPY projections differ. An archive cannot choose SQL or a Flyway version.
    public static Runnable prepareRestore(DataSource source,int format){
        String target=switch(format){
            case 1,2,3,4,5,6 -> "1";
            default -> throw new IllegalArgumentException("Unbekanntes Sicherungsformat");
        };
        var db=new JdbcTemplate(source);
        if(history(db) || !structure(db).isEmpty())
            throw new IllegalStateException("Wiederherstellung erfordert eine leere Datenbank.");
        var flyway=configure(source,MigrationVersion.fromVersion(target));
        flyway.migrate();
        if(!target.equals(flyway.info().current().getVersion().getVersion()))
            throw new IllegalStateException("Falscher Migrationsstand für den Datenimport.");
        // The intermediate V1 state is private to this restore, never a valid service startup.
        return ()->apply(configure(source,MigrationVersion.LATEST),db);
    }

    // A normal installation commits V1 and V2 together. A partial restore must not start.
    private static void requireHistory(JdbcTemplate db){
        if(!db.queryForObject("""
                select exists(select 1 from flyway_schema_history where success and
                    version=? and type='BASELINE' and description=?)
                or (exists(select 1 from flyway_schema_history where success and
                        version='1' and type='SQL' and script='V1__repository_and_backup_data.sql')
                    and exists(select 1 from flyway_schema_history where success and
                        version='2' and type='SQL' and script='V2__local_state_and_indexes.sql'))
                """,Boolean.class,BASELINE,DESCRIPTION))
            throw new IllegalStateException("Fehlende oder unvollständige Jarbor-Migrationshistorie.");
    }

    private static void migrate(Flyway flyway,Path data){
        var db=new JdbcTemplate(flyway.getConfiguration().getDataSource());
        if(history(db)){
            requireHistory(db);
        }else{
            var existing=structure(db);
            if(!existing.isEmpty()){
                check39(db,existing);
                verifyStore(db,data,false);
                flyway.baseline();
            }
        }
        apply(flyway,db);
    }

    private static void verifyStore(JdbcTemplate db,Path data,boolean required){
        var ids=db.queryForList("select store_id::text from storage_policy where bound",String.class);
        if(ids.isEmpty()){
            if(required)throw new IllegalStateException("Der Objektspeicher ist nicht an die Datenbank gebunden.");
            return;
        }
        var marker=data.resolve("objects/.depot-store");
        try{
            if(!Files.isRegularFile(marker,LinkOption.NOFOLLOW_LINKS) || Files.size(marker)!=36
                    || !Files.readString(marker).equals(ids.getFirst()))
                throw new IllegalStateException("Jarbor 3.9: Datenbank und Objektverzeichnis passen nicht zusammen.");
        }catch(IOException e){throw new UncheckedIOException(e);}
    }

    private static void apply(Flyway flyway,JdbcTemplate db){
        flyway.migrate();
        flyway.validate();
        // Keep this check tied to V2. A later migration can change the contract.
        if(BASELINE.equals(flyway.info().current().getVersion().getVersion()))
            check39(db,structure(db));
    }

    private static boolean history(JdbcTemplate db){
        return db.queryForObject("""
                select to_regclass(format('%I.flyway_schema_history',current_schema())) is not null
                """,Boolean.class);
    }

    private static String resource(String name){
        try{
            return new ClassPathResource("db/compatibility/"+name).getContentAsString(StandardCharsets.UTF_8);
        }catch(IOException e){throw new UncheckedIOException(e);}
    }

    private static Set<String> structure(JdbcTemplate db){
        return new TreeSet<>(db.queryForList(resource("structure.sql"),String.class));
    }

    private static void check39(JdbcTemplate db,Set<String> actual){
        var expected=new TreeSet<>(resource("schema-3.9.txt").lines().toList());
        if(!expected.equals(actual)){
            expected.removeAll(actual);
            String missing=expected.isEmpty()?"zusätzliche Datenbankobjekte":expected.first();
            throw new IllegalStateException("Datenbankschema weicht von Jarbor 3.9 ab. Struktur prüfen: "+missing);
        }
        if(!db.queryForObject("""
                select exists(select 1 from depot_setup where step='repositories')
                   and exists(select 1 from storage_policy where singleton)
                   and exists(select 1 from backup_policy where singleton)
                   and exists(select 1 from monitor_policy where singleton)
                   and exists(select 1 from integrity_plan where singleton)
                   and exists(select 1 from pom_worker where singleton)
                """,Boolean.class))
            throw new IllegalStateException("Jarbor-Grunddaten unvollständig. Sicherung und Version prüfen.");
    }
}
