package dev.depot;

import java.io.*;
import java.nio.channels.FileChannel;
import java.nio.file.*;
import java.nio.file.attribute.*;
import java.security.DigestInputStream;
import java.time.Instant;
import java.util.*;
import java.util.jar.JarFile;
import java.util.zip.ZipFile;
import static java.nio.file.LinkOption.NOFOLLOW_LINKS;

/** Offline installer. Only files included in the package inventory are copied. */
final class Setup {
    private static final String INVENTORY="files.sha256";

    static void run(Path program,String[] args) throws IOException {
        if(args.length==0) args=wizard();
        switch(args[0]){
            case "verify-release","install-signed","update-signed" -> SignedRelease.run(program,args);
            case "verify" -> {
                check(args.length==1,"verify erwartet keine Parameter.");
                verify(program.toRealPath());
                System.out.println("Programmdateien geprüft.");
            }
            case "check" -> {
                check(args.length==2,"check <Datenordner>");
                var data=Path.of(args[1]).toRealPath();
                check(Files.isDirectory(data) && Files.isReadable(data),"Datenordner nicht lesbar.");
                var server=new InstanceConfig(data,System.getenv()).server;
                System.out.println("Konfiguration gültig. "+server.origin()+
                        (server.https()?" · Zertifikat bis "+server.expires:" · lokales HTTP"));
            }
            case "install","update" -> {
                boolean update=args[0].equals("update");
                check(args.length==(update?3:2),"install <Ziel> oder update <Programmordner> <Datenordner>");
                deploy(program,Path.of(args[1]),update?Path.of(args[2]):null);
            }
            default -> throw new IOException("Befehle: verify-release, install-signed, update-signed, verify, check, install, update");
        }
    }

    private static String[] wizard() throws IOException {
        Console console=System.console();
        check(console!=null,"Konsole erforderlich. Alternativ verify, check, install oder update angeben.");
        console.printf("Jarbor · Installation und Update%n1  Neu in separaten Ordner installieren%n"+
                "2  Gestoppte Installation aktualisieren%n3  Serverkonfiguration prüfen%n4  Paket prüfen%n");
        String action=console.readLine("Auswahl [1–4] > ");
        if("4".equals(action)) return new String[]{"verify"};
        if("3".equals(action)) return new String[]{"check",console.readLine("Datenordner > ")};
        boolean update="2".equals(action);
        check(update || "1".equals(action),"Keine Auswahl.");
        if(update) console.printf("Zuerst sichern, Sicherung prüfen und den Server vollständig stoppen.%n"+
                "Das bisherige Programm bleibt als Nachbarordner erhalten.%n");
        String target=console.readLine("Programmordner (absoluter Pfad) > ");
        String data=update?console.readLine("Datenordner mit lokaler Sicherung > "):null;
        check("JA".equals(console.readLine("Vorgang für %s ausführen? JA > ",target)),"Keine Bestätigung.");
        return update?new String[]{"update",target,data}:new String[]{"install",target};
    }

    private static void check(boolean ok,String message) throws IOException {
        if(!ok) throw new IOException(message);
    }
    private static String hash(Path file) throws IOException {
        var digest=Storage.hash("sha256");
        try(var in=new DigestInputStream(Files.newInputStream(file,NOFOLLOW_LINKS),digest)){
            in.transferTo(OutputStream.nullOutputStream());
        }
        return HexFormat.of().formatHex(digest.digest());
    }

    private static Map<String,String> inventory(Path root) throws IOException {
        Path list=root.resolve(INVENTORY);
        check(Files.isRegularFile(list,NOFOLLOW_LINKS) && Files.size(list)<4_000_000,"Dateiliste fehlt oder ist ungültig.");
        var result=new LinkedHashMap<String,String>();
        for(String line:Files.readAllLines(list)){
            check(line.length()>66 && line.substring(0,66).matches("[a-f0-9]{64}  "),"Fehlerhafte Dateiliste.");
            String name=line.substring(66);
            Path item=root.resolve(name).normalize();
            check(!name.contains("\\") && !name.contains(":") && item.startsWith(root) &&
                    root.relativize(item).toString().replace('\\','/').equals(name) && !name.equals(INVENTORY)
                    && result.put(name,line.substring(0,64))==null,"Ungültiger Paketpfad.");
        }
        check(result.containsKey("depot.jar") && result.containsKey("README.md"),"Unvollständiges Paket.");
        return result;
    }

