package dev.jarbor.maven;

import java.util.regex.Pattern;
import dev.jarbor.shared.Inputs;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import dev.jarbor.artifactmodel.ArtifactPath;
import dev.jarbor.artifacts.ArtifactLinks;
import dev.jarbor.identity.Access;
import jakarta.servlet.http.*;
import java.io.*;
import java.util.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;
import static java.nio.charset.StandardCharsets.US_ASCII;

@RestController
@RequestMapping("/artifactory")
class MavenController {
    private static final Pattern REPO_KEY=Pattern.compile("[a-z][a-z0-9-]{0,62}");
    private final MavenContent content;
    private final Retrievals retrievals;
    MavenController(MavenContent content,Retrievals retrievals){
        this.content=content;
        this.retrievals=retrievals;
    }

    @GetMapping("/{key}/{*raw}")
    void download(@PathVariable String key,@PathVariable String raw,@AuthenticationPrincipal Access.User user,
                  HttpServletRequest req,HttpServletResponse res) throws IOException {
        String ext=ArtifactPath.sidecar(raw);
        String path=Inputs.artifactPath(raw,ext);
        var trace=new Resolution(user,req.getMethod(),key,path,ext);
        int status=500;
        try{
            deliver(user,req,res,trace);
            status=res.getStatus();
        }catch(ResponseStatusException e){
            status=e.getStatusCode().value();
            throw e;
        }finally{
            if(REPO_KEY.matcher(key).matches())
                retrievals.record(trace,res.getHeader("X-Request-Id"),status);
        }
    }

    private void deliver(Access.User user,HttpServletRequest req,HttpServletResponse res,Resolution trace) throws IOException {
        String path=trace.path,ext=trace.checksum;
        var download=content.download(user,trace,repo->MavenTransfer.route(req,repo,-1,-1));
        if(download.stale()) res.setHeader("X-Depot-Cache","stale");
        byte[] bytes=download.merged();
        var hashes=download.item().hashes();
        res.setHeader("X-Depot-Source",bytes==null?download.item().repo():"merged");
        res.setHeader("Content-Disposition","attachment");
        if(!ext.isEmpty()){
            bytes=hashes.get(ext).getBytes(US_ASCII);
            res.setContentType("text/plain");
        } else {
            res.setContentType(ArtifactLinks.mime(path));
            hashes.forEach((name,hash)->res.setHeader("X-Checksum-"+name,hash));
            String etag="\""+hashes.get("sha256")+"\"";
            res.setHeader("ETag",etag);
            if(etag.equals(req.getHeader("If-None-Match"))){res.setStatus(304);return;}
        }
        res.setContentLengthLong(bytes==null?download.item().size():bytes.length);
        if(req.getMethod().equals("HEAD")) return;
        if(bytes!=null) res.getOutputStream().write(bytes);
        else content.transfer(download.item(),res.getOutputStream());
        if(ext.isEmpty()) MavenTransfer.route(req,download.target(),bytes==null?download.item().size():bytes.length,-1);
    }

    private static String uniqueHeader(HttpServletRequest request,String name){
        var headers=Collections.list(request.getHeaders(name));
        Inputs.require(headers.size()<=1 && (headers.isEmpty() || !headers.getFirst().contains(",")),
                "Prüfsummenheader nur einmal angeben.");
        return headers.isEmpty()?null:headers.getFirst();
    }

    @PutMapping("/{key}/{*raw}")
    @ResponseStatus(CREATED)
    Map<String,Object> deploy(@PathVariable String key,@PathVariable String raw,@AuthenticationPrincipal Access.User user,
                              HttpServletRequest req) throws IOException {
        String mode=uniqueHeader(req,"X-Checksum-Deploy");
        boolean byChecksum="true".equalsIgnoreCase(mode);
        Inputs.require(mode==null || byChecksum || "false".equalsIgnoreCase(mode),"X-Checksum-Deploy erwartet true oder false.");
        // JFrog documents a /checksum suffix. Keep the existing direct PUT form
        // and resolve the real path before applying any ACL or snapshot checks.
        if(byChecksum && raw.endsWith("/checksum")){
            Inputs.require(raw.length()>"/checksum".length(),"Zielpfad für Prüfsummen-Deploy fehlt.");
            raw=raw.substring(0,raw.length()-"/checksum".length());
        }
        String ext=ArtifactPath.sidecar(raw);
        Inputs.require(!byChecksum || ext.isEmpty(),"Prüfsummendateien direkt übertragen.");
        String path=Inputs.artifactPath(raw,ext);
        var deployment=new MavenContent.Deployment(byChecksum,Collections.list(req.getHeaders("X-Depot-Expected-Sha256")),
                algo->uniqueHeader(req,"X-Checksum-"+algo),()->uniqueHeader(req,"X-Checksum"),
                req::getInputStream,req.getContentLengthLong());
        var upload=content.deploy(user,key,path,ext,deployment,repo->MavenTransfer.route(req,repo,-1,-1));
        if(upload.received()>=0)MavenTransfer.route(req,upload.target(),-1,upload.received());
        return ArtifactLinks.info(upload.item(),req);
    }
}
