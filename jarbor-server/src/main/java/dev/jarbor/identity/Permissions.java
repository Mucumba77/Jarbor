package dev.jarbor.identity;

import dev.jarbor.shared.AdminOnly;
import dev.jarbor.shared.Inputs;
import jakarta.validation.Valid;
import org.springframework.validation.BindingResult;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import dev.jarbor.identity.PermissionManagement.*;
import java.util.*;
import org.springframework.web.bind.annotation.*;
import static org.springframework.http.HttpStatus.*;

@RestController
@RequestMapping("/api/v1")
class Permissions {
    private final PermissionManagement management;
    Permissions(PermissionManagement management){this.management=management;}

    @AdminOnly
    @GetMapping("/groups")
    List<Group> list(@AuthenticationPrincipal Access.User user){
        return management.list(user);
    }

    @AdminOnly
    @PostMapping("/groups")
    @ResponseStatus(CREATED)
    Group add(@AuthenticationPrincipal Access.User user,@Valid @RequestBody NewGroup input,BindingResult validation){
        // Keep @AdminOnly ahead of invalid input, as for token grants.
        Inputs.require(!validation.hasErrors(),PermissionManagement.INVALID_GROUP_NAME);
        return management.add(user,input);
    }

    @AdminOnly
    @PutMapping("/groups/{name}")
    Group edit(@AuthenticationPrincipal Access.User user,@PathVariable String name,@RequestBody Group input){
        return management.edit(user,name,input);
    }

    @AdminOnly
    @DeleteMapping("/groups/{name}")
    @ResponseStatus(NO_CONTENT)
    void delete(@AuthenticationPrincipal Access.User user,@PathVariable String name,@RequestParam long revision){
        management.delete(user,name,revision);
    }

    @AdminOnly
    @GetMapping("/permissions")
    List<Rights.Rule> rules(@AuthenticationPrincipal Access.User user){
        return management.rules(user);
    }

    @AdminOnly
    @PostMapping("/permissions")
    @ResponseStatus(CREATED)
    Rights.Rule grant(@AuthenticationPrincipal Access.User user,@RequestBody Rights.Rule input){
        return management.grant(user,input);
    }

    @AdminOnly
    @DeleteMapping("/permissions/{id}")
    @ResponseStatus(NO_CONTENT)
    void revoke(@AuthenticationPrincipal Access.User user,@PathVariable UUID id){
        management.revoke(user,id);
    }

    @AdminOnly
    @PostMapping("/permissions/check")
    Decision check(@AuthenticationPrincipal Access.User user,@RequestBody Check input){
        return management.check(user,input);
    }
}
