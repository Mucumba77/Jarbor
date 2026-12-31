package dev.jarbor.configuration;

import java.io.*;
import java.net.*;
import java.nio.ByteBuffer;
import java.nio.file.*;
import java.security.*;
import java.net.Proxy;
import java.security.cert.CertificateFactory;
import java.util.*;
import javax.crypto.Cipher;
import javax.crypto.spec.*;
import javax.net.ssl.*;
import dev.jarbor.shared.DepotProperties;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import static dev.jarbor.shared.Inputs.require;
import static java.nio.charset.StandardCharsets.UTF_8;
import static org.springframework.http.HttpStatus.*;

@Component
@org.springframework.boot.sql.init.dependency.DependsOnDatabaseInitialization
public class Connections {
    public interface Profile {
        String proxy();
        String certificate();
        int timeoutSeconds();
        String auth();
        String username();
    }

    public interface Target {
        Profile options();
        boolean hasSecret();
        String credential();
        String context();
    }

    public final List<String> proxies;
    private final Set<String> privateHosts;
    private final Path certificates;
    private final Map<String,String> managed;
    private final SecretKeySpec key;
    private final SecureRandom rng=new SecureRandom();

    Connections(DepotProperties settings,WebhookReferences webhooks,InstanceConfig config,
                RepositoryReferences repositories) throws IOException {
        Path data=settings.data();
        managed=config.active.certificates();
        this.proxies=settings.proxies().stream().filter(s->!s.isBlank()).map(s->{
            URI u=URI.create(s);
            if(!"http".equals(u.getScheme()) || u.getHost()==null || u.getPort()<1 || u.getPort()>65535 ||
                    u.getUserInfo()!=null || u.getQuery()!=null || u.getFragment()!=null || !u.getPath().isEmpty())
                throw new IllegalArgumentException("DEPOT_PROXIES erwartet http://host:port ohne Anmeldedaten");
            return s;
        }).toList();
        this.privateHosts=Set.copyOf(settings.privateHosts());
        certificates=Files.createDirectories(data.resolve("certificates"));
        Path keyFile=data.resolve("connections.key");
        if(!Files.exists(keyFile,LinkOption.NOFOLLOW_LINKS) &&
                (repositories.hasCredentials() || webhooks.hasWebhooks()))
            throw new IOException("connections.key fehlt. Den zur Datenbank gehörenden Schlüssel wiederherstellen.");
        byte[] decoded=Base64.getUrlDecoder().decode(InstanceFiles.secret(keyFile));
        if(decoded.length!=32) throw new IOException("Ungültige connections.key");
        key=new SecretKeySpec(decoded,"AES");
    }

    public boolean matchesKey(byte[] encoded){
        return MessageDigest.isEqual(key.getEncoded(),Base64.getUrlDecoder().decode(new String(encoded,UTF_8).strip()));
    }

    public List<String> certificates(){
        var names=new TreeSet<>(externalProfiles());
        names.addAll(managed.keySet());
        return List.copyOf(names);
    }
    public InputStream certificate(String name) throws IOException {
        if(!name.matches("[a-zA-Z0-9._-]+[.]pem"))throw new IOException("Zertifikatsname prüfen.");
        if(managed.containsKey(name))return new ByteArrayInputStream(managed.get(name).getBytes(UTF_8));
        Path file=certificates.resolve(name);
        if(!Files.isRegularFile(file,LinkOption.NOFOLLOW_LINKS))throw new IOException("Zertifikat nicht gefunden.");
        return Files.newInputStream(file,LinkOption.NOFOLLOW_LINKS);
    }
    List<String> externalProfiles(){
        try(var list=Files.list(certificates)){
            return list.filter(f->Files.isRegularFile(f,LinkOption.NOFOLLOW_LINKS))
                    .map(f->f.getFileName().toString()).filter(n->n.matches("[a-zA-Z0-9._-]+[.]pem")).sorted().toList();
        } catch(IOException e){throw new ResponseStatusException(INTERNAL_SERVER_ERROR,"Zertifikatsordner nicht lesbar");}
    }
    public void validate(Profile opts){
        require(opts.proxy().isEmpty() || proxies.contains(opts.proxy()),"Proxy ist nicht freigegeben");
        require(opts.certificate().isEmpty() || certificates().contains(opts.certificate()),"Zertifikatsprofil nicht verfügbar");
    }

