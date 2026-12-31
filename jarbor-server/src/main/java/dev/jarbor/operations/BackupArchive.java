package dev.jarbor.operations;

import dev.jarbor.shared.Inputs;
import dev.jarbor.infrastructure.BackupData;
import dev.jarbor.artifactmodel.Checksums;
import dev.jarbor.artifacts.Storage;
import dev.jarbor.configuration.InstanceFiles;
import dev.jarbor.configuration.WebhookReferences;
import dev.jarbor.repositories.Catalog;
import java.io.*;
import java.nio.file.*;
import java.nio.file.attribute.BasicFileAttributes;
import java.security.*;
import java.time.Instant;
import java.util.*;
import java.util.zip.*;
import dev.jarbor.shared.DepotProperties;
import org.springframework.stereotype.Component;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import static java.nio.file.LinkOption.NOFOLLOW_LINKS;

/** The JSON file is the publication marker. A ZIP without its marker is never offered. */
@Component
class BackupArchive {
    record Index(UUID id,String created,boolean scheduled,long bytes,long objects,long files,String sha256){}
    record Manifest(int format,UUID id,long files,long objects,long groupSequence,Map<String,String> hashes) implements BackupData.Contents {}
    static final class MissingProfile extends IOException {
        MissingProfile(){super("Ein Zertifikatsprofil für eine Remote-Quelle oder einen Webhook fehlt. Bitte die PEM-Dateien im Ordner certificates prüfen.");}
    }
    private final Path data;
    final Path directory,restoreRoot;
    private final BackupData database;
    private final WebhookReferences webhooks;
    private final Catalog c;
    private final StorageGate gate;
    private final TransactionTemplate snapshot;

    BackupArchive(BackupData database,DepotProperties settings,Catalog c,StorageGate gate,TransactionTemplate tx,
                  WebhookReferences webhooks){
        this.database=database;
        this.webhooks=webhooks;
        this.data=settings.data().toAbsolutePath().normalize();
        String configured=System.getenv("DEPOT_BACKUPS");
        directory=(configured==null||configured.isBlank()?this.data.resolve("backups"):Path.of(configured)).toAbsolutePath().normalize();
        restoreRoot=this.data.resolve("restores");
        this.c=c;
        this.gate=gate;
        snapshot=new TransactionTemplate(Objects.requireNonNull(tx.getTransactionManager()));
        snapshot.setIsolationLevel(TransactionDefinition.ISOLATION_REPEATABLE_READ);
        snapshot.setReadOnly(true);
    }

    private static void ensure(boolean ok) throws IOException {
        if(!ok) throw new IOException("Sicherung unvollständig oder ungültig");
    }
    static void folder(Path dir) throws IOException {
        if(Files.notExists(dir,NOFOLLOW_LINKS)){
            Files.createDirectories(dir.getParent());
            InstanceFiles.createPrivate(dir,true);
        }
        ensure(Files.isDirectory(dir,NOFOLLOW_LINKS));
    }
    Path zip(UUID id){return directory.resolve(id+".zip");}
    Path marker(UUID id){return directory.resolve(id+".json");}
    boolean available(UUID id){
        return Files.isDirectory(directory,NOFOLLOW_LINKS) && Files.isRegularFile(zip(id),NOFOLLOW_LINKS)
                && Files.isRegularFile(marker(id),NOFOLLOW_LINKS);
    }
    Index index(UUID id) throws IOException {
        ensure(available(id));
        return readIndex(marker(id));
    }
    static Index readIndex(Path file) throws IOException {
        ensure(Files.isRegularFile(file,NOFOLLOW_LINKS) && Files.size(file)<=4096);
        Index meta;
        try{meta=Inputs.json.readValue(Files.readAllBytes(file),Index.class);}
        catch(tools.jackson.core.JacksonException e){throw new IOException("Ungültiger Sicherungsindex.",e);}
        ensure(meta!=null && meta.id!=null && file.getFileName().toString().equals(meta.id+".json") && meta.sha256!=null && meta.sha256.matches("[0-9a-f]{64}")
                && meta.bytes>0 && meta.files>=0 && meta.objects>=0);
        ensure(meta.created!=null);
        try{Instant.parse(meta.created);}
        catch(java.time.format.DateTimeParseException e){throw new IOException("Ungültiger Sicherungszeitpunkt",e);}
        return meta;
    }

