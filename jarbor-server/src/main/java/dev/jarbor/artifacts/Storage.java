package dev.jarbor.artifacts;

import dev.jarbor.shared.Inputs;
import dev.jarbor.identity.IdentityAccess;
import dev.jarbor.artifacts.internal.persistence.ArtifactPersistence;
import dev.jarbor.artifactmodel.ArtifactPath;
import dev.jarbor.artifactmodel.Checksums;
import dev.jarbor.identity.Access;
import dev.jarbor.repositories.Catalog;
import com.fasterxml.jackson.annotation.JsonIgnore;
import java.io.*;
import java.nio.file.*;
import java.security.*;
import java.time.Instant;
import java.util.*;
import dev.jarbor.shared.DepotProperties;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Service
public class Storage {
    // One writer process per store. Only serialize the final rename for the same hash stripe.
    private final Object[] publication=java.util.stream.IntStream.range(0,256).mapToObj(i->new Object()).toArray();
    // Bound retained memory to 1 MiB. Concurrent streams beyond the pool never wait.
    private final java.util.concurrent.ArrayBlockingQueue<byte[]> transferBuffers=
            new java.util.concurrent.ArrayBlockingQueue<>(16);

    public record Item(String repo,String path,long size,String sha256,String sha1,String md5,String sha512,Instant created,
                @JsonIgnore String propertyJson,@JsonIgnore UUID propertyRevision) {
        public Item(String repo,String path,long size,String sha256,String sha1,String md5,String sha512,Instant created){
            this(repo,path,size,sha256,sha1,md5,sha512,created,"{}",null);
        }
        public Map<String,String> hashes(){return Map.of("sha256",sha256,"sha1",sha1,"md5",md5,"sha512",sha512);}
    }
    public static final long MAX_METADATA=4L*1024*1024, MAX_FILE=1L<<30;
    private final Path root;
    public Path root(){return root;}
    private final IdentityAccess identities;
    private final ArtifactPersistence artifacts;
    final Catalog catalog;
    private final ApplicationEventPublisher events;
    @Autowired
    Storage(IdentityAccess identities,ArtifactPersistence artifacts,Catalog catalog,DepotProperties settings,
            ApplicationEventPublisher events) throws IOException {
        this(identities,artifacts,catalog,settings.data(),events);
    }

    public Storage(IdentityAccess identities,ArtifactPersistence artifacts,Catalog catalog,Path data,ApplicationEventPublisher events) throws IOException {
        this.identities=identities;
        this.artifacts=artifacts;
        this.events=events;
        this.catalog=catalog;
        root=Files.createDirectories(data.resolve("objects"));
    }
    public record Fingerprint(String repo,String path,String sha256,long size){}
    public Map<ArtifactLookup.Location,Fingerprint> fingerprints(Collection<ArtifactLookup.Location> locations){
        return artifacts.fingerprints(locations);
    }

    public Item find(String repo,String path){return artifacts.find(repo,path);}
    public Item annotated(String repo,String path){return artifacts.annotated(repo,path);}
    public boolean hasFiles(String repo,String directory){return artifacts.hasFiles(repo,directory);}
    public void link(Item file,String repo,String path){artifacts.link(file,repo,path);}

    public Path file(Item i){
        return root.resolve(i.sha256.substring(0,2)).resolve(i.sha256);
    }
    private byte[] acquireBuffer(){
        var buffer=transferBuffers.poll();
        return buffer==null?new byte[65536]:buffer;
    }

    private void releaseBuffer(byte[] buffer){
        Arrays.fill(buffer,(byte)0);
        transferBuffers.offer(buffer);
    }

    public void transfer(Item item,OutputStream output) throws IOException {
        try(var input=Files.newInputStream(file(item))){
            byte[] buffer=acquireBuffer();
            try {
                for(int n;(n=input.read(buffer))!=-1;)output.write(buffer,0,n);
            } finally {
                releaseBuffer(buffer);
            }
        }
    }

    public Item selected(Access.User user,Catalog.Repo source,String path){
        if(!user.rights().read(source.key(),path) || !source.options().accepts(path)
                || source.remote() && catalog.internal(path)) throw missing();
        source.checkEnabled();
        var item=annotated(source.key(),path);
        if(item==null) throw missing();
        return item;
    }
    private static ResponseStatusException missing(){
        return new ResponseStatusException(NOT_FOUND,"Datei nicht gefunden");
    }

