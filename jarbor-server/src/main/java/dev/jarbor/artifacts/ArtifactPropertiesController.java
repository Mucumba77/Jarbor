package dev.jarbor.artifacts;

import dev.jarbor.identity.Access;
import dev.jarbor.shared.JsonInput;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.util.Map;
import java.util.Set;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import static dev.jarbor.shared.Inputs.require;
import static org.springframework.http.HttpStatus.NO_CONTENT;

@RestController
class ArtifactPropertiesController {
    private static final String STORAGE="/artifactory/api/storage/{key}/{*raw}";
    private final ArtifactProperties properties;
    ArtifactPropertiesController(ArtifactProperties properties){this.properties=properties;}

    @PutMapping(value="/api/v1/artifacts/properties",consumes="application/json")
    ArtifactProperties.Result replace(@AuthenticationPrincipal Access.User user,HttpServletRequest request) throws IOException {
        return properties.replace(user,JsonInput.body(request));
    }

    private static String parameters(HttpServletRequest request,boolean write){
        var params=request.getParameterMap();
        require(params.containsKey("properties") && params.values().stream().allMatch(v->v.length==1)
                && (write?Set.of("properties","recursive"):Set.of("properties")).containsAll(params.keySet())
                && (!params.containsKey("recursive") || "0".equals(request.getParameter("recursive"))),
                "Nur einzelne Dateien und keine rekursiven Änderungen werden unterstützt.");
        return request.getParameter("properties");
    }

    @GetMapping(value=STORAGE,params="properties")
    Map<String,Object> get(@AuthenticationPrincipal Access.User user,@PathVariable String key,
                           @PathVariable String raw,HttpServletRequest request){
        return properties.get(user,key,raw,parameters(request,false),ArtifactLinks.root(request));
    }

    @RequestMapping(value=STORAGE,method={RequestMethod.PUT,RequestMethod.DELETE})
    @ResponseStatus(NO_CONTENT)
    void patch(@AuthenticationPrincipal Access.User user,@PathVariable String key,
               @PathVariable String raw,HttpServletRequest request){
        properties.patch(user,key,raw,parameters(request,true),request.getMethod().equals("PUT"));
    }
}
