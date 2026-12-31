package dev.jarbor.configuration;

import dev.jarbor.shared.Inputs;
import dev.jarbor.configuration.internal.persistence.SettingsRecovery;
import tools.jackson.databind.*;
import java.io.*;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.file.*;
import java.util.*;
import static java.nio.file.LinkOption.NOFOLLOW_LINKS;
import static java.nio.file.StandardCopyOption.*;

/** Instance-local configuration. A service restart installs a complete snapshot.
 * Environment variables always win and are never copied into the journal. */
public final class InstanceConfig {
    public static final String SECRET="DEPOT_OIDC_SECRET", ISSUER="DEPOT_OIDC_ISSUER",
            CLIENT="DEPOT_OIDC_CLIENT_ID", PROFILE="DEPOT_OIDC_CERTIFICATE", ORIGIN="DEPOT_OIDC_ORIGIN";
    static final List<String> FIELDS=List.of("DEPOT_BIND","DEPOT_PORT","DEPOT_HOSTS","DEPOT_PRIVATE_GROUPS",
            "DEPOT_PRIVATE_HOSTS","DEPOT_PROXIES","DEPOT_WEBHOOK_HOSTS","DEPOT_RELEASE_REPOS",
            "DEPOT_DENIED_LICENSES","DEPOT_SCAN_DAYS",ISSUER,ORIGIN,CLIENT,PROFILE,"DEPOT_OIDC_GROUPS");
    static final Set<String> LISTS=Set.of("DEPOT_HOSTS","DEPOT_PRIVATE_GROUPS","DEPOT_PRIVATE_HOSTS",
            "DEPOT_PROXIES","DEPOT_WEBHOOK_HOSTS","DEPOT_RELEASE_REPOS","DEPOT_DENIED_LICENSES");
    static final int LIMIT=25;
    private static final int MAX_BYTES=16*1024*1024;
    public record State(Map<String,String> values,Map<String,String> certificates,String cipher){
        public State{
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
    public final Map<String,String> env;
    final Set<String> locked;
    public final State active;
    public final ServerConfig server;
    private final Map<String,String> defaults;
    private final Path file;
    private byte[] original;
    private List<Entry> entries;
    public InstanceConfig(Path data,Map<String,String> environment) throws IOException {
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
        original=read(file);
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
            ReleaseSettings.validate(SettingsValidation.list(values.get("DEPOT_RELEASE_REPOS")),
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
        OidcSettings.validate(server,values,present);
    }

    ServerConfig listener(State state) throws IOException {
        var effective=new HashMap<>(state.values());
        effective.putAll(env);
        return ServerConfig.load(data,effective);
    }
    public Map<String,String> values(State state){
        var result=new LinkedHashMap<String,String>();
        for(String key:FIELDS){
            String fallback=defaults.get(key);
            result.put(key,locked.contains(key)?env.getOrDefault(key,fallback):state.values().getOrDefault(key,fallback));
        }
        return result;
    }
    public Map<String,Object> properties(){
        var values=values(active);
        var result=new HashMap<String,Object>();
        // Keep the object store, backups and database under the instance lock acquired at startup.
        result.put("depot.data",data.toAbsolutePath().normalize().toString());
        for(String key:List.of("hosts","private","private-hosts","proxies","webhook-hosts","release-repos","denied-licenses","scan-days")){
            String name=key.equals("private")?"DEPOT_PRIVATE_GROUPS":"DEPOT_"+key.replace('-','_').toUpperCase(Locale.ROOT);
            result.put("depot."+key,values.get(name));
        }
        return result;
    }
    public static String context(Map<String,String> v){
        return String.join("\n","oidc",v.get(ISSUER),v.get(CLIENT),v.get(PROFILE));
    }

    private static byte[] read(Path file) throws IOException {
        if(Files.notExists(file,NOFOLLOW_LINKS))return null;
        if(!Files.isRegularFile(file,NOFOLLOW_LINKS) || Files.size(file)>MAX_BYTES)
            throw new IOException("settings.json prüfen.");
        try(var in=Files.newInputStream(file,NOFOLLOW_LINKS)){return in.readNBytes(MAX_BYTES+1);}
    }
    private static List<Entry> decode(byte[] bytes) throws IOException {
        if(bytes==null)return List.of(INITIAL);
        try{
            var json=Inputs.json.reader().with(DeserializationFeature.FAIL_ON_READING_DUP_TREE_KEY,
                    DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
            JsonNode root=json.readTree(bytes);
            Journal journal=Inputs.json.treeToValue(root,Journal.class);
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
    public Path dataDirectory(){return data;}
    synchronized List<Entry> entries(){return entries;}
    synchronized List<Entry> withEntry(Entry entry){return prepend(entries,entry);}

    private static List<Entry> prepend(List<Entry> entries,Entry entry){
        var list=new ArrayList<Entry>();
        list.add(entry);
        list.addAll(entries.subList(0,Math.min(LIMIT-1,entries.size())));
        return List.copyOf(list);
    }

    // Only the last atomic rename makes a revision visible. The file name binds the
    // complete candidate to the exact previous journal, including truncated history.
    private static String stamp(byte[] bytes){
        return bytes==null?"none":HexFormat.of().formatHex(
                dev.jarbor.artifactmodel.Checksums.digest("sha256").digest(bytes));
    }

    private static Path pending(Path data) throws IOException {
        try(var stream=Files.newDirectoryStream(data,".settings-*.pending")){
            Path result=null;
            for(var p:stream){
                if(result!=null)throw new IOException("Mehrere offene Einstellungsänderungen. Datenverzeichnis prüfen.");
                result=p;
            }
            return result;
        }
    }

    public static boolean recoveryRequired(Path data) throws IOException {return pending(data)!=null;}

    synchronized boolean hasPending() throws IOException {return recoveryRequired(data);}

    private static Path candidate(Path data,byte[] original,byte[] bytes){
        return data.resolve(".settings-"+stamp(original)+"-"+stamp(bytes)+".pending");
    }

    synchronized void prepare(String revision,Entry entry) throws IOException {
        if(pending(data)!=null)throw new IOException("Offene Einstellungsänderung. Dienst neu starten.");
        if(!entries.getFirst().revision().equals(revision) || !Arrays.equals(original,read(file)))
            throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.CONFLICT,
                    "Konfiguration geändert. Bitte neu laden.");
        byte[] bytes;
        try{bytes=Inputs.json.writeValueAsBytes(new Journal(1,withEntry(entry)));}
        catch(tools.jackson.core.JacksonException e){throw new IOException("Konfiguration nicht schreibbar.",e);}
        if(bytes.length>MAX_BYTES)throw new IOException("Konfigurationsverlauf zu groß.");
        Path temp=InstanceFiles.createPrivate(data.resolve(".settings-"+UUID.randomUUID()+".tmp"),false);
        try{
            try(var out=FileChannel.open(temp,StandardOpenOption.WRITE,NOFOLLOW_LINKS)){
                var buffer=ByteBuffer.wrap(bytes);
                while(buffer.hasRemaining())out.write(buffer);
                out.force(true);
            }
            Files.move(temp,candidate(data,original,bytes),ATOMIC_MOVE);
        }finally{Files.deleteIfExists(temp);}
    }

    @FunctionalInterface
    interface Receipt {boolean confirmed(String revision,String actor) throws IOException;}

    synchronized void reconcile(Receipt receipt) throws IOException {
        var published=reconcile(data,original,receipt);
        if(published!=null){
            original=published.bytes();
            entries=published.entries();
        }
    }

    private record Published(byte[] bytes,List<Entry> entries){}

    private static Published reconcile(Path data,byte[] original,Receipt receipt) throws IOException {
        Path file=data.resolve("settings.json");
        Path path=pending(data);
        if(path==null)throw new IOException("Vorbereitete Einstellungsänderung fehlt.");
        byte[] bytes=read(path);
        if(bytes==null || !candidate(data,original,bytes).equals(path) || !Arrays.equals(original,read(file)))
            throw new IOException("Einstellungsdateien wurden geändert. Offene Revision prüfen.");
        var list=decode(bytes);
        var head=list.getFirst();
        if(!list.equals(prepend(decode(original),head)) || head.equals(INITIAL))
            throw new IOException("Ungültige Folge der Einstellungsrevisionen.");
        boolean confirmed=receipt.confirmed(head.revision(),head.actor());
        // Recovery can wait for an outstanding transaction. Never replace a file changed while waiting.
        if(!path.equals(pending(data)) || !Arrays.equals(original,read(file)) || !Arrays.equals(bytes,read(path)))
            throw new IOException("Einstellungsdateien während der Prüfung geändert.");
        if(!confirmed){
            Files.delete(path);
            return null;
        }
        Files.move(path,file,ATOMIC_MOVE,REPLACE_EXISTING);
        return new Published(bytes,list);
    }

    /** Called under depot.lock before configuring the HTTP listener, only after an interrupted save. */
    public static void recover(Path data,String... args) throws IOException {
        if(!recoveryRequired(data))return;
        // The previous listener or OIDC settings may no longer be valid. Validate the winning state on load.
        reconcile(data,read(data.resolve("settings.json")),(revision,actor)->
                SettingsRecovery.confirmed(data,revision,actor,args));
    }
}
