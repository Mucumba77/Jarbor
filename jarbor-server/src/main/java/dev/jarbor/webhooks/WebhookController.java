package dev.jarbor.webhooks;

import dev.jarbor.identity.Access;
import dev.jarbor.shared.AdminOnly;
import dev.jarbor.shared.JsonInput;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.util.Map;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import static org.springframework.http.HttpStatus.*;

@RestController
@RequestMapping("/api/v1/webhooks")
class WebhookController {
    private final WebhookManagement management;
    WebhookController(WebhookManagement management){this.management=management;}

    @AdminOnly
    @GetMapping
    Map<String,Object> list(@AuthenticationPrincipal Access.User user){
        return management.list(user);
    }

    @AdminOnly
    @PostMapping(consumes="application/json")
    @ResponseStatus(CREATED)
    WebhookManagement.Hook create(@AuthenticationPrincipal Access.User user,HttpServletRequest request) throws IOException {
        user.admin();
        return management.create(user,JsonInput.body(request));
    }

    @AdminOnly
    @PutMapping(value="/{id}",consumes="application/json")
    @ResponseStatus(NO_CONTENT)
    void toggle(@AuthenticationPrincipal Access.User user,@PathVariable UUID id,HttpServletRequest request) throws IOException {
        user.admin();
        management.toggle(user,id,JsonInput.body(request));
    }

    @AdminOnly
    @DeleteMapping("/{id}")
    @ResponseStatus(NO_CONTENT)
    void delete(@AuthenticationPrincipal Access.User user,@PathVariable UUID id){
        management.delete(user,id);
    }

    @AdminOnly
    @PostMapping("/{id}/test")
    @ResponseStatus(ACCEPTED)
    Map<String,UUID> test(@AuthenticationPrincipal Access.User user,@PathVariable UUID id){
        return management.test(user,id);
    }

    @AdminOnly
    @PostMapping("/{id}/retry/{eventId}")
    @ResponseStatus(ACCEPTED)
    Map<String,UUID> retry(@AuthenticationPrincipal Access.User user,@PathVariable UUID id,@PathVariable UUID eventId){
        return management.retry(user,id,eventId);
    }
}
