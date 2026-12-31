package dev.jarbor.setup;

import dev.jarbor.artifactmodel.Checksums;
import java.io.IOException;
import java.nio.file.*;
import java.util.*;
import java.util.jar.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import static org.junit.jupiter.api.Assertions.*;

class SetupTest {
    @TempDir Path temp;
    private static final String VERSION="4.0.0";

    static Path fixture(Path root,String entry,String version) throws IOException {
        root=Files.createDirectory(root).toRealPath();
        String hash=HexFormat.of().formatHex(Checksums.digest("sha256").digest());
        var manifest=new Manifest();
        var attrs=manifest.getMainAttributes();
        attrs.putValue("Manifest-Version","1.0");
        if(entry!=null)attrs.putValue("Start-Class",entry);
        if(version!=null)attrs.putValue("Implementation-Version",version);
        Path jar=root.resolve("depot.jar");
        try(var out=new JarOutputStream(Files.newOutputStream(jar),manifest)){}
        Files.createFile(root.resolve("README.md"));
        Files.writeString(root.resolve("files.sha256"),Checksums.sha256(jar)+"  depot.jar\n"+hash+"  README.md\n");
        return root;
    }

    private Path fixture() throws IOException {
        return fixture(temp.resolve("source"),"dev.jarbor.Jarbor",VERSION);
    }

    @Test void installChecksBeforeCopyAndPreservesExistingTarget() throws Exception {
        var source=fixture();
        var target=temp.resolve("Depot");
        Setup.deploy(null,source,target,null,VERSION);
        assertEquals(Setup.verify(source),Setup.verify(target));
        Files.writeString(target.resolve("README.md"),"keep");
        assertThrows(IOException.class,()->Setup.deploy(null,source,target,null,VERSION));
        assertEquals("keep",Files.readString(target.resolve("README.md")));
        assertThrows(IOException.class,()->Setup.deploy(null,source,source.resolve("nested"),null,VERSION));
        assertThrows(IOException.class,()->Setup.separate(target.resolve("data"),target));
    }

    @Test void invalidInventoryAborts() throws Exception {
        var root=fixture();
        var file=root.resolve("depot.jar");
        byte[] original=Files.readAllBytes(file);
        Files.writeString(file,"changed");
        assertThrows(IOException.class,()->Setup.verify(root));
        Files.delete(file);
        assertThrows(IOException.class,()->Setup.verify(root));
        Files.write(file,original);
        Setup.verify(root);
        var extra=Files.createFile(root.resolve("extra"));
        assertThrows(IOException.class,()->Setup.verify(root));
        Files.delete(extra);
        Files.writeString(root.resolve("files.sha256"),"0".repeat(64)+"  ../escape\n",StandardOpenOption.APPEND);
        assertThrows(IOException.class,()->Setup.verify(root));
    }
}
