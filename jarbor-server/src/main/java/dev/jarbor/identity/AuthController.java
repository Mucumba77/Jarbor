package dev.jarbor.identity;

import dev.jarbor.shared.AdminOnly;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.web.csrf.CsrfToken;
import jakarta.servlet.http.*;
import java.util.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@RestController
@RequestMapping("/api/v1")
class AuthController {
    private final Accounts accounts;
    private final Oidc oidc;
    private final AccountLogin authentication;
    AuthController(Accounts accounts,Oidc oidc,AccountLogin authentication){
        this.accounts=accounts;
        this.oidc=oidc;
        this.authentication=authentication;
    }

    @GetMapping("/auth/status")
    Map<String,Boolean> status(HttpServletRequest request,HttpServletResponse response){
        boolean setup=accounts.needsSetup();
        boolean authenticated=accounts.sessionUser(Access.activeRevision(request,System.currentTimeMillis()))!=null;
        // A revoked account can leave a servlet session behind. A new login must still pass CSRF.
        if(request.getSession(false)!=null && "fetch".equals(request.getHeader("X-Depot-CSRF"))){
            var csrf=(CsrfToken)request.getAttribute(CsrfToken.class.getName());
            response.setHeader(csrf.getHeaderName(),csrf.getToken());
        }
        return Map.of("setup",setup,"authenticated",authenticated,"local",Access.local(request),
                "oidc",!setup && oidc.enabled() && Access.sameOrigin(request,oidc.origin()));
    }

    private static void session(HttpServletRequest req,Accounts.Account account){
        var old=req.getSession(false);
        if(old!=null) old.invalidate();
        req.getSession(true).setAttribute("revision",account.revision());
    }

    @PostMapping("/auth/setup")
    @ResponseStatus(NO_CONTENT)
    void setup(HttpServletRequest req,@RequestBody Map<String,String> input){
        if(!Access.local(req)) throw new ResponseStatusException(FORBIDDEN,"Einrichtung nur über den lokalen Server möglich.");
        session(req,accounts.create(input.get("username"),input.get("password"),"admin",null));
    }

    @PostMapping("/auth/login")
    @ResponseStatus(NO_CONTENT)
    void login(HttpServletRequest req,@RequestBody Map<String,String> input){
        session(req,authentication.login(input.get("username"),input.get("password"),req.getRemoteAddr()));
    }

    @PostMapping("/auth/logout")
    @ResponseStatus(NO_CONTENT)
    void logout(HttpServletRequest req){
        var s=req.getSession(false);
        if(s!=null){
            if(s.getAttribute("revision") instanceof UUID rev)oidc.logout(rev);
            s.invalidate();
        }
    }

    @PostMapping("/auth/password")
    @ResponseStatus(NO_CONTENT)
    void password(HttpServletRequest req,@RequestBody Map<String,String> input){
        session(req,authentication.changePassword(accounts.fromSession(Access.activeRevision(req,System.currentTimeMillis())),input.get("currentPassword"),
                input.get("newPassword"),req.getRemoteAddr()));
    }

    @AdminOnly
    @GetMapping("/users")
    List<Accounts.UserSummary> list(@AuthenticationPrincipal Access.User user){
        return accounts.users(user);
    }

    @AdminOnly
    @PostMapping("/users")
    @ResponseStatus(CREATED)
    void create(@AuthenticationPrincipal Access.User user,@RequestBody Map<String,String> body){
        accounts.create(body.get("username"),body.get("password"),body.get("role"),user);
    }

    @AdminOnly
    @PutMapping("/users/{username}")
    @ResponseStatus(NO_CONTENT)
    void role(@AuthenticationPrincipal Access.User user,@PathVariable String username,@RequestBody Map<String,String> body){
        accounts.role(user,username,body.get("role"),body.get("previousRole"));
    }

    @AdminOnly
    @DeleteMapping("/users/{username}")
    @ResponseStatus(NO_CONTENT)
    void delete(@AuthenticationPrincipal Access.User user,@PathVariable String username){
        accounts.delete(user,username);
    }
}