    static String objectName(String hash){return BackupData.objectName(hash);}
    private static String hex(MessageDigest digest){return HexFormat.of().formatHex(digest.digest());}
    private static String add(ZipOutputStream zip,String name,InputStream input) throws IOException {
        zip.putNextEntry(new ZipEntry(name));
        var digest=Checksums.digest("sha256");
        try(input){input.transferTo(new DigestOutputStream(zip,digest));}
        zip.closeEntry();
        return hex(digest);
    }
    private static InputStream read(Path path) throws IOException {
        ensure(Files.isRegularFile(path,NOFOLLOW_LINKS));
        return Files.newInputStream(path,NOFOLLOW_LINKS);
    }

    private Manifest dump(ZipOutputStream out,UUID id) throws IOException {
        var state=database.snapshot();
        var hashes=new TreeMap<String,String>();
        var objects=state.objects();
        Path root=data.resolve("objects");
        ensure(Files.isDirectory(root,NOFOLLOW_LINKS));
        String marker=state.marker();
        try(var stream=read(root.resolve(".depot-store"))){
            ensure(marker.equals(new String(stream.readNBytes(128),java.nio.charset.StandardCharsets.UTF_8)));
        }
        byte[] key;
        try(var stream=read(data.resolve("connections.key"))){key=stream.readNBytes(128);}
        ensure(c.connections.matchesKey(key));
        hashes.put("connections.key",add(out,"connections.key",new ByteArrayInputStream(key)));
        hashes.put("objects/.depot-store",add(out,"objects/.depot-store",new ByteArrayInputStream(marker.getBytes(java.nio.charset.StandardCharsets.UTF_8))));
        ensure(Files.isDirectory(data.resolve("certificates"),NOFOLLOW_LINKS));
        var certificates=c.connections.certificates();
        var requiredProfiles=new HashSet<>(c.configuration.certificates());
        requiredProfiles.addAll(webhooks.certificates());
        for(String profile:requiredProfiles)
            if(!certificates.contains(profile)) throw new MissingProfile();
        for(String cert:certificates){
            String name="certificates/"+cert;
            hashes.put(name,add(out,name,c.connections.certificate(cert)));
        }
        long files=0;
        for(var table:BackupData.tables(6)){
            String name=BackupData.entry(table);
            out.putNextEntry(new ZipEntry(name));
            var digest=Checksums.digest("sha256");
            long count=database.export(table,new DigestOutputStream(out,digest));
            if(BackupData.name(table).equals("artifacts")||BackupData.name(table).equals("trash_files")) files+=count;
            hashes.put(name,hex(digest));
            out.closeEntry();
        }
        for(var ref:objects.entrySet()){
            String name=objectName(ref.getKey());
            var file=data.resolve(name);
            ensure(Files.isDirectory(file.getParent(),NOFOLLOW_LINKS) && Files.size(file)==ref.getValue());
            ensure(add(out,name,read(file)).equals(ref.getKey()));
        }
        var manifest=new Manifest(6,id,files,objects.size(),state.groupSequence(),hashes);
        add(out,"manifest.json",new ByteArrayInputStream(Inputs.json.writeValueAsBytes(manifest)));
        return manifest;
    }

