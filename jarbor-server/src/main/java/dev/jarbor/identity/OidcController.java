package dev.jarbor.identity;

import jakarta.servlet.http.*;
import java.util.Arrays;
import java.util.concurrent.Semaphore;
import org.springframework.http.ResponseCookie;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/auth/oidc")
class OidcController {
    private final Oidc oidc;
    private final Semaphore permits=new Semaphore(8);
    OidcController(Oidc oidc){this.oidc=oidc;}

    private static void check(boolean valid){if(!valid)throw new IllegalArgumentException("OIDC");}
    private static String parameter(HttpServletRequest req,String key){
        var values=req.getParameterValues(key);
        check(values!=null && values.length==1 && !values[0].isBlank());
        return values[0];
    }
    // Strict session cookies stay unchanged. Only the transient browser binding
    // must return on a top-level navigation from the identity provider.
    private String cookieName(){return oidc.secure()?"__Host-JarborLogin":"JarborLogin";}
    private void cookie(HttpServletResponse res,String value){
        res.addHeader("Set-Cookie",ResponseCookie.from(cookieName(),value).httpOnly(true)
                .secure(oidc.secure()).sameSite("Lax").path("/").maxAge(value.isEmpty()?0:300).build().toString());
    }
    private static void redirect(HttpServletResponse res,String url){
        res.setHeader("Referrer-Policy","no-referrer");
        res.setHeader("Location",url);
        res.setStatus(302);
    }
    private static final String ERROR="/?oidc=error";

    @FunctionalInterface
    private interface BrowserStep {void run() throws Exception;}

    private void handle(HttpServletRequest req,HttpServletResponse res,BrowserStep step){
        if(!Access.sameOrigin(req,oidc.origin()) || !oidc.available()){res.setStatus(404);return;}
        if(!permits.tryAcquire()){res.setStatus(429);return;}
        try{
            check("GET".equals(req.getMethod()));
            step.run();
        }catch(Exception e){
            if(e instanceof InterruptedException)Thread.currentThread().interrupt();
            redirect(res,ERROR);
        }finally{permits.release();}
    }

    @GetMapping("/start")
    void start(HttpServletRequest req,HttpServletResponse res){
        handle(req,res,()->{
            var start=oidc.start(OidcClient.browser(req));
            cookie(res,start.binding());
            redirect(res,start.location());
        });
    }

    @GetMapping("/callback")
    void callback(HttpServletRequest req,HttpServletResponse res){
        handle(req,res,()->{
            String state=parameter(req,"state");
            check(req.getCookies()!=null);
            var binding=Arrays.stream(req.getCookies()).filter(v->cookieName().equals(v.getName())).toList();
            check(binding.size()==1);
            var authorization=oidc.consume(state,binding.getFirst().getValue());
            cookie(res,"");
            check(req.getParameter("error")==null);
            String issuer=req.getParameter("iss")==null?null:parameter(req,"iss");
            var revision=oidc.complete(authorization,state,issuer,parameter(req,"code"));
            var prior=req.getSession(false);
            if(prior!=null)prior.invalidate();
            req.getSession(true).setAttribute("revision",revision);
            redirect(res,"/");
        });
    }
}
