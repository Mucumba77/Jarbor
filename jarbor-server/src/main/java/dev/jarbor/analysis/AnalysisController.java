package dev.jarbor.analysis;

import dev.jarbor.artifacts.ArtifactSelection;
import dev.jarbor.identity.Access;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.JsonNode;

@RestController
@RequestMapping("/api/v1/artifacts")
class AnalysisController {
    private final ArtifactComparison comparison;
    private final ArtifactUsage usage;
    private final Dependencies dependencies;
    private final MavenResolution resolution;

    AnalysisController(ArtifactComparison comparison,ArtifactUsage usage,Dependencies dependencies,MavenResolution resolution){
        this.comparison=comparison;
        this.usage=usage;
        this.dependencies=dependencies;
        this.resolution=resolution;
    }

    @GetMapping(value="/pom-source",produces=MediaType.APPLICATION_JSON_VALUE)
    PomSource pomSource(@AuthenticationPrincipal Access.User user,HttpServletRequest request,
            @RequestParam String repo,@RequestParam String path,@RequestParam String sha256){
        ArtifactSelection.validate(request,"repo","path","sha256");
        return comparison.pomSource(user,repo,path,sha256);
    }

    @GetMapping({"/compare","/compare.json"})
    ResponseEntity<ArtifactComparison.Comparison> compare(@AuthenticationPrincipal Access.User user,HttpServletRequest request,
            @RequestParam String repo,@RequestParam String path,@RequestParam String sha256,
            @RequestParam String otherRepo,@RequestParam String otherPath,@RequestParam String otherSha256){
        ArtifactSelection.validate(request,"repo","path","sha256","otherRepo","otherPath","otherSha256");
        var result=comparison.compare(user,repo,path,sha256,otherRepo,otherPath,otherSha256);
        var response=ResponseEntity.ok().contentType(MediaType.APPLICATION_JSON);
        if(request.getRequestURI().endsWith("/compare.json"))
            response.header(HttpHeaders.CONTENT_DISPOSITION,"attachment; filename=\"depot-maven-compare.json\"");
        return response.body(result);
    }

    @GetMapping("/usage")
    ArtifactUsage.Usage usage(@AuthenticationPrincipal Access.User user,HttpServletRequest request,
                @RequestParam String repo,@RequestParam String path,@RequestParam String sha256,
                @RequestParam(required=false) String view,@RequestParam(required=false) String transitive,
                @RequestParam(defaultValue="") String q,
                @RequestParam(defaultValue="0") int offset,@RequestParam(defaultValue="10") int limit){
        ArtifactSelection.validate(request,"repo","path","sha256","view","transitive","q","offset","limit");
        return usage.usage(user,repo,path,sha256,view,transitive,q,offset,limit);
    }

    @GetMapping("/dependencies")
    Dependencies.Node dependencies(@AuthenticationPrincipal Access.User user,@RequestParam String repo,@RequestParam String path){
        return dependencies.dependencies(user,repo,path);
    }

    @PostMapping("/resolution")
    MavenResolution.Report resolve(@AuthenticationPrincipal Access.User user,@RequestBody JsonNode body){
        return resolution.resolve(user,body);
    }

    @PostMapping("/graph")
    DependencyGraph graph(@AuthenticationPrincipal Access.User user,@RequestBody JsonNode body){
        return resolution.graph(user,body);
    }
}
