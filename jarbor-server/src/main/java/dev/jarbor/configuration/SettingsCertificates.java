package dev.jarbor.configuration;

import dev.jarbor.artifactmodel.Checksums;
import java.io.*;
import java.security.*;
import java.security.cert.*;
import java.util.*;
import org.springframework.web.server.ResponseStatusException;
import static dev.jarbor.shared.Inputs.require;
import static java.nio.charset.StandardCharsets.US_ASCII;
import static org.springframework.http.HttpStatus.BAD_REQUEST;

/** Public trust anchors only. Listener key material stays outside this API. */
final class SettingsCertificates {
    private static final String BEGIN="-----BEGIN CERTIFICATE-----\n", END="\n-----END CERTIFICATE-----";
    record Profile(String name,boolean managed,String expires,String subject,String fingerprint){}

    static String pem(String name,String raw){
        require(name!=null && name.matches("[a-zA-Z0-9_-][a-zA-Z0-9._-]{0,79}[.]pem") &&
                !name.matches("(?i)(con|prn|aux|nul|com[0-9]|lpt[0-9])\\..*"),
                "Ungültiger PEM-Dateiname. Bitte einen portablen Namen ohne Pfad verwenden.");
        require(raw!=null && raw.length()<=32768 && raw.matches("[\\x20-\\x7e\\r\\n\\t]+"),
                "Ein öffentliches PEM-Zertifikat in ASCII mit höchstens 32 KiB angeben.");
        String pem=raw.replace("\r\n","\n").strip();
        String error="Genau ein öffentliches X.509-Zertifikat ohne Schlüssel oder Zusatzdaten angeben.";
        require(pem.startsWith(BEGIN) && pem.endsWith(END) && pem.length()>BEGIN.length()+END.length(),error);
        String payload=pem.substring(BEGIN.length(),pem.length()-END.length()).replace("\n","");
        try{
            byte[] der=Base64.getDecoder().decode(payload);
            require(Base64.getEncoder().encodeToString(der).equals(payload),error);
            var cert=(X509Certificate)CertificateFactory.getInstance("X.509")
                    .generateCertificate(new ByteArrayInputStream(der));
            require(Arrays.equals(cert.getEncoded(),der),error);
            cert.checkValidity();
            String canonical=BEGIN+Base64.getMimeEncoder(64,new byte[]{'\n'}).encodeToString(der)+END+"\n";
            require(canonical.length()<=32768,"Das formatierte PEM-Zertifikat überschreitet 32 KiB.");
            return canonical;
        }catch(CertificateExpiredException | CertificateNotYetValidException e){
            throw new ResponseStatusException(BAD_REQUEST,"Das Zertifikat ist abgelaufen oder noch nicht gültig.");
        }catch(CertificateException | IllegalArgumentException e){
            throw new ResponseStatusException(BAD_REQUEST,error);
        }
    }

    static String fingerprint(String pem){
        if(pem==null)return "";
        try{
            var input=new ByteArrayInputStream(pem.getBytes(US_ASCII));
            var cert=CertificateFactory.getInstance("X.509").generateCertificate(input);
            return "SHA-256 "+HexFormat.of().formatHex(Checksums.digest("sha256").digest(cert.getEncoded()));
        }catch(CertificateException ex){return "Ungültiges Profil";}
    }

    static List<Profile> profiles(Connections connections,InstanceConfig.State state){
        var names=new TreeSet<>(connections.externalProfiles());
        names.addAll(state.certificates().keySet());
        var result=new ArrayList<Profile>();
        for(String name:names){
            String pem=state.certificates().get(name);
            boolean managed=pem!=null;
            try(var in=managed?new ByteArrayInputStream(pem.getBytes(US_ASCII)):connections.certificate(name)){
                // Legacy external profiles may be CA bundles. Show the earliest expiry.
                byte[] bytes=in.readNBytes(1024*1024+1);
                if(bytes.length>1024*1024)throw new IOException();
                var chain=CertificateFactory.getInstance("X.509").generateCertificates(new ByteArrayInputStream(bytes));
                var cert=chain.stream().map(X509Certificate.class::cast).min(Comparator.comparing(X509Certificate::getNotAfter))
                        .orElseThrow(CertificateException::new);
                String subject=cert.getSubjectX500Principal().getName();
                if(chain.size()>1)subject=chain.size()+" Zertifikate, frühester Ablauf bei "+subject;
                String fingerprint=HexFormat.of().formatHex(Checksums.digest("sha256").digest(cert.getEncoded()));
                result.add(new Profile(name,managed,cert.getNotAfter().toInstant().toString(),subject,fingerprint));
            }catch(GeneralSecurityException | IOException e){
                result.add(new Profile(name,managed,null,"Zertifikatsprofil nicht lesbar",""));
            }
        }
        return List.copyOf(result);
    }
}
