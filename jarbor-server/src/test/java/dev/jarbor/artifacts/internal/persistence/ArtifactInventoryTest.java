package dev.jarbor.artifacts.internal.persistence;

import dev.jarbor.identity.Rights;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class ArtifactInventoryTest {
    @Test void directoryFilterUsesLiteralSegments(){
        var rights=new Rights("scoped",List.of(new Rights.Rule(UUID.randomUUID(),"group","team","libs","org/my_team","read")));
        var args=new ArrayList<>();
        assertEquals(" and (starts_with(path,?))",PathFilter.accessFilter(rights,"libs",args));
        assertEquals(List.of("org/my_team/"),args);
        assertFalse(rights.read("libs","org/myXteam/demo/1/demo.jar"));
        assertEquals(" and false",PathFilter.accessFilter(rights,"hidden",args));
    }

    @Test void unrestrictedReadDoesNotAddParameters(){
        var args=new ArrayList<Object>();
        var all=new Rights.Rule(UUID.randomUUID(),"user","test","libs","","read");
        assertEquals("",PathFilter.accessFilter(new Rights("scoped",List.of(all)),"libs",args));
        assertEquals("",PathFilter.accessFilter(new Rights("admin",List.of()),"libs",args));
        assertTrue(args.isEmpty());
    }
}