    // Only the encrypted value is persisted in PostgreSQL. Bind it to one origin and account.
    public String seal(String secret,String context){
        try {
            byte[] nonce=new byte[12];
            rng.nextBytes(nonce);
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE,key,new GCMParameterSpec(128,nonce));
            cipher.updateAAD(context.getBytes(UTF_8));
            byte[] ciphertext=cipher.doFinal(secret.getBytes(UTF_8));
            return Base64.getEncoder().encodeToString(ByteBuffer.allocate(nonce.length+ciphertext.length)
                    .put(nonce).put(ciphertext).array());
        } catch(GeneralSecurityException ex){throw new IllegalStateException("Zugangsdaten nicht speicherbar",ex);}
    }
    public String openSecret(String credential,String context){
        return decrypt(key,credential,context);
    }
    static String decrypt(SecretKeySpec key,String credential,String context){
        try {
            byte[] value=Base64.getDecoder().decode(credential);
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE,key,new GCMParameterSpec(128,value,0,12));
            cipher.updateAAD(context.getBytes(UTF_8));
            return new String(cipher.doFinal(value,12,value.length-12),UTF_8);
        } catch(GeneralSecurityException|IllegalArgumentException ex){
            throw new ResponseStatusException(BAD_GATEWAY,"Schlüssel oder Zugangsdaten der Quelle prüfen");
        }
    }

    public SSLContext trust(String profile) throws IOException {
        if(!profile.matches("[a-zA-Z0-9._-]+[.]pem")) throw new SSLException("Ungültiges Zertifikatsprofil");
        try(var in=certificate(profile)){
            var store=KeyStore.getInstance(KeyStore.getDefaultType());
            store.load(null,null);
            int i=0;
            for(var cert:CertificateFactory.getInstance("X.509").generateCertificates(in))
                store.setCertificateEntry("depot-"+i++,cert);
            if(i==0) throw new IOException("Leeres Zertifikatsprofil");
            var manager=TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
            manager.init(store);
            var context=SSLContext.getInstance("TLS");
            context.init(null,manager.getTrustManagers(),null);
            return context;
        } catch(GeneralSecurityException ex){throw new SSLException("Ungültiges Zertifikatsprofil",ex);}
    }

    public void checkAddress(URI uri) throws IOException {
        if(privateHosts.contains(uri.getAuthority())) return;
        for(var ip:InetAddress.getAllByName(uri.getHost())){
            byte[] b=ip.getAddress();
            boolean privateV6=b.length==16 && (b[0]&0xfe)==0xfc;
            boolean shared=b.length==4 && b[0]==100 && (b[1]&0xc0)==64;
            if(ip.isLoopbackAddress() || ip.isSiteLocalAddress() || ip.isLinkLocalAddress() ||
                    ip.isAnyLocalAddress() || ip.isMulticastAddress() || privateV6 || shared)
                throw new ResponseStatusException(FORBIDDEN,"Internes Ziel erfordert eine ausdrückliche Freigabe.");
        }
    }

    public HttpsURLConnection connect(URI uri,Target repo) throws IOException {
        Profile opts=repo.options();
        validate(opts);
        checkAddress(uri);
        Proxy proxy=Proxy.NO_PROXY;
        if(!opts.proxy().isEmpty()){
            URI p=URI.create(opts.proxy());
            proxy=new Proxy(Proxy.Type.HTTP,new InetSocketAddress(p.getHost(),p.getPort()));
        }
        var conn=(HttpsURLConnection)uri.toURL().openConnection(proxy);
        conn.setInstanceFollowRedirects(false);
        conn.setUseCaches(false);
        conn.setConnectTimeout(Math.min(10000,opts.timeoutSeconds()*1000));
        conn.setReadTimeout(opts.timeoutSeconds()*1000);
        conn.setRequestProperty("User-Agent","Jarbor/3.9 (Maven repository)");
        if(!opts.certificate().isEmpty()){
            try {conn.setSSLSocketFactory(trust(opts.certificate()).getSocketFactory());}
            catch(IOException e){throw new SSLException("Zertifikatsprofil nicht lesbar",e);}
        }
        if(repo.hasSecret()){
            String secret=openSecret(repo.credential(),repo.context());
            String header=opts.auth().equals("basic")
                    ?"Basic "+Base64.getEncoder().encodeToString((opts.username()+":"+secret).getBytes(UTF_8))
                    :"Bearer "+secret;
            conn.setRequestProperty("Authorization",header);
        }
        return conn;
    }
}
