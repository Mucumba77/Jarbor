package dev.jarbor.operations;

import dev.jarbor.identity.Access;
import dev.jarbor.shared.AdminOnly;
import java.io.IOException;
import tools.jackson.databind.JsonNode;
import static org.springframework.http.HttpStatus.NO_CONTENT;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/storage")
class StorageAdminController {
    private final StorageAdmin storage;

    StorageAdminController(StorageAdmin storage){this.storage=storage;}

    @AdminOnly
    @GetMapping
    StorageAdmin.Overview overview(@AuthenticationPrincipal Access.User user) throws IOException {
        return storage.overview(user);
    }

    @AdminOnly
    @PutMapping("/quota")
    @ResponseStatus(NO_CONTENT)
    void quota(@AuthenticationPrincipal Access.User user,@RequestBody JsonNode body){
        storage.quota(user,body);
    }

    @AdminOnly
    @PutMapping("/retention")
    @ResponseStatus(NO_CONTENT)
    void retention(@AuthenticationPrincipal Access.User user,@RequestBody JsonNode body){
        storage.retention(user,body);
    }

    @AdminOnly
    @WithoutStorageReadLock
    @PostMapping("/observe")
    @ResponseStatus(NO_CONTENT)
    void observe(@AuthenticationPrincipal Access.User user,@RequestBody JsonNode body){
        storage.observe(user,body);
    }

    @AdminOnly
    @PostMapping("/preview")
    Cleanup.Preview preview(@AuthenticationPrincipal Access.User user,@RequestBody JsonNode body) throws IOException {
        return storage.preview(user,body);
    }

    @AdminOnly
    @WithoutStorageReadLock
    @PostMapping("/apply")
    Cleanup.Result apply(@AuthenticationPrincipal Access.User user,@RequestBody JsonNode body){
        return storage.apply(user,body);
    }
}
