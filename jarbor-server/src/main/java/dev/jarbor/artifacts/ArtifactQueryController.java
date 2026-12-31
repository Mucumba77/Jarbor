package dev.jarbor.artifacts;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import dev.jarbor.identity.Access;
import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import org.springframework.web.bind.annotation.*;

@RestController
class ArtifactQueryController {
    private final ArtifactSearch queries;
    ArtifactQueryController(ArtifactSearch queries){
        this.queries=queries;
    }

    @GetMapping("/api/v1/artifacts")
    Map<String,Object> artifacts(@AuthenticationPrincipal Access.User user,@RequestParam Map<String,String> params,
            HttpServletRequest request,@RequestParam(defaultValue="0") int offset,@RequestParam(defaultValue="50") int limit){
        return search(user,params,request,offset,limit,false);
    }

    @GetMapping("/api/v1/artifacts/modules")
    Map<String,Object> modules(@AuthenticationPrincipal Access.User user,@RequestParam Map<String,String> params,
            HttpServletRequest request,@RequestParam(defaultValue="0") int offset,@RequestParam(defaultValue="50") int limit){
        return search(user,params,request,offset,limit,true);
    }

    private Map<String,Object> search(Access.User user,Map<String,String> params,HttpServletRequest request,
                                      int offset,int limit,boolean modules){
        boolean unique=request.getParameterMap().values().stream().allMatch(v->v.length==1);
        return queries.search(user,params,offset,limit,modules,unique);
    }
}
