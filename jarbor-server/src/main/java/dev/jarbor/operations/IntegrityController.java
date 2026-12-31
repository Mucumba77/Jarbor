package dev.jarbor.operations;

import dev.jarbor.identity.Access;
import dev.jarbor.shared.AdminOnly;
import dev.jarbor.shared.JsonInput;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.util.UUID;
import org.springframework.http.*;
import tools.jackson.databind.JsonNode;
import static dev.jarbor.shared.Inputs.require;
import static org.springframework.http.HttpStatus.ACCEPTED;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/storage/integrity")
class IntegrityController {
    private final Integrity integrity;
    private final IntegrityPlan plan;
    private final Repair repair;

    IntegrityController(Integrity integrity,IntegrityPlan plan,Repair repair){
        this.integrity=integrity;
        this.plan=plan;
        this.repair=repair;
    }

    private static void noQuery(HttpServletRequest request){
        require(request.getQueryString()==null,"Keine Parameter zulässig.");
    }

    private static JsonNode body(HttpServletRequest request) throws IOException {
        noQuery(request);
        return JsonInput.body(request);
    }

    private static ResponseEntity<Integrity.Job> download(Integrity.Job job){
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_JSON)
                .header(HttpHeaders.CONTENT_DISPOSITION,"attachment; filename=\"depot-integrity-"+job.id()+".json\"").body(job);
    }

    @AdminOnly
    @GetMapping
    Integrity.Overview status(@AuthenticationPrincipal Access.User user,HttpServletRequest request){
        noQuery(request);
        return integrity.status(user);
    }

    @AdminOnly
    @GetMapping("/{id}/export.json")
    ResponseEntity<Integrity.Job> export(@AuthenticationPrincipal Access.User user,HttpServletRequest request,
                                         @PathVariable UUID id){
        noQuery(request);
        return download(integrity.export(user,id));
    }

    @AdminOnly
    @PostMapping
    @ResponseStatus(ACCEPTED)
    Integrity.Job start(@AuthenticationPrincipal Access.User user,HttpServletRequest request) throws IOException {
        require(body(request).isEmpty(),"Leeres JSON-Objekt erwartet.");
        return integrity.start(user);
    }

    @AdminOnly
    @PostMapping("/{id}/cancel")
    @ResponseStatus(ACCEPTED)
    Integrity.Job cancel(@AuthenticationPrincipal Access.User user,HttpServletRequest request,
                         @PathVariable UUID id) throws IOException {
        require(body(request).isEmpty(),"Leeres JSON-Objekt erwartet.");
        return integrity.cancel(user,id);
    }

    @AdminOnly
    @GetMapping("/schedule")
    IntegrityPlan.Plan schedule(@AuthenticationPrincipal Access.User user,HttpServletRequest request){
        noQuery(request);
        return plan.schedule(user);
    }

    @AdminOnly
    @PutMapping("/schedule")
    IntegrityPlan.Plan change(@AuthenticationPrincipal Access.User user,HttpServletRequest request) throws IOException {
        return plan.change(user,body(request));
    }

    @AdminOnly
    @GetMapping("/history")
    IntegrityPlan.History history(@AuthenticationPrincipal Access.User user,HttpServletRequest request){
        noQuery(request);
        return plan.history(user);
    }

    @AdminOnly
    @GetMapping("/history/{id}/export.json")
    ResponseEntity<Integrity.Job> historyExport(@AuthenticationPrincipal Access.User user,HttpServletRequest request,
                                                @PathVariable UUID id) throws IOException {
        noQuery(request);
        return download(plan.export(user,id));
    }

    @AdminOnly
    @PostMapping("/{id}/repair/preview")
    Repair.Preview preview(@PathVariable UUID id,@AuthenticationPrincipal Access.User user,
                           HttpServletRequest request) throws IOException {
        return repair.preview(id,user,body(request));
    }

    @AdminOnly
    @WithoutStorageReadLock
    @PostMapping("/{id}/repair/apply")
    Repair.Result apply(@PathVariable UUID id,@AuthenticationPrincipal Access.User user,
                        HttpServletRequest request) throws IOException {
        return repair.apply(id,user,body(request));
    }
}
