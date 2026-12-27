package dev.depot;

import java.io.*;
import java.nio.file.*;
import java.security.*;
import java.security.spec.X509EncodedKeySpec;
import java.util.*;
import java.util.jar.JarFile;
import static java.nio.charset.StandardCharsets.US_ASCII;
import static java.nio.file.LinkOption.NOFOLLOW_LINKS;

/** Runs only in the trusted offline setup. Never start a binary from the incoming package. */
final class SignedRelease {
    private static final boolean WINDOWS=File.separatorChar=='\\';
    private static final String VERSION="(?:0|[1-9][0-9]{0,8})(?:\\.(?:0|[1-9][0-9]{0,8})){2}";
    private static final String WINDOWS_FILE="-windows-x64.zip", LINUX_FILE="-linux-x64.tar.gz";

    static void run(Path program,String[] args)throws IOException {
        int count=switch(args[0]){
            case "verify-release" -> 4;
            case "install-signed" -> 5;
            case "update-signed" -> 6;
            default -> throw new IOException("Unbekannter Paketbefehl.");
        };
        check(args.length==count,args[0]+" <Paketordner> <Version> <öffentlicher PEM-Schlüssel>"+
                (count>4?" <Programmordner>":"")+(count>5?" <Datenordner>":""));
        check(Set.of("amd64","x86_64").contains(System.getProperty("os.arch")) &&
                (WINDOWS||"Linux".equals(System.getProperty("os.name"))),"Windows oder Linux x64 erforderlich.");
        Path release=Path.of(args[1]).toRealPath();
        Path verifier=program.toRealPath();
        Setup.separate(release,verifier);
        String version=args[2];
        check(version.matches(VERSION),"Ungültige Version.");
        Path key=Path.of(args[3]);
        check(Files.isRegularFile(key,NOFOLLOW_LINKS) && !key.toRealPath().startsWith(release),
                "Öffentlichen Schlüssel getrennt vom Paketordner bereitstellen.");
        byte[] manifest=small(release.resolve("SHA256SUMS.txt"),4096,"Prüfsummenliste");
        authenticate(manifest,small(release.resolve("SHA256SUMS.txt.sig"),64,"Signatur"),small(key,16384,"Schlüssel"));
        String suffix=WINDOWS?WINDOWS_FILE:LINUX_FILE;
        String name="Jarbor-"+version+suffix;
        String expected=checksum(manifest,version,suffix);
        Path target=null,data=null;
        if(count>4){
            var requested=Path.of(args[4]).normalize();
            check(requested.isAbsolute() && requested.getParent()!=null,"Absoluten Programmordner angeben.");
            target=requested.getParent().toRealPath().resolve(requested.getFileName());
            Setup.separate(verifier,target);
            Setup.separate(release,target);
        }
        if(count==6){
            data=Path.of(args[5]);
            check(data.isAbsolute(),"Absoluten Datenordner angeben.");
            data=data.toRealPath();
            Setup.separate(release,data);
            Setup.separate(verifier,data);
        }
        // Verify exactly the bytes later extracted, even if the original download changes.
        Path work=Depot.createPrivate(Path.of(System.getProperty("java.io.tmpdir")).toRealPath()
                .resolve("jarbor-release-"+UUID.randomUUID()),true);
        try{
            Path archive=work.resolve(name);
            copyVerified(release.resolve(name),archive,expected);
            System.out.println("Signatur gültig · Prüfsumme bestätigt · "+name);
            if(count==4)return;
            if(data!=null)check(!older(version,jarVersion(target)),"Ältere Version als die vorhandene Installation.");
            Path root=extract(work,archive);
            check(version.equals(jarVersion(root)),"Version des Programms passt nicht zur Freigabe.");
            Setup.deploy(root,target,data);
        }finally{
            try(var paths=Files.walk(work)){
                for(Path item:paths.sorted(Comparator.reverseOrder()).toList())Files.delete(item);
            }catch(IOException e){
                System.err.println("Temporäre Paketkopie konnte nicht entfernt werden: "+work);
            }
        }
    }

    private static void check(boolean ok,String message)throws IOException {
        if(!ok)throw new IOException(message);
    }

    private static byte[] small(Path file,int limit,String label)throws IOException {
        check(Files.isRegularFile(file,NOFOLLOW_LINKS),label+" fehlt oder ist keine reguläre Datei.");
        try(var in=Files.newInputStream(file,NOFOLLOW_LINKS)){
            byte[] data=in.readNBytes(limit+1);
            check(data.length>0&&data.length<=limit,label+" hat eine ungültige Länge.");
            return data;
        }
    }

