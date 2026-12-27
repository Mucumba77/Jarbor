package dev.depot;

import jakarta.servlet.http.*;
import java.util.*;
import java.util.concurrent.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.Pbkdf2PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Service
class Accounts {
    record Account(String username,String role,UUID revision) {
        Access.User identity(JdbcTemplate db){ return new Access.User(username,role,"","",Rights.load(db,username,role),revision,null); }
    }
    private static final Set<String> ROLES=Set.of("admin","deploy","read","scoped");
    private final JdbcTemplate db;
    private final Catalog catalog;
    private final Pbkdf2PasswordEncoder encoder=new Pbkdf2PasswordEncoder("",16,600_000,
            Pbkdf2PasswordEncoder.SecretKeyFactoryAlgorithm.PBKDF2WithHmacSHA256);
    private final String dummy=encoder.encode(Depot.randomToken());
    private final Semaphore workers=new Semaphore(4);
    private final Map<String,Deque<Long>> failures=new LinkedHashMap<>(){
        protected boolean removeEldestEntry(Map.Entry<String,Deque<Long>> entry){return size()>2048;}
    };

    Accounts(JdbcTemplate db,Catalog catalog){this.db=db;this.catalog=catalog;}

    boolean needsSetup(){
        return Boolean.TRUE.equals(db.queryForObject("select not exists(select 1 from accounts)",Boolean.class));
    }

    private static void validatePassword(String password){
        Catalog.require(password!=null && !password.isBlank() && password.length()>=12 && password.length()<=128,
                "Das Passwort muss 12 bis 128 Zeichen lang sein.");
    }
    List<?> users(){return db.queryForList("select username,role from accounts order by lower(username)");}

    @Transactional
    public Account create(String name,String password,String role,Access.User admin){
        Catalog.require(name!=null && name.matches("[a-zA-Z0-9][a-zA-Z0-9._-]{2,39}"),"Ungültiger Benutzername");
        Catalog.require(role!=null && ROLES.contains(role),"Ungültige Rolle");
        validatePassword(password);
        if(admin==null){
            // Serialize simultaneous first-run requests, even across DB connections.
            db.execute("lock table accounts in share row exclusive mode");
            if(!needsSetup()) throw new ResponseStatusException(CONFLICT,"Die Einrichtung ist bereits abgeschlossen.");
            role="admin";
        } else lockAdmin(admin);
        var account=new Account(name,role,UUID.randomUUID());
        db.update("insert into accounts(username,role,password_hash,revision) values(?,?,?,?)",
                name,role,encoder.encode(password),account.revision());
        catalog.log(admin==null?name:admin.name(),"CREATE_USER","",name);
        return account;
    }

    private void lockAdmin(Access.User admin){
        admin.admin();
        db.execute("lock table accounts in share row exclusive mode");
        admin.refresh(db).admin();
    }

    @Transactional
    public void role(Access.User admin,String name,String role,String previous){
        lockAdmin(admin);
        Catalog.require(role!=null && previous!=null && ROLES.contains(role) && ROLES.contains(previous),"Ungültige Rolle");
        if(admin.name().equalsIgnoreCase(name)) throw new ResponseStatusException(CONFLICT,"Eigene Rolle bleibt unverändert.");
        var target=db.query("select username,role from accounts where lower(username)=lower(?)",
                (r,i)->Map.entry(r.getString(1),r.getString(2)),name).stream().findFirst()
                .orElseThrow(()->new ResponseStatusException(NOT_FOUND,"Konto fehlt"));
        if(!target.getValue().equals(previous)) throw new ResponseStatusException(CONFLICT,"Rolle wurde bereits geändert.");
        if(role.equals(previous)) return;
        String username=target.getKey();
        db.update("update accounts set role=?, revision=gen_random_uuid() where username=?",role,username);
        db.update("delete from permissions where username=?",username);
        db.update("delete from tokens where owner=?",username);
        catalog.log(admin.name(),"UPDATE_ROLE","",username+" · "+previous+" → "+role);
    }

    @Transactional
    public void delete(Access.User admin,String name){
        admin.admin();
        if(admin.name().equalsIgnoreCase(name)) throw new ResponseStatusException(CONFLICT,"Eigenes Konto kann nicht gelöscht werden.");
        lockAdmin(admin);
        db.update("""
            update user_groups set revision=nextval('group_revision') where name in
            (select group_name from memberships where lower(username)=lower(?))
            """,name);
        int removed=db.update("""
             delete from accounts where lower(username)=lower(?) and
              (role<>'admin' or (select count(*) from accounts where role='admin')>1)
             """,name);
        if(removed==0) throw new ResponseStatusException(NOT_FOUND,"Konto fehlt oder ist das letzte Administratorkonto.");
        catalog.log(admin.name(),"DELETE_USER","",name);
    }

    // Servlet containers refresh the session even on automatic dashboard polls.
    static UUID activeRevision(HttpServletRequest request,long now){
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
    Account fromSession(HttpServletRequest request){
        UUID rev=activeRevision(request,System.currentTimeMillis());
        return lookup(rev);
    }
    Access.User sessionUser(HttpServletRequest request){
        UUID rev=activeRevision(request,System.currentTimeMillis());
        if(rev==null)return null;
        var local=lookup(rev);
        return local==null?Oidc.user(db,rev):local.identity(db);
    }
    private Account lookup(UUID rev){
        if(rev==null) return null;
        return db.query("select username,role from accounts where revision=?",
                (r,i)->new Account(r.getString(1),r.getString(2),rev),rev).stream().findFirst().orElse(null);
    }

    private synchronized void recordAttempt(String ip){
        long now=System.nanoTime();
        var recent=failures.computeIfAbsent(ip,ignored->new ArrayDeque<>());
        while(!recent.isEmpty() && now-recent.getFirst()>TimeUnit.MINUTES.toNanos(1)) recent.removeFirst();
        if(recent.size()>=10) throw limited();
        recent.addLast(now);
    }
    private synchronized void success(String ip){failures.remove(ip);}
    private static ResponseStatusException limited(){
        return new ResponseStatusException(TOO_MANY_REQUESTS,"Zu viele Anmeldungen. Bitte in einer Minute erneut versuchen.");
    }

    Account verify(String name,String password,String ip){
        if(name==null || password==null || name.length()>40 || password.length()>128) return null;
        try {
            if(!workers.tryAcquire(5,TimeUnit.SECONDS)) throw limited();
        } catch(InterruptedException e) {
            Thread.currentThread().interrupt();
            throw limited();
        }
        try {
            recordAttempt(ip);
            var results=db.query("select username,role,revision,password_hash from accounts where lower(username)=lower(?)",
                    (r,i)->Map.entry(new Account(r.getString(1),r.getString(2),r.getObject(3,UUID.class)),r.getString(4)),name);
            if(!encoder.matches(password,results.isEmpty()?dummy:results.getFirst().getValue()) || results.isEmpty()) return null;
            success(ip);
            return results.getFirst().getKey();
        } finally { workers.release(); }
    }

    @Transactional
    public Account change(Account account,String password){
        validatePassword(password);
        var next=new Account(account.username(),account.role(),UUID.randomUUID());
        int updated=db.update("update accounts set password_hash=?,revision=? where revision=?",
                encoder.encode(password),next.revision(),account.revision());
        if(updated!=1) throw new ResponseStatusException(CONFLICT,"Konto wurde bereits geändert");
        catalog.log(account.username(),"CHANGE_PASSWORD","",account.username());
        return next;
    }
}
