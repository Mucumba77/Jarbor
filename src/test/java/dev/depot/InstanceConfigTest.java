package dev.depot;

import java.io.IOException;
import java.nio.file.*;
import java.security.KeyStore;
import java.time.Instant;
import java.util.*;
import javax.net.ssl.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;

class InstanceConfigTest {
    @TempDir Path data;

    private InstanceConfig.Entry entry(Map<String,String> values){
        return new InstanceConfig.Entry(UUID.randomUUID().toString(),Instant.now().toString(),"qa-admin",
                List.copyOf(values.keySet()),new InstanceConfig.State(values,Map.of(),""));
    }

    @Test void environmentWinsAndSecretsStayOutOfJournal() throws IOException {
        Files.writeString(data.resolve("server.properties"),"port=8271\n");
        var first=new InstanceConfig(data,Map.of());
        assertEquals(8271,first.server.port);
        var change=entry(Map.of("DEPOT_PORT","8272","DEPOT_PRIVATE_GROUPS","org.team","DEPOT_SCAN_DAYS","12"));
        first.save("initial",change);
        assertEquals(8271,first.server.port);
        assertEquals("30",first.properties().get("depot.scan-days"));
        var next=new InstanceConfig(data,Map.of());
        assertEquals(8272,next.server.port);
        assertEquals("org.team",next.properties().get("depot.private"));
        assertEquals("12",next.properties().get("depot.scan-days"));
        String secret=UUID.randomUUID().toString();
        var locked=new InstanceConfig(data,Map.of("DEPOT_PORT","8273","DEPOT_SCAN_DAYS","13",InstanceConfig.SECRET,secret));
        assertEquals(8273,locked.server.port);
        assertEquals("13",locked.properties().get("depot.scan-days"));
        assertTrue(locked.locked.containsAll(Set.of("DEPOT_PORT","DEPOT_SCAN_DAYS",InstanceConfig.SECRET,
                InstanceConfig.CLIENT,InstanceConfig.ISSUER,InstanceConfig.PROFILE,InstanceConfig.ORIGIN)));
        assertFalse(locked.values(locked.active).containsValue(secret));
        locked.save(change.revision(),entry(change.state().values()));
        String json=Files.readString(data.resolve("settings.json"));
        assertFalse(json.contains(secret));
        assertEquals(8272,new InstanceConfig(data,Map.of()).server.port);
    }

    @Test void historyIsBoundedAndReloadsNewestFirst() throws IOException {
        var config=new InstanceConfig(data,Map.of());
        var entries=new ArrayList<InstanceConfig.Entry>();
        for(int i=1;i<=27;i++){
            var item=entry(Map.of("DEPOT_SCAN_DAYS",Integer.toString(i)));
            config.save(config.entries().getFirst().revision(),item);
            entries.addFirst(item);
        }
        var fresh=new InstanceConfig(data,Map.of());
        assertEquals(entries.subList(0,25),fresh.entries());
        assertEquals("27",fresh.properties().get("depot.scan-days"));
    }

    @Test void staleRevisionAndExternalEditsCannotBeOverwritten() throws IOException {
        var config=new InstanceConfig(data,Map.of());
        var saved=entry(Map.of("DEPOT_PORT","8280"));
        config.save("initial",saved);
        var next=entry(Map.of("DEPOT_PORT","8281"));
        assertEquals(409,assertThrows(ResponseStatusException.class,()->config.save("initial",next)).getStatusCode().value());
        var path=data.resolve("settings.json");
        Files.writeString(path,"invalid external replacement");
        assertEquals(409,assertThrows(ResponseStatusException.class,
                ()->config.save(saved.revision(),next)).getStatusCode().value());
        assertEquals("invalid external replacement",Files.readString(path));
        assertThrows(IOException.class,()->new InstanceConfig(data,Map.of()));
        assertEquals(saved,config.entries().getFirst());
    }

    @Test void onlyOnePublicPemWithPortableFilenameIsAccepted() throws Exception {
        // Use an already trusted, currently valid public certificate from the JDK.
        var tm=TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
        tm.init((KeyStore)null);
        var now=new Date();
        var cert=Arrays.stream(tm.getTrustManagers()).filter(X509TrustManager.class::isInstance)
                .map(X509TrustManager.class::cast).flatMap(m->Arrays.stream(m.getAcceptedIssuers()))
                .filter(c->c.getNotBefore().before(now)&&c.getNotAfter().after(now)).findFirst().orElseThrow();
        String pem="-----BEGIN CERTIFICATE-----\n"+
                Base64.getMimeEncoder(64,new byte[]{'\n'}).encodeToString(cert.getEncoded())+
                "\n-----END CERTIFICATE-----\n";
        assertEquals(pem,SettingsCertificates.pem("firma-ca.pem",pem.replace("\n","\r\n")));
        for(String name:List.of("../ca.pem","AUX.pem","nul.ca.pem","Lpt1.pem","con.pem","name:pem","ca.key","x".repeat(81)+".pem"))
            assertEquals(400,assertThrows(ResponseStatusException.class,()->SettingsCertificates.pem(name,pem)).getStatusCode().value());
        for(String invalid:List.of(pem+pem,"extra\n"+pem,pem+"ä",pem+"-----BEGIN PRIVATE KEY-----",
                " ".repeat(32768)+pem,"-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----"))
            assertEquals(400,assertThrows(ResponseStatusException.class,()->SettingsCertificates.pem("qa.pem",invalid)).getStatusCode().value());
    }
}
