package dev.depot;

import com.fasterxml.jackson.annotation.JsonIgnore;
import java.io.*;
import java.nio.file.*;
import java.security.*;
import java.sql.*;
import java.time.Instant;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Service
class Storage {
    // One writer process per store. Only serialize the final rename for the same hash stripe.
    private final Object[] publication=java.util.stream.IntStream.range(0,256).mapToObj(i->new Object()).toArray();
    record Item(String repo,String path,long size,String sha256,String sha1,String md5,String sha512,Instant created,
                @JsonIgnore String propertyJson,@JsonIgnore UUID propertyRevision) {
        Item(String repo,String path,long size,String sha256,String sha1,String md5,String sha512,Instant created){
            this(repo,path,size,sha256,sha1,md5,sha512,created,"{}",null);
        }
        Map<String,String> hashes(){return Map.of("sha256",sha256,"sha1",sha1,"md5",md5,"sha512",sha512);}
    }
    static final long MAX_METADATA=4L*1024*1024, MAX_FILE=1L<<30;
    private final Path root;
    Path root(){return root;}
    final Catalog catalog;
    Storage(Catalog catalog,@Value("${depot.data}") Path data) throws IOException {
        this.catalog=catalog;
        root=Files.createDirectories(data.resolve("objects"));
    }
    static Item row(ResultSet r,int i) throws SQLException {
        return new Item(r.getString("repo"),r.getString("path"),r.getLong("size"),r.getString("sha256"),
                r.getString("sha1"),r.getString("md5"),r.getString("sha512"),r.getTimestamp("created").toInstant(),
                r.getString("properties"),r.getObject("property_revision",UUID.class));
    }
    // Reads of binaries and listings must not fetch large multi-value JSON documents.
    private static final String COLUMNS="repo,path,size,sha256,sha1,md5,sha512,created,property_revision,";
    static final String SUMMARY=COLUMNS+"'{}' as properties";
    static final String ANNOTATED=COLUMNS+"properties";
    Item find(String repo,String path){
        return lookup(repo,path,SUMMARY);
    }
    Item annotated(String repo,String path){
        return lookup(repo,path,ANNOTATED);
    }
    private Item lookup(String repo,String path,String columns){
        return catalog.db.query("select "+columns+" from artifacts where repo=? and path=?",Storage::row,repo,path)
                .stream().findFirst().orElse(null);
    }
    Path file(Item i){
        return root.resolve(i.sha256.substring(0,2)).resolve(i.sha256);
    }
    static MessageDigest hash(String name){
        try {return MessageDigest.getInstance(switch(name){
            case "sha256" -> "SHA-256";
            case "sha512" -> "SHA-512";
            case "sha1" -> "SHA-1";
            case "md5" -> "MD5";
            default -> throw new IllegalArgumentException(name);
        });} catch(NoSuchAlgorithmException e){throw new IllegalStateException(e);}
    }
    static boolean metadata(String path){return path.endsWith("/maven-metadata.xml");}
    static boolean snapshot(String path){
        int separator=path.lastIndexOf('/');
        return separator>=0 && path.substring(0,separator).endsWith("-SNAPSHOT");
    }

