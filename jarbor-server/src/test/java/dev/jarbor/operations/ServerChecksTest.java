package dev.jarbor.operations;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import static org.junit.jupiter.api.Assertions.*;

class ServerChecksTest {
    @Test void pendingChangesMustBeResolvedBeforeStartingTheDatabase(@TempDir Path data) throws IOException {
        var pending=Files.writeString(data.resolve(".settings-interrupted.pending"),"unfinished");
        var checks=new ServerChecks();
        var error=assertThrows(IOException.class,()->checks.verifyDatabase(data));
        assertTrue(error.getMessage().contains("Offene Einstellungsänderung"));
        Files.createFile(data.resolve(".settings-other.pending"));
        var multiple=assertThrows(IOException.class,()->checks.verifyDatabase(data));
        assertTrue(multiple.getMessage().contains("Mehrere offene"));
        assertEquals("unfinished",Files.readString(pending));
        assertTrue(Files.notExists(data.resolve("postgres")));
    }
}
