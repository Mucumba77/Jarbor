package dev.jarbor.analysis;

import dev.jarbor.identity.Access;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.JsonNode;
import static org.springframework.http.HttpStatus.NO_CONTENT;

@RestController
@RequestMapping("/api/v1/artifacts/impact")
class ArtifactImpactController {
    private final ArtifactImpact impact;

    ArtifactImpactController(ArtifactImpact impact){this.impact=impact;}

    @DeleteMapping("/{id}")
    @ResponseStatus(NO_CONTENT)
    void cancel(@AuthenticationPrincipal Access.User user,@PathVariable UUID id){
        impact.cancel(user,id);
    }

    @PostMapping
    ArtifactImpact.Impact analyse(@AuthenticationPrincipal Access.User user,@RequestBody JsonNode body){
        return impact.analyse(user,body);
    }
}
