package dev.jarbor.identity;

import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

@Service
class AccountLogin {
    private final Accounts accounts;
    private final AuthenticationManager authentication;
    AccountLogin(Accounts accounts,AuthenticationManager authentication){
        this.accounts=accounts;
        this.authentication=authentication;
    }

    private Accounts.Account verify(String username,String password,String remoteAddress){
        try{
            var input=JarborAuthenticationProvider.password(username,password,remoteAddress);
            var user=(Access.User)authentication.authenticate(input).getPrincipal();
            return new Accounts.Account(user.name(),user.role(),user.revision());
        }catch(BadCredentialsException invalid){return null;}
    }

    Accounts.Account login(String username,String password,String remoteAddress){
        var account=verify(username,password,remoteAddress);
        if(account==null)throw new ResponseStatusException(UNAUTHORIZED,"Benutzername oder Passwort ist falsch.");
        return account;
    }

    Accounts.Account changePassword(Accounts.Account principal,String current,String next,String remoteAddress){
        if(principal==null || !principal.equals(verify(principal.username(),current,remoteAddress)))
            throw new ResponseStatusException(FORBIDDEN,"Aktuelles Passwort ist falsch.");
        return accounts.change(principal,next);
    }
}
