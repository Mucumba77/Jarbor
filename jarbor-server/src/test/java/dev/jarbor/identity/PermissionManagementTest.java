package dev.jarbor.identity;

import dev.jarbor.identity.PermissionTargets.*;
import dev.jarbor.identity.internal.persistence.IdentityPersistence;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class PermissionManagementTest {
    private static final String PATH="org/demo/1/demo-1.jar";
    private final Access.User admin=new Access.User("admin","admin","","",new Rights("admin",List.of()),UUID.randomUUID(),null);
    private final IdentityPersistence store=mock(IdentityPersistence.class);
    private final PermissionTargets targets=mock(PermissionTargets.class);
    private final ArtifactPresence artifacts=mock(ArtifactPresence.class);
    private final PermissionManagement permissions=new PermissionManagement(store,new IdentityAccess(store),
            (actor,action,repo,path)->{},targets,artifacts);

    @Test void onlyAnAuthorizedPublicationMayRevealAnExistingFile(){
        when(store.role("alice")).thenReturn(Optional.of("scoped"));
        when(targets.resolve("local",PATH)).thenReturn(new Target("local",Kind.LOCAL,List.of(),Restriction.NONE,true,false));
        var check=new PermissionManagement.Check("alice","local",PATH);
        assertFalse(permissions.check(admin,check).read());
        verifyNoInteractions(artifacts);
        when(store.rules("alice")).thenReturn(List.of(new Rights.Rule(UUID.randomUUID(),"user","alice","local","org","deploy")));
        when(artifacts.exists("local",PATH)).thenReturn(true);
        var allowed=permissions.check(admin,check);
        assertTrue(allowed.read() && allowed.deploy() && !allowed.overwrite());
        assertTrue(allowed.reasons().contains("Die Datei existiert bereits. Nur identische Inhalte sind zulässig."));
        verify(artifacts).exists("local",PATH);
    }

    @Test void virtualChecksumUsesTheOriginalPathAndOnlyReadableMembers(){
        when(store.role("alice")).thenReturn(Optional.of("deploy"));
        when(targets.resolve("all",PATH)).thenReturn(new Target("all",Kind.VIRTUAL,List.of("remote","local"),
                Restriction.NONE,true,false));
        when(targets.resolve("remote",PATH)).thenReturn(new Target("remote",Kind.REMOTE,List.of(),Restriction.INTERNAL,true,false));
        when(targets.resolve("local",PATH)).thenReturn(new Target("local",Kind.LOCAL,List.of(),Restriction.NONE,true,false));
        var result=permissions.check(admin,new PermissionManagement.Check("alice","all",PATH+".sha256"));
        assertEquals(List.of("local"),result.sources());
        assertTrue(result.reasons().contains("remote · Interner Namensraum"));
        assertTrue(result.read() && !result.deploy() && !result.remove());
        verifyNoInteractions(artifacts);
    }
}
