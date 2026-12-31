package dev.jarbor.setup;

import java.io.IOException;
import java.nio.file.Path;

/** Host-specific checks supplied by the server, including when setup runs offline. */
public interface InstallationChecks {
    String describe(Path data) throws IOException;
    void verifyBackup(Path data) throws IOException;
    /** Check the stopped cluster against the target schema contract without migrating it. */
    void verifyDatabase(Path data) throws IOException;
    Path createPrivateDirectory(Path path) throws IOException;
}
