package dev.depot;

import java.io.*;
import java.net.*;
import java.nio.file.Files;
import java.time.*;
import java.time.format.DateTimeFormatter;
import javax.net.ssl.SSLException;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.BiFunction;
import java.util.concurrent.locks.ReentrantLock;
import java.util.stream.IntStream;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;
import static dev.depot.Resolution.Result.*;

@Service
class Resolver {
    record Hit(Storage.Item item,byte[] merged,boolean stale) {}
    record Probe(boolean ok,int status,long elapsedMs,String message) {}
    private static class TransientError extends IOException {
        final int code;
        final long wait;
        TransientError(int code,long wait){this.code=code;this.wait=wait;}
    }
    final Storage store;
    final Catalog catalog;
    final ReentrantLock[] locks=IntStream.range(0,512).mapToObj(i->new ReentrantLock()).toArray(ReentrantLock[]::new);
    final Map<String,Instant> misses=Collections.synchronizedMap(new LinkedHashMap<>() {
        @Override protected boolean removeEldestEntry(Map.Entry<String,Instant> e){return size()>8192;}
    });
    private final Map<String,Instant> limited=Collections.synchronizedMap(new LinkedHashMap<>() {
        @Override protected boolean removeEldestEntry(Map.Entry<String,Instant> e){return size()>8192;}
    });
    final Semaphore transfers=new Semaphore(24);
    Resolver(Storage store,Catalog catalog){this.store=store;this.catalog=catalog;}

    private static ResponseStatusException missing(){
        return new ResponseStatusException(NOT_FOUND,"Artefakt nicht gefunden");
    }
    private record Attempt(Hit hit,Resolution.Result result){}
    private Attempt lookup(Catalog.Repo repo,String path,String actor,boolean cachedOnly,Rights rights){
        if(!rights.read(repo.key(),path)) return new Attempt(null,DENIED);
        if(!repo.enabled()) return new Attempt(null,DISABLED);
        if(!repo.options().accepts(path)) return new Attempt(null,FILTERED);
        if(repo.remote() && catalog.internal(path)) return new Attempt(null,PRIVATE);
        if(repo.remote() && !cachedOnly) return remote(repo,path,actor);
        var item=store.find(repo.key(),path);
        return item==null?new Attempt(null,MISS):new Attempt(new Hit(item,null,false),repo.remote()?CACHE:LOCAL);
    }

    Hit resolve(Catalog.Repo target,String path,String actor,Rights rights) throws IOException {
        return resolve(target,path,actor,false,rights,null);
    }
    Hit cached(Catalog.Repo target,String path,Rights rights) throws IOException {
        try {return resolve(target,path,"",true,rights,null);}
        catch(ResponseStatusException e){
            if(e.getStatusCode()==NOT_FOUND) return null;
            throw e;
        }
    }
    Hit resolve(Catalog.Repo target,String path,String actor,boolean cachedOnly,Rights rights,Resolution trace) throws IOException {
        if(trace!=null)trace.target(target);
        if(!rights.read(target.key(),path)){
            if(trace!=null)trace.step(target,path,DENIED,rights);
            throw missing();
        }
        if(!target.enabled() && trace!=null)trace.step(target,path,DISABLED,rights);
        target.checkEnabled();
        if(!target.options().accepts(path)){
            if(trace!=null)trace.step(target,path,FILTERED,rights);
            throw missing();
        }
        if(trace!=null&&target.virtual())trace.step(target,path,Resolution.Result.ACCEPTED,rights);
        var members=target.virtual()?target.members().stream().filter(rights::visible).map(catalog::get).toList():List.of(target);
        var hits=choose(target,path,members,(repo,file)->{
            Attempt attempt=null;
            try{
                attempt=lookup(repo,file,actor,cachedOnly,rights);
                return attempt.hit();
            }finally{
                if(trace!=null)trace.step(repo,file,attempt==null?ERROR:attempt.result(),rights);
            }
        });
        if(hits.isEmpty()) throw missing();
        if(hits.size()==1) return hits.getFirst();
        long total=hits.stream().mapToLong(h->h.item.size()).sum();
        if(total>Storage.MAX_METADATA*2) throw new ResponseStatusException(BAD_GATEWAY,"Metadaten zu umfangreich");
        var parts=new ArrayList<byte[]>();
        for(var hit:hits) parts.add(Files.readAllBytes(store.file(hit.item)));
        return new Hit(hits.getFirst().item,MavenXml.merge(parts),hits.stream().anyMatch(Hit::stale));
    }

