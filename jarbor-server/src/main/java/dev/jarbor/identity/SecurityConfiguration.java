package dev.jarbor.identity;

import dev.jarbor.shared.ApiError;
import dev.jarbor.shared.Inputs;
import java.util.regex.Pattern;
import jakarta.servlet.*;
import jakarta.servlet.http.*;
import java.io.IOException;
import java.util.*;
import org.springframework.context.annotation.*;
import org.springframework.security.authentication.*;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.web.context.RequestAttributeSecurityContextRepository;
import org.springframework.security.web.savedrequest.NullRequestCache;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.csrf.CsrfFilter;
import org.springframework.security.web.csrf.HttpSessionCsrfTokenRepository;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.server.ResponseStatusException;

@Configuration(proxyBeanMethods=false)
@EnableWebSecurity
@EnableMethodSecurity
class SecurityConfiguration {
    private static final Set<String> SAFE_METHODS=Set.of("GET","HEAD","OPTIONS");
    private static final Pattern ASSET=Pattern.compile("/assets/[A-Za-z0-9_-]+\\.[a-z0-9]+");
    private static final String POLICY="default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "+
            "object-src 'none'; frame-ancestors 'none'; base-uri 'none'";
    private static final Set<String> AUTH=Set.of("/api/v1/auth/status","/api/v1/auth/setup",
            "/api/v1/auth/login","/api/v1/auth/logout");
    private static final Set<String> HEALTH=Set.of("/api/v1/health/live","/api/v1/health/ready");

    @Bean AuthenticationManager authenticationManager(JarborAuthenticationProvider provider){
        return new ProviderManager(provider);
    }

    @Bean SecurityFilterChain jarborSecurityFilterChain(HttpSecurity http,AuthenticationManager manager) throws Exception {
        var tokens=new HttpSessionCsrfTokenRepository();
        return http.authenticationManager(manager)
                // Jarbor keeps a revision in the servlet session. Never cache authorities between requests.
                .securityContext(c->c.securityContextRepository(new RequestAttributeSecurityContextRepository())
                        .requireExplicitSave(true))
                .sessionManagement(s->s.requireExplicitAuthenticationStrategy(true))
                .requestCache(c->c.requestCache(new NullRequestCache()))
                .formLogin(AbstractHttpConfigurer::disable)
                .httpBasic(AbstractHttpConfigurer::disable)
                .logout(AbstractHttpConfigurer::disable)
                // Keep stateless Maven clients and existing non-browser integrations session-free.
                // Once the UI has obtained a token, require it even if a proxy strips Fetch Metadata.
                .csrf(c->c.csrfTokenRepository(tokens).requireCsrfProtectionMatcher(req->
                        !SAFE_METHODS.contains(req.getMethod()) && req.getSession(false)!=null
                        && (req.getHeader("Sec-Fetch-Site")!=null || req.getHeader("X-CSRF-TOKEN")!=null
                            || tokens.loadToken(req)!=null)))
                .headers(h->h.contentSecurityPolicy(c->c.policyDirectives(POLICY)))
                .exceptionHandling(e->e.authenticationEntryPoint(SecurityConfiguration::unauthorized)
                        .accessDeniedHandler((req,res,error)->forbidden(res)))
                .authorizeHttpRequests(a->a
                        .dispatcherTypeMatchers(DispatcherType.ERROR).permitAll()
                        .requestMatchers(SecurityConfiguration::publicRequest).permitAll()
                        .anyRequest().authenticated())
                .addFilterBefore(new RequestAuthentication(manager),CsrfFilter.class)
                .build();
    }

    private static boolean asset(String path){
        return path.equals("/") || path.equals("/index.html") || path.equals("/jarbor.svg")
                || path.equals("/jarbor-icon.svg") || path.startsWith("/assets/") && ASSET.matcher(path).matches();
    }

    private static boolean publicRequest(HttpServletRequest request){
        String path=request.getRequestURI();
        return asset(path) || AUTH.contains(path) || ("GET".equals(request.getMethod()) &&
                (path.equals("/api/v1/auth/oidc/start") || path.equals(Oidc.CALLBACK)
                        || HEALTH.contains(path) && Access.local(request)));
    }

    private static void unauthorized(HttpServletRequest request,HttpServletResponse response,AuthenticationException error)
            throws IOException {
        if(request.getRequestURI().startsWith("/artifactory/") && request.getHeader("Sec-Fetch-Site")==null)
            response.setHeader("WWW-Authenticate","Basic realm=\"Depot\", charset=\"UTF-8\"");
        error(response,401,"Anmeldung erforderlich oder Sitzung abgelaufen.");
    }

    private static void forbidden(HttpServletResponse response) throws IOException {
        error(response,403,"Administration erforderlich");
    }

    private static void error(HttpServletResponse response,int status,String message) throws IOException {
        response.setStatus(status);
        response.setContentType("application/json;charset=UTF-8");
        response.getWriter().write(Inputs.json.writeValueAsString(ApiError.of(status,message)));
    }

    // Only installed inside FilterChainProxy. A second servlet filter would process credentials twice.
    private static final class RequestAuthentication extends OncePerRequestFilter {
        private final AuthenticationManager manager;
        RequestAuthentication(AuthenticationManager manager){this.manager=manager;}

        private static boolean allowedWrite(HttpServletRequest req){
            if(SAFE_METHODS.contains(req.getMethod()))return true;
            String site=req.getHeader("Sec-Fetch-Site");
            if(!Access.sameOrigin(req,req.getHeader("Origin")) || site!=null && !site.equals("same-origin"))return false;
            boolean browser=req.getRequestURI().startsWith("/api/v1/auth/")
                    || req.getHeader("Authorization")==null && req.getSession(false)!=null;
            return !browser || "1".equals(req.getHeader("X-Depot-UI"));
        }

        @Override protected void doFilterInternal(HttpServletRequest req,HttpServletResponse res,FilterChain chain)
                throws ServletException,IOException {
            res.setHeader("X-Request-Id",UUID.randomUUID().toString());
            if(!asset(req.getRequestURI()))res.setHeader("Cache-Control","no-store");
            if(!allowedWrite(req)){error(res,403,"Schreibanfrage nicht zugelassen.");return;}
            if(!publicRequest(req)){
                try{
                    String header=req.getHeader("Authorization");
                    UUID revision=header==null?Access.activeRevision(req,System.currentTimeMillis()):null;
                    if(header!=null || revision!=null){
                        var request=header==null?JarborAuthenticationProvider.session(revision):
                                JarborAuthenticationProvider.authorization(header,req.getRemoteAddr());
                        var context=SecurityContextHolder.createEmptyContext();
                        context.setAuthentication(manager.authenticate(request));
                        SecurityContextHolder.setContext(context);
                    }
                }catch(AuthenticationException invalid){
                    unauthorized(req,res,invalid);
                    return;
                }catch(ResponseStatusException limited){
                    int status=limited.getStatusCode().value();
                    error(res,status,status==429?"Zu viele Anmeldungen. Bitte in einer Minute erneut versuchen.":"Anfrage fehlgeschlagen");
                    return;
                }
            }
            chain.doFilter(req,res);
        }
    }
}
