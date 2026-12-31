package dev.jarbor.identity;

import dev.jarbor.shared.AccountPrincipal;
import jakarta.servlet.http.HttpServletRequest;
import java.security.*;
import java.util.*;
import static java.nio.charset.StandardCharsets.UTF_8;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;

public final class Access {
    private Access(){}

    public record User(String name,String role,String repo,String prefix,Rights rights,UUID revision,UUID tokenId) implements AccountPrincipal {
        @Override public String sessionKey(String sessionId){return digest(sessionId+"\n"+revision);}
        @Override public String getName(){return name;}
        public String receiptOwner(){return tokenId==null?"user:"+revision:"token:"+tokenId;}
        public void admin() {
            if (!role.equals("admin")) throw new ResponseStatusException(HttpStatus.FORBIDDEN,"Administration erforderlich");
        }
        public boolean remove(String key,String path){
            return tokenId==null && rights.remove(key,path);
        }
        public boolean writable(String key){
            return !role.equals("read") && (repo.isEmpty() || repo.equals(key)) && rights.writable(key,prefix);
        }
        public boolean canPut(String key,String path){
            return writable(key) && (prefix.isEmpty() || path.startsWith(prefix+"/")) && rights.publish(key,path);
        }
        public void checkPut(String key, String path) {
            if (!canPut(key,path))
                throw new ResponseStatusException(HttpStatus.FORBIDDEN,"Kein Schreibrecht für dieses Ziel");
        }
    }

    public static String digest(String token) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(UTF_8))); }
        catch (NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }
    // Servlet containers refresh the session even on automatic dashboard polls.
    public static UUID activeRevision(HttpServletRequest request,long now){
        var session=request.getSession(false);
        if(session==null) return null;
        synchronized(session){
            try{
                if(!(session.getAttribute("revision") instanceof UUID rev)) return null;
                long last=session.getAttribute("activity") instanceof Long value?value:session.getCreationTime();
                int timeout=session.getMaxInactiveInterval();
                if(timeout>0 && now-last>=timeout*1000L){
                    session.invalidate();
                    return null;
                }
                boolean poll="GET".equals(request.getMethod()) && Set.of("/api/v1/monitoring",
                        "/api/v1/monitoring/summary","/api/v1/monitoring/metrics","/api/v1/monitoring/history",
                        "/api/v1/backups","/api/v1/maintenance").contains(request.getRequestURI());
                if(!poll) session.setAttribute("activity",Math.max(now,last));
                return rev;
            }catch(IllegalStateException expired){return null;}
        }
    }

    public static boolean local(HttpServletRequest request){
        return Set.of("127.0.0.1","0:0:0:0:0:0:0:1","::1").contains(request.getRemoteAddr())
                && Set.of("127.0.0.1","localhost","[::1]","[0:0:0:0:0:0:0:1]").contains(request.getServerName().toLowerCase(Locale.ROOT))
                && request.getHeader("Forwarded")==null && request.getHeader("X-Forwarded-For")==null;
    }

    public static boolean sameOrigin(HttpServletRequest request,String origin){
        if(origin==null) return true;
        String host=request.getHeader("Host");
        if(host==null) return false;
        String expected=request.getScheme()+"://"+host;
        if(expected.equalsIgnoreCase(origin)) return true;
        String standard=request.isSecure()?":443":":80";
        return (expected+standard).equalsIgnoreCase(origin) ||
                expected.endsWith(standard) && expected.substring(0,expected.length()-standard.length()).equalsIgnoreCase(origin);
    }
}
