package dev.depot;

import com.fasterxml.jackson.databind.*;
import java.io.*;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.file.*;
import java.util.*;
import static java.nio.file.LinkOption.NOFOLLOW_LINKS;
import static java.nio.file.StandardCopyOption.*;

/** Instance-local configuration. A service restart installs a complete snapshot.
 * Environment variables always win and are never copied into the journal. */
final class InstanceConfig {
    static final String SECRET="DEPOT_OIDC_SECRET", ISSUER="DEPOT_OIDC_ISSUER",
            CLIENT="DEPOT_OIDC_CLIENT_ID", PROFILE="DEPOT_OIDC_CERTIFICATE", ORIGIN="DEPOT_OIDC_ORIGIN";
    static final List<String> FIELDS=List.of("DEPOT_BIND","DEPOT_PORT","DEPOT_HOSTS","DEPOT_PRIVATE_GROUPS",
            "DEPOT_PRIVATE_HOSTS","DEPOT_PROXIES","DEPOT_WEBHOOK_HOSTS","DEPOT_RELEASE_REPOS",
            "DEPOT_DENIED_LICENSES","DEPOT_SCAN_DAYS",ISSUER,ORIGIN,CLIENT,PROFILE,"DEPOT_OIDC_GROUPS");
    static final Set<String> LISTS=Set.of("DEPOT_HOSTS","DEPOT_PRIVATE_GROUPS","DEPOT_PRIVATE_HOSTS",
            "DEPOT_PROXIES","DEPOT_WEBHOOK_HOSTS","DEPOT_RELEASE_REPOS","DEPOT_DENIED_LICENSES");
    static final int LIMIT=25;
    private static final int MAX_BYTES=16*1024*1024;
    record State(Map<String,String> values,Map<String,String> certificates,String cipher){
        State{
            values=Map.copyOf(values);
            certificates=Map.copyOf(certificates);
            Objects.requireNonNull(cipher);
            if(!FIELDS.containsAll(values.keySet()) || certificates.size()>16 ||
                    certificates.keySet().stream().anyMatch(k->!k.matches("[a-zA-Z0-9._-]{1,80}[.]pem")))
                throw new IllegalArgumentException();
        }
    }
    record Entry(String revision,String time,String actor,List<String> fields,State state){}
    record Journal(int format,List<Entry> entries){}
    static final Entry INITIAL=new Entry("initial",null,"System",List.of(),new State(Map.of(),Map.of(),""));
    final Path data;
    final Map<String,String> env;
    final Set<String> locked;
    final State active;
    final ServerConfig server;
    private final Map<String,String> defaults;
    private final Path file;
    private byte[] original;
    private List<Entry> entries;
    InstanceConfig(Path data,Map<String,String> environment) throws IOException {
        this.data=data;
        file=data.resolve("settings.json");
        var defined=new HashMap<String,String>();
        for(String key:FIELDS)if(environment.containsKey(key))defined.put(key,environment.get(key));
        for(String key:List.of(SECRET,"DEPOT_TLS"))if(environment.containsKey(key))defined.put(key,environment.get(key));
        env=Map.copyOf(defined);
        var keys=new TreeSet<>(env.keySet());
        // A service-provided client secret must never be redirected by a UI change.
        if(env.containsKey(SECRET))keys.addAll(List.of(ISSUER,CLIENT,PROFILE,ORIGIN));
        locked=Collections.unmodifiableSet(keys);
        var props=ServerConfig.properties(data);
        var base=new LinkedHashMap<String,String>();
        for(String key:FIELDS)base.put(key,"");
        base.put("DEPOT_BIND",props.getProperty("bind","127.0.0.1"));
        base.put("DEPOT_PORT",props.getProperty("port","8181"));
        base.put("DEPOT_HOSTS","repo.maven.apache.org,repo1.maven.org");
        base.put("DEPOT_PRIVATE_GROUPS","com.firma");
        base.put("DEPOT_SCAN_DAYS","30");
        base.put("DEPOT_OIDC_GROUPS","{}");
        defaults=Map.copyOf(base);
        original=read();
        entries=decode(original);
        active=entries.getFirst().state();
        server=listener(active);
        checkStored();
    }

