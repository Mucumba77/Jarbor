package dev.jarbor;

import dev.jarbor.configuration.InstanceConfig;
import dev.jarbor.configuration.LocalDatabase;
import dev.jarbor.configuration.ServerConfig;
import java.io.IOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.parallel.Isolated;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.jdbc.autoconfigure.JdbcConnectionDetails;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.boot.tomcat.servlet.TomcatServletWebServerFactory;
import org.springframework.boot.web.server.WebServerFactoryCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistrar;
import org.springframework.util.FileSystemUtils;
import org.testcontainers.postgresql.PostgreSQLContainer;

/** Each class gets a new Spring context, database, HTTP listener and object store. */
@SpringBootTest(classes=Jarbor.class,webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties={"server.address=127.0.0.1","server.servlet.session.cookie.name=DEPOT_SESSION_IT",
                "spring.datasource.url=jdbc:postgresql://127.0.0.1:0/unconfigured"})
@Import(JarborPostgresIT.Fixture.class)
@Isolated
@DirtiesContext(classMode=DirtiesContext.ClassMode.AFTER_CLASS)
abstract class JarborPostgresIT {
    // Make the directory a dependency of the cluster, so it is removed only after shutdown.
    static final class TestDirectory implements AutoCloseable {
        final Path path;

        TestDirectory() throws IOException {
            if(!System.getenv().getOrDefault("DEPOT_BACKUPS","").isBlank())
                throw new IllegalStateException("Integration tests require a private backup directory");
            path=Files.createTempDirectory("jarbor-it-");
        }

        @Override public void close() throws IOException {
            if(!Files.notExists(path.resolve("postgres/postmaster.pid"),LinkOption.NOFOLLOW_LINKS))
                throw new IOException("Check the temporary PostgreSQL cluster before removal: "+path);
            FileSystemUtils.deleteRecursively(path);
        }
    }

    @TestConfiguration(proxyBeanMethods=false)
    static class Fixture {
        @Bean TestDirectory testDirectory(@Value("${jarbor.it.backend:container}") String backend) throws IOException {
            if(!backend.equals("container") && !backend.equals("local"))
                throw new IllegalArgumentException("Expected -Djarbor.it.postgres=container or local");
            return new TestDirectory();
        }

        @Bean InstanceConfig instanceConfig(TestDirectory data) throws IOException {
            return new InstanceConfig(data.path,Map.of());
        }

        @Bean DynamicPropertyRegistrar instanceProperties(InstanceConfig config){
            // Jarbor.main normally installs these settings before starting Spring.
            return properties->{
                config.properties().forEach((key,value)->properties.add(key,()->value));
            };
        }

        @Bean ServerConfig depotServerConfig(InstanceConfig config){
            return config.server;
        }

        @Bean WebServerFactoryCustomizer<TomcatServletWebServerFactory> ephemeralListener(){
            // The production ServerConfig requires a nonzero port. Bind atomically to a free port in tests.
            return factory->factory.addConnectorCustomizers(connector->connector.setPort(0));
        }

        @Bean
        @ServiceConnection
        @ConditionalOnProperty(name="jarbor.it.backend",havingValue="container",matchIfMissing=true)
        PostgreSQLContainer postgres(){
            return new PostgreSQLContainer("postgres:17.12-bookworm")
                    .withDatabaseName("jarbor_it").withUsername("jarbor").withPassword(UUID.randomUUID().toString());
        }

        @Bean(destroyMethod="close")
        @ConditionalOnProperty(name="jarbor.it.backend",havingValue="local")
        LocalDatabase localDatabase(TestDirectory data){
            return new LocalDatabase(data.path);
        }

        @Bean
        @ConditionalOnProperty(name="jarbor.it.backend",havingValue="local")
        JdbcConnectionDetails localConnection(LocalDatabase database) throws Exception {
            int port;
            try(var socket=new ServerSocket(0,1,InetAddress.getByName("127.0.0.1"))){
                port=socket.getLocalPort();
            }
            String password=database.start(port,false);
            return new JdbcConnectionDetails(){
                @Override public String getJdbcUrl(){return "jdbc:postgresql://127.0.0.1:"+port+"/postgres";}
                @Override public String getUsername(){return "depot";}
                @Override public String getPassword(){return password;}
            };
        }
    }
}
