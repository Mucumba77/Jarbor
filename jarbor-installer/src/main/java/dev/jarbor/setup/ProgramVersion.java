package dev.jarbor.setup;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.jar.JarFile;
import static java.nio.file.LinkOption.NOFOLLOW_LINKS;

/** The trusted installer owns the compatibility policy. Never run code from the candidate JAR. */
record ProgramVersion(String entry,String version) {
    private static final String VERSION="(?:0|[1-9][0-9]{0,8})(?:\\.(?:0|[1-9][0-9]{0,8})){2}";
    private static final String ENTRY="dev.jarbor.Jarbor";
    private static final ProgramVersion LEGACY=new ProgramVersion("dev.depot.Depot","3.9.0");

    static boolean valid(String version){return version!=null && version.matches(VERSION);}

    static ProgramVersion read(Path root)throws IOException {
        var file=root.resolve("depot.jar");
        if(!Files.isRegularFile(file,NOFOLLOW_LINKS))throw new IOException("Programmdatei fehlt.");
        try(var jar=new JarFile(file.toFile())){
            var manifest=jar.getManifest();
            if(manifest==null)throw new IOException("Programmmanifest fehlt.");
            var attributes=manifest.getMainAttributes();
            String entry=attributes.getValue("Start-Class"),version=attributes.getValue("Implementation-Version");
            if(entry==null || !valid(version))throw new IOException("Ungültige Jarbor-Version.");
            return new ProgramVersion(entry,version);
        }
    }

    void requireCandidate(String trusted)throws IOException {
        if(!valid(trusted))throw new IOException("Version des vertrauenswürdigen Installers fehlt.");
        if(!ENTRY.equals(entry) || !trusted.equals(version))
            throw new IOException("Version des Programms passt nicht zum vertrauenswürdigen Jarbor-Installer "+trusted+".");
    }

    void requireSupportedSource(ProgramVersion installed)throws IOException {
        if(SignedRelease.older(version,installed.version))
            throw new IOException("Ältere Version als die vorhandene Installation.");
        boolean patch=version.equals("4.0.1") && new ProgramVersion(ENTRY,"4.0.0").equals(installed);
        if(!LEGACY.equals(installed) && !patch && !equals(installed))
            throw new IOException("Dieses Update erfordert Jarbor 3.9.0 oder 4.0.0 mit vollständig gestartetem Datenbestand oder "+
                    "die aktuelle Version "+version+". Ältere Installationen zuerst auf Jarbor 3.9.0 aktualisieren und starten.");
    }
}