    private void checkStored() throws IOException {
        var values=values(active);
        try{
            for(var p:active.values().entrySet())SettingsValidation.normalize(p.getKey(),p.getValue());
            SettingsValidation.network(values);
            ReleaseChecks.validatePolicy(SettingsValidation.list(values.get("DEPOT_RELEASE_REPOS")),
                    SettingsValidation.list(values.get("DEPOT_DENIED_LICENSES")),Integer.parseInt(values.get("DEPOT_SCAN_DAYS")));
        }catch(RuntimeException invalid){throw new IOException("Netzwerk- und Freigabeeinstellungen prüfen.");}
        Path dir=data.resolve("certificates");
        for(var e:active.certificates().entrySet()){
            Path other=dir.resolve(e.getKey());
            if(!Files.notExists(other,NOFOLLOW_LINKS)){
                if(!Files.isRegularFile(other,NOFOLLOW_LINKS) || Files.size(other)>32768 ||
                        !Files.readString(other).equals(e.getValue()))
                    throw new IOException("Abweichende gleichnamige Zertifikate in settings.json und certificates.");
            }
        }
        if(values.get(ISSUER).isEmpty())return;
        boolean present=!env.getOrDefault(SECRET,"").isBlank();
        if(!env.containsKey(SECRET) && !active.cipher().isEmpty()){
            Path file=data.resolve("connections.key");
            if(!Files.isRegularFile(file,NOFOLLOW_LINKS) || Files.size(file)>128)
                throw new IOException("Schlüssel für die Firmenanmeldung fehlt. connections.key wiederherstellen.");
            try{
                byte[] key=Base64.getUrlDecoder().decode(Files.readString(file).strip());
                present=!Connections.decrypt(new javax.crypto.spec.SecretKeySpec(key,"AES"),
                        active.cipher(),context(values)).isBlank();
            }catch(RuntimeException invalid){
                throw new IOException("Firmenanmeldung passt nicht zum Schlüssel oder Anbieter. Umgebungswerte und connections.key prüfen.");
            }
        }
        Oidc.validate(server,values,present);
    }

    ServerConfig listener(State state) throws IOException {
        var effective=new HashMap<>(state.values());
        effective.putAll(env);
        return ServerConfig.load(data,effective);
    }
    Map<String,String> values(State state){
        var result=new LinkedHashMap<String,String>();
        for(String key:FIELDS){
            String fallback=defaults.get(key);
            result.put(key,locked.contains(key)?env.getOrDefault(key,fallback):state.values().getOrDefault(key,fallback));
        }
        return result;
    }
    Map<String,Object> properties(){
        var values=values(active);
        var result=new HashMap<String,Object>();
        for(String key:List.of("hosts","private","private-hosts","proxies","webhook-hosts","release-repos","denied-licenses","scan-days")){
            String name=key.equals("private")?"DEPOT_PRIVATE_GROUPS":"DEPOT_"+key.replace('-','_').toUpperCase(Locale.ROOT);
            result.put("depot."+key,values.get(name));
        }
        return result;
    }
    static String context(Map<String,String> v){
        return String.join("\n","oidc",v.get(ISSUER),v.get(CLIENT),v.get(PROFILE));
    }

    private byte[] read() throws IOException {
        if(Files.notExists(file,NOFOLLOW_LINKS))return null;
        if(!Files.isRegularFile(file,NOFOLLOW_LINKS) || Files.size(file)>MAX_BYTES)
            throw new IOException("settings.json prüfen.");
        try(var in=Files.newInputStream(file,NOFOLLOW_LINKS)){return in.readNBytes(MAX_BYTES+1);}
    }
    private static List<Entry> decode(byte[] bytes) throws IOException {
        if(bytes==null)return List.of(INITIAL);
        try{
            var json=Catalog.json.reader().with(DeserializationFeature.FAIL_ON_READING_DUP_TREE_KEY,
                    DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
            JsonNode root=json.readTree(bytes);
            Journal journal=Catalog.json.treeToValue(root,Journal.class);
            var list=List.copyOf(journal.entries());
            if(journal.format()!=1 || list.isEmpty() || list.size()>LIMIT)throw new IllegalArgumentException();
            var ids=new HashSet<String>();
            for(var e:list){
                if(!ids.add(e.revision()) || e.state()==null || e.fields()==null || e.actor()==null)throw new IllegalArgumentException();
                if(e.equals(INITIAL))continue;
                UUID.fromString(e.revision());
                java.time.Instant.parse(e.time());
            }
            return list;
        }catch(Exception invalid){throw new IOException("Ungültige settings.json. Letzte gültige Datei wiederherstellen.");}
    }
    synchronized List<Entry> entries(){return entries;}
    synchronized void save(String revision,Entry entry) throws IOException {
        if(!entries.getFirst().revision().equals(revision) || !Arrays.equals(original,read()))
            throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.CONFLICT,
                    "Konfiguration geändert. Bitte neu laden.");
        var list=new ArrayList<Entry>();
        list.add(entry);
        list.addAll(entries.subList(0,Math.min(LIMIT-1,entries.size())));
        byte[] bytes=Catalog.json.writeValueAsBytes(new Journal(1,list));
        if(bytes.length>MAX_BYTES)throw new IOException("Konfigurationsverlauf zu groß.");
        Path temp=Depot.createPrivate(data.resolve(".settings-"+UUID.randomUUID()+".tmp"),false);
        try{
            try(var out=FileChannel.open(temp,StandardOpenOption.WRITE,NOFOLLOW_LINKS)){
                var buffer=ByteBuffer.wrap(bytes);
                while(buffer.hasRemaining())out.write(buffer);
                out.force(true);
            }
            Files.move(temp,file,ATOMIC_MOVE,REPLACE_EXISTING);
            original=bytes;
            entries=List.copyOf(list);
        }finally{Files.deleteIfExists(temp);}
    }
}
