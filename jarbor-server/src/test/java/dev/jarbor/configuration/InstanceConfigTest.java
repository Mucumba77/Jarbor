package dev.jarbor.configuration;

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

    private void save(InstanceConfig config,String revision,InstanceConfig.Entry entry) throws IOException {
        config.prepare(revision,entry);
        config.reconcile((id,actor)->id.equals(entry.revision()) && actor.equals(entry.actor()));
    }

    private InstanceConfig.Entry entry(Map<String,String> values){
        return new InstanceConfig.Entry(UUID.randomUUID().toString(),Instant.now().toString(),"qa-admin",
                List.copyOf(values.keySet()),new InstanceConfig.State(values,Map.of(),""));
    }

    private Path pending() throws IOException {
        try(var files=Files.newDirectoryStream(data,".settings-*.pending")){
            var iterator=files.iterator();
            var file=iterator.next();
            assertFalse(iterator.hasNext());
            return file;
        }
    }

    @Test void uncertainFirstCommitCanBeRetriedAfterRestart() throws IOException {
        var config=new InstanceConfig(data,Map.of());
        var change=entry(Map.of("DEPOT_PORT","8272"));
        var file=data.resolve("settings.json");
        config.prepare("initial",change);
        var path=pending();
        byte[] candidate=Files.readAllBytes(path);
        assertThrows(IOException.class,()->config.reconcile((id,actor)->{throw new IOException("unavailable");}));
        assertTrue(Files.notExists(file));
        assertEquals(List.of(InstanceConfig.INITIAL),config.entries());
        assertThrows(IOException.class,()->config.prepare("initial",entry(Map.of())));
        assertArrayEquals(candidate,Files.readAllBytes(path));
        var restarted=new InstanceConfig(data,Map.of());
        restarted.reconcile((id,actor)->{
            assertEquals(change.revision(),id);
            assertEquals(change.actor(),actor);
            return true;
        });
        assertFalse(restarted.hasPending());
        assertArrayEquals(candidate,Files.readAllBytes(file));
        assertEquals(List.of(change,InstanceConfig.INITIAL),restarted.entries());
        assertEquals(InstanceConfig.INITIAL.state(),restarted.active);
        assertEquals(8272,new InstanceConfig(data,Map.of()).server.port);
    }

    @Test void abortedCommitLeavesOriginalJournalAndAllowsNextSave() throws IOException {
        var config=new InstanceConfig(data,Map.of());
        var first=entry(Map.of("DEPOT_SCAN_DAYS","12"));
        save(config,"initial",first);
        var file=data.resolve("settings.json");
        byte[] before=Files.readAllBytes(file);
        config.prepare(first.revision(),entry(Map.of("DEPOT_SCAN_DAYS","13")));
        var restarted=new InstanceConfig(data,Map.of());
        restarted.reconcile((id,actor)->false);
        assertFalse(restarted.hasPending());
        assertArrayEquals(before,Files.readAllBytes(file));
        assertEquals(config.entries(),restarted.entries());
        var next=entry(Map.of("DEPOT_SCAN_DAYS","14"));
        save(restarted,first.revision(),next);
        assertEquals(List.of(next,first,InstanceConfig.INITIAL),new InstanceConfig(data,Map.of()).entries());
    }

    @Test void ambiguousOrDamagedCandidatesBlockReconciliationUntilRepaired() throws IOException {
        var config=new InstanceConfig(data,Map.of());
        var change=entry(Map.of("DEPOT_PORT","8274"));
        config.prepare("initial",change);
        var path=pending();
        byte[] candidate=Files.readAllBytes(path);
        var other=Files.copy(path,data.resolve(".settings-other.pending"));
        InstanceConfig.Receipt unexpected=(id,actor)->fail("Invalid files must be rejected before the receipt check");
        assertThrows(IOException.class,()->config.reconcile(unexpected));
        assertArrayEquals(candidate,Files.readAllBytes(other));
        Files.delete(other);
        Files.writeString(path," ",StandardOpenOption.APPEND);
        assertThrows(IOException.class,()->config.reconcile(unexpected));
        assertEquals(candidate.length+1,Files.size(path));
        assertTrue(Files.notExists(data.resolve("settings.json")));
        Files.write(path,candidate);
        config.reconcile((id,actor)->true);
        assertFalse(config.hasPending());
        assertEquals(change,config.entries().getFirst());
    }

    @Test void restartRequiresExactPreviousFileEvenWhenJsonIsEquivalent() throws IOException {
        var config=new InstanceConfig(data,Map.of());
        var first=entry(Map.of("DEPOT_PORT","8275"));
        save(config,"initial",first);
        var file=data.resolve("settings.json");
        byte[] before=Files.readAllBytes(file);
        var change=entry(Map.of("DEPOT_PORT","8276"));
        config.prepare(first.revision(),change);
        var path=pending();
        byte[] candidate=Files.readAllBytes(path);
        Files.writeString(file," ",StandardOpenOption.APPEND);
        var restarted=new InstanceConfig(data,Map.of());
        assertEquals(first,restarted.entries().getFirst());
        assertThrows(IOException.class,()->restarted.reconcile((id,actor)->fail("Previous file changed")));
        assertArrayEquals(candidate,Files.readAllBytes(path));
        assertEquals(before.length+1,Files.size(file));
        Files.write(file,before);
        new InstanceConfig(data,Map.of()).reconcile((id,actor)->true);
        assertArrayEquals(candidate,Files.readAllBytes(file));
    }

    @Test void externalEditsDuringReceiptCheckBlockBothPublishAndDiscard() throws IOException {
        var config=new InstanceConfig(data,Map.of());
        var first=entry(Map.of("DEPOT_PORT","8275"));
        save(config,"initial",first);
        var file=data.resolve("settings.json");
        var change=entry(Map.of("DEPOT_PORT","8276"));
        config.prepare(first.revision(),change);
        var path=pending();
        byte[] original=Files.readAllBytes(file),candidate=Files.readAllBytes(path);
        for(var target:List.of(file,path))for(boolean committed:List.of(true,false)){
            String edited=Files.readString(target)+" ";
            assertThrows(IOException.class,()->config.reconcile((id,actor)->{
                Files.writeString(target,edited);
                return committed;
            }));
            assertEquals(edited,Files.readString(target));
            assertEquals(first,config.entries().getFirst());
            Files.write(target,target.equals(file)?original:candidate);
            assertArrayEquals(original,Files.readAllBytes(file));
            assertArrayEquals(candidate,Files.readAllBytes(path));
        }
        config.reconcile((id,actor)->true);
        assertArrayEquals(candidate,Files.readAllBytes(file));
        assertFalse(config.hasPending());
        assertEquals(change,config.entries().getFirst());
    }

    @Test void environmentWinsAndSecretsStayOutOfJournal() throws IOException {
        Files.writeString(data.resolve("server.properties"),"port=8271\n");
        var first=new InstanceConfig(data,Map.of());
        assertEquals(8271,first.server.port);
        var change=entry(Map.of("DEPOT_PORT","8272","DEPOT_PRIVATE_GROUPS","org.team","DEPOT_SCAN_DAYS","12"));
        save(first,"initial",change);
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
        save(locked,change.revision(),entry(change.state().values()));
        String json=Files.readString(data.resolve("settings.json"));
        assertFalse(json.contains(secret));
        assertEquals(8272,new InstanceConfig(data,Map.of()).server.port);
    }

    @Test void historyIsBoundedAndReloadsNewestFirst() throws IOException {
        var config=new InstanceConfig(data,Map.of());
        var entries=new ArrayList<InstanceConfig.Entry>();
        for(int i=1;i<=27;i++){
            var item=entry(Map.of("DEPOT_SCAN_DAYS",Integer.toString(i)));
            var previous=config.entries();
            var proposed=config.withEntry(item);
            assertEquals(previous,config.entries());
            save(config,previous.getFirst().revision(),item);
            assertEquals(proposed,config.entries());
            entries.addFirst(item);
        }
        var fresh=new InstanceConfig(data,Map.of());
        assertEquals(entries.subList(0,25),fresh.entries());
        assertEquals("27",fresh.properties().get("depot.scan-days"));
    }

    @Test void staleRevisionAndExternalEditsCannotBeOverwritten() throws IOException {
        var config=new InstanceConfig(data,Map.of());
        var saved=entry(Map.of("DEPOT_PORT","8280"));
        save(config,"initial",saved);
        var next=entry(Map.of("DEPOT_PORT","8281"));
        assertEquals(409,assertThrows(ResponseStatusException.class,()->save(config,"initial",next)).getStatusCode().value());
        var path=data.resolve("settings.json");
        Files.writeString(path,"invalid external replacement");
        assertEquals(409,assertThrows(ResponseStatusException.class,
                ()->save(config,saved.revision(),next)).getStatusCode().value());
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
