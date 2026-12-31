package dev.jarbor.repositories;

import dev.jarbor.shared.AdminOnly;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import dev.jarbor.identity.Access;
import tools.jackson.databind.JsonNode;
import org.springframework.web.bind.annotation.*;
import static org.springframework.http.HttpStatus.*;

@RestController
@RequestMapping("/api/v1/repositories")
class Repositories {
    private final RepositoryManagement management;

    Repositories(RepositoryManagement management){
        this.management=management;
    }

    @AdminOnly
    @PostMapping
    @ResponseStatus(CREATED)
    Catalog.Repo add(@AuthenticationPrincipal Access.User user,@RequestBody JsonNode body){
        return management.add(user,body);
    }

    @AdminOnly
    @PutMapping("/{key}")
    Catalog.Repo edit(@AuthenticationPrincipal Access.User user,@PathVariable String key,@RequestBody JsonNode body){
        return management.edit(user,key,body);
    }

    @AdminOnly
    @PatchMapping("/{key}")
    Catalog.Repo toggle(@AuthenticationPrincipal Access.User user,@PathVariable String key,@RequestBody JsonNode body){
        return management.toggle(user,key,body);
    }

    @AdminOnly
    @DeleteMapping("/{key}")
    @ResponseStatus(NO_CONTENT)
    void remove(@AuthenticationPrincipal Access.User user,@PathVariable String key,@RequestParam long revision){
        management.remove(user,key,revision);
    }

    @AdminOnly
    @PostMapping("/test")
    RepositoryProbe.Probe test(@AuthenticationPrincipal Access.User user,@RequestBody JsonNode request){
        return management.test(user,request);
    }
}