    static Map<String,String> verify(Path root) throws IOException {
        var entries=inventory(root);
        var remaining=new HashSet<>(entries.keySet());
        try(var tree=Files.walk(root)){
            for(var item:tree.toList()){
                var attrs=Files.readAttributes(item,BasicFileAttributes.class,NOFOLLOW_LINKS);
                if(attrs.isDirectory()) continue;
                String name=root.relativize(item).toString().replace('\\','/');
                if(name.equals(INVENTORY)) continue;
                check(remaining.remove(name),"Nicht im Paket enthaltene Datei. "+name);
                String actual;
                if(attrs.isSymbolicLink()){
                    Path link=Files.readSymbolicLink(item);
                    check(!link.isAbsolute() && item.toRealPath().startsWith(root),"Ungültige Verknüpfung.");
                    actual=HexFormat.of().formatHex(Storage.hash("sha256").digest(
                            ("link:"+link).getBytes(java.nio.charset.StandardCharsets.UTF_8)));
                }else{
                    check(attrs.isRegularFile(),"Unzulässiger Dateityp.");
                    actual=hash(item);
                }
                check(entries.get(name).equals(actual),"Prüfsumme stimmt nicht. "+name);
            }
        }
        check(remaining.isEmpty(),"Programmdateien fehlen.");
        return entries;
    }

    static void separate(Path a,Path b) throws IOException {
        check(!a.startsWith(b) && !b.startsWith(a),"Paket, Installation und Daten müssen getrennt liegen.");
    }

    static void deploy(Path source,Path destination,Path data) throws IOException {
        check(destination.isAbsolute() && destination.normalize().getParent()!=null,"Absoluten Zielpfad angeben.");
        var root=source.toRealPath();
        var parent=destination.normalize().getParent().toRealPath();
        var target=parent.resolve(destination.normalize().getFileName());
        separate(root,target);
        System.out.println("Paket und Ziel prüfen …");
        var entries=verify(root);
        if(data==null){
            check(Files.notExists(target,NOFOLLOW_LINKS),"Ziel existiert bereits. Für Updates update verwenden.");
            stage(root,target,entries,false);
            return;
        }
        check(data.isAbsolute() && System.getenv("DEPOT_JDBC")==null,"Update erfordert einen absoluten Datenpfad und lokales PostgreSQL.");
        data=data.toRealPath();
        check(Files.isDirectory(target,NOFOLLOW_LINKS) && target.equals(target.toRealPath()),"Ungültiger Programmordner.");
        separate(target,data);
        separate(root,data);
        var jar=target.resolve("depot.jar");
        check(Files.isRegularFile(jar,NOFOLLOW_LINKS),"Keine Jarbor- oder Depot-Installation im Ziel.");
        try(var archive=new JarFile(jar.toFile())){
            var main=archive.getManifest().getMainAttributes();
            check("dev.depot.Depot".equals(main.getValue("Start-Class")) &&
                    Set.of("0.9.0","1.0.0","1.1.0","1.2.0","1.3.0","1.4.0","1.5.0","1.6.0","1.7.0","1.8.0","1.9.0","2.0.0","2.1.0","2.2.0","2.3.0","2.4.0","2.5.0","2.6.0","2.7.0","2.8.0","2.9.0","3.0.0","3.1.0","3.2.0","3.3.0","3.4.0","3.5.0","3.6.0","3.7.0","3.8.0","3.9.0").contains(main.getValue("Implementation-Version")),
                    "Dieses Update unterstützt Depot 0.9.0, 1.0.0, 1.1.0, 1.2.0, 1.3.0, 1.4.0, 1.5.0, 1.6.0, 1.7.0, 1.8.0, 1.9.0, 2.0.0, 2.1.0, 2.2.0, 2.3.0, 2.4.0, 2.5.0 sowie Jarbor 2.6.0, 2.7.0, 2.8.0, 2.9.0, 3.0.0, 3.1.0, 3.2.0, 3.3.0, 3.4.0, 3.5.0, 3.6.0, 3.7.0, 3.8.0 und 3.9.0.");
        }
        check(Files.isDirectory(data.resolve("objects"),NOFOLLOW_LINKS) &&
                Files.isDirectory(data.resolve("postgres"),NOFOLLOW_LINKS) &&
                Files.isRegularFile(data.resolve("connections.key"),NOFOLLOW_LINKS) &&
                Files.isRegularFile(data.resolve("postgres.secret"),NOFOLLOW_LINKS) &&
                Files.isRegularFile(data.resolve("depot.lock"),NOFOLLOW_LINKS) &&
                Files.isRegularFile(data.resolve("postgres/PG_VERSION"),NOFOLLOW_LINKS) &&
                Files.readString(data.resolve("postgres/PG_VERSION")).strip().equals("17"),
                "Gestoppte Instanz mit integriertem PostgreSQL 17 erforderlich.");
        try(var channel=FileChannel.open(data.resolve("depot.lock"),StandardOpenOption.WRITE,NOFOLLOW_LINKS);
            var lock=channel.tryLock()){
            check(lock!=null && Files.notExists(data.resolve("postgres/postmaster.pid"),NOFOLLOW_LINKS),
                    "Jarbor oder PostgreSQL läuft noch. Zuerst vollständig stoppen.");
            new InstanceConfig(data,System.getenv());
            verifyBackup(data);
            stage(root,target,entries,true);
        }
    }

