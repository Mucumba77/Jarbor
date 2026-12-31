package dev.jarbor.operations;

import dev.jarbor.artifactmodel.Checksums;
import dev.jarbor.artifacts.ObjectFiles;
import dev.jarbor.artifacts.Storage;
import java.io.*;
import java.nio.channels.*;
import java.nio.file.*;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.*;
import org.springframework.stereotype.Component;

import static java.nio.file.LinkOption.NOFOLLOW_LINKS;
import static java.nio.file.StandardOpenOption.*;

/** Prepare a replacement on the same volume. Never edit a live object in place. */
@Component
class RepairFiles {
    record Damage(String reason,long size,String digest){}
    private final Path root;
    private final ObjectFiles files;
    private final BackupArchive archive;
    RepairFiles(Storage storage,ObjectFiles files,BackupArchive archive){
        this.root=storage.root();this.files=files;this.archive=archive;
    }

    private static Path target(Path root,String hash) throws IOException {
        if(hash.length()!=64 || !ObjectFiles.valid(hash.substring(0,2),hash))throw new IOException("Ungültige Objektkennung");
        return root.resolve(hash.substring(0,2)).resolve(hash);
    }
    static void copy(InputStream in,OutputStream output,String hash,long size) throws IOException {
        if(size<0 || size>Storage.MAX_FILE)throw new IOException("Ungültige Größe");
        byte[] buffer=new byte[128*1024];
        var digest=Checksums.digest("sha256");
        long count=0;
        for(int n;(n=in.read(buffer))!=-1;){
            count+=n;
            if(count>size)throw new IOException("Zu viele Daten");
            digest.update(buffer,0,n);
            output.write(buffer,0,n);
        }
        if(count!=size || !hash.equals(HexFormat.of().formatHex(digest.digest())))
            throw new IOException("Sicherungsinhalt stimmt nicht mit dem Katalog überein");
    }

    Damage damage(String store,String hash,long expected) throws IOException {
        files.bind(store,true,Set.of());
        return inspect(root,hash,expected);
    }
    static Damage inspect(Path root,String hash,long expected) throws IOException {
        Path file=target(root,hash);
        if(!Files.isDirectory(root,NOFOLLOW_LINKS))throw new IOException("Kein Objektverzeichnis");
        try{
            if(!Files.readAttributes(file.getParent(),BasicFileAttributes.class,NOFOLLOW_LINKS).isDirectory())
                throw new IOException("Kein Objektordner");
            var attr=Files.readAttributes(file,BasicFileAttributes.class,NOFOLLOW_LINKS);
            if(!attr.isRegularFile() || attr.size()>Storage.MAX_FILE)throw new IOException("Ungültige Objektdatei");
            var digest=Checksums.digest("sha256");
            long count=0;
            try(var in=Files.newInputStream(file,NOFOLLOW_LINKS)){
                byte[] buffer=new byte[128*1024];
                for(int n;(n=in.read(buffer))!=-1;){
                    count+=n;
                    if(count>attr.size())throw new IOException("Objekt geändert");
                    digest.update(buffer,0,n);
                }
            }
            if(count!=attr.size())throw new IOException("Objekt geändert");
            String actual=HexFormat.of().formatHex(digest.digest());
            if(hash.equals(actual) && count!=expected)throw new IOException("Kataloggröße widersprüchlich");
            return new Damage(count!=expected?"size":hash.equals(actual)?"healthy":"checksum",count,actual);
        }catch(NoSuchFileException e){return new Damage("missing",0,"");}
    }

    Path stage(BackupArchive.Index index,String hash,long size) throws IOException {
        Path tmp=Files.createTempFile(root,"repair-",".part");
        try{
            try(var channel=FileChannel.open(tmp,WRITE,NOFOLLOW_LINKS)){
                archive.recoverObject(index,hash,size,Channels.newOutputStream(channel));
                channel.force(true);
            }
            return tmp;
        }catch(IOException|RuntimeException e){
            Files.deleteIfExists(tmp);
            throw e;
        }
    }

    void publish(Path staged,String hash,long size) throws IOException {
        Path file=target(root,hash);
        if(!Files.isDirectory(root,NOFOLLOW_LINKS) || !Files.isRegularFile(staged,NOFOLLOW_LINKS))
            throw new IOException("Speicher nicht verfügbar");
        try(var in=Files.newInputStream(staged,NOFOLLOW_LINKS)){
            copy(in,OutputStream.nullOutputStream(),hash,size);
        }
        Path dir=file.getParent();
        if(Files.notExists(dir,NOFOLLOW_LINKS))Files.createDirectory(dir);
        if(!Files.isDirectory(dir,NOFOLLOW_LINKS))throw new IOException("Ungültiger Objektordner");
        if(!Files.notExists(file,NOFOLLOW_LINKS) && !Files.isRegularFile(file,NOFOLLOW_LINKS))
            throw new IOException("Ungültiges Objekt");
        Files.move(staged,file,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
    }
}
