package dev.jarbor.setup;

import dev.jarbor.artifactmodel.Checksums;
import java.io.*;
import java.nio.channels.FileChannel;
import java.nio.channels.OverlappingFileLockException;
import java.nio.file.*;
import java.nio.file.attribute.*;
import java.util.*;
import static java.nio.file.LinkOption.NOFOLLOW_LINKS;

/** Offline installer. Only files included in the package inventory are copied. */
public final class Setup {
    private Setup() {}
    private static final String INVENTORY="files.sha256";

    public static void run(InstallationChecks checks,Path program,String[] args) throws IOException {
        if(args.length==0) args=wizard();
        switch(args[0]){
            case "verify-release","install-signed","update-signed" -> SignedRelease.run(checks,program,args);
            case "verify" -> {
                check(args.length==1,"verify erwartet keine Parameter.");
                verify(program.toRealPath());
                System.out.println("Programmdateien geprüft.");
            }
            case "check" -> {
                check(args.length==2,"check <Datenordner>");
                var data=Path.of(args[1]).toRealPath();
                check(Files.isDirectory(data) && Files.isReadable(data),"Datenordner nicht lesbar.");
                System.out.println("Konfiguration gültig. "+checks.describe(data));
            }
            case "install","update" -> {
                boolean update=args[0].equals("update");
                check(args.length==(update?3:2),"install <Ziel> oder update <Programmordner> <Datenordner>");
                deploy(checks,program,Path.of(args[1]),update?Path.of(args[2]):null);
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
                    actual=HexFormat.of().formatHex(Checksums.digest("sha256").digest(
                            ("link:"+link).getBytes(java.nio.charset.StandardCharsets.UTF_8)));
                }else{
                    check(attrs.isRegularFile(),"Unzulässiger Dateityp.");
                    actual=Checksums.sha256(item);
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

    static void deploy(InstallationChecks checks,Path source,Path destination,Path data) throws IOException {
        deploy(checks,source,destination,data,Setup.class.getPackage().getImplementationVersion());
    }

    static void deploy(InstallationChecks checks,Path source,Path destination,Path data,String trustedVersion) throws IOException {
        check(destination.isAbsolute() && destination.normalize().getParent()!=null,"Absoluten Zielpfad angeben.");
        var root=source.toRealPath();
        var parent=destination.normalize().getParent().toRealPath();
        var target=parent.resolve(destination.normalize().getFileName());
        separate(root,target);
        System.out.println("Paket und Ziel prüfen …");
        var entries=verify(root);
        var candidate=ProgramVersion.read(root);
        candidate.requireCandidate(trustedVersion);
        if(data==null){
            check(Files.notExists(target,NOFOLLOW_LINKS),"Ziel existiert bereits. Für Updates update verwenden.");
            stage(root,target,entries,candidate,null);
            return;
        }
        check(data.isAbsolute() && System.getenv("DEPOT_JDBC")==null,"Update erfordert einen absoluten Datenpfad und lokales PostgreSQL.");
        data=data.toRealPath();
        check(Files.isDirectory(target,NOFOLLOW_LINKS) && target.equals(target.toRealPath()),"Ungültiger Programmordner.");
        separate(target,data);
        separate(root,data);
        var installed=ProgramVersion.read(target);
        candidate.requireSupportedSource(installed);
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
            checks.describe(data);
            checks.verifyBackup(data);
            checks.verifyDatabase(data);
            check(Files.notExists(data.resolve("postgres/postmaster.pid"),NOFOLLOW_LINKS),
                    "PostgreSQL läuft noch. Zuerst vollständig stoppen.");
            stage(root,target,entries,candidate,installed);
        }catch(OverlappingFileLockException inUse){
            throw new IOException("Jarbor läuft noch. Zuerst vollständig stoppen.",inUse);
        }
    }

    private static void stage(Path root,Path target,Map<String,String> entries,
                              ProgramVersion candidate,ProgramVersion installed) throws IOException {
        boolean update=installed!=null;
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
            check(verify(stage).equals(entries) && candidate.equals(ProgramVersion.read(stage)),
                    "Paket während der Installation geändert.");
            if(update){
                check(Files.isDirectory(target,NOFOLLOW_LINKS) && installed.equals(ProgramVersion.read(target)),
                        "Zielinstallation wurde während der Prüfung geändert.");
                Files.move(target,previous);
            }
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
