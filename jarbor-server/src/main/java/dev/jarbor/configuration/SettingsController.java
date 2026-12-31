package dev.jarbor.configuration;

import dev.jarbor.shared.AccountPrincipal;
import dev.jarbor.shared.AdminOnly;
import dev.jarbor.shared.JsonInput;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.FORBIDDEN;

@RestController
@RequestMapping("/api/v1/settings")
class SettingsController {
    private final Settings settings;
    SettingsController(Settings settings){this.settings=settings;}

    private String session(HttpServletRequest request,AccountPrincipal user){
        user.admin();
        var session=request.getSession(false);
        if(session==null || request.getHeader("Authorization")!=null || !"1".equals(request.getHeader("X-Depot-UI")) ||
                !user.revision().equals(session.getAttribute("revision")))
            throw new ResponseStatusException(FORBIDDEN,"Mit einem lokalen Administratorkonto im Browser anmelden.");
        return user.sessionKey(session.getId());
    }

    @AdminOnly
    @GetMapping
    Settings.View get(@AuthenticationPrincipal AccountPrincipal user){
        return settings.get(user);
    }

    @AdminOnly
    @PostMapping(value="/preview",consumes="application/json")
    Settings.Preview preview(@AuthenticationPrincipal AccountPrincipal user,HttpServletRequest request) throws IOException {
        return settings.preview(user,session(request,user),JsonInput.body(request));
    }

    @AdminOnly
    @PostMapping(value="/apply",consumes="application/json")
    Settings.View apply(@AuthenticationPrincipal AccountPrincipal user,HttpServletRequest request) throws IOException {
        return settings.apply(user,session(request,user),JsonInput.body(request));
    }
}
