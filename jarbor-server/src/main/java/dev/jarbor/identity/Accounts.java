package dev.jarbor.identity;

import dev.jarbor.shared.AdminOnly;
import dev.jarbor.shared.Inputs;
import dev.jarbor.shared.AuditTrail;
import dev.jarbor.configuration.InstanceFiles;
import java.util.*;
import java.util.concurrent.*;
import dev.jarbor.identity.internal.persistence.IdentityPersistence;
import org.springframework.security.crypto.password.Pbkdf2PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Service
public class Accounts {
    record Account(String username,String role,UUID revision){}
    private static final Set<String> ROLES=Set.of("admin","deploy","read","scoped");
    private final IdentityPersistence store;
    private final IdentityAccess identities;
    private final AuditTrail audit;
    private final Pbkdf2PasswordEncoder encoder=new Pbkdf2PasswordEncoder("",16,600_000,
            Pbkdf2PasswordEncoder.SecretKeyFactoryAlgorithm.PBKDF2WithHmacSHA256);
    private final String dummy=encoder.encode(InstanceFiles.randomToken());
    private final Semaphore workers=new Semaphore(4);
    private final Map<String,Deque<Long>> failures=new LinkedHashMap<>(){
        protected boolean removeEldestEntry(Map.Entry<String,Deque<Long>> entry){return size()>2048;}
    };

    Accounts(IdentityPersistence store,IdentityAccess identities,AuditTrail audit){
        this.store=store;
        this.identities=identities;
        this.audit=audit;
    }

    boolean needsSetup(){return store.empty();}

    private static void validatePassword(String password){
        Inputs.require(password!=null && !password.isBlank() && password.length()>=12 && password.length()<=128,
                "Das Passwort muss 12 bis 128 Zeichen lang sein.");
    }
    record UserSummary(String username,String role){}

    @AdminOnly
    List<UserSummary> users(Access.User user){
        user.admin();
        return store.users().stream().map(row->new UserSummary(row.username(),row.role())).toList();
    }

    @Transactional
    public Account create(String name,String password,String role,Access.User admin){
        Inputs.require(name!=null && name.matches("[a-zA-Z0-9][a-zA-Z0-9._-]{2,39}"),"Ungültiger Benutzername");
        Inputs.require(role!=null && ROLES.contains(role),"Ungültige Rolle");
        validatePassword(password);
        if(admin==null){
            // Serialize simultaneous first-run requests, even across DB connections.
            store.lockChanges();
            if(!needsSetup()) throw new ResponseStatusException(CONFLICT,"Die Einrichtung ist bereits abgeschlossen.");
            role="admin";
        } else {
            identities.lockChanges(admin);
            if(store.named(name).isPresent())throw new ResponseStatusException(CONFLICT,"Schlüssel bereits vorhanden");
        }
        var account=new Account(name,role,UUID.randomUUID());
        store.createAccount(name,role,account.revision(),encoder.encode(password));
        audit.log(admin==null?name:admin.name(),"CREATE_USER","",name);
        return account;
    }

    @AdminOnly
    @Transactional
    public void role(Access.User admin,String name,String role,String previous){
        identities.lockChanges(admin);
        Inputs.require(role!=null && previous!=null && ROLES.contains(role) && ROLES.contains(previous),"Ungültige Rolle");
        if(admin.name().equalsIgnoreCase(name)) throw new ResponseStatusException(CONFLICT,"Eigene Rolle bleibt unverändert.");
        var target=store.named(name)
                .orElseThrow(()->new ResponseStatusException(NOT_FOUND,"Konto fehlt"));
        if(!target.role().equals(previous)) throw new ResponseStatusException(CONFLICT,"Rolle wurde bereits geändert.");
        if(role.equals(previous)) return;
        String username=target.username();
        store.changeRole(username,role);
        audit.log(admin.name(),"UPDATE_ROLE","",username+" · "+previous+" → "+role);
    }

    @AdminOnly
    @Transactional
    public void delete(Access.User admin,String name){
        admin.admin();
        if(admin.name().equalsIgnoreCase(name)) throw new ResponseStatusException(CONFLICT,"Eigenes Konto kann nicht gelöscht werden.");
        identities.lockChanges(admin);
        var target=store.named(name);
        if(target.isEmpty() || !store.deleteAccount(target.get().username())) throw new ResponseStatusException(NOT_FOUND,"Konto fehlt oder ist das letzte Administratorkonto.");
        audit.log(admin.name(),"DELETE_USER","",name);
    }

    Access.User sessionUser(UUID rev){
        return rev==null?null:identities.session(rev);
    }

    Account fromSession(UUID rev){
        return rev==null?null:store.account(rev).map(a->new Account(a.username(),a.role(),a.revision())).orElse(null);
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
            var found=store.credential(name).orElse(null);
            if(!encoder.matches(password,found==null?dummy:found.passwordHash()) || found==null)return null;
            success(ip);
            return new Account(found.username(),found.role(),found.revision());
        } finally { workers.release(); }
    }

    @Transactional
    public Account change(Account account,String password){
        validatePassword(password);
        var next=new Account(account.username(),account.role(),UUID.randomUUID());
        if(!store.changePassword(account.revision(),next.revision(),encoder.encode(password)))
            throw new ResponseStatusException(CONFLICT,"Konto wurde bereits geändert");
        audit.log(account.username(),"CHANGE_PASSWORD","",account.username());
        return next;
    }
}
