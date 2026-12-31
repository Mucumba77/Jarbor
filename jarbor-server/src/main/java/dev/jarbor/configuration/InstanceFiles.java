package dev.jarbor.configuration;

import java.io.IOException;
import java.nio.file.*;
import java.nio.file.attribute.*;
import java.security.SecureRandom;
import java.util.*;

public final class InstanceFiles {
    private InstanceFiles() {}

    public static String randomToken() {
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    public static Path createPrivate(Path file,boolean directory) throws IOException {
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
