package dev.jarbor.infrastructure;

import dev.jarbor.infrastructure.database.DatabaseMigrations;
import java.io.*;
import java.net.*;
import java.nio.charset.Charset;
import java.nio.file.*;
import java.util.*;

import static java.nio.file.LinkOption.NOFOLLOW_LINKS;

/** Offline check under the installer's instance lock. Never initialize, migrate or repair a cluster here. */
public final class UpdateDatabase implements AutoCloseable {
    private static final boolean WINDOWS=File.separatorChar=='\\';
    private final Path cluster;
    private final Path pid;
    private final Path control;
    private final Path postgres;
    private final List<String> prefix;
    private List<String> identity;

    private UpdateDatabase(Path data,Path home) throws IOException {
        cluster=data.resolve("postgres");
        pid=cluster.resolve("postmaster.pid");
        Path version=cluster.resolve("PG_VERSION");
        if(!Files.isDirectory(cluster,NOFOLLOW_LINKS) || !cluster.equals(cluster.toRealPath()) ||
                !Files.isRegularFile(version,NOFOLLOW_LINKS) || !Files.readString(version).strip().equals("17") ||
                !Files.notExists(pid,NOFOLLOW_LINKS))
            throw new IOException("Gestoppter lokaler PostgreSQL-17-Datenbestand erforderlich.");
        var bin=home.resolve("bin");
        control=bin.resolve(WINDOWS?"pg_ctl.exe":"pg_ctl");
        postgres=bin.resolve(WINDOWS?"postgres.exe":"postgres");
        if(!bin.isAbsolute() || !bin.equals(bin.toRealPath()) ||
                !Files.isRegularFile(control,NOFOLLOW_LINKS) || !Files.isExecutable(control) ||
                !Files.isRegularFile(postgres,NOFOLLOW_LINKS) || !Files.isExecutable(postgres))
            throw new IOException("PostgreSQL-Prüfprogramme im Setup fehlen oder sind nicht ausführbar.");
        // pg_ctl internally quotes its paths for a shell on Unix. Reject substitutions inside double quotes.
        for(var path:List.of(bin,cluster)){
            String unsafe=WINDOWS?"%!\"\r\n":"$`\\\"\r\n";
            if(path.toString().chars().anyMatch(c->unsafe.indexOf(c)>=0))
                throw new IOException("Ungeeignete Sonderzeichen im PostgreSQL- oder Datenpfad.");
        }
        var args=new ArrayList<String>();
        if(!WINDOWS){
            int uid=(Integer)Files.getAttribute(Path.of("/proc/self"),"unix:uid");
            if(uid==0){
                var service=cluster.getFileSystem().getUserPrincipalLookupService().lookupPrincipalByName("depot");
                if(!Files.getOwner(cluster,NOFOLLOW_LINKS).equals(service))
                    throw new IOException("Der PostgreSQL-Datenordner muss dem Dienstkonto depot gehören.");
                args.addAll(List.of("/usr/sbin/runuser","-u","depot","--"));
            }else if(!Files.getAttribute(cluster,"unix:uid",NOFOLLOW_LINKS).equals(uid))
                throw new IOException("Die Prüfung als Eigentümer des PostgreSQL-Datenordners ausführen.");
        }
        prefix=List.copyOf(args);
    }

    private ProcessBuilder program(Path binary,String... options){
        var args=new ArrayList<>(prefix);
        args.add(binary.toString());
        args.addAll(List.of(options));
        var builder=new ProcessBuilder(args).redirectError(ProcessBuilder.Redirect.INHERIT);
        var env=builder.environment();
        if(!prefix.isEmpty()){
            // Never disclose the privileged installer's environment to the service account.
            env.clear();
            env.put("PATH","/usr/bin:/bin");
            env.put("LC_ALL","C.UTF-8");
        }else env.keySet().removeIf(k->k.startsWith("PG") || k.startsWith("LD_") || k.startsWith("DEPOT_"));
        return builder;
    }

    private static boolean await(Process process){
        // Always reap pg_ctl before attempting a stop, including an interrupted setup.
        boolean interrupted=false;
        try{
            for(;;){
                try{return process.waitFor()==0;}
                catch(InterruptedException e){interrupted=true;}
            }
        }finally{if(interrupted)Thread.currentThread().interrupt();}
    }

