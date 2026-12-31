package dev.jarbor.identity;

import dev.jarbor.configuration.SettingsAccess;
import dev.jarbor.shared.AccountPrincipal;
import dev.jarbor.identity.Access.User;
import dev.jarbor.identity.internal.persistence.IdentityPersistence;
import dev.jarbor.identity.internal.persistence.IdentityPersistence.TokenView;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.UNAUTHORIZED;

/** Refresh effective rights at the point of use, including the final publication transaction. */
@Service
public class IdentityAccess implements SettingsAccess {
    private final IdentityPersistence store;
    IdentityAccess(IdentityPersistence store){this.store=store;}

    @Override public List<String> groupNames(){return store.groupNames();}

    Rights rights(String username,String role){
        return new Rights(role,"scoped".equals(role)?store.rules(username):List.of());
    }

    User local(Accounts.Account account){
        return new User(account.username(),account.role(),"","",rights(account.username(),account.role()),account.revision(),null);
    }

    private Optional<User> local(UUID revision){
        return store.account(revision).map(a->local(new Accounts.Account(a.username(),a.role(),a.revision())));
    }

    User session(UUID revision){
        return local(revision).orElseGet(()->federated(revision));
    }

    private User federated(UUID revision){
        var rows=store.session(revision);
        if(rows.isEmpty())return null;
        var rules=rows.stream().filter(r->r.id()!=null)
                .map(r->new Rights.Rule(r.id(),"group",r.groupName(),r.repo(),r.prefix(),r.level())).toList();
        return new User(rows.getFirst().principal(),"scoped","","",new Rights("scoped",rules),revision,null);
    }

    private User token(TokenView token){
        var rights=rights(token.owner(),token.owner()==null?token.role():"scoped");
        return new User(token.name(),token.role(),token.repo(),token.prefix(),rights,null,token.id());
    }

    User authenticate(String digest){return store.authenticate(digest).map(this::token).orElse(null);}

    public User refresh(User user){
        User current;
        if(user.tokenId()!=null)current=store.activeToken(user.tokenId()).map(this::token).orElse(null);
        else if(user.name().startsWith("oidc:"))current=federated(user.revision());
        else current=local(user.revision()).orElse(null);
        if(current==null)throw new ResponseStatusException(UNAUTHORIZED,"Zugang ist nicht mehr gültig");
        return current;
    }

    public void refreshAdmin(User user){refresh(user).admin();}

    @Override public void lockAdmin(AccountPrincipal user){
        user.admin();
        if(!store.lockAdmin(user.revision()))
            throw new ResponseStatusException(UNAUTHORIZED,"Administration nicht mehr freigegeben");
    }

    void lockChanges(User user){
        user.admin();
        store.lockChanges();
        refreshAdmin(user);
    }

    public User lockForPublication(User user){
        store.lockPublication();
        return refresh(user);
    }
}
