package dev.jarbor;

import dev.jarbor.identity.Access;
import java.util.Map;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
class OverviewController {
    private final OverviewService service;
    OverviewController(OverviewService service){this.service=service;}

    @GetMapping("/api/v1/overview")
    Map<String,Object> overview(@AuthenticationPrincipal Access.User user){
        return service.overview(user);
    }
}
