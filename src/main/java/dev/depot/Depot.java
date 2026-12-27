package dev.depot;

import java.io.*;
import java.nio.channels.*;
import java.nio.file.*;
import java.nio.file.attribute.*;
import java.security.SecureRandom;
import java.util.*;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.autoconfigure.condition.ConditionalOnBooleanProperty;
import org.springframework.boot.web.servlet.filter.OrderedFormContentFilter;
import org.springframework.context.annotation.Bean;
import jakarta.servlet.http.HttpServletRequest;

@SpringBootApplication
public class Depot {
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

    static Path program(){
        return new org.springframework.boot.system.ApplicationHome(Depot.class).getDir().toPath().toAbsolutePath().normalize();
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
            try{Setup.run(program(),Arrays.copyOfRange(args,1,args.length));}
            catch(Exception e){
                System.err.println("Setup abgebrochen. "+(e instanceof IOException?e.getMessage():"Eingaben und Dateizugriff prüfen."));
                System.exit(1);
            }
            return;
        }
        Path data = Path.of(System.getenv().getOrDefault("DEPOT_DATA","data")).toAbsolutePath().normalize();

        if(Files.notExists(data)){
            Files.createDirectories(data.getParent());
            createPrivate(data,true);
        }
        System.setProperty("depot.data",data.toString());
        var channel = FileChannel.open(data.resolve("depot.lock"), StandardOpenOption.CREATE, StandardOpenOption.WRITE);
        FileLock lock = channel.tryLock();
        if (lock == null) throw new IOException("Datenverzeichnis bereits in Benutzung: " + data);
        LocalDatabase db = new LocalDatabase(data);
        try {
            SpringApplication.getShutdownHandlers().add(() -> {
                db.close();
                try { lock.release(); channel.close(); } catch (IOException ignored) { }
            });
            var config=new InstanceConfig(data,System.getenv());
            var server=config.server;
            System.setProperty("server.servlet.session.cookie.secure",String.valueOf(server.https()));
            System.setProperty("server.servlet.session.cookie.name","DEPOT_SESSION_"+server.port);
            if (System.getenv("DEPOT_JDBC") == null) db.start();
            SpringApplication app = new SpringApplication(Depot.class);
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
                // The service host owns this private pipe. EOF also stops an orphaned child.
                try(var input=new BufferedReader(new InputStreamReader(System.in))){
                    for(String line;(line=input.readLine())!=null;) if(line.equals("stop")) break;
                }catch(IOException ignored){}
                System.exit(0);
            }
        } catch (Throwable t) {
            db.close();
            channel.close();
            throw t;
        }
    }

    static String randomToken() {
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    static Path createPrivate(Path file,boolean directory) throws IOException {
        if(file.getFileSystem().supportedFileAttributeViews().contains("posix")){
            var mode=PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString(directory?"rwx------":"rw-------"));
            return directory?Files.createDirectory(file,mode):Files.createFile(file,mode);
        }
        if(directory) Files.createDirectory(file); else Files.createFile(file);
        var view=Files.getFileAttributeView(file,AclFileAttributeView.class,LinkOption.NOFOLLOW_LINKS);
        if(view==null) throw new IOException("Kein Dateizugriffsschutz: "+file);
        var rule=AclEntry.newBuilder().setType(AclEntryType.ALLOW)
                .setPrincipal(view.getOwner()).setPermissions(EnumSet.allOf(AclEntryPermission.class));
        if(directory) rule.setFlags(AclEntryFlag.DIRECTORY_INHERIT,AclEntryFlag.FILE_INHERIT);
        var rules=new ArrayList<AclEntry>();
        rules.add(rule.build());
        // Retain the installer's existing local administrators rule on service backups.
        // The offline updater runs as an administrator, not as LocalService.
        String admins=System.getenv("DEPOT_SERVICE_ADMINS");
        if(admins!=null && System.getProperty("depot.data")!=null && "windows-service".equals(System.getenv("DEPOT_SERVICE"))
                && file.startsWith(Path.of(System.getProperty("depot.data")).resolve("backups"))){
            view.getAcl().stream().filter(a->a.type()==AclEntryType.ALLOW &&
                    a.principal().getName().equalsIgnoreCase(admins)).forEach(rules::add);
        }
        view.setAcl(rules);
        return file;
    }

    static String secret(Path file) throws IOException {
        if (!Files.exists(file, LinkOption.NOFOLLOW_LINKS)) {
            createPrivate(file,false);
            Files.writeString(file, randomToken() + "\n", StandardOpenOption.WRITE);
        }
        if (!Files.isRegularFile(file, LinkOption.NOFOLLOW_LINKS)) throw new IOException("Ungültige Schlüsseldatei");
        String token = Files.readString(file).strip();
        if (token.length() < 32) throw new IOException("Ungültige Schlüsseldatei: " + file);
        return token;
    }
}