    // Downloads and the inventory preview must agree on member order and snapshot ownership.
    // The preview supplies only visible database rows and must never trigger a remote transfer.
    static List<Hit> choose(Catalog.Repo target,String path,List<Catalog.Repo> members,
                              BiFunction<Catalog.Repo,String,Hit> lookup){
        if(target.virtual() && Storage.snapshot(path) && !Storage.metadata(path)){
            String meta=Versions.parent(path)+"/maven-metadata.xml";
            for(var repo:members){
                Hit selected=lookup.apply(repo,meta);
                if(selected==null) continue;
                Hit hit=lookup.apply(repo,path);
                if(hit==null) return List.of();
                return List.of(new Hit(hit.item,null,hit.stale || selected.stale));
            }
            if(!Versions.name(path).contains("-SNAPSHOT")) return List.of();
        }
        boolean merge=target.virtual() && Storage.metadata(path) && !Storage.snapshot(path);
        var hits=new ArrayList<Hit>();
        for(var repo:members){
            Hit hit=lookup.apply(repo,path);
            if(hit==null) continue;
            hits.add(hit);
            if(!merge) break;
        }
        return hits;
    }

    static boolean fresh(Storage.Item cached,RepoOptions opts,Instant now){
        String path=cached.path();
        return !(Storage.metadata(path)||Storage.snapshot(path)) ||
                cached.created().isAfter(now.minusSeconds(Storage.metadata(path)?opts.metadataSeconds():opts.snapshotSeconds()));
    }

    private Attempt remote(Catalog.Repo repo,String path,String actor){
        var opts=repo.options();
        String id=repo.instanceId()+"/"+repo.revision()+"/"+path;
        ReentrantLock lock=locks[Math.floorMod(id.hashCode(),locks.length)];
        lock.lock();
        try {
            var cached=store.find(repo.key(),path);
            if(repo.offline()) return cached==null?new Attempt(null,OFFLINE_MISS):new Attempt(new Hit(cached,null,false),OFFLINE);
            if(cached!=null && fresh(cached,opts,Instant.now()))
                return new Attempt(new Hit(cached,null,false),CACHE);
            if(misses.getOrDefault(id,Instant.EPOCH).isAfter(Instant.now())) return new Attempt(null,NEGATIVE);
            if(limited.getOrDefault(id,Instant.EPOCH).isAfter(Instant.now())){
                if(opts.staleOnError() && cached!=null) return new Attempt(new Hit(cached,null,true),STALE);
                throw new ResponseStatusException(TOO_MANY_REQUESTS,"Quelle fordert eine Wartezeit");
            }
            if(!transfers.tryAcquire()) throw new ResponseStatusException(SERVICE_UNAVAILABLE,"Downloadlimit erreicht");
            try {
                Storage.Item item=retry(repo,path,cached,id);
                if(item==null){
                    if(opts.negativeSeconds()>0) misses.put(id,Instant.now().plusSeconds(opts.negativeSeconds()));
                    return new Attempt(null,MISS);
                }
                if(item==cached) return new Attempt(new Hit(cached,null,true),STALE);
                misses.remove(id);
                store.cache(item,repo,actor);
                return new Attempt(new Hit(item,null,false),REMOTE);
            } catch(IOException e){
                throw new ResponseStatusException(BAD_GATEWAY,"Cache konnte nicht gespeichert werden");
            } finally {transfers.release();}
        } finally {lock.unlock();}
    }

