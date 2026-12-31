package dev.jarbor.artifactmodel;

import java.io.*;
import java.nio.file.*;
import java.security.*;
import java.util.HexFormat;
import static java.nio.file.LinkOption.NOFOLLOW_LINKS;

public final class Checksums {
    private Checksums() {}

    public static MessageDigest digest(String name){
        try {return MessageDigest.getInstance(switch(name){
            case "sha256" -> "SHA-256";
            case "sha512" -> "SHA-512";
            case "sha1" -> "SHA-1";
            case "md5" -> "MD5";
            default -> throw new IllegalArgumentException(name);
        });} catch(NoSuchAlgorithmException e){throw new IllegalStateException(e);}
    }

    public static String sha256(Path file) throws IOException {
        var digest=Checksums.digest("sha256");
        try(var in=new DigestInputStream(Files.newInputStream(file,NOFOLLOW_LINKS),digest)){
            in.transferTo(OutputStream.nullOutputStream());
        }
        return HexFormat.of().formatHex(digest.digest());
    }
}
