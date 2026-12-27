package dev.depot;

import jakarta.servlet.http.*;
import java.io.*;
import java.nio.file.*;
import java.util.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;
import static java.nio.charset.StandardCharsets.US_ASCII;

@RestController
@RequestMapping("/artifactory")
class MavenController {
    private static final Set<String> HASHES=Set.of("sha1","md5","sha256","sha512");
    private final Catalog catalog;
    private final Storage store;
    private final Resolver resolver;
    private final Retrievals retrievals;
    private final ReleaseChecks checks;
    MavenController(Catalog catalog,Storage store,Resolver resolver,Retrievals retrievals,ReleaseChecks checks){
        this.checks=checks;
        this.retrievals=retrievals;
        this.catalog=catalog; this.store=store; this.resolver=resolver;
    }
    static String sidecar(String path) {
        String ext=path.substring(path.lastIndexOf('.')+1);
        return HASHES.contains(ext) && path.contains(".")?ext:"";
    }
    static String base(String raw,String ext){
        return Catalog.safePath(raw.substring(1,raw.length()-(ext.isEmpty()?0:ext.length()+1)));
    }
    static String root(HttpServletRequest request){
        return request.getRequestURL().toString().split("/artifactory/",2)[0]+"/artifactory";
    }
    static Map<String,Object> info(Storage.Item i,HttpServletRequest request){
        String url=root(request);
        String suffix="/"+i.repo()+"/"+i.path();
        return Map.of("repo",i.repo(),"path","/"+i.path(),"created",i.created(),"lastModified",i.created(),
                "size",Long.toString(i.size()),"checksums",i.hashes(),"downloadUri",url+suffix,
                "uri",url+"/api/storage"+suffix,"mimeType",mime(i.path()));
    }
    static Storage.Item effective(Resolver.Hit hit,String key){
        var source=hit.item();
        byte[] content=hit.merged();
        if(content==null) return source;
        var hashes=new HashMap<String,String>();
        for(String algo:HASHES) hashes.put(algo,HexFormat.of().formatHex(Storage.hash(algo).digest(content)));
        return new Storage.Item(key,source.path(),content.length,hashes.get("sha256"),hashes.get("sha1"),
                hashes.get("md5"),hashes.get("sha512"),source.created());
    }
    private static String mime(String path){
        if(Storage.metadata(path)||path.endsWith(".pom")) return "application/xml";
        if(path.endsWith(".jar")) return "application/java-archive";
        return "application/octet-stream";
    }

    @GetMapping("/{key}/{*raw}")
    void download(@PathVariable String key,@PathVariable String raw,@RequestAttribute Access.User user,
                  HttpServletRequest req,HttpServletResponse res) throws IOException {
        String ext=sidecar(raw);
        String path=base(raw,ext);
        var trace=new Resolution(user,req.getMethod(),key,path,ext);
        int status=500;
        try{
            deliver(user,req,res,trace);
            status=res.getStatus();
        }catch(ResponseStatusException e){
            status=e.getStatusCode().value();
            throw e;
        }finally{
            if(key.matches("[a-z][a-z0-9-]{0,62}"))
                retrievals.record(trace,res.getHeader("X-Request-Id"),status);
        }
    }

    private void deliver(Access.User user,HttpServletRequest req,HttpServletResponse res,Resolution trace) throws IOException {
        String key=trace.repo,path=trace.path,ext=trace.checksum;
        var repo=catalog.get(key);
        Traffic.route(req,repo,-1,-1);
        Resolver.Hit hit=resolver.resolve(repo,path,user.name(),false,user.rights(),trace);
        if(hit.stale()) res.setHeader("X-Depot-Cache","stale");
        byte[] content=hit.merged();
        var hashes=effective(hit,key).hashes();
        trace.selected(hit,hashes.get("sha256"));
        res.setHeader("X-Depot-Source",content==null?hit.item().repo():"merged");
        res.setHeader("Content-Disposition","attachment");
        if(!ext.isEmpty()){
            content=hashes.get(ext).getBytes(US_ASCII);
            res.setContentType("text/plain");
        } else {
            res.setContentType(mime(path));
            hashes.forEach((name,hash)->res.setHeader("X-Checksum-"+name,hash));
            String etag="\""+hashes.get("sha256")+"\"";
            res.setHeader("ETag",etag);
            if(etag.equals(req.getHeader("If-None-Match"))){res.setStatus(304);return;}
        }
        res.setContentLengthLong(content==null?hit.item().size():content.length);
        if(req.getMethod().equals("HEAD")) return;
        if(content!=null) res.getOutputStream().write(content);
        else Files.copy(store.file(hit.item()),res.getOutputStream());
        if(ext.isEmpty()) Traffic.route(req,repo,content==null?hit.item().size():content.length,-1);
    }

    static boolean acceptsVersion(Catalog.Repo repo,String path){
        return (Storage.metadata(path) && !Storage.snapshot(path)) || repo.policy().equals("mixed") ||
                Storage.snapshot(path)==repo.policy().equals("snapshot");
    }