    private boolean run(String... options) throws IOException {
        var command=program(control,"-D",cluster.toString(),"-w","-t","60");
        command.command().addAll(List.of(options));
        return await(command.redirectOutput(ProcessBuilder.Redirect.DISCARD).start());
    }

    // As in pg_ctl, -C must come first for a configuration query on Windows.
    private void verifyDirectory() throws IOException {
        var probe=program(postgres,"-C","data_directory","-D",cluster.toString()).start();
        List<String> lines;
        boolean success;
        try(var output=probe.getInputStream()){
            var encoding=prefix.isEmpty()?Charset.forName(System.getProperty("native.encoding")):java.nio.charset.StandardCharsets.UTF_8;
            lines=new String(output.readAllBytes(),encoding).lines().toList();
        }finally{success=await(probe);}
        if(!success || lines.size()!=1 || !Path.of(lines.getFirst()).isAbsolute() ||
                !Files.isSameFile(cluster,Path.of(lines.getFirst())))
            throw new IOException("PostgreSQL-Konfiguration verweist nicht auf den vorgesehenen Datenordner.");
    }

    private synchronized void start(int port) throws IOException {
        verifyDirectory();
        String options="-h 127.0.0.1 -p "+port+
                " -c default_transaction_read_only=on -c autovacuum=off -c archive_mode=off"+
                " -c shared_preload_libraries= -c session_preload_libraries= -c local_preload_libraries="+
                (WINDOWS?"":" -c unix_socket_directories=''");
        if(Thread.currentThread().isInterrupted())throw new IOException("Updateprüfung unterbrochen.");
        if(!Files.notExists(pid,NOFOLLOW_LINKS))throw new IOException("PostgreSQL läuft bereits.");
        boolean ready=run("-p",postgres.toString(),"-l",WINDOWS?"NUL":"/dev/null","-o",options,"start");
        // Even a timed-out pg_ctl can leave a postmaster. Only stop the one on our reserved port.
        var marker=postmaster();
        if(marker.size()==4 && marker.get(3).equals(Integer.toString(port)))identity=marker;
        if(!ready || identity==null)throw new IOException("PostgreSQL konnte für die Updateprüfung nicht gestartet werden.");
        if(Thread.currentThread().isInterrupted())throw new IOException("Updateprüfung unterbrochen.");
    }

    private List<String> postmaster() throws IOException {
        if(!Files.isRegularFile(pid,NOFOLLOW_LINKS) || Files.size(pid)>8192)return List.of();
        // PID, data directory, start timestamp and TCP port. The remaining fields can change during shutdown.
        try(var lines=Files.lines(pid,java.nio.charset.StandardCharsets.ISO_8859_1)){return lines.limit(4).toList();}
    }

    @Override public synchronized void close() throws IOException {
        if(identity==null)return;
        if(!Files.notExists(pid,NOFOLLOW_LINKS)){
            if(!identity.equals(postmaster()) || !run("-m","fast","stop") || !Files.notExists(pid,NOFOLLOW_LINKS))
                throw new IOException("PostgreSQL nach der Prüfung nicht sicher beendet. Vor dem Update manuell prüfen.");
        }
        identity=null;
    }

    public static void verify(Path data,Path trustedHome) throws IOException {
        var secret=data.resolve("postgres.secret");
        if(!Files.isRegularFile(secret,NOFOLLOW_LINKS) || Files.size(secret)>4096)
            throw new IOException("Lokales PostgreSQL-Kennwort fehlt oder ist ungültig.");
        String password=Files.readString(secret).strip();
        if(password.length()<32)throw new IOException("Lokales PostgreSQL-Kennwort ist ungültig.");
        int port;
        try(var socket=new ServerSocket(0,1,InetAddress.getByName("127.0.0.1"))){port=socket.getLocalPort();}
        var check=new UpdateDatabase(data,trustedHome);
        var shutdown=new Thread(()->{
            try{check.close();}
            catch(IOException e){System.err.println(e.getMessage());}
        },"jarbor-update-stop");
        Runtime.getRuntime().addShutdownHook(shutdown);
        try(check){
            check.start(port);
            DatabaseMigrations.verifyUpdate(data,port,password);
        }catch(RuntimeException e){
            throw new IOException("Updateprüfung fehlgeschlagen. Datenbankschema, Migrationshistorie und Objektspeicher prüfen.",e);
        }finally{
            Runtime.getRuntime().removeShutdownHook(shutdown);
        }
    }
}
