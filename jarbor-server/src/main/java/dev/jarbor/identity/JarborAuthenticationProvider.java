package dev.jarbor.identity;

import java.nio.charset.StandardCharsets;
import java.util.*;
import org.springframework.security.authentication.*;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.stereotype.Component;

/** Only the local sign-in form accepts passwords exclusively. Maven Basic also accepts API tokens. */
@Component
final class JarborAuthenticationProvider implements AuthenticationProvider {
    private final Accounts accounts;
    private final IdentityAccess identities;

    JarborAuthenticationProvider(Accounts accounts,IdentityAccess identities){
        this.accounts=accounts;
        this.identities=identities;
    }

    private enum Kind { SESSION, PASSWORD, BASIC, BEARER }

    private static final class Attempt extends UsernamePasswordAuthenticationToken {
        private final Kind kind;
        private final String address;

        Attempt(Kind kind,Object principal,String secret,String address){
            super(principal,secret);
            this.kind=kind;
            this.address=address;
        }
    }

    static Authentication password(String username,String secret,String address){
        return new Attempt(Kind.PASSWORD,username,secret,address);
    }

    static Authentication session(UUID revision){
        return new Attempt(Kind.SESSION,revision,null,null);
    }

    static Authentication authorization(String header,String address){
        if(header.regionMatches(true,0,"Bearer ",0,7))
            return new Attempt(Kind.BEARER,null,header.substring(7),address);
        if(header.regionMatches(true,0,"Basic ",0,6)){
            try{
                var basic=new String(Base64.getDecoder().decode(header.substring(6)),StandardCharsets.UTF_8);
                int colon=basic.indexOf(':');
                if(colon>=0)return new Attempt(Kind.BASIC,basic.substring(0,colon),basic.substring(colon+1),address);
            }catch(IllegalArgumentException malformed){
                throw invalid();
            }
        }
        throw invalid();
    }

    private static BadCredentialsException invalid(){return new BadCredentialsException("Ungültige Anmeldung");}

    @Override public boolean supports(Class<?> type){return type==Attempt.class;}

    @Override public Authentication authenticate(Authentication authentication){
        var input=(Attempt)authentication;
        try{
            var user=resolve(input);
            if(user==null)throw invalid();
            var authority=new SimpleGrantedAuthority("ROLE_"+user.role().toUpperCase(Locale.ROOT));
            return UsernamePasswordAuthenticationToken.authenticated(user,null,List.of(authority));
        }finally{input.eraseCredentials();}
    }

    private Access.User resolve(Attempt input){
        if(input.kind==Kind.SESSION)return identities.session((UUID)input.getPrincipal());
        var secret=(String)input.getCredentials();
        if(input.kind!=Kind.PASSWORD){
            var user=identities.authenticate(Access.digest(secret));
            if(user!=null || input.kind==Kind.BEARER)return user;
        }
        var account=accounts.verify((String)input.getPrincipal(),secret,input.address);
        return account==null?null:identities.local(account);
    }
}
