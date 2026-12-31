package dev.jarbor.identity;

import dev.jarbor.identity.internal.persistence.IdentityPersistence;
import java.util.*;
import java.time.Instant;
import tools.jackson.databind.json.JsonMapper;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.*;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.AuthenticationCredentialsNotFoundException;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.context.junit.jupiter.SpringJUnitConfig;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@SpringJUnitConfig(MethodSecurityTest.Methods.class)
class MethodSecurityTest {
    @Configuration(proxyBeanMethods=false)
    @EnableMethodSecurity
    static class Methods {
        @Bean IdentityPersistence store(){return mock(IdentityPersistence.class);}
        @Bean Accounts accounts(IdentityPersistence store){
            return new Accounts(store,new IdentityAccess(store),(a,b,c,d)->{});
        }
        @Bean TokenManagement tokens(IdentityPersistence store){
            return new TokenManagement(store,new IdentityAccess(store),(a,b,c,d)->{},mock(PermissionTargets.class));
        }
    }

    @Autowired private TokenManagement tokens;
    @Autowired private Accounts accounts;
    @Autowired private IdentityPersistence store;
    @org.junit.jupiter.api.BeforeEach void isolateStore(){reset(store);}
    private static Access.User actor(String role){
        return new Access.User("tester",role,"","",new Rights(role,List.of()),UUID.randomUUID(),null);
    }

    @Test @WithMockUser(roles="ADMIN")
    void accountAndTokenListsHaveExplicitResponseFields(){
        var admin=actor("admin");
        var json=JsonMapper.builder().build();
        when(store.users()).thenReturn(List.of(new IdentityPersistence.AccountSummary("reader","read")));
        when(store.tokens()).thenReturn(List.of(new IdentityPersistence.TokenSummary(UUID.randomUUID(),
                "ci","read","libs","org/test",Instant.parse("2030-01-01T00:00:00Z"),"reader")));
        assertEquals(Set.of("username","role"),new HashSet<>(json.valueToTree(accounts.users(admin)).get(0).propertyNames()));
        assertEquals(Set.of("id","name","role","repo","prefix","expires","owner"),
                new HashSet<>(json.valueToTree(tokens.tokens(admin)).get(0).propertyNames()));
    }

    @Test void cannotSupplyAnAdminArgumentWithoutAnAuthenticatedContext(){
        assertThrows(AuthenticationCredentialsNotFoundException.class,()->tokens.tokens(actor("admin")));
    }

    @Test @WithMockUser(roles="READ")
    void readerCannotPassAnAdminArgument(){
        assertThrows(AccessDeniedException.class,()->tokens.tokens(actor("admin")));
    }

    @Test @WithMockUser(roles="ADMIN")
    void adminContextStillRequiresTheDomainCheck(){
        assertThrows(org.springframework.web.server.ResponseStatusException.class,()->tokens.tokens(actor("read")));
        assertEquals(List.of(),tokens.tokens(actor("admin")));
        verify(store).tokens();
    }
}