    private Storage.Item retry(Catalog.Repo repo,String path,Storage.Item cached,String id){
        var uri=catalog.endpoint(repo.url()).resolve(path);
        for(int attempt=0;;attempt++){
            try {
                return fetch(uri,repo,path);
            } catch(SSLException ex){
                throw new ResponseStatusException(BAD_GATEWAY,"TLS-Prüfung bei "+repo.key()+" fehlgeschlagen");
            } catch(IOException ex){
                long delay=ex instanceof TransientError t && t.wait>=0?t.wait:150L<<attempt;
                if(attempt>=repo.options().retries() || delay>2000){
                    if(ex instanceof TransientError t && t.code==429 && t.wait>0)
                        limited.put(id,Instant.now().plusMillis(Math.min(t.wait,86400000L)));
                    if(repo.options().staleOnError() && cached!=null) return cached;
                    if(ex instanceof SocketTimeoutException)
                        throw new ResponseStatusException(GATEWAY_TIMEOUT,"Zeitüberschreitung bei "+repo.key());
                    if(ex instanceof TransientError t)
                        throw new ResponseStatusException(t.code==429?TOO_MANY_REQUESTS:BAD_GATEWAY,
                                "Quelle "+repo.key()+" meldet HTTP "+t.code);
                    throw new ResponseStatusException(BAD_GATEWAY,"Fehler beim Abruf von "+repo.key());
                }
                try {Thread.sleep(delay);}
                catch(InterruptedException e){
                    Thread.currentThread().interrupt();
                    throw new ResponseStatusException(SERVICE_UNAVAILABLE,"Download unterbrochen");
                }
            }
        }
    }
    static long retryAfter(String header){
        if(header==null) return -1;
        if(header.matches("[0-9]+")) return header.length()>6?Long.MAX_VALUE:Long.parseLong(header)*1000;
        try {
            var when=ZonedDateTime.parse(header,DateTimeFormatter.RFC_1123_DATE_TIME).toInstant();
            return Math.max(0,Duration.between(Instant.now(),when).toMillis());
        } catch(DateTimeException|ArithmeticException e){return -1;}
    }
    private static boolean html(HttpURLConnection conn){
        return Objects.toString(conn.getContentType(),"").toLowerCase(Locale.ROOT).startsWith("text/html");
    }
    Probe probe(Catalog.Repo repo,String path){
        if(!transfers.tryAcquire()) throw new ResponseStatusException(SERVICE_UNAVAILABLE,"Downloadlimit erreicht");
        long start=System.nanoTime();
        int code=0;
        boolean ok=false;
        String message;
        try {
            var conn=catalog.connections.connect(catalog.endpoint(repo.url()).resolve(path),repo);
            try {
                code=conn.getResponseCode();
                if(code!=200) message="Quelle meldet HTTP "+code;
                else if(html(conn)) message="HTML statt eines Artefakts empfangen";
                else try(var in=conn.getInputStream()){
                    ok=in.read()!=-1;
                    message=ok?"Prüfdatei erreichbar":"Prüfdatei ist leer";
                }
            } finally {conn.disconnect();}
        } catch(SSLException e){message="TLS-Prüfung fehlgeschlagen. Zertifikatsprofil prüfen.";}
        catch(SocketTimeoutException e){message="Zeitüberschreitung bei der Verbindung";}
        catch(IOException e){message="Verbindung fehlgeschlagen. Ziel und Proxy prüfen.";}
        finally {transfers.release();}
        return new Probe(ok,code,TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-start),message);
    }

    Storage.Item fetch(URI uri,Catalog.Repo repo,String path) throws IOException {
        var connection=catalog.connections.connect(uri,repo);
        try {
            int code=connection.getResponseCode();
            if(code==404) return null;
            if(code==429 || code==408 || (code>=500 && code<=599))
                throw new TransientError(code,retryAfter(connection.getHeaderField("Retry-After")));
            if(code!=200) throw new ResponseStatusException(BAD_GATEWAY,
                    "Quelle "+repo.key()+" meldet HTTP "+code);
            if(html(connection))
                throw new ResponseStatusException(BAD_GATEWAY,"HTML anstelle eines Artefakts");
            Map<String,String> checks=new HashMap<>();
            for(String algo:List.of("sha256","sha1")){
                String value=connection.getHeaderField("X-Checksum-"+algo);
                if(value!=null) checks.put(algo,value);
            }
            try(var in=connection.getInputStream()){
                try {
                    return store.store(repo,path,in,connection.getContentLengthLong(),checks);
                } catch(java.nio.file.FileSystemException | SyncFailedException e){
                    throw new ResponseStatusException(INSUFFICIENT_STORAGE,"Cache nicht beschreibbar");
                }
            } catch(ResponseStatusException e) {
                if(e.getStatusCode()==INSUFFICIENT_STORAGE) throw e;
                throw new ResponseStatusException(BAD_GATEWAY,"Ungültige Quelldaten: "+e.getReason());
            }
        } finally {connection.disconnect();}
    }
}
