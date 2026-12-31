package dev.jarbor.artifacts;

import dev.jarbor.artifacts.ArtifactPage.*;
import dev.jarbor.identity.Access;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/artifacts")
class ArtifactBrowserController {
    private final ArtifactBrowser browser;
    ArtifactBrowserController(ArtifactBrowser browser){this.browser=browser;}

    @GetMapping("/tree")
    ArtifactPage<Entry> tree(@AuthenticationPrincipal Access.User user,@RequestParam String repo,
            @RequestParam(defaultValue="") String path,@RequestParam(defaultValue="0") int offset,
            @RequestParam(defaultValue="100") int limit) throws IOException {
        return browser.tree(user,repo,path,offset,limit);
    }

    @GetMapping("/detail")
    ArtifactBrowser.Detail detail(@AuthenticationPrincipal Access.User user,@RequestParam String repo,@RequestParam String path){
        return browser.detail(user,repo,path);
    }

    @GetMapping("/versions")
    ArtifactPage<Related> versions(@AuthenticationPrincipal Access.User user,@RequestParam String repo,@RequestParam String path,
            @RequestParam(defaultValue="0") int offset,@RequestParam(defaultValue="10") int limit){
        return browser.versions(user,repo,path,offset,limit);
    }

    @GetMapping("/module-files")
    ArtifactPage<ModuleFile> moduleFiles(@AuthenticationPrincipal Access.User user,HttpServletRequest request,
            @RequestParam String repo,@RequestParam String path,@RequestParam String sha256,
            @RequestParam(required=false) String scope,@RequestParam(defaultValue="") String q,
            @RequestParam(defaultValue="0") int offset,@RequestParam(defaultValue="10") int limit){
        ArtifactSelection.validate(request,"repo","path","sha256","scope","q","offset","limit");
        return browser.moduleFiles(user,repo,path,sha256,scope,q,offset,limit);
    }

    @GetMapping("/variants")
    ArtifactPage<Variant> variants(@AuthenticationPrincipal Access.User user,HttpServletRequest request,
                  @RequestParam String repo,@RequestParam String path,@RequestParam(defaultValue="") String q,
                  @RequestParam(defaultValue="0") int offset,@RequestParam(defaultValue="10") int limit){
        ArtifactSelection.validate(request,"repo","path","q","offset","limit");
        return browser.variants(user,repo,path,q,offset,limit);
    }
}
