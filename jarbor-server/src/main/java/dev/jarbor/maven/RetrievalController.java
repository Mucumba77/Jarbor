package dev.jarbor.maven;

import dev.jarbor.identity.Access;
import dev.jarbor.shared.AdminOnly;
import org.springframework.http.*;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.util.MultiValueMap;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/retrievals")
public class RetrievalController {
    private final Retrievals history;
    RetrievalController(Retrievals history){this.history=history;}

    @AdminOnly
    @GetMapping
    Retrievals.Page list(@AuthenticationPrincipal Access.User user,@RequestParam MultiValueMap<String,String> params){
        return history.list(user,params);
    }

    @AdminOnly
    @GetMapping("/{requestId}/export.json")
    ResponseEntity<Retrievals.Entry> export(@AuthenticationPrincipal Access.User user,@PathVariable String requestId){
        var row=history.export(user,requestId);
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_JSON)
                .header(HttpHeaders.CONTENT_DISPOSITION,"attachment; filename=\"depot-abruf-"+row.requestId()+".json\"").body(row);
    }
}
