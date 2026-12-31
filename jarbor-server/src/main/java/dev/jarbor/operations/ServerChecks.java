package dev.jarbor.operations;

import dev.jarbor.artifactmodel.Checksums;
import dev.jarbor.configuration.InstanceConfig;
import dev.jarbor.configuration.InstanceFiles;
import dev.jarbor.infrastructure.UpdateDatabase;
import dev.jarbor.shared.Installation;
import dev.jarbor.setup.InstallationChecks;
import java.io.IOException;
import java.nio.file.*;
import java.time.Instant;
import java.util.zip.ZipFile;
import static java.nio.file.LinkOption.NOFOLLOW_LINKS;

public final class ServerChecks implements InstallationChecks {
    @Override public void verifyDatabase(Path data) throws IOException {
        check(!InstanceConfig.recoveryRequired(data),
                "Offene Einstellungsänderung. Vor dem Update den bisherigen Dienst starten, prüfen und wieder stoppen.");
        System.out.println("PostgreSQL, Migrationshistorie und Objektspeicher prüfen …");
        UpdateDatabase.verify(data,Installation.program().resolve("postgres"));
    }

    @Override public String describe(Path data) throws IOException {
        var server=new InstanceConfig(data,System.getenv()).server;
        return server.origin()+(server.https()?" · Zertifikat bis "+server.expires:" · lokales HTTP");
    }

    @Override public Path createPrivateDirectory(Path path) throws IOException {
        return InstanceFiles.createPrivate(path,true);
    }

    private static void check(boolean ok,String message) throws IOException {
        if(!ok) throw new IOException(message);
    }

    @Override public void verifyBackup(Path data) throws IOException {
        Path folder=data.resolve("backups");
        check(Files.isDirectory(folder,NOFOLLOW_LINKS),"Sicherung im Datenordner unter backups erforderlich.");
        BackupArchive.Index latest=null;
        try(var files=Files.newDirectoryStream(folder,"*.json")){
            for(var file:files){
                String name=file.getFileName().toString();
                if(!name.matches("[a-f0-9-]{36}[.]json")) continue;
                var index=BackupArchive.readIndex(file);
                var created=Instant.parse(index.created());
                if(latest==null || created.isAfter(Instant.parse(latest.created()))) latest=index;
            }
        }
        check(latest!=null,"Keine lokale Sicherung vorhanden.");
        System.out.println("Letzte Sicherung prüfen · "+latest.created());
        Path file=folder.resolve(latest.id()+".zip");
        check(Files.isRegularFile(file,NOFOLLOW_LINKS) && Files.size(file)==latest.bytes() &&
                Checksums.sha256(file).equals(latest.sha256()),"Sicherung fehlt oder ist beschädigt.");
        try(var zip=new ZipFile(file.toFile())){
            var result=BackupArchive.check(zip,latest,null);
            check(Checksums.sha256(data.resolve("objects/.depot-store")).equals(result.hashes().get("objects/.depot-store")),
                    "Sicherung gehört nicht zu diesem Objektspeicher.");
        }
    }
}
