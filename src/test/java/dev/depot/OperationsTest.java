package dev.depot;

import java.io.IOException;
import java.nio.file.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockHttpServletRequest;
import static org.junit.jupiter.api.Assertions.*;

class OperationsTest {
    @TempDir Path temp;

    @Test void listenerDefaultsAndOverrides() throws Exception {
        assertEquals("http://127.0.0.1:8181",ServerConfig.load(temp,Map.of()).origin());
        Files.writeString(temp.resolve("server.properties"),"bind=::1\nport=8182\ntls=false\n");
        var local=ServerConfig.load(temp,Map.of());
        assertTrue(local.address.isLoopbackAddress());
        assertEquals(8182,local.port);
        assertEquals("http://127.0.0.1:8282",ServerConfig.load(temp,
                Map.of("DEPOT_BIND","127.0.0.1","DEPOT_PORT","8282")).origin());
    }

    @Test void rejectsInvalidListener() throws Exception {
        for(String row:List.of("port=0","port=65536","tls=on","bind=0.0.0.0","bind=::",
                "bind=192.0.2.3","bind=example.org","ssl=true","tls=true","\ufefftls=false")){
            Files.writeString(temp.resolve("server.properties"),row);
            assertThrows(IOException.class,()->ServerConfig.load(temp,Map.of()),row);
        }
    }

    @Test void brokenTlsNeverFallsBackToHttp() throws Exception {
        Path tls=Files.createDirectory(temp.resolve("tls"));
        assertThrows(IOException.class,()->ServerConfig.load(temp,Map.of()));
        Files.writeString(tls.resolve("server.p12"),"invalid");
        Files.writeString(tls.resolve("password.txt"),"test-secret");
        var error=assertThrows(IOException.class,()->ServerConfig.load(temp,Map.of("DEPOT_TLS","true")));
        assertFalse(error.getMessage().contains("test-secret"));
    }

    @Test void originChecksSchemeAndPort() {
        var request=new MockHttpServletRequest();
        request.setScheme("https");
        request.setSecure(true);
        request.addHeader("Host","repo.example:443");
        assertTrue(Access.sameOrigin(request,"https://repo.example"));
        assertFalse(Access.sameOrigin(request,"http://repo.example"));
        assertFalse(Access.sameOrigin(request,"https://repo.example:8181"));
        assertFalse(Access.sameOrigin(request,"https://repo.example.invalid"));
        request.removeHeader("Host");
        request.setScheme("http");
        request.setSecure(false);
        request.addHeader("Host","localhost");
        assertTrue(Access.sameOrigin(request,"http://localhost:80"));
        assertFalse(Access.sameOrigin(request,"http://localhost:443"));
    }

    private Path fixture() throws IOException {
        var root=Files.createDirectory(temp.resolve("source")).toRealPath();
        String hash=HexFormat.of().formatHex(Storage.hash("sha256").digest());
        Files.createFile(root.resolve("depot.jar"));
        Files.createFile(root.resolve("README.md"));
        Files.writeString(root.resolve("files.sha256"),hash+"  depot.jar\n"+hash+"  README.md\n");
        return root;
    }

    @Test void installChecksBeforeCopyAndPreservesExistingTarget() throws Exception {
        var source=fixture();
        var target=temp.resolve("Depot");
        Setup.deploy(source,target,null);
        assertEquals(Setup.verify(source),Setup.verify(target));
        Files.writeString(target.resolve("README.md"),"keep");
        assertThrows(IOException.class,()->Setup.deploy(source,target,null));
        assertEquals("keep",Files.readString(target.resolve("README.md")));
        assertThrows(IOException.class,()->Setup.deploy(source,source.resolve("nested"),null));
        assertThrows(IOException.class,()->Setup.separate(target.resolve("data"),target));
    }

    @Test void invalidInventoryAborts() throws Exception {
        var root=fixture();
        var file=root.resolve("depot.jar");
        Files.writeString(file,"changed");
        assertThrows(IOException.class,()->Setup.verify(root));
        Files.delete(file);
        assertThrows(IOException.class,()->Setup.verify(root));
        Files.createFile(file);
        var extra=Files.createFile(root.resolve("extra"));
        assertThrows(IOException.class,()->Setup.verify(root));
        Files.delete(extra);
        Files.writeString(root.resolve("files.sha256"),"0".repeat(64)+"  ../escape\n",StandardOpenOption.APPEND);
        assertThrows(IOException.class,()->Setup.verify(root));
    }
}
