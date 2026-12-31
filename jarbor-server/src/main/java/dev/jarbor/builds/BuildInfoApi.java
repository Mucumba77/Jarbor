package dev.jarbor.builds;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import dev.jarbor.identity.Access;
import dev.jarbor.shared.JsonInput;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.util.Map;
import org.springframework.web.bind.annotation.*;
import static dev.jarbor.shared.Inputs.require;
import static org.springframework.http.HttpStatus.NO_CONTENT;

/** Restricted Build Info adapter. Shares the native model, permissions and immutable run keys. */
@RestController
@RequestMapping("/artifactory/api/build")
class BuildInfoApi {
    private final BuildInfo builds;

    BuildInfoApi(BuildInfo builds){this.builds=builds;}

    private static void options(HttpServletRequest request){
        require(request.getQueryString()==null || request.getQueryString().isBlank(),
                "Projektbereiche und weitere Build-Parameter werden nicht unterstützt.");
    }

    @PutMapping
    @ResponseStatus(NO_CONTENT)
    void upload(@AuthenticationPrincipal Access.User user,HttpServletRequest request) throws IOException {
        options(request);
        builds.upload(user,JsonInput.body(request));
    }

    @GetMapping({"","/{name}"})
    Map<String,Object> runs(@AuthenticationPrincipal Access.User user,@PathVariable(required=false) String name,
                            HttpServletRequest request){
        options(request);
        return builds.runs(user,name,request.getRequestURL().toString());
    }

    @GetMapping("/{name}/{number}")
    Map<String,Object> info(@AuthenticationPrincipal Access.User user,@PathVariable String name,
                            @PathVariable String number,HttpServletRequest request){
        options(request);
        return builds.info(user,name,number,request.getRequestURL().toString());
    }
}
