package dev.jarbor.operations;

import dev.jarbor.identity.Access;
import dev.jarbor.shared.AdminOnly;
import dev.jarbor.shared.Inputs;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
class OperationsController {
    private final Operations operations;
    private final Maintenance maintenance;

    OperationsController(Operations operations,Maintenance maintenance){
        this.operations=operations;
        this.maintenance=maintenance;
    }

    @AdminOnly
    @GetMapping("/api/v1/operations")
    Operations.Status status(@AuthenticationPrincipal Access.User user){
        return operations.status(user);
    }

    @AdminOnly
    @WithoutStorageReadLock
    @GetMapping("/api/v1/maintenance")
    Maintenance.Overview overview(@AuthenticationPrincipal Access.User user,HttpServletRequest request){
        Inputs.require(request.getQueryString()==null,"Keine Parameter zulässig.");
        return maintenance.overview(user);
    }
}