    Item store(Catalog.Repo repo,String path,InputStream input,long expected,Map<String,String> checks) throws IOException {
        long limit=metadata(path)?MAX_METADATA:MAX_FILE;
        if(expected>limit) throw new ResponseStatusException(PAYLOAD_TOO_LARGE,"Datei zu groß");
        Path tmp=Files.createTempFile(root,"upload-",".part");
        try {
            var digests=List.of(hash("sha256"),hash("sha1"),hash("md5"),hash("sha512"));
            long size=0;
            try(var out=new FileOutputStream(tmp.toFile())){
                byte[] buffer=new byte[65536];
                for(int n;(n=input.read(buffer))!=-1;){
                    size+=n;
                    if(size>limit) throw new ResponseStatusException(PAYLOAD_TOO_LARGE,"Datei zu groß");
                    try {out.write(buffer,0,n);}
                    catch(IOException e){throw new ResponseStatusException(INSUFFICIENT_STORAGE,"Objektspeicher nicht beschreibbar");}
                    for(var digest:digests) digest.update(buffer,0,n);
                }
                out.getFD().sync();
            }
            if(expected>=0 && expected!=size) throw new EOFException("Unvollständige Übertragung");
            var hex=digests.stream().map(h->HexFormat.of().formatHex(h.digest())).toList();
            var item=new Item(repo.key(),path,size,hex.get(0),hex.get(1),hex.get(2),hex.get(3),Instant.now());
            for(var check:checks.entrySet()) {
                if(!check.getValue().equalsIgnoreCase(item.hashes().get(check.getKey())))
                    throw new ResponseStatusException(CONFLICT,"Prüfsumme stimmt nicht überein");
            }
            if(metadata(path)) MavenXml.parse(Files.readAllBytes(tmp));
            if(repo.local() && !metadata(path)){
                var existing=find(repo.key(),path);
                if(!snapshot(path) && existing!=null && !existing.sha256().equals(item.sha256()))
                    throw new ResponseStatusException(CONFLICT,"Veröffentlichtes Release ist unveränderlich");
                // Avoid retaining a new, unreferenced blob for an already exhausted quota.
                // Concurrent writes and derived XML still require the final check under lock.
                checkQuota(repo.key(),path,size);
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

    boolean accepts(Item item,String algorithm,String value,String actor){
        if(value.equalsIgnoreCase(item.hashes().get(algorithm))) return true;
        if(!metadata(item.path)) return false;
        // A Maven client PUTs checksums after the XML. Another deployment may already have merged it.
        return catalog.db.queryForObject("""
                select exists(select 1 from artifacts, lateral jsonb_array_elements(submitted_hashes) receipt
                  where repo=? and path=? and receipt->>'actor'=? and (receipt->>'time')::bigint>=?
                  and receipt->'hashes'->>?=?)
                """,Boolean.class,item.repo,item.path,actor,Instant.now().minusSeconds(600).getEpochSecond(),
                algorithm,value.toLowerCase(Locale.ROOT));
    }

    // A Maven deployment may have read the version list before a move or deletion.
    // Reject that stale list while a removed version has no live files in its directory.
    private void checkVersionList(Item incoming) throws IOException {
        String module=Versions.parent(incoming.path);
        var removed=catalog.db.queryForList("""
                select path from trash_batches
                where repo=? and starts_with(path,?)
                union select path from purged_paths where repo=? and starts_with(path,?)
                """,String.class,incoming.repo,module+"/",incoming.repo,module+"/");
        if(removed.isEmpty()) return;
        var index=MavenXml.parse(Files.readAllBytes(file(incoming))).getVersioning();
        if(index==null) return;
        var advertised=new HashSet<>(index.getVersions());
        advertised.add(index.getLatest());
        advertised.add(index.getRelease());
        for(String path:removed){
            var v=Versions.of(path);
            if(v==null || !v.index().equals(incoming.path) || !advertised.contains(v.version())) continue;
            if(!catalog.db.queryForObject("""
                    select exists(select 1 from artifacts where repo=? and starts_with(path,?)
                        and strpos(substr(path,?),'/')=0)
                    """,Boolean.class,incoming.repo,v.directory()+"/",v.directory().length()+2))
                throw new ResponseStatusException(CONFLICT,"Die Versionsliste enthält eine entfernte Version. Metadaten neu laden.");
        }
    }

    private Item combine(Catalog.Repo repo,Item incoming) throws IOException {
        var current=find(repo.key(),incoming.path);
        if(current==null || current.sha256.equals(incoming.sha256)) return incoming;
        var before=Files.readAllBytes(file(current));
        var after=Files.readAllBytes(file(incoming));
        if(snapshot(incoming.path)){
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
        catalog.db.execute("lock table accounts in share mode");
        var current=identity.refresh(catalog.db);
        current.checkPut(repo.key(),incoming.path);
        return publish(incoming,repo,current.name(),current.receiptOwner(),
                current.rights().replace(repo.key(),incoming.path),expected);
    }

    void checkReservation(String repo,String path,String hash){
        if(snapshot(path) || metadata(path)) return;
        if(Boolean.TRUE.equals(catalog.db.queryForObject("""
            select exists(select 1 from trash_files f join trash_batches b on b.id=f.batch
                          where b.repo=? and f.path=?)
            """,Boolean.class,repo,path)))
            throw new ResponseStatusException(CONFLICT,"Dieser Release-Pfad ist im Papierkorb reserviert. Zuerst wiederherstellen.");
        if(catalog.db.queryForObject("""
                select exists(select 1 from purged_paths where repo=? and path=? and release_hash<>?)
                """,Boolean.class,repo,path,hash))
            throw new ResponseStatusException(CONFLICT,"Der frühere Release-Inhalt ist unveränderlich.");
    }

    // Called after all links and derived metadata have changed, while holding the repository row.
    void checkQuota(String repo){
        checkQuota(repo,"",0);
    }

    private void checkQuota(String repo,String replaced,long incoming){
        if(catalog.db.queryForObject("""
                select exists(select 1 from repos r where key=? and quota_bytes>0 and
                  (select coalesce(sum(size),0) from artifacts where repo=r.key and path<>?) + ? > quota_bytes)
                """,Boolean.class,repo,replaced,incoming))
            throw new ResponseStatusException(INSUFFICIENT_STORAGE,"Speicherquote des Repositories überschritten.");
    }

    void checkExpected(String repo,String path,String expected){
        Item current=find(repo,path);
        if(!expected.equals(current==null?"missing":current.sha256()))
            throw new ResponseStatusException(PRECONDITION_FAILED,"Snapshot geändert. Bitte die Datei erneut prüfen.");
    }

    private Item publish(Item incoming,Catalog.Repo repo,String actor,String receiptOwner,boolean replace,String expected) throws IOException {
        boolean remote=repo.remote();
        boolean merge=!remote && metadata(incoming.path);
        catalog.guard(repo,!remote);
        // Check again under the repository write lock after the upload stream has completed.
        if(expected!=null)checkExpected(repo.key(),incoming.path,expected);
        if(!remote) checkReservation(repo.key(),incoming.path,incoming.sha256);
        Item i=merge?combine(repo,incoming):incoming;
        if(merge && !snapshot(i.path)) checkVersionList(i);
        boolean mutable=remote || metadata(i.path) || snapshot(i.path) && replace;
        // Compare with the previous bytes while holding the repository lock. A rejected
        // write (including a quota failure) rolls back the queued events as well.
        if(!remote && !merge) Webhooks.deployed(catalog.db,i);
        int changed=catalog.db.update("""
             insert into artifacts(repo,path,size,sha256,sha1,md5,sha512,maven)
             values(?,?,?,?,?,?,?,?::jsonb) on conflict(repo,path) do update set
               size=excluded.size,sha256=excluded.sha256,sha1=excluded.sha1,md5=excluded.md5,
               usage_state=case when artifacts.sha256=excluded.sha256 and artifacts.usage_state<>'failed' then artifacts.usage_state end,
               usage_edges=case when artifacts.sha256=excluded.sha256 then artifacts.usage_edges end,
               properties=case when artifacts.sha256=excluded.sha256 then artifacts.properties else '{}'::jsonb end,
               property_revision=case when artifacts.sha256=excluded.sha256 then artifacts.property_revision else gen_random_uuid() end,
               sha512=excluded.sha512,created=now() where ? or artifacts.sha256=excluded.sha256
             """,i.repo,i.path,i.size,i.sha256,i.sha1,i.md5,i.sha512,MavenCoordinates.json(i.path),mutable);
        if(changed==0 && snapshot(i.path)) throw new ResponseStatusException(FORBIDDEN,"Kein Recht zum Ersetzen dieser Snapshot-Datei");
        if(changed==0) throw new ResponseStatusException(CONFLICT,"Veröffentlichtes Release ist unveränderlich");
        if(merge){
            var receipt=Map.of("actor",receiptOwner,"time",Instant.now().getEpochSecond(),"hashes",incoming.hashes());
            catalog.db.update("""
                update artifacts set submitted_hashes=(
                  select jsonb_agg(entry order by n) from jsonb_array_elements(
                    jsonb_build_array(?::jsonb) || submitted_hashes
                  ) with ordinality as items(entry,n) where n<=32 and (entry->>'time')::bigint>=?
                ) where repo=? and path=?
                """,Catalog.json.writeValueAsString(receipt),Instant.now().minusSeconds(600).getEpochSecond(),i.repo,i.path);
        }
        if(!remote) checkQuota(i.repo);
        catalog.log(actor,remote?"CACHE":"UPLOAD",i.repo,i.path);
        return i;
    }
}
