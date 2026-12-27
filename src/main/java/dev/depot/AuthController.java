package dev.depot;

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
    AuthController(Accounts accounts,Oidc oidc){this.accounts=accounts;this.oidc=oidc;}

    static boolean local(HttpServletRequest request){
        return Set.of("127.0.0.1","0:0:0:0:0:0:0:1","::1").contains(request.getRemoteAddr())
                && Set.of("127.0.0.1","localhost","[::1]","[0:0:0:0:0:0:0:1]").contains(request.getServerName().toLowerCase(Locale.ROOT))
                && request.getHeader("Forwarded")==null && request.getHeader("X-Forwarded-For")==null;
    }

    @GetMapping("/auth/status")
    Map<String,Boolean> status(HttpServletRequest request){
        boolean setup=accounts.needsSetup();
        return Map.of("setup",setup,"authenticated",accounts.sessionUser(request)!=null,"local",local(request),
                "oidc",!setup && oidc.enabled(request));
    }

    private static void session(HttpServletRequest req,Accounts.Account account){
        var old=req.getSession(false);
        if(old!=null) old.invalidate();
        req.getSession(true).setAttribute("revision",account.revision());
    }

    @PostMapping("/auth/setup")
    @ResponseStatus(NO_CONTENT)
    void setup(HttpServletRequest req,@RequestBody Map<String,String> input){
        if(!local(req)) throw new ResponseStatusException(FORBIDDEN,"Einrichtung nur über den lokalen Server möglich.");
        session(req,accounts.create(input.get("username"),input.get("password"),"admin",null));
    }

    @PostMapping("/auth/login")
    @ResponseStatus(NO_CONTENT)
    void login(HttpServletRequest req,@RequestBody Map<String,String> input){
        var account=accounts.verify(input.get("username"),input.get("password"),req.getRemoteAddr());
        if(account==null) throw new ResponseStatusException(UNAUTHORIZED,"Benutzername oder Passwort ist falsch.");
        session(req,account);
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
        var principal=accounts.fromSession(req);
        if(principal==null || !principal.equals(accounts.verify(principal.username(),input.get("currentPassword"),req.getRemoteAddr())))
            throw new ResponseStatusException(FORBIDDEN,"Aktuelles Passwort ist falsch.");
        session(req,accounts.change(principal,input.get("newPassword")));
    }

    @GetMapping("/users")
    List<?> list(@RequestAttribute Access.User user){
        user.admin();return accounts.users();
    }

    @PostMapping("/users")
    @ResponseStatus(CREATED)
    void create(@RequestAttribute Access.User user,@RequestBody Map<String,String> body){
        accounts.create(body.get("username"),body.get("password"),body.get("role"),user);
    }

    @PutMapping("/users/{username}")
    @ResponseStatus(NO_CONTENT)
    void role(@RequestAttribute Access.User user,@PathVariable String username,@RequestBody Map<String,String> body){
        accounts.role(user,username,body.get("role"),body.get("previousRole"));
    }

    @DeleteMapping("/users/{username}")
    @ResponseStatus(NO_CONTENT)
    void delete(@RequestAttribute Access.User user,@PathVariable String username){
        accounts.delete(user,username);
    }
}
