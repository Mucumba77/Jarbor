package dev.jarbor.infrastructure;

import java.io.IOException;
import java.nio.file.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import static org.junit.jupiter.api.Assertions.*;

class UpdateDatabaseTest {
    @TempDir Path temp;

    @Test void neverInitializesMissingSecretsOrClusters() throws IOException {
        var data=temp.toRealPath();
        var home=data.resolve("missing-setup");
        assertThrows(IOException.class,()->UpdateDatabase.verify(data,home));
        assertTrue(Files.notExists(data.resolve("postgres.secret")));
        var secret=Files.writeString(data.resolve("postgres.secret"),"invalid");
        assertThrows(IOException.class,()->UpdateDatabase.verify(data,home));
        assertEquals("invalid",Files.readString(secret));
        Files.writeString(secret,"x".repeat(43));
        assertThrows(IOException.class,()->UpdateDatabase.verify(data,home));
        assertTrue(Files.notExists(data.resolve("postgres")));
    }

    @Test void neverTouchesAnExistingPidOrFallsBackToInstalledPrograms() throws IOException {
        var data=temp.toRealPath();
        var home=data.resolve("missing-setup");
        var cluster=Files.createDirectory(data.resolve("postgres"));
        Files.writeString(data.resolve("postgres.secret"),"x".repeat(43));
        var version=Files.writeString(cluster.resolve("PG_VERSION"),"17\n");
        var pid=Files.writeString(cluster.resolve("postmaster.pid"),"foreign");
        var occupied=assertThrows(IOException.class,()->UpdateDatabase.verify(data,home));
        assertTrue(occupied.getMessage().contains("Gestoppter"));
        assertEquals("foreign",Files.readString(pid));
        Files.delete(pid);
        assertThrows(IOException.class,()->UpdateDatabase.verify(data,home));
        assertEquals("17\n",Files.readString(version));
        assertTrue(Files.notExists(pid));
        assertTrue(Files.notExists(home));
    }
}