    public Item store(Catalog.Repo repo,String path,InputStream input,long expected,Map<String,String> checks) throws IOException {
        long limit=ArtifactPath.metadata(path)?MAX_METADATA:MAX_FILE;
        if(expected>limit) throw new ResponseStatusException(CONTENT_TOO_LARGE,"Datei zu groß");
        Path tmp=Files.createTempFile(root,"upload-",".part");
        try {
            var digests=List.of(Checksums.digest("sha256"),Checksums.digest("sha1"),Checksums.digest("md5"),Checksums.digest("sha512"));
            long size=0;
            byte[] buffer=acquireBuffer();
            try(var out=new FileOutputStream(tmp.toFile())){
                for(int n;(n=input.read(buffer))!=-1;){
                    size+=n;
                    if(size>limit) throw new ResponseStatusException(CONTENT_TOO_LARGE,"Datei zu groß");
                    try {out.write(buffer,0,n);}
                    catch(IOException e){throw new ResponseStatusException(INSUFFICIENT_STORAGE,"Objektspeicher nicht beschreibbar");}
                    for(var digest:digests) digest.update(buffer,0,n);
                }
                out.getFD().sync();
            } finally {
                releaseBuffer(buffer);
            }
            if(expected>=0 && expected!=size) throw new EOFException("Unvollständige Übertragung");
            var hex=digests.stream().map(h->HexFormat.of().formatHex(h.digest())).toList();
            var item=new Item(repo.key(),path,size,hex.get(0),hex.get(1),hex.get(2),hex.get(3),Instant.now());
            for(var check:checks.entrySet()) {
                if(!check.getValue().equalsIgnoreCase(item.hashes().get(check.getKey())))
                    throw new ResponseStatusException(CONFLICT,"Prüfsumme stimmt nicht überein");
            }
            if(ArtifactPath.metadata(path)) MavenXml.parse(Files.readAllBytes(tmp));
            if(repo.local() && !ArtifactPath.metadata(path)){
                if(!ArtifactPath.snapshot(path)){
                    var existing=find(repo.key(),path);
                    if(existing!=null && !existing.sha256().equals(item.sha256()))
                        throw new ResponseStatusException(CONFLICT,"Veröffentlichtes Release ist unveränderlich");
                }
                // Avoid retaining a new, unreferenced blob for an already exhausted quota.
                // Concurrent writes and derived XML still require the final check under lock.
                requireQuota(catalog.exceedsQuota(repo.key(),path,size));
            }
            Path target=file(item);
            Files.createDirectories(target.getParent());
            synchronized(publication[Integer.parseInt(item.sha256(),0,2,16)]){
                if(!Files.exists(target)) Files.move(tmp,target,StandardCopyOption.ATOMIC_MOVE);
                if(Files.size(target)!=size) throw new IOException("Inkonsistenter Objektspeicher");
            }
            return item;
        } finally {Files.deleteIfExists(tmp);}
    }

    public boolean accepts(Item item,String algorithm,String value,String actor){
        if(value.equalsIgnoreCase(item.hashes().get(algorithm))) return true;
        if(!ArtifactPath.metadata(item.path)) return false;
        // A Maven client PUTs checksums after the XML. Another deployment may already have merged it.
        return artifacts.accepts(item.repo,item.path,actor,Instant.now().minusSeconds(600).getEpochSecond(),
                algorithm,value.toLowerCase(Locale.ROOT));
    }

    // A Maven deployment may have read the version list before a move or deletion.
    // Reject that stale list while a removed version has no live files in its directory.
    private void checkVersionList(Item incoming) throws IOException {
        String module=ArtifactPath.parent(incoming.path);
        var removed=artifacts.removed(incoming.repo,module+"/");
        if(removed.isEmpty()) return;
        var index=MavenXml.parse(Files.readAllBytes(file(incoming))).getVersioning();
        if(index==null) return;
        var advertised=new HashSet<>(index.getVersions());
        advertised.add(index.getLatest());
        advertised.add(index.getRelease());
        for(String path:removed){
            var v=ArtifactPath.version(path);
            if(v==null || !v.index().equals(incoming.path) || !advertised.contains(v.version())) continue;
            if(!hasFiles(incoming.repo,v.directory()))
                throw new ResponseStatusException(CONFLICT,"Die Versionsliste enthält eine entfernte Version. Metadaten neu laden.");
        }
    }

    private Item combine(Catalog.Repo repo,Item incoming) throws IOException {
        var current=find(repo.key(),incoming.path);
        if(current==null || current.sha256.equals(incoming.sha256)) return incoming;
        var before=Files.readAllBytes(file(current));
        var after=Files.readAllBytes(file(incoming));
        if(ArtifactPath.snapshot(incoming.path)){
            if(MavenXml.older(before,after))
                throw new ResponseStatusException(CONFLICT,"Eine neuere Snapshot-Version ist bereits veröffentlicht");
            return incoming;
        }
        if(!MavenXml.needsMerge(before,after)) return incoming;
        byte[] merged=MavenXml.merge(List.of(after,before));
        return store(repo,incoming.path,new ByteArrayInputStream(merged),merged.length,Map.of());
    }

