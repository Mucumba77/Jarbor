package dev.jarbor;

import dev.jarbor.analysis.MavenWorker;
import dev.jarbor.shared.Installation;
import dev.jarbor.shared.DepotProperties;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import dev.jarbor.cli.JarborCli;
import dev.jarbor.configuration.InstanceConfig;
import dev.jarbor.configuration.InstanceFiles;
import dev.jarbor.configuration.LocalDatabase;
import dev.jarbor.operations.ServerChecks;
import dev.jarbor.setup.Setup;
import java.io.*;
import java.nio.channels.*;
import java.nio.file.*;
import java.util.*;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.actuate.autoconfigure.endpoint.jmx.JmxEndpointAutoConfiguration;
import org.springframework.boot.actuate.autoconfigure.web.server.ManagementContextAutoConfiguration;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.autoconfigure.condition.ConditionalOnBooleanProperty;
import org.springframework.boot.servlet.filter.OrderedFormContentFilter;
import org.springframework.context.annotation.Bean;
import jakarta.servlet.http.HttpServletRequest;

// Keep the existing authenticated management API as the only operational interface.
@SpringBootApplication(exclude={ManagementContextAutoConfiguration.class,JmxEndpointAutoConfiguration.class})
@EnableConfigurationProperties(DepotProperties.class)
public class Jarbor {
    // A Maven PUT always carries file bytes, even if a client defaults to a form content type.
    @Bean
    @ConditionalOnBooleanProperty(name="spring.mvc.formcontent.filter.enabled",matchIfMissing=true)
    OrderedFormContentFilter formContentFilter(){
        return new OrderedFormContentFilter(){
            @Override protected boolean shouldNotFilter(HttpServletRequest request){
                return "PUT".equals(request.getMethod()) && request.getServletPath().startsWith("/artifactory/");
            }
        };
    }

    public static void main(String[] args) throws Exception {
        if(args.length>0 && args[0].equals("cli")){
            System.exit(JarborCli.run(Arrays.copyOfRange(args,1,args.length),System.getenv(),System.out,System.err));
            return;
        }
        if(args.length==1 && "--maven-model".equals(args[0])){
            MavenWorker.main(args);
            return;
        }
        if(args.length>0 && args[0].equals("setup")){
            try{Setup.run(new ServerChecks(),Installation.program(),Arrays.copyOfRange(args,1,args.length));}
            catch(Exception e){
                System.err.println("Setup abgebrochen. "+(e instanceof IOException?e.getMessage():"Eingaben und Dateizugriff prüfen."));
                System.exit(1);
            }
            return;
        }
        Path data = Path.of(System.getenv().getOrDefault("DEPOT_DATA","data")).toAbsolutePath().normalize();

        if(Files.notExists(data)){
            Files.createDirectories(data.getParent());
            InstanceFiles.createPrivate(data,true);
        }
        System.setProperty("depot.data",data.toString());
        LocalDatabase db = new LocalDatabase(data);
        FileLock lock = acquireDataLock(data);
        Runnable shutdown = () -> {
            try {
                db.close();
            } finally {
                releaseDataLock(lock,System.err);
            }
        };
        try {
            SpringApplication.getShutdownHandlers().add(shutdown);
            boolean local=System.getenv("DEPOT_JDBC")==null;
            boolean recovery=InstanceConfig.recoveryRequired(data);
            if(recovery){
                if(local)db.startExisting();
                InstanceConfig.recover(data,args);
            }
            var config=new InstanceConfig(data,System.getenv());
            if(local && !recovery)db.start();
            var server=config.server;
            System.setProperty("server.servlet.session.cookie.secure",String.valueOf(server.https()));
            System.setProperty("server.servlet.session.cookie.name","DEPOT_SESSION_"+server.port);
            SpringApplication app = new SpringApplication(Jarbor.class);
            app.addInitializers(ctx->{
                ctx.getBeanFactory().registerSingleton("depotServerConfig",server);
                ctx.getBeanFactory().registerSingleton("instanceConfig",config);
                ctx.getEnvironment().getPropertySources().addFirst(
                        new org.springframework.core.env.MapPropertySource("jarborInstance",config.properties()));
            });
            app.run(args);
            System.out.println("Jarbor "+server.origin()+"/ | Daten: "+data);
            if("windows-service".equals(System.getenv("DEPOT_SERVICE"))){
                System.out.println("DEPOT_SERVICE_READY");
                awaitServiceStop(System.in,System.err);
                System.exit(0);
            }
        } catch (Throwable t) {
            try { shutdown.run(); }
            catch (RuntimeException failure) { t.addSuppressed(failure); }
            throw t;
        }
    }

    // The host owns the pipe. EOF is a normal stop, including for an orphaned child.
    static void awaitServiceStop(InputStream pipe,PrintStream diagnostics){
        try(var input=new BufferedReader(new InputStreamReader(pipe))){
            for(String line;(line=input.readLine())!=null;) if(line.equals("stop")) break;
        }catch(IOException e){
            diagnostics.println("Jarbor: Fehler im Steuerkanal des Dienstes. Server wird beendet.");
        }
    }

    static FileLock acquireDataLock(Path data) throws IOException {
        var channel = FileChannel.open(data.resolve("depot.lock"), StandardOpenOption.CREATE, StandardOpenOption.WRITE);
        try {
            FileLock lock = channel.tryLock();
            if (lock == null) throw new IOException("Datenverzeichnis bereits in Benutzung: " + data);
            return lock;
        } catch (Throwable failure) {
            try { channel.close(); }
            catch (IOException closeFailure) { failure.addSuppressed(closeFailure); }
            throw failure;
        }
    }

    // Spring logging may already be shut down. Never echo paths or exception messages.
    static void releaseDataLock(FileLock lock,PrintStream diagnostics){
        try(var channel=lock.channel()){
            if(lock.isValid()) lock.release();
        }catch(IOException e){
            diagnostics.println("Jarbor: Fehler beim Freigeben der Datenverzeichnissperre.");
        }
    }
}
