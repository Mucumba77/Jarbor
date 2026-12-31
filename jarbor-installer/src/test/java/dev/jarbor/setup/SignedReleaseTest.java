package dev.jarbor.setup;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.*;
import java.util.HexFormat;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.api.condition.EnabledOnOs;
import org.junit.jupiter.api.condition.OS;
import java.util.Base64;
import static java.nio.charset.StandardCharsets.US_ASCII;
import static org.junit.jupiter.api.Assertions.*;
import org.junit.jupiter.api.Test;

class SignedReleaseTest {
    private static final String VERSION="3.4.0", WIN="-windows-x64.zip", LINUX="-linux-x64.tar.gz";
    private static final String A="a".repeat(64)+"  Jarbor-"+VERSION+WIN;
    private static final String B="b".repeat(64)+"  Jarbor-"+VERSION+LINUX;

    @Test void exactPlatformsAndLineEndings()throws Exception{
        for(String eol:new String[]{"\n","\r\n"}){
            var manifest=(B+eol+A+eol).getBytes(US_ASCII);
            assertEquals("a".repeat(64),SignedRelease.checksum(manifest,VERSION,WIN));
            assertEquals("b".repeat(64),SignedRelease.checksum(manifest,VERSION,LINUX));
        }
    }
    @Test void incompleteDuplicateAndUnexpectedFilesFail(){
        for(String bad:new String[]{"",A,A+"\n"+A,A+"\n"+B+"\n\n",A+"\n"+B+"\n"+B,A+"\n"+B.replace(VERSION,"3.3.0"),
                A+"\n"+B.replace("Jarbor","../Jarbor"),A.substring(1)+"\n"+B}){
            assertThrows(IOException.class,()->SignedRelease.checksum(bad.getBytes(US_ASCII),VERSION,WIN));
        }
    }
    @Test void compareVersionsNumerically(){
        assertTrue(SignedRelease.older("3.4.0","3.10.0"));
        assertTrue(SignedRelease.older("3.4.0","3.4.1"));
        assertFalse(SignedRelease.older("3.4.0","3.4.0"));
        assertFalse(SignedRelease.older("3.4.0","2.10.0"));
    }
    @Test void verifyTheOriginalBytesOnly()throws Exception{
        var pair=KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
        byte[] manifest=(A+"\n"+B+"\n").getBytes(US_ASCII);
        var signer=Signature.getInstance("Ed25519");
        signer.initSign(pair.getPrivate());
        signer.update(manifest);
        byte[] signature=signer.sign();
        var pem=("-----BEGIN PUBLIC KEY-----\r\n"+Base64.getEncoder().encodeToString(pair.getPublic().getEncoded())+
                "\r\n-----END PUBLIC KEY-----\r\n").getBytes(US_ASCII);
        SignedRelease.authenticate(manifest,signature,pem);
        assertThrows(IOException.class,()->SignedRelease.authenticate(manifest,signature,new byte[0]));
        assertThrows(IOException.class,()->SignedRelease.authenticate(manifest,new byte[63],pem));
        assertThrows(IOException.class,()->SignedRelease.authenticate((A+"\n"+B).getBytes(US_ASCII),signature,pem));
    }

    @Test
    @EnabledOnOs(value={OS.WINDOWS,OS.LINUX},architectures={"amd64","x86_64"})
    void verifyReleaseChecksActualPackageAndCleansUp(@TempDir Path temp)throws Exception{
        Path verifier=Files.createDirectory(temp.resolve("verifier"));
        Path release=Files.createDirectory(temp.resolve("release"));
        Path work=temp.resolve("copy");
        var checks=new InstallationChecks(){
            public String describe(Path path){throw new AssertionError();}
            public void verifyBackup(Path path){throw new AssertionError();}
            public void verifyDatabase(Path path){throw new AssertionError();}
            public Path createPrivateDirectory(Path path)throws IOException{return Files.createDirectory(work);}
        };
        byte[] content="test package".getBytes(US_ASCII);
        String hash=HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(content));
        String base="  Jarbor-"+VERSION;
        byte[] manifest=(hash+base+WIN+"\n"+hash+base+LINUX+"\n").getBytes(US_ASCII);
        var pair=KeyPairGenerator.getInstance("Ed25519").generateKeyPair();
        var signer=Signature.getInstance("Ed25519");
        signer.initSign(pair.getPrivate());
        signer.update(manifest);
        Files.write(release.resolve("SHA256SUMS.txt"),manifest);
        Files.write(release.resolve("SHA256SUMS.txt.sig"),signer.sign());
        Path key=Files.writeString(temp.resolve("test.pem"),"-----BEGIN PUBLIC KEY-----\n"+
                Base64.getEncoder().encodeToString(pair.getPublic().getEncoded())+"\n-----END PUBLIC KEY-----\n");
        Path archive=Files.write(release.resolve("Jarbor-"+VERSION+(java.io.File.separatorChar=='\\'?WIN:LINUX)),content);
        String[] args={"verify-release",release.toString(),VERSION,key.toString()};
        SignedRelease.run(checks,verifier,args);
        assertFalse(Files.exists(work));
        Files.writeString(archive,"changed");
        var error=assertThrows(IOException.class,()->SignedRelease.run(checks,verifier,args));
        assertEquals("Prüfsumme des Pakets stimmt nicht.",error.getMessage());
        assertFalse(Files.exists(work));
        assertEquals("changed",Files.readString(archive));
    }
}
