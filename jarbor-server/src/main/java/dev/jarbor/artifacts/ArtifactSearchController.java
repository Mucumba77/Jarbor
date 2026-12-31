package dev.jarbor.artifacts;

import dev.jarbor.identity.Access;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Collections;
import java.util.Map;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/artifactory/api/search")
class ArtifactSearchController {
    private final ArtifactSearch queries;
    ArtifactSearchController(ArtifactSearch queries){this.queries=queries;}

    @GetMapping({"/gavc","/prop"})
    Map<String,Object> search(@AuthenticationPrincipal Access.User user,@RequestParam Map<String,String> filters,
                              HttpServletRequest request){
        boolean gavc=request.getRequestURI().endsWith("/gavc");
        var detail=Collections.list(request.getHeaders("X-Result-Detail"));
        boolean unique=request.getParameterMap().values().stream().allMatch(v->v.length==1);
        return queries.exact(user,filters,gavc,detail,unique,ArtifactLinks.root(request));
    }
}