    Index create(UUID id,boolean scheduled) throws IOException {
        folder(directory);
        var tmp=directory.resolve(id+".zip.part");
        var info=directory.resolve(id+".json.part");
        String created=Instant.now().truncatedTo(java.time.temporal.ChronoUnit.MICROS).toString();
        var digest=Checksums.digest("sha256");
        InstanceFiles.createPrivate(tmp,false);
        try{
            Manifest manifest;
            gate.beginSnapshot();
            try(var out=new ZipOutputStream(new BufferedOutputStream(new DigestOutputStream(Files.newOutputStream(tmp),digest)))){
                out.setLevel(1);
                manifest=snapshot.execute(status->{
                    try{return dump(out,id);}catch(IOException e){throw new UncheckedIOException(e);}
                });
            }finally{gate.endSnapshot();}
            var meta=new Index(id,created,scheduled,Files.size(tmp),manifest.objects,manifest.files,hex(digest));
            InstanceFiles.createPrivate(info,false);
            Files.write(info,Inputs.json.writeValueAsBytes(meta));
            Files.move(tmp,zip(id),StandardCopyOption.ATOMIC_MOVE);
            Files.move(info,marker(id),StandardCopyOption.ATOMIC_MOVE);
            return meta;
        }finally{
            Files.deleteIfExists(tmp);
            Files.deleteIfExists(info);
        }
    }

    static boolean permitted(String name){
        return name.equals("connections.key") || name.equals("objects/.depot-store")
                || name.matches("certificates/[a-zA-Z0-9._-]+[.]pem")
                || BackupData.tables(2).stream().anyMatch(t->BackupData.entry(t).equals(name))
                || BackupData.tables(6).stream().anyMatch(t->BackupData.entry(t).equals(name));
    }
    // The restore workspace is private and newly created. Never follow links in its directory tree.
    static Path restorePath(Path output,String name) throws IOException {
        Path root=output.toAbsolutePath().normalize();
        Path dest=root.resolve(name).normalize();
        if(!dest.startsWith(root) || dest.equals(root)) throw new IOException("Ungültiges Wiederherstellungsziel.");
        ensure(Files.isDirectory(root,NOFOLLOW_LINKS));
        Path parent=root;
        for(Path segment:root.relativize(dest.getParent())){
            parent=parent.resolve(segment);
            if(Files.notExists(parent,NOFOLLOW_LINKS)) Files.createDirectory(parent);
            ensure(Files.isDirectory(parent,NOFOLLOW_LINKS));
        }
        return dest;
    }

    static Manifest check(ZipFile zip,Index meta,Path output) throws IOException {
        ZipEntry json=zip.getEntry("manifest.json");
        ensure(json!=null && json.getSize()>=0 && json.getSize()<=8*1024*1024);
        Manifest manifest;
        try(var in=zip.getInputStream(json)){manifest=Inputs.json.readValue(in,Manifest.class);}
        catch(tools.jackson.core.JacksonException e){throw new IOException("Ungültiges Sicherungsmanifest.",e);}
        ensure(manifest!=null && manifest.format>=1 && manifest.format<=6 && meta.id.equals(manifest.id) && manifest.files==meta.files &&
                manifest.objects==meta.objects && manifest.groupSequence>0 && manifest.hashes!=null);
        for(String table:BackupData.tables(manifest.format)) ensure(manifest.hashes.containsKey(BackupData.entry(table)));
        ensure(manifest.hashes.containsKey("connections.key") && manifest.hashes.containsKey("objects/.depot-store"));
        var remaining=new HashMap<>(manifest.hashes);
        var seen=new HashSet<String>();
        long count=0;
        var entries=zip.entries();
        while(entries.hasMoreElements()){
            var entry=entries.nextElement();
            String name=entry.getName();
            ensure(!entry.isDirectory() && seen.add(name));
            if(name.equals("manifest.json")) continue;
            String expected;
            if(name.matches("objects/[0-9a-f]{2}/[0-9a-f]{64}")){
                expected=name.substring(11);
                ensure(name.equals(objectName(expected)) && entry.getSize()<=Storage.MAX_FILE);
                count++;
            }else{
                ensure(permitted(name));
                if(name.startsWith("db/")) ensure(BackupData.tables(manifest.format).stream()
                        .anyMatch(t->BackupData.entry(t).equals(name)));
                expected=remaining.remove(name);
                ensure(expected!=null);
            }
            Path dest=null;
            if(output!=null && !name.startsWith("db/")){
                dest=restorePath(output,name);
                if(name.equals("connections.key")) InstanceFiles.createPrivate(dest,false);
            }
            var hash=Checksums.digest("sha256");
            try(var in=zip.getInputStream(entry);
                var stream=dest==null?OutputStream.nullOutputStream():Files.newOutputStream(dest,
                        name.equals("connections.key")?StandardOpenOption.WRITE:StandardOpenOption.CREATE_NEW,NOFOLLOW_LINKS)){
                ensure(in.transferTo(new DigestOutputStream(stream,hash))==entry.getSize());
            }
            ensure(expected.equals(hex(hash)));
        }
        ensure(remaining.isEmpty() && count==manifest.objects);
        return manifest;
    }

