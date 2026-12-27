package dev.depot;

import jakarta.servlet.*;
import jakarta.servlet.http.*;
import java.io.*;
import java.security.*;
import java.util.*;
import static java.nio.charset.StandardCharsets.UTF_8;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;

@Component
class Access extends OncePerRequestFilter {
    record User(String name,String role,String repo,String prefix,Rights rights,UUID revision,UUID tokenId) {
        String receiptOwner(){return tokenId==null?"user:"+revision:"token:"+tokenId;}
        void admin() {
            if (!role.equals("admin")) throw new ResponseStatusException(HttpStatus.FORBIDDEN,"Administration erforderlich");
        }
        void lockAdmin(JdbcTemplate db){
            admin();
            if(db.queryForList("select username from accounts where revision=? and role='admin' for share",
                    String.class,revision).isEmpty())
                throw new ResponseStatusException(HttpStatus.UNAUTHORIZED,"Administration nicht mehr freigegeben");
        }
        boolean remove(String key,String path){
            return tokenId==null && rights.remove(key,path);
        }
        boolean writable(String key){
            return !role.equals("read") && (repo.isEmpty() || repo.equals(key)) && rights.writable(key,prefix);
        }
        boolean canPut(String key,String path){
            return writable(key) && (prefix.isEmpty() || path.startsWith(prefix+"/")) && rights.publish(key,path);
        }
        void checkPut(String key, String path) {
            if (!canPut(key,path))
                throw new ResponseStatusException(HttpStatus.FORBIDDEN,"Kein Schreibrecht für dieses Ziel");
        }
        User refresh(JdbcTemplate db){
            User current=tokenId!=null?token(db,"id",tokenId):name.startsWith("oidc:")?Oidc.user(db,revision):db.query(
                    "select username,role from accounts where revision=?",
                    (r,i)->new Accounts.Account(r.getString(1),r.getString(2),revision),revision)
                    .stream().findFirst().map(a->a.identity(db)).orElse(null);
            if(current==null) throw new ResponseStatusException(HttpStatus.UNAUTHORIZED,"Zugang ist nicht mehr gültig");
            return current;
        }
    }
    private record Token(UUID id,String name,String role,String repo,String prefix,String owner){}
    private static User token(JdbcTemplate db,String column,Object value){
        var token=db.query("select id,name,role,repo,prefix,owner from tokens where "+column+"=? and expires>now()"+
                        (column.equals("id")?" for share":""),
                (r,i)->new Token(r.getObject(1,UUID.class),r.getString(2),r.getString(3),r.getString(4),
                        r.getString(5),r.getString(6)),value).stream().findFirst().orElse(null);
        if(token==null) return null;
        var rights=Rights.load(db,token.owner,token.owner==null?token.role:"scoped");
        return new User(token.name,token.role,token.repo,token.prefix,rights,null,token.id);
    }

    private final Accounts accounts;
    private final JdbcTemplate db;
    Access(JdbcTemplate db, Accounts accounts) {
        this.db=db;
        this.accounts=accounts;
    }
    static String digest(String token) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(UTF_8))); }
        catch (NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }
    private User authenticate(HttpServletRequest request) {
        String header=request.getHeader("Authorization");
        if (header==null) return accounts.sessionUser(request);
        String token;
        String name=null;
        if (header.regionMatches(true,0,"Bearer ",0,7)) token=header.substring(7);
        else if (header.regionMatches(true,0,"Basic ",0,6)) {
            try {
                String basic=new String(Base64.getDecoder().decode(header.substring(6)),UTF_8);
                if (!basic.contains(":")) return null;
                name=basic.substring(0,basic.indexOf(':'));
                token=basic.substring(basic.indexOf(':')+1);
            } catch (IllegalArgumentException ex) { return null; }
        } else return null;
        var access=token(db,"digest",digest(token));
        if(access!=null || name==null) return access;
        var account=accounts.verify(name,token,request.getRemoteAddr());
        return account==null?null:account.identity(db);
    }
    static boolean sameOrigin(HttpServletRequest request,String origin){
        if(origin==null) return true;
        String host=request.getHeader("Host");
        if(host==null) return false;
        String expected=request.getScheme()+"://"+host;
        if(expected.equalsIgnoreCase(origin)) return true;
        String standard=request.isSecure()?":443":":80";
        return (expected+standard).equalsIgnoreCase(origin) ||
                expected.endsWith(standard) && expected.substring(0,expected.length()-standard.length()).equalsIgnoreCase(origin);
    }
    @Override protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain)
            throws ServletException, IOException {
        res.setHeader("X-Content-Type-Options","nosniff");
        res.setHeader("Content-Security-Policy","default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'");
        res.setHeader("X-Request-Id",UUID.randomUUID().toString());
        String path=req.getRequestURI();
        boolean asset = path.equals("/") || path.equals("/index.html") || path.equals("/jarbor.svg")
                || path.equals("/jarbor-icon.svg")
                || path.matches("/assets/[A-Za-z0-9_-]+\\.[a-z0-9]+");
        if (!asset) {
            res.setHeader("Cache-Control","no-store");
            boolean write=!Set.of("GET","HEAD","OPTIONS").contains(req.getMethod());
            String origin=req.getHeader("Origin");
            String site=req.getHeader("Sec-Fetch-Site");
            if(write && (!sameOrigin(req,origin) ||
                    (site!=null && !site.equals("same-origin")) ||
                    ((path.startsWith("/api/v1/auth/") ||
                            (req.getHeader("Authorization")==null && req.getSession(false)!=null)) &&
                            !"1".equals(req.getHeader("X-Depot-UI"))))){
                res.setStatus(403);
                return;
            }
            if((req.getMethod().equals("GET") && Set.of("/api/v1/auth/oidc/start","/api/v1/auth/oidc/callback").contains(path))
                    || (req.getMethod().equals("GET") && Set.of("/api/v1/health/live","/api/v1/health/ready").contains(path)
                    && AuthController.local(req)) || Set.of("/api/v1/auth/status","/api/v1/auth/setup","/api/v1/auth/login","/api/v1/auth/logout").contains(path)){
                chain.doFilter(req,res);
                return;
            }
            User user;
            try {user=authenticate(req);}
            catch(ResponseStatusException e){
                res.setStatus(e.getStatusCode().value());
                return;
            }
            if (user==null) {
                res.setStatus(401);
                if(path.startsWith("/artifactory/") && site==null) res.setHeader("WWW-Authenticate","Basic realm=\"Depot\", charset=\"UTF-8\"");
                res.setContentType("application/json;charset=UTF-8");
                res.getWriter().write("{\"message\":\"Anmeldung erforderlich oder Sitzung abgelaufen.\"}");
                return;
            }
            req.setAttribute("user",user);
        }
        chain.doFilter(req,res);
    }
}
