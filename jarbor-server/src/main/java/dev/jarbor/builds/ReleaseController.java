package dev.jarbor.builds;

import dev.jarbor.identity.Access;
import dev.jarbor.shared.AdminOnly;
import dev.jarbor.shared.JsonInput;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/builds/{id}")
class ReleaseController {
    private final ReleaseChecks checks;

    ReleaseController(ReleaseChecks checks){this.checks=checks;}

    @GetMapping("/checks")
    ReleaseChecks.Result list(@AuthenticationPrincipal Access.User user,@PathVariable UUID id){
        return checks.list(user,id);
    }

    @AdminOnly
    @PostMapping(value="/checks",consumes="application/json")
    ReleaseChecks.Result scan(@AuthenticationPrincipal Access.User user,@PathVariable UUID id,HttpServletRequest request) throws IOException {
        user.admin();
        return checks.scan(user,id,JsonInput.body(request));
    }

    @AdminOnly
    @PostMapping(value="/decision",consumes="application/json")
    ReleaseChecks.Result decide(@AuthenticationPrincipal Access.User user,@PathVariable UUID id,HttpServletRequest request) throws IOException {
        user.admin();
        return checks.decide(user,id,JsonInput.body(request));
    }
}
