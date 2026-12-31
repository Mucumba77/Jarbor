package dev.jarbor.configuration;

import java.io.*;
import java.nio.file.*;
import java.util.*;

public final class LocalDatabase {
    private final Path data;
    private final Path cluster;
    private final Path bin;
    private boolean running;
    public LocalDatabase(Path data) {
        this.data = data;
        cluster = data.resolve("postgres");
        bin = Path.of(System.getenv().getOrDefault("DEPOT_PG_HOME","postgres")).toAbsolutePath().resolve("bin");
    }
    public synchronized void start() throws Exception {
        start(55438,true);
    }
    public synchronized void startExisting() throws Exception {
        if(!Files.isDirectory(cluster,LinkOption.NOFOLLOW_LINKS))
            throw new IOException("Offene Einstellungen erfordern die bisherige Datenbank. PostgreSQL und DEPOT_JDBC prüfen.");
        start();
    }
    public synchronized String start(int port,boolean primary) throws Exception {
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
        String pwd=InstanceFiles.secret(password);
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
        // The Windows service may already have closed its control pipe when pg_ctl
        // runs in the shutdown hook. Never pass that handle on as standard input.
        var process=new ProcessBuilder(cmd)
                .redirectOutput(ProcessBuilder.Redirect.INHERIT)
                .redirectError(ProcessBuilder.Redirect.INHERIT)
                .start();
        process.getOutputStream().close();
        if (process.waitFor() != 0)
            throw new IOException(name + " fehlgeschlagen. Siehe " + data.resolve("postgres.log"));
    }
    public synchronized void close() {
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
