package dev.jarbor.identity;

import dev.jarbor.shared.AdminOnly;
import dev.jarbor.shared.AuditTrail;
import dev.jarbor.identity.internal.persistence.IdentityPersistence;
import dev.jarbor.configuration.InstanceFiles;
import dev.jarbor.shared.Inputs;
import jakarta.validation.constraints.*;
import java.time.*;
import java.util.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;
import static dev.jarbor.shared.Inputs.require;

@AdminOnly
@Service
class TokenManagement {
    private final IdentityPersistence store;
    private final IdentityAccess identities;
    private final PermissionTargets targets;
    private final AuditTrail audit;
    TokenManagement(IdentityPersistence store,IdentityAccess identities,AuditTrail audit,PermissionTargets targets){
        this.store=store;
        this.identities=identities;
        this.targets=targets;
        this.audit=audit;
    }

    private static final String TOKEN_NAME="[^\\p{Cntrl}]{1,64}";
    private static final String TOKEN_ROLE="deploy|read";
    private static final int MIN_DAYS=1,MAX_DAYS=365;
    static final String INVALID_GRANT="Ungültiger Token-Antrag";
    record Grant(@NotBlank @Pattern(regexp=TOKEN_NAME) String name,
                 @NotNull @Pattern(regexp=TOKEN_ROLE) String role,
                 String repo,String prefix,@NotNull @Min(MIN_DAYS) @Max(MAX_DAYS) Integer days,String owner){}
    @Transactional
    Map<String,Object> grant(Access.User user,Grant g){
        identities.lockAdmin(user);
        require(g.name!=null && !g.name.isBlank() && g.name.matches(TOKEN_NAME) &&
                g.days!=null && g.days>=MIN_DAYS && g.days<=MAX_DAYS && g.role!=null && g.role.matches(TOKEN_ROLE),INVALID_GRANT);
        String repo=Objects.toString(g.repo,""), prefix=Objects.toString(g.prefix,"");
        String owner=Objects.toString(g.owner,"");
        if(!owner.isEmpty()){
            require(store.lockOwner(owner),"Gebundene Zugänge brauchen ein Konto mit individuellen Freigaben.");
        }
        if(!repo.isEmpty())targets.lockForToken(repo);
        if(!prefix.isEmpty()) Inputs.safePath(prefix);
        var token=InstanceFiles.randomToken();
        UUID id=UUID.randomUUID();
        var entry=new IdentityPersistence.TokenView(id,g.name,g.role,repo,prefix,owner.isEmpty()?null:owner);
        store.issue(entry,Access.digest(token),OffsetDateTime.now().plusDays(g.days).toInstant());
        audit.log(user.name(),"CREATE_TOKEN",repo,g.name);
        return Map.of("token",token,"id",id);
    }

    record TokenSummary(UUID id,String name,String role,String repo,String prefix,Instant expires,String owner){}

    List<TokenSummary> tokens(Access.User user){
        user.admin();
        return store.tokens().stream().map(t->new TokenSummary(t.id(),t.name(),t.role(),t.repo(),t.prefix(),
                t.expires(),t.owner())).toList();
    }
    @Transactional
    void delete(Access.User user,UUID id){
        identities.lockAdmin(user);
        String name=store.revokeToken(id)
                .orElseThrow(()->new ResponseStatusException(NOT_FOUND,"Token fehlt"));
        audit.log(user.name(),"REVOKE_TOKEN","",name);
    }
}
