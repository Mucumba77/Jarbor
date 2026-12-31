package dev.jarbor.maven;

import dev.jarbor.artifactmodel.ArtifactPath;
import dev.jarbor.artifactmodel.Checksums;
import dev.jarbor.artifacts.ArtifactLookup;
import dev.jarbor.artifacts.Storage;
import dev.jarbor.identity.Access;
import dev.jarbor.repositories.Catalog;
import dev.jarbor.repositories.ReleasePolicy;
import dev.jarbor.shared.Inputs;
import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.function.Consumer;
import java.util.function.Function;
import java.util.function.Supplier;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import static java.nio.charset.StandardCharsets.US_ASCII;
import static org.springframework.http.HttpStatus.*;

/** Repository selection and publication. No transaction spans a network transfer. */
@Service
class MavenContent {
    private final ArtifactLookup lookup;
    private final Catalog catalog;
    private final Storage store;
    private final Resolver resolver;
    private final ReleasePolicy checks;

    MavenContent(ArtifactLookup lookup,Catalog catalog,Storage store,Resolver resolver,ReleasePolicy checks){
        this.lookup=lookup;
        this.catalog=catalog;
        this.store=store;
        this.resolver=resolver;
        this.checks=checks;
    }

    static Storage.Item effective(Resolver.Hit hit,String key){
        var source=hit.item();
        byte[] content=hit.merged();
        if(content==null) return source;
        var hashes=new HashMap<String,String>();
        for(String algo:ArtifactPath.HASHES) hashes.put(algo,HexFormat.of().formatHex(Checksums.digest(algo).digest(content)));
        return new Storage.Item(key,source.path(),content.length,hashes.get("sha256"),hashes.get("sha1"),
                hashes.get("md5"),hashes.get("sha512"),source.created());
    }

    record Download(Catalog.Repo target,Storage.Item item,byte[] merged,boolean stale){}

    Download download(Access.User user,Resolution trace,Consumer<Catalog.Repo> routed) throws IOException {
        var repo=catalog.get(trace.repo);
        routed.accept(repo);
        var hit=resolver.resolve(repo,trace.path,user.name(),false,user.rights(),trace);
        var item=effective(hit,trace.repo);
        trace.selected(hit,item.sha256());
        return new Download(repo,item,hit.merged(),hit.stale());
    }

    void transfer(Storage.Item item,OutputStream output) throws IOException {
        store.transfer(item,output);
    }

    record Upload(Catalog.Repo target,Storage.Item item,long received){}
    @FunctionalInterface interface Body {InputStream open() throws IOException;}

    // Resolve checksums and open the stream only after checking permissions and snapshot preconditions.
    record Deployment(boolean byChecksum,List<String> conditions,Function<String,String> checksum,
                      Supplier<String> genericChecksum,Body body,long length){}

    Upload deploy(Access.User user,String key,String path,String ext,Deployment upload,
                  Consumer<Catalog.Repo> routed) throws IOException {
        user.checkPut(key,path);
        checks.requireDirectWrite(key);
        var repo=catalog.get(key);
        routed.accept(repo);
        repo.checkEnabled();
        if(!repo.options().accepts(path)) throw new ResponseStatusException(FORBIDDEN,"Pfad durch Repository-Filter gesperrt");
        if(!repo.local()) throw new ResponseStatusException(METHOD_NOT_ALLOWED,"Nur lokale Ziele sind beschreibbar");
        if(!Catalog.acceptsVersion(repo,path))
            throw new ResponseStatusException(CONFLICT,"Version passt nicht zur Richtlinie des Repositories");
        var conditions=upload.conditions();
        String condition=conditions.isEmpty()?null:conditions.getFirst();
        Inputs.require(condition==null || conditions.size()==1 && ext.isEmpty() && ArtifactPath.snapshot(path)
                        && !ArtifactPath.metadata(path) && condition.matches("missing|[0-9a-f]{64}"),
                "Als Vorbedingung für Snapshot-Dateien SHA-256 oder missing angeben.");
        if(condition!=null)store.checkExpected(key,path,condition);
        if(!ext.isEmpty()){
            var existing=store.find(key,path);
            if(existing==null) throw new ResponseStatusException(NOT_FOUND,"Zugehörige Datei fehlt");
            byte[] bytes=upload.body().open().readNBytes(257);
            if(bytes.length>256 || !store.accepts(existing,ext,new String(bytes,US_ASCII).strip(),user.receiptOwner()))
                throw new ResponseStatusException(CONFLICT,"Prüfsumme stimmt nicht überein");
            return new Upload(repo,existing,-1);
        }
        Map<String,String> checks=new HashMap<>();
        for(String algo:ArtifactPath.HASHES){
            String expected=upload.checksum().apply(algo);
            if(expected!=null) checks.put(algo,expected);
        }
        Storage.Item item;
        long received=0;
        if(upload.byChecksum()){
            String generic=upload.genericChecksum().get();
            if(generic!=null){
                Inputs.require(generic.matches("(?i)[a-f0-9]{40}|[a-f0-9]{64}"),"SHA-1 oder SHA-256 erforderlich.");
                String previous=checks.put(generic.length()==64?"sha256":"sha1",generic);
                Inputs.require(previous==null || previous.equalsIgnoreCase(generic),"Widersprüchliche Prüfsummen.");
            }
            var sha=checks.get("sha256");
            var sha1=checks.get("sha1");
            Inputs.require(sha!=null || sha1!=null,"Prüfsumme erforderlich");
            var existing=lookup.checksum(user.rights(),sha,sha1)
                    .orElseThrow(()->new ResponseStatusException(NOT_FOUND,"Inhalt nicht gespeichert"));
            try(var in=Files.newInputStream(store.file(existing))){
                item=store.store(repo,path,in,existing.size(),checks);
            }
        } else {
            item=store.store(repo,path,upload.body().open(),upload.length(),checks);
            received=item.size();
        }
        item=store.upload(item,repo,user,condition);
        return new Upload(repo,item,received);
    }
}
