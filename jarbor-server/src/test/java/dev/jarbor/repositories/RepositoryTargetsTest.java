package dev.jarbor.repositories;

import dev.jarbor.identity.PermissionTargets.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class RepositoryTargetsTest {
    private final Catalog catalog=mock(Catalog.class);
    private final RepositoryTargets targets=new RepositoryTargets(catalog,new ReleasePolicy(List.of("local"),List.of(),30));

    private Catalog.Repo repo(String type,boolean enabled){
        var repo=new Catalog.Repo(type,type,"release","",List.of(),false,0,0,enabled,5,
                RepoOptions.DEFAULT,"",UUID.randomUUID());
        when(catalog.get(type)).thenReturn(repo);
        return repo;
    }

    @Test void ruleAndTokenLocksGuardTheSameRepositoryRevision(){
        var local=repo("local",true);
        var remote=repo("remote",true);
        assertEquals(Kind.REMOTE,targets.lockForRule("remote"));
        assertEquals(400,assertThrows(ResponseStatusException.class,()->targets.lockForToken("remote")).getStatusCode().value());
        verify(catalog).guard(remote,false);
        targets.lockForToken("local");
        verify(catalog).guard(local,false);
    }

    @Test void previewUsesRepositoryPolicyAndRestrictionPriority(){
        repo("local",true);
        var path="org/demo/1-SNAPSHOT/demo-1-SNAPSHOT.jar";
        var local=targets.resolve("local",path);
        assertTrue(local.protectedRelease());
        assertFalse(local.acceptsVersion());
        when(catalog.internal(path)).thenReturn(true);
        repo("remote",false);
        assertEquals(Restriction.DISABLED,targets.resolve("remote",path).restriction());
        repo("remote",true);
        assertEquals(Restriction.INTERNAL,targets.resolve("remote",path).restriction());
    }
}
