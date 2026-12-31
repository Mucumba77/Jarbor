package dev.jarbor.artifacts;

import dev.jarbor.artifactmodel.Checksums;
import java.io.*;
import java.nio.file.*;
import java.nio.file.attribute.BasicFileAttributes;
import java.util.*;
import java.util.regex.Pattern;
import org.springframework.stereotype.Component;

import static java.nio.file.LinkOption.NOFOLLOW_LINKS;

/** Only the two-level immutable object layout is eligible. Never follow links or touch staging files. */
@Component
public class ObjectFiles {
    private static final Pattern PREFIX=Pattern.compile("[0-9a-f]{2}"), HASH=Pattern.compile("[0-9a-f]{64}");
    private final Path root;

    public ObjectFiles(Storage storage){root=storage.root();}

    // Prevent a newly initialized or accidentally switched database from collecting an existing store.
    public void bind(String id,boolean bound,Set<String> references) throws IOException {
        if(!Files.isDirectory(root,NOFOLLOW_LINKS)) throw new IOException("Ungültiges Objektverzeichnis");
        Path marker=root.resolve(".depot-store");
        if(!bound && Files.notExists(marker,NOFOLLOW_LINKS)){
            var missing=new HashSet<>(references);
            boolean[] found={false};
            scan((hash,size)->{found[0]=true;missing.remove(hash);});
            if(!missing.isEmpty() || (found[0] && references.isEmpty()))
                throw new IOException("Keine eindeutige Zuordnung zwischen Objektverzeichnis und Datenbank.");
            Files.writeString(marker,id,StandardOpenOption.CREATE_NEW);
        }
        if(!Files.isRegularFile(marker,NOFOLLOW_LINKS) || Files.size(marker)!=id.length() || !Files.readString(marker).equals(id))
            throw new IOException("Objektspeicher und Datenbank gehören nicht zusammen. Bereinigung blockiert.");
    }

    public interface Visitor { void accept(String hash,long size); }
    public void scan(Visitor visit) throws IOException {
        try(var folders=Files.newDirectoryStream(root)){
            for(var dir:folders){
                String prefix=dir.getFileName().toString();
                if(!PREFIX.matcher(prefix).matches() || !Files.isDirectory(dir,NOFOLLOW_LINKS)) continue;
                try(var entries=Files.newDirectoryStream(dir)){
                    for(var file:entries){
                        String hash=file.getFileName().toString();
                        if(!valid(prefix,hash)) continue;
                        var attributes=Files.readAttributes(file,BasicFileAttributes.class,NOFOLLOW_LINKS);
                        if(attributes.isRegularFile()) visit.accept(hash,attributes.size());
                    }
                }
            }
        }
    }

    public static boolean valid(String prefix,String hash){
        return prefix.length()==2 && hash.startsWith(prefix) && HASH.matcher(hash).matches();
    }
    private Path path(String hash) throws IOException {
        if(!HASH.matcher(hash).matches()) throw new IOException("Ungültige Objektkennung");
        Path dir=root.resolve(hash.substring(0,2));
        if(!Files.isDirectory(root,NOFOLLOW_LINKS) || !Files.isDirectory(dir,NOFOLLOW_LINKS))
            throw new IOException("Ungültiger Objektpfad");
        return dir.resolve(hash);
    }
    public byte[] readVerified(String hash,long size,int limit) throws IOException {
        Path file=path(hash);
        var attributes=Files.readAttributes(file,BasicFileAttributes.class,NOFOLLOW_LINKS);
        if(!attributes.isRegularFile() || size<0 || size>limit || attributes.size()!=size)
            throw new IOException("Unerwartete Objektgröße oder kein reguläres Objekt");
        try(var stream=Files.newInputStream(file,NOFOLLOW_LINKS)){
            byte[] data=stream.readNBytes((int)size+1);
            if(data.length!=size || !HexFormat.of().formatHex(Checksums.digest("sha256").digest(data)).equals(hash))
                throw new IOException("Objekt stimmt nicht mit dem Katalog überein");
            return data;
        }
    }
    public void remove(String hash,long size) throws IOException {
        Path file=path(hash);
        var attributes=Files.readAttributes(file,BasicFileAttributes.class,NOFOLLOW_LINKS);
        if(!attributes.isRegularFile() || attributes.size()!=size) throw new IOException("Objekt geändert");
        Files.delete(file);
    }
}
