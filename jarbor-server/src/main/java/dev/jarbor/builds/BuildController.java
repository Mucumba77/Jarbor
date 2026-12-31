package dev.jarbor.builds;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import dev.jarbor.identity.Access;
import dev.jarbor.shared.JsonInput;
import tools.jackson.databind.JsonNode;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.util.UUID;
import org.springframework.web.bind.annotation.*;
import static dev.jarbor.shared.JsonInput.text;
import static org.springframework.http.HttpStatus.*;

@RestController
@RequestMapping("/api/v1/builds")
class BuildController {
    private final Builds builds;
    private final BuildPromotion promotion;
    BuildController(Builds builds,BuildPromotion promotion){
        this.builds=builds;this.promotion=promotion;
    }

    @GetMapping
    Builds.Page list(@AuthenticationPrincipal Access.User user,@RequestParam(defaultValue="") String q,
                     @RequestParam(defaultValue="") String name,@RequestParam(defaultValue="0") int offset,
                     @RequestParam(defaultValue="50") int limit){
        return builds.list(user,q,name,offset,limit);
    }
    @GetMapping("/{id}")
    Builds.Detail detail(@AuthenticationPrincipal Access.User user,@PathVariable UUID id){
        return builds.detail(user,id);
    }
    @PostMapping
    @ResponseStatus(CREATED)
    Builds.Detail publish(@AuthenticationPrincipal Access.User user,HttpServletRequest request) throws IOException {
        var report=BuildReport.parse(JsonInput.body(request));
        return builds.publish(user,report);
    }

    @PostMapping("/{id}/preview")
    BuildPromotion.Preview preview(@AuthenticationPrincipal Access.User user,@PathVariable UUID id,@RequestBody JsonNode body){
        return promotion.preview(user,id,text(body,"targetRepo"));
    }
    @PostMapping("/{id}/promote")
    Builds.Promotion promote(@AuthenticationPrincipal Access.User user,@PathVariable UUID id,@RequestBody JsonNode body) throws IOException {
        return promotion.apply(user,id,text(body,"targetRepo"),text(body,"revision"));
    }
}