    private static String uniqueHeader(HttpServletRequest request,String name){
        var headers=Collections.list(request.getHeaders(name));
        Catalog.require(headers.size()<=1 && (headers.isEmpty() || !headers.getFirst().contains(",")),
                "Prüfsummenheader nur einmal angeben.");
        return headers.isEmpty()?null:headers.getFirst();
    }

    @PutMapping("/{key}/{*raw}")
    @ResponseStatus(CREATED)
    Map<String,Object> deploy(@PathVariable String key,@PathVariable String raw,@RequestAttribute Access.User user,
                              HttpServletRequest req) throws IOException {
        String mode=uniqueHeader(req,"X-Checksum-Deploy");
        boolean byChecksum="true".equalsIgnoreCase(mode);
        Catalog.require(mode==null || byChecksum || "false".equalsIgnoreCase(mode),"X-Checksum-Deploy erwartet true oder false.");
        // JFrog documents a /checksum suffix. Keep the existing direct PUT form
        // and resolve the real path before applying any ACL or snapshot checks.
        if(byChecksum && raw.endsWith("/checksum")){
            Catalog.require(raw.length()>"/checksum".length(),"Zielpfad für Prüfsummen-Deploy fehlt.");
            raw=raw.substring(0,raw.length()-"/checksum".length());
        }
        String ext=sidecar(raw);
        Catalog.require(!byChecksum || ext.isEmpty(),"Prüfsummendateien direkt übertragen.");
        String path=base(raw,ext);
        user.checkPut(key,path);
        checks.requireDirectWrite(key);
        var repo=catalog.get(key);
        Traffic.route(req,repo,-1,-1);
        repo.checkEnabled();
        if(!repo.options().accepts(path)) throw new ResponseStatusException(FORBIDDEN,"Pfad durch Repository-Filter gesperrt");
        if(!repo.local()) throw new ResponseStatusException(METHOD_NOT_ALLOWED,"Nur lokale Ziele sind beschreibbar");
        if(!acceptsVersion(repo,path))
            throw new ResponseStatusException(CONFLICT,"Version passt nicht zur Richtlinie des Repositories");
        var conditions=Collections.list(req.getHeaders("X-Depot-Expected-Sha256"));
        String condition=conditions.isEmpty()?null:conditions.getFirst();
        Catalog.require(condition==null || conditions.size()==1 && ext.isEmpty() && Storage.snapshot(path)
                        && !Storage.metadata(path) && condition.matches("missing|[0-9a-f]{64}"),
                "Als Vorbedingung für Snapshot-Dateien SHA-256 oder missing angeben.");
        if(condition!=null)store.checkExpected(key,path,condition);
        if(!ext.isEmpty()){
            var existing=store.find(key,path);
            if(existing==null) throw new ResponseStatusException(NOT_FOUND,"Zugehörige Datei fehlt");
            byte[] bytes=req.getInputStream().readNBytes(257);
            if(bytes.length>256 || !store.accepts(existing,ext,new String(bytes,US_ASCII).strip(),user.receiptOwner()))
                throw new ResponseStatusException(CONFLICT,"Prüfsumme stimmt nicht überein");
            return info(existing,req);
        }
        Map<String,String> checks=new HashMap<>();
        for(String algo:HASHES){
            String expected=uniqueHeader(req,"X-Checksum-"+algo);
            if(expected!=null) checks.put(algo,expected);
        }
        Storage.Item item;
        long received=0;
        if(byChecksum){
            String generic=uniqueHeader(req,"X-Checksum");
            if(generic!=null){
                Catalog.require(generic.matches("(?i)[a-f0-9]{40}|[a-f0-9]{64}"),"SHA-1 oder SHA-256 erforderlich.");
                String previous=checks.put(generic.length()==64?"sha256":"sha1",generic);
                Catalog.require(previous==null || previous.equalsIgnoreCase(generic),"Widersprüchliche Prüfsummen.");
            }
            var sha=checks.get("sha256");
            var sha1=checks.get("sha1");
            Catalog.require(sha!=null || sha1!=null,"Prüfsumme erforderlich");
            var args=new ArrayList<Object>(List.of((sha!=null?sha:sha1).toLowerCase(Locale.ROOT)));
            var existing=catalog.db.query("select "+Storage.SUMMARY+" from artifacts where "+(sha!=null?"sha256":"sha1")+"=? and "+
                    catalog.visible(null,args,user.rights())+" limit 1",Storage::row,args.toArray()).stream().findFirst()
                    .orElseThrow(()->new ResponseStatusException(NOT_FOUND,"Inhalt nicht gespeichert"));
            try(var in=Files.newInputStream(store.file(existing))){
                item=store.store(repo,path,in,existing.size(),checks);
            }
        } else {
            item=store.store(repo,path,req.getInputStream(),req.getContentLengthLong(),checks);
            received=item.size();
        }
        item=store.upload(item,repo,user,condition);
        Traffic.route(req,repo,-1,received);
        return info(item,req);
    }
}