    private void verifyBytes(Index meta,OutputStream dest) throws IOException {
        ensure(meta.equals(index(meta.id)));
        var hash=Checksums.digest("sha256");
        try(var in=read(zip(meta.id))){
            ensure(in.transferTo(new DigestOutputStream(dest,hash))==meta.bytes && meta.sha256.equals(hex(hash)));
        }
    }
    void verify(Index meta) throws IOException {
        verifyBytes(meta,OutputStream.nullOutputStream());
        try(var archive=new ZipFile(zip(meta.id).toFile())){check(archive,meta,null);}
    }

    // Only read a single content-addressed entry. Never extract paths from the archive.
    void recoverObject(Index meta,String hash,long size,OutputStream output) throws IOException {
        verifyBytes(meta,OutputStream.nullOutputStream());
        try(var archive=new ZipFile(zip(meta.id).toFile())){
            var entry=archive.getEntry(objectName(hash));
            if(entry==null)throw new FileNotFoundException("Objekt fehlt in dieser Sicherung.");
            ensure(!entry.isDirectory() && entry.getSize()==size);
            try(var in=archive.getInputStream(entry)){
                RepairFiles.copy(in,output,hash,size);
            }
        }
    }

    Path restore(Index meta,UUID job) throws Exception {
        folder(restoreRoot);
        Path work=InstanceFiles.createPrivate(restoreRoot.resolve("."+job+".part"),true);
        Path target=restoreRoot.resolve(job.toString());
        try{
            // Use one private, checksum-pinned copy for validation and import, even on a removable backup volume.
            Path staged=InstanceFiles.createPrivate(work.resolve("source.zip"),false);
            try(var out=Files.newOutputStream(staged)){verifyBytes(meta,out);}
            try(var archive=new ZipFile(staged.toFile())){
                var manifest=check(archive,meta,work);
                BackupData.restore(work,archive,manifest);
            }
            Files.delete(staged);
            ensure(Files.notExists(target,NOFOLLOW_LINKS));
            return Files.move(work,target,StandardCopyOption.ATOMIC_MOVE);
        }finally{
            if(Files.isDirectory(work,NOFOLLOW_LINKS) && Files.notExists(work.resolve("postgres/postmaster.pid"),NOFOLLOW_LINKS))
                Files.walkFileTree(work,new SimpleFileVisitor<>(){
                    @Override public FileVisitResult visitFile(Path file,BasicFileAttributes a) throws IOException {
                        Files.delete(file);
                        return FileVisitResult.CONTINUE;
                    }
                    @Override public FileVisitResult postVisitDirectory(Path dir,IOException e) throws IOException {
                        if(e!=null) throw e;
                        Files.delete(dir);
                        return FileVisitResult.CONTINUE;
                    }
                });
        }
    }
}
