package dev.jarbor;

import java.io.*;
import java.nio.channels.FileChannel;
import java.nio.channels.FileLock;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import static java.nio.charset.StandardCharsets.UTF_8;
import static java.nio.file.StandardOpenOption.*;
import static org.junit.jupiter.api.Assertions.*;

class JarborLifecycleTest {
    private final ByteArrayOutputStream bytes=new ByteArrayOutputStream();
    private final PrintStream diagnostics=new PrintStream(bytes,true,UTF_8);

    @Test void commandAndEofAreQuiet(){
        Jarbor.awaitServiceStop(new ByteArrayInputStream("stop\n".getBytes(UTF_8)),diagnostics);
        Jarbor.awaitServiceStop(InputStream.nullInputStream(),diagnostics);
        assertEquals(0,bytes.size());
    }

    @Test void pipeFailureDoesNotExposeInputOrException(){
        Jarbor.awaitServiceStop(new InputStream(){
            @Override public int read() throws IOException {throw new IOException("private-pipe-data");}
        },diagnostics);
        assertEquals("Jarbor: Fehler im Steuerkanal des Dienstes. Server wird beendet.",
                bytes.toString(UTF_8).strip());
    }

    @Test void repeatedShutdownIsQuietAndAllowsRestart(@TempDir Path temp) throws IOException {
        var lock=Jarbor.acquireDataLock(temp);
        Jarbor.releaseDataLock(lock,diagnostics);
        assertFalse(lock.channel().isOpen());
        Jarbor.releaseDataLock(lock,diagnostics);
        var next=Jarbor.acquireDataLock(temp);
        Jarbor.releaseDataLock(next,diagnostics);
        assertEquals(0,bytes.size());
    }

    @Test void failedReleaseStillClosesChannelAndHidesPath(@TempDir Path temp) throws IOException {
        try(var channel=FileChannel.open(temp.resolve("private-path"),CREATE_NEW,WRITE)){
            var broken=new FileLock(channel,0,1,false){
                @Override public boolean isValid(){return true;}
                @Override public void release() throws IOException {throw new IOException(temp.toString());}
            };
            Jarbor.releaseDataLock(broken,diagnostics);
            assertFalse(channel.isOpen());
            assertEquals("Jarbor: Fehler beim Freigeben der Datenverzeichnissperre.",
                    bytes.toString(UTF_8).strip());
        }
    }
}