final class LocalDatabase {
    private final Path data;
    private final Path cluster;
    private final Path bin;
    private boolean running;
    LocalDatabase(Path data) {
        this.data = data;
        cluster = data.resolve("postgres");
        bin = Path.of(System.getenv().getOrDefault("DEPOT_PG_HOME","postgres")).toAbsolutePath().resolve("bin");
    }
    synchronized void start() throws Exception {
        start(55438,true);
    }
    synchronized String start(int port,boolean primary) throws Exception {
        Path password = data.resolve("postgres.secret");
        boolean init = !Files.exists(cluster);
        if (!init && (!Files.isRegularFile(cluster.resolve("PG_VERSION")) || !Files.exists(password)))
            throw new IOException("PostgreSQL-Verzeichnis unvollständig. Start abgebrochen.");
        if (!init && Files.exists(cluster.resolve("postmaster.pid"))) {
            var status = new ProcessBuilder(bin.resolve(File.separatorChar=='/'?"pg_ctl":"pg_ctl.exe").toString(),
                    "status","-D",cluster.toString()).redirectOutput(ProcessBuilder.Redirect.DISCARD).start();
            if (status.waitFor()==0)
                throw new IOException("PostgreSQL läuft noch. Vor dem Neustart den eigenen Cluster prüfen: "+cluster);
        }
        String pwd=Depot.secret(password);
        if(primary){
            System.setProperty("spring.datasource.password",pwd);
            System.setProperty("spring.datasource.username","depot");
        }
        if (init) run("initdb", "-D", cluster.toString(), "-U", "depot", "--pwfile=" + password,
                "--auth=scram-sha-256", "--encoding=UTF8", "--locale=C");
        run("pg_ctl", "-D", cluster.toString(), "-l", data.resolve("postgres.log").toString(),
                "-o", "-h 127.0.0.1 -p "+port + (File.separatorChar=='/'?" -c unix_socket_directories=''":""), "-w", "start");
        running = true;
        return pwd;
    }
    private void run(String name, String... args) throws Exception {
        var cmd = new ArrayList<String>();
        cmd.add(bin.resolve(name + (File.separatorChar == '\\' ? ".exe" : "")).toString());
        cmd.addAll(List.of(args));
        if (new ProcessBuilder(cmd).inheritIO().start().waitFor() != 0)
            throw new IOException(name + " fehlgeschlagen. Siehe " + data.resolve("postgres.log"));
    }
    synchronized void close() {
        if (running) {
            // A Windows console interrupt can reach both Java and PostgreSQL.
            var pid=cluster.resolve("postmaster.pid");
            try {
                if(Files.exists(pid)) run("pg_ctl", "-D", cluster.toString(), "-m", "fast", "-w", "stop");
            } catch (Exception e) {
                if(Files.exists(pid)) System.err.println(e.getMessage());
            }
            running = false;
        }
    }
}
