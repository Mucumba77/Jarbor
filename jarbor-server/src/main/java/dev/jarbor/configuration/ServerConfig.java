package dev.jarbor.configuration;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.*;
import java.security.cert.X509Certificate;
import java.time.Instant;
import java.util.*;
import org.springframework.boot.web.server.Ssl;
import org.springframework.boot.tomcat.servlet.TomcatServletWebServerFactory;
import org.springframework.boot.web.server.WebServerFactoryCustomizer;
import static java.nio.file.LinkOption.NOFOLLOW_LINKS;

/** The same validation is used for offline preflight and the live listener. */
public final class ServerConfig implements WebServerFactoryCustomizer<TomcatServletWebServerFactory> {
    public final InetAddress address;
    public final int port;
    public final Instant expires;
    private final Ssl ssl;

    private ServerConfig(InetAddress address,int port,Ssl ssl,Instant expires){
        this.address=address;this.port=port;this.ssl=ssl;this.expires=expires;
    }
    public boolean https(){return ssl!=null;}
    public String origin(){return (https()?"https":"http")+"://"+(address instanceof Inet6Address?
            "["+address.getHostAddress()+"]":address.getHostAddress())+":"+port;}

    static Properties properties(Path data) throws IOException {
        var path=data.resolve("server.properties");
        var props=new Properties();
        if(!Files.notExists(path,NOFOLLOW_LINKS)){
            if(!Files.isRegularFile(path,NOFOLLOW_LINKS) || Files.size(path)>16384)
                throw new IOException("Ungültige server.properties");
            try(var reader=Files.newBufferedReader(path,StandardCharsets.UTF_8)){
                props.load(reader);
            }catch(IllegalArgumentException ex){throw new IOException("Ungültige server.properties");}
            if(!Set.of("bind","port","tls").containsAll(props.stringPropertyNames()))
                throw new IOException("server.properties erlaubt nur bind, port und tls (UTF-8 ohne BOM).");
        }
        return props;
    }
    public static ServerConfig load(Path data,Map<String,String> env) throws IOException {
        var props=properties(data);
        var bind=env.getOrDefault("DEPOT_BIND",props.getProperty("bind","127.0.0.1")).strip();
        boolean literal=bind.matches("[0-9]{1,3}([.][0-9]{1,3}){3}") ||
                (bind.contains(":") && bind.matches("[0-9a-fA-F:.]+"));
        if(!literal && !bind.equalsIgnoreCase("localhost"))
            throw new IOException("Als Bind-Adresse eine IP-Adresse oder localhost angeben.");
        InetAddress address=InetAddress.getByName(bind);
        String portText=env.getOrDefault("DEPOT_PORT",props.getProperty("port","8181")).strip();
        if(!portText.matches("[0-9]{1,5}") || Integer.parseInt(portText)<1 || Integer.parseInt(portText)>65535)
            throw new IOException("Port muss zwischen 1 und 65535 liegen.");
        int port=Integer.parseInt(portText);
        String mode=env.getOrDefault("DEPOT_TLS",props.getProperty("tls","false")).strip();
        Path tls=data.resolve("tls");
        if(mode.equals("false")){
            if(!Files.notExists(tls,NOFOLLOW_LINKS))
                throw new IOException("TLS-Ordner vorhanden. HTTPS mit tls=true aktivieren.");
            if(!address.isLoopbackAddress() || !(address instanceof Inet6Address || address.getHostAddress().equals("127.0.0.1"))) throw new IOException("Außerhalb von Loopback ist HTTPS erforderlich.");
            return new ServerConfig(address,port,null,null);
        }
        if(!mode.equals("true")) throw new IOException("tls muss true oder false sein.");
        var file=tls.resolve("server.p12");
        var secret=tls.resolve("password.txt");
        if(!Files.isDirectory(tls,NOFOLLOW_LINKS) || !Files.isRegularFile(file,NOFOLLOW_LINKS) ||
                !Files.isRegularFile(secret,NOFOLLOW_LINKS) || Files.size(secret)>4096)
            throw new IOException("HTTPS erfordert tls/server.p12 und tls/password.txt.");
        if(file.getFileSystem().supportedFileAttributeViews().contains("posix")){
            for(var p:List.of(file,secret)){
                if(Files.getPosixFilePermissions(p).stream().anyMatch(a->!a.name().startsWith("OWNER_")))
                    throw new IOException("TLS-Dateien nur für den Eigentümer freigeben (0600).");
            }
        }
        var lines=Files.readAllLines(secret,StandardCharsets.UTF_8);
        if(lines.size()!=1 || lines.getFirst().isBlank()) throw new IOException("Einzeiliges TLS-Passwort erforderlich.");
        String password=lines.getFirst();
        char[] chars=password.toCharArray();
        try(var in=Files.newInputStream(file)){
            var keys=KeyStore.getInstance("PKCS12");
            keys.load(in,chars);
            String alias=null;
            for(String key:Collections.list(keys.aliases())){
                if(!keys.isKeyEntry(key)) continue;
                if(alias!=null || !(keys.getKey(key,chars) instanceof PrivateKey))
                    throw new KeyStoreException();
                alias=key;
            }
            if(alias==null) throw new KeyStoreException();
            for(var certificate:keys.getCertificateChain(alias)) ((X509Certificate)certificate).checkValidity();
            var cert=(X509Certificate)keys.getCertificate(alias);
            var ssl=new Ssl();
            ssl.setEnabled(true);
            ssl.setEnabledProtocols(new String[]{"TLSv1.3","TLSv1.2"});
            ssl.setKeyStoreType("PKCS12");
            ssl.setKeyStore(file.toUri().toASCIIString());
            ssl.setKeyStorePassword(password);
            ssl.setKeyAlias(alias);
            return new ServerConfig(address,port,ssl,cert.getNotAfter().toInstant());
        }catch(GeneralSecurityException | IOException ex){
            throw new IOException("PKCS12, Passwort, Zertifikatsgültigkeit und genau einen privaten Schlüssel prüfen.");
        }finally{Arrays.fill(chars,'\0');}
    }

    @Override public void customize(TomcatServletWebServerFactory factory){
        factory.setAddress(address);
        factory.setPort(port);
        factory.setSsl(ssl);
    }
}
