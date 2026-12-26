package dev.depot;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.util.UUID;
import org.springframework.transaction.annotation.*;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.*;
import static dev.depot.StorageAdmin.text;
import static org.springframework.http.HttpStatus.*;

@RestController
@RequestMapping("/api/v1/builds")
class BuildController {
    private final Builds builds;
    private final BuildPromotion promotion;
    private final TransactionTemplate tx;
    BuildController(Builds builds,BuildPromotion promotion,TransactionTemplate tx){
        this.builds=builds;this.promotion=promotion;this.tx=tx;
    }

    @GetMapping
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    Builds.Page list(@RequestAttribute Access.User user,@RequestParam(defaultValue="") String q,
                     @RequestParam(defaultValue="") String name,@RequestParam(defaultValue="0") int offset,
                     @RequestParam(defaultValue="50") int limit){
        return builds.list(user,q,name,offset,limit);
    }
    @GetMapping("/{id}")
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    Builds.Detail detail(@RequestAttribute Access.User user,@PathVariable UUID id){
        return builds.detail(user,id);
    }
    @PostMapping
    @ResponseStatus(CREATED)
    Builds.Detail publish(@RequestAttribute Access.User user,HttpServletRequest request) throws IOException {
        var report=BuildReport.parse(BuildReport.body(request));
        return tx.execute(s->builds.publish(builds.lock(user),report));
    }

    @PostMapping("/{id}/preview")
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    BuildPromotion.Preview preview(@RequestAttribute Access.User user,@PathVariable UUID id,@RequestBody JsonNode body){
        return promotion.plan(user,id,text(body,"targetRepo"),false).preview();
    }
    @PostMapping("/{id}/promote")
    @Transactional(rollbackFor=IOException.class)
    Builds.Promotion promote(@RequestAttribute Access.User user,@PathVariable UUID id,@RequestBody JsonNode body) throws IOException {
        return promotion.apply(user,id,text(body,"targetRepo"),text(body,"revision"));
    }
}