    private static void verifyBackup(Path data) throws IOException {
        Path folder=data.resolve("backups");
        check(Files.isDirectory(folder,NOFOLLOW_LINKS),"Sicherung im Datenordner unter backups erforderlich.");
        BackupArchive.Index latest=null;
        try(var files=Files.newDirectoryStream(folder,"*.json")){
            for(var file:files){
                String name=file.getFileName().toString();
                if(!name.matches("[a-f0-9-]{36}[.]json")) continue;
                check(Files.isRegularFile(file,NOFOLLOW_LINKS) && Files.size(file)<=4096,"Ungültiger Sicherungsindex.");
                var index=Catalog.json.readValue(Files.readAllBytes(file),BackupArchive.Index.class);
                check(name.equals(index.id()+".json"),"Sicherungsindex passt nicht zum Dateinamen.");
                var created=Instant.parse(index.created());
                if(latest==null || created.isAfter(Instant.parse(latest.created()))) latest=index;
            }
        }
        check(latest!=null,"Keine lokale Sicherung vorhanden.");
        System.out.println("Letzte Sicherung prüfen · "+latest.created());
        Path file=folder.resolve(latest.id()+".zip");
        check(Files.isRegularFile(file,NOFOLLOW_LINKS) && Files.size(file)==latest.bytes() &&
                hash(file).equals(latest.sha256()),"Sicherung fehlt oder ist beschädigt.");
        try(var zip=new ZipFile(file.toFile())){
            var result=BackupArchive.check(zip,latest,null);
            check(hash(data.resolve("objects/.depot-store")).equals(result.hashes().get("objects/.depot-store")),
                    "Sicherung gehört nicht zu diesem Objektspeicher.");
        }
    }

    private static void stage(Path root,Path target,Map<String,String> entries,boolean update) throws IOException {
        var parent=target.getParent();
        long bytes=Files.size(root.resolve(INVENTORY));
        for(var name:entries.keySet()) bytes+=Files.size(root.resolve(name));
        check(Files.isWritable(parent) && Files.getFileStore(parent).getUsableSpace()>bytes,
                "Schreibzugriff und freien Platz am Ziel prüfen.");
        String suffix=UUID.randomUUID().toString();
        Path stage=parent.resolve(".depot-stage-"+suffix);
        Path previous=parent.resolve(target.getFileName()+".previous-"+suffix);
        Files.createDirectory(stage);
        System.out.println("Programmdateien bereitstellen …");
        try{
            var names=new ArrayList<>(entries.keySet());
            names.add(INVENTORY);
            for(String name:names){
                var original=root.resolve(name);
                var copy=stage.resolve(name);
                Files.createDirectories(copy.getParent());
                Files.copy(original,copy,NOFOLLOW_LINKS);
                if(File.separatorChar=='/' && !Files.isSymbolicLink(copy)){
                    var mode=Files.getPosixFilePermissions(original).contains(PosixFilePermission.OWNER_EXECUTE)?"rwxr-xr-x":"rw-r--r--";
                    Files.setPosixFilePermissions(copy,PosixFilePermissions.fromString(mode));
                }
            }
            if(File.separatorChar=='/'){
                try(var tree=Files.walk(stage)){
                    for(var dir:tree.filter(p->Files.isDirectory(p,NOFOLLOW_LINKS)).toList())
                        Files.setPosixFilePermissions(dir,PosixFilePermissions.fromString("rwxr-xr-x"));
                }
            }
            check(verify(stage).equals(entries),"Paket während der Installation geändert.");
            if(update) Files.move(target,previous);
            try{Files.move(stage,target);}
            catch(IOException e){
                if(update) Files.move(previous,target);
                throw e;
            }
        }finally{
            if(Files.isDirectory(stage,NOFOLLOW_LINKS)){
                try(var files=Files.walk(stage)){
                    for(var file:files.sorted(Comparator.reverseOrder()).toList()) Files.delete(file);
                }
            }
        }
        if(update) System.out.println("Vorherige Programmversion · "+previous);
        System.out.println("Jarbor installiert · "+target);
        System.out.println("Nächste Schritte zum Dienststart und zur Prüfung stehen in README.md.");
    }
}