    @Transactional(rollbackFor=IOException.class)
    public Item cache(Item incoming,Catalog.Repo repo,String actor) throws IOException {
        if(!repo.remote()) throw new IllegalArgumentException("Nur Remote-Cache");
        return publish(incoming,repo,actor,null,true,null);
    }

    @Transactional(rollbackFor=IOException.class)
    public Item upload(Item incoming,Catalog.Repo repo,Access.User identity,String expected) throws IOException {
        // Re-evaluate the session, token and grants after streaming a possibly large request.
        // Permission writers take SHARE ROW EXCLUSIVE on accounts. Hold a compatible
        // reader lock only for the final commit, never while receiving the request.
        var current=identities.lockForPublication(identity);
        current.checkPut(repo.key(),incoming.path);
        return publish(incoming,repo,current.name(),current.receiptOwner(),
                current.rights().replace(repo.key(),incoming.path),expected);
    }

    public void checkReservation(String repo,String path,String hash){
        if(ArtifactPath.snapshot(path) || ArtifactPath.metadata(path)) return;
        var reservation=artifacts.reservation(repo,path,hash);
        if(reservation.inTrash())
            throw new ResponseStatusException(CONFLICT,"Dieser Release-Pfad ist im Papierkorb reserviert. Zuerst wiederherstellen.");
        if(reservation.hashConflict())
            throw new ResponseStatusException(CONFLICT,"Der frühere Release-Inhalt ist unveränderlich.");
    }

    // Called after all links and derived metadata have changed, while holding the repository row.
    public void checkQuota(String repo){
        requireQuota(catalog.exceedsQuota(repo,"",0));
    }

    private static void requireQuota(boolean exceeded){
        if(exceeded)
            throw new ResponseStatusException(INSUFFICIENT_STORAGE,"Speicherquote des Repositories überschritten.");
    }

    public void checkExpected(String repo,String path,String expected){
        Item current=find(repo,path);
        if(!expected.equals(current==null?"missing":current.sha256()))
            throw new ResponseStatusException(PRECONDITION_FAILED,"Snapshot geändert. Bitte die Datei erneut prüfen.");
    }

    private Item publish(Item incoming,Catalog.Repo repo,String actor,String receiptOwner,boolean replace,String expected) throws IOException {
        boolean remote=repo.remote();
        boolean merge=!remote && ArtifactPath.metadata(incoming.path);
        // A metadata merge can change the bytes but never the target path.
        String coordinates=CoordinateSearch.json(incoming.path);
        long lockedQuota=catalog.guard(repo,!remote);
        // Check again under the repository write lock after the upload stream has completed.
        if(expected!=null)checkExpected(repo.key(),incoming.path,expected);
        if(!remote) checkReservation(repo.key(),incoming.path,incoming.sha256);
        Item i=merge?combine(repo,incoming):incoming;
        if(merge && !ArtifactPath.snapshot(i.path)) checkVersionList(i);
        boolean mutable=remote || ArtifactPath.metadata(i.path) || ArtifactPath.snapshot(i.path) && replace;
        // Compare with the previous bytes while holding the repository lock. A rejected
        // write (including a quota failure) rolls back the queued events as well.
        if(!remote && !merge) events.publishEvent(new ArtifactPublication(i.repo(),i.path(),i.sha256(),i.size()));
        int changed=artifacts.publish(i,mutable,coordinates);
        if(changed==0 && ArtifactPath.snapshot(i.path)) throw new ResponseStatusException(FORBIDDEN,"Kein Recht zum Ersetzen dieser Snapshot-Datei");
        if(changed==0) throw new ResponseStatusException(CONFLICT,"Veröffentlichtes Release ist unveränderlich");
        if(merge){
            var receipt=Map.of("actor",receiptOwner,"time",Instant.now().getEpochSecond(),"hashes",incoming.hashes());
            artifacts.remember(i.repo,i.path,Inputs.json.writeValueAsString(receipt),Instant.now().minusSeconds(600).getEpochSecond());
        }
        if(!remote) requireQuota(catalog.exceedsLockedQuota(i.repo,lockedQuota));
        catalog.log(actor,remote?"CACHE":"UPLOAD",i.repo,i.path);
        return i;
    }
}
