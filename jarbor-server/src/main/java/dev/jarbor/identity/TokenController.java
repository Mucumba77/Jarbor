package dev.jarbor.identity;

import dev.jarbor.shared.AdminOnly;
import dev.jarbor.shared.Inputs;
import jakarta.validation.Valid;
import org.springframework.validation.BindingResult;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import dev.jarbor.identity.TokenManagement.*;
import java.util.*;
import org.springframework.web.bind.annotation.*;
import static org.springframework.http.HttpStatus.*;

@RestController
class TokenController {
    private final TokenManagement management;
    TokenController(TokenManagement management){this.management=management;}

    @AdminOnly
    @PostMapping("/api/v1/tokens")
    @ResponseStatus(CREATED)
    Map<String,Object> grant(@AuthenticationPrincipal Access.User user,@Valid @RequestBody Grant g,BindingResult validation){
        // Defer validation errors until method security has checked the administrator role.
        Inputs.require(!validation.hasErrors(),TokenManagement.INVALID_GRANT);
        return management.grant(user,g);
    }

    @AdminOnly
    @GetMapping("/api/v1/tokens")
    List<TokenSummary> tokens(@AuthenticationPrincipal Access.User user){
        return management.tokens(user);
    }

    @AdminOnly
    @DeleteMapping("/api/v1/tokens/{id}")
    @ResponseStatus(NO_CONTENT)
    void delete(@AuthenticationPrincipal Access.User user,@PathVariable UUID id){
        management.delete(user,id);
    }
}
