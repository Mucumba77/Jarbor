package dev.jarbor.operations;

import dev.jarbor.identity.Access;
import dev.jarbor.shared.AdminOnly;
import java.util.UUID;
import tools.jackson.databind.JsonNode;
import static org.springframework.http.HttpStatus.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/backups")
class BackupsController {
    private final Backups backups;

    BackupsController(Backups backups){this.backups=backups;}

    @AdminOnly
    @GetMapping
    Backups.Overview overview(@AuthenticationPrincipal Access.User user){
        return backups.overview(user);
    }

    @AdminOnly
    @PutMapping("/schedule")
    @ResponseStatus(NO_CONTENT)
    void schedule(@AuthenticationPrincipal Access.User user,@RequestBody JsonNode body){
        backups.schedule(user,body);
    }

    @AdminOnly
    @PostMapping
    @ResponseStatus(ACCEPTED)
    Backups.Job create(@AuthenticationPrincipal Access.User user){
        return backups.create(user);
    }

    @AdminOnly
    @PostMapping("/{id}/verify")
    @ResponseStatus(ACCEPTED)
    Backups.Job verify(@AuthenticationPrincipal Access.User user,@PathVariable UUID id){
        return backups.verify(user,id);
    }

    @AdminOnly
    @PostMapping("/{id}/restore")
    @ResponseStatus(ACCEPTED)
    Backups.Job restore(@AuthenticationPrincipal Access.User user,@PathVariable UUID id,@RequestBody JsonNode body){
        return backups.restore(user,id,body);
    }
}
