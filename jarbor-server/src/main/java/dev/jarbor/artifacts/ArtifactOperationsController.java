package dev.jarbor.artifacts;

import dev.jarbor.artifacts.ArtifactOperations.*;
import dev.jarbor.identity.Access;
import java.io.IOException;
import java.util.Map;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1")
class ArtifactOperationsController {
    private final ArtifactOperations operations;
    ArtifactOperationsController(ArtifactOperations operations){this.operations=operations;}

    @PostMapping("/artifacts/preview")
    Preview preview(@AuthenticationPrincipal Access.User user,@RequestBody Request request) throws IOException {
        return operations.preview(user,request);
    }

    @PostMapping("/artifacts/apply")
    Result apply(@AuthenticationPrincipal Access.User user,@RequestBody Request request) throws IOException {
        return operations.apply(user,request);
    }

    @GetMapping("/trash")
    Map<String,Object> trash(@AuthenticationPrincipal Access.User user,@RequestParam(defaultValue="") String q,
                             @RequestParam(defaultValue="0") int offset,@RequestParam(defaultValue="50") int limit){
        return operations.trash(user,q,offset,limit);
    }

    @PostMapping("/trash/{id}/restore")
    Result restore(@AuthenticationPrincipal Access.User user,@PathVariable UUID id) throws IOException {
        return operations.restore(user,id);
    }
}