    static void authenticate(byte[] manifest,byte[] signature,byte[] pem)throws IOException {
        String text=new String(pem,US_ASCII).strip();
        var match=java.util.regex.Pattern.compile("-----BEGIN PUBLIC KEY-----\\R([a-zA-Z0-9+/=\\r\\n]+)\\R-----END PUBLIC KEY-----").matcher(text);
        check(match.matches(),"Öffentlicher Ed25519-Schlüssel im PEM-Format erforderlich.");
        try{
            byte[] der=Base64.getDecoder().decode(match.group(1).replace("\r","").replace("\n",""));
            var key=KeyFactory.getInstance("Ed25519").generatePublic(new X509EncodedKeySpec(der));
            var verifier=Signature.getInstance("Ed25519");
            verifier.initVerify(key);
            verifier.update(manifest);
            check(signature.length==64 && verifier.verify(signature),"Signatur der Prüfsummen ungültig.");
        }catch(SignatureException e){
            throw new IOException("Signatur der Prüfsummen ungültig.",e);
        }catch(IllegalArgumentException|GeneralSecurityException e){
            throw new IOException("Ed25519-Schlüssel ungültig.",e);
        }
    }

    static String checksum(byte[] bytes,String version,String suffix)throws IOException {
        var files=new HashMap<String,String>();
        String base="Jarbor-"+version;
        var lines=new String(bytes,US_ASCII).split("\\r?\\n",-1);
        check(lines.length==2 || lines.length==3 && lines[2].isEmpty(),"Ungültige Prüfsummenliste.");
        for(String line:List.of(lines[0],lines[1])){
            check(line.length()>66 && line.substring(0,66).matches("[a-f0-9]{64}  ") &&
                    files.put(line.substring(66),line.substring(0,64))==null,"Ungültige Prüfsummenliste.");
        }
        check(files.keySet().equals(Set.of(base+WINDOWS_FILE,base+LINUX_FILE)),"Version oder Paketnamen stimmen nicht.");
        return files.get(base+suffix);
    }

    private static void copyVerified(Path source,Path archive,String expected)throws IOException {
        check(Files.isRegularFile(source,NOFOLLOW_LINKS) && Files.size(source)>0,"Paket für diese Plattform fehlt.");
        var digest=Storage.hash("sha256");
        try(var input=new DigestInputStream(Files.newInputStream(source,NOFOLLOW_LINKS),digest)){
            Files.copy(input,archive);
        }
        check(expected.equals(HexFormat.of().formatHex(digest.digest())),"Prüfsumme des Pakets stimmt nicht.");
    }

    private static Path extract(Path work,Path archive)throws IOException {
        Path tar=WINDOWS?Path.of(System.getenv("SystemRoot"),"System32","tar.exe"):Path.of("/usr/bin/tar");
        check(Files.isExecutable(tar),"Systemprogramm tar fehlt.");
        var builder=new ProcessBuilder(tar.toString(),"-xf",archive.getFileName().toString())
                .directory(work.toFile()).inheritIO();
        builder.environment().remove("TAR_OPTIONS");
        Process child=builder.start();
        try{
            check(child.waitFor()==0,"Signiertes Paket konnte nicht entpackt werden.");
        }catch(InterruptedException e){
            child.destroyForcibly();
            Thread.currentThread().interrupt();
            throw new IOException("Entpacken wurde unterbrochen.",e);
        }
        Path root=work.resolve(WINDOWS?"Jarbor":"jarbor");
        check(Files.isDirectory(root,NOFOLLOW_LINKS),"Paketordner fehlt.");
        return root;
    }

    private static String jarVersion(Path root)throws IOException {
        Path file=root.resolve("depot.jar");
        check(Files.isRegularFile(file,NOFOLLOW_LINKS),"Programmdatei fehlt.");
        try(var jar=new JarFile(file.toFile())){
            var manifest=jar.getManifest();
            String version=manifest==null?null:manifest.getMainAttributes().getValue("Implementation-Version");
            check(version!=null && version.matches(VERSION) &&
                    "dev.depot.Depot".equals(manifest.getMainAttributes().getValue("Start-Class")),"Ungültige Jarbor-Version.");
            return version;
        }
    }

    static boolean older(String incoming,String installed){
        return Arrays.compare(parts(incoming),parts(installed))<0;
    }

    private static int[] parts(String version){
        return Arrays.stream(version.split("\\.")).mapToInt(Integer::parseInt).toArray();
    }
}
