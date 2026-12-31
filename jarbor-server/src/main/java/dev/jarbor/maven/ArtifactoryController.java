package dev.jarbor.maven;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import dev.jarbor.artifacts.ArtifactLinks;
import dev.jarbor.identity.Access;
import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import org.springframework.web.bind.annotation.*;
import static dev.jarbor.shared.Inputs.require;

@RestController
class ArtifactoryController {
    private final ArtifactoryCatalog catalog;
    ArtifactoryController(ArtifactoryCatalog catalog){this.catalog=catalog;}

    @GetMapping("/artifactory/api/system/ping")
    String ping(){return "OK";}

    @GetMapping("/artifactory/api/repositories")
    List<Map<String,String>> repositories(@AuthenticationPrincipal Access.User user,@RequestParam(defaultValue="") String type,@RequestParam(defaultValue="") String packageType,
                          HttpServletRequest request,jakarta.servlet.http.HttpServletResponse response){
        var items=catalog.repositories(user,type,packageType).stream()
                .map(r->Map.of("key",r.key(),"type",r.type().toUpperCase(Locale.ROOT),"packageType","Maven",
                        "url",r.remote()?r.url():ArtifactLinks.root(request)+"/"+r.key())).toList();
        require(Set.of("type","packageType","limit","offset").containsAll(request.getParameterMap().keySet()),"Unbekannter Filter");
        String limit=request.getParameter("limit"),offset=request.getParameter("offset");
        if(limit==null && offset==null) return items;
        require(limit!=null && limit.matches("[0-9]{1,4}") && (offset==null||offset.matches("[0-9]{1,9}")),"Ungültige Seitengröße");
        int n=Integer.parseInt(limit),start=offset==null?0:Integer.parseInt(offset);
        require(n>=1&&n<=1000,"Limit muss zwischen 1 und 1000 liegen");
        response.setIntHeader("X-Total-Count",items.size());
        response.setIntHeader("X-Result-Offset",start);
        response.setIntHeader("X-Result-Limit",n);
        return items.stream().skip(start).limit(n).toList();
    }

    @GetMapping("/artifactory/api/storage/{key}/{*raw}")
    Map<String,Object> storage(@AuthenticationPrincipal Access.User user,@PathVariable String key,@PathVariable String raw,HttpServletRequest request) throws java.io.IOException {
        return switch(catalog.storage(user,key,raw)){
            case ArtifactoryCatalog.File file -> ArtifactLinks.info(file.item(),request);
            case ArtifactoryCatalog.Folder folder -> Map.of("repo",key,"path","/"+folder.path(),
                    "children",folder.children(),"uri",ArtifactLinks.root(request)+"/api/storage/"+key+"/"+folder.path());
        };
    }

    @GetMapping({"/artifactory/api/search/artifact","/artifactory/api/search/checksum"})
    Map<String,Object> search(@AuthenticationPrincipal Access.User user,@RequestParam Map<String,String> params,HttpServletRequest request){
        String url=ArtifactLinks.root(request)+"/api/storage/";
        var results=catalog.search(user,params,request.getRequestURI().endsWith("/checksum")).stream()
                .map(hit->Map.of("uri",url+hit.repo()+"/"+hit.path())).toList();
        return Map.of("results",results);
    }
}
