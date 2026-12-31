package dev.jarbor.identity;

import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;

class RightsTest {
    private static Rights.Rule rule(String prefix,String level){
        return new Rights.Rule(UUID.randomUUID(),"group","team","libs",prefix,level);
    }

    @Test void accessStartsEmptyAndCombinesGrants(){
        var empty=new Rights("scoped",List.of());
        assertFalse(empty.visible("libs"));
        assertFalse(empty.writable("libs",""));
        var rights=new Rights("scoped",List.of(rule("","read"),rule("com/firma","deploy"),
                rule("com/firma/snap","overwrite")));
        assertTrue(rights.read("libs","org/app/1/file.jar"));
        assertFalse(rights.publish("libs","org/app/1/file.jar"));
        assertTrue(rights.publish("libs","com/firma/app/1/file.jar"));
        assertFalse(rights.publish("libs","com/firma"));
        assertFalse(rights.publish("libs","com/firmabc/app/1/file.jar"));
        assertFalse(rights.replace("libs","com/firma/app/file.jar"));
        assertTrue(rights.replace("libs","com/firma/snap/file.jar"));
        assertFalse(rights.visible("libs2"));
    }

    @Test void tokenLimitsIntersectInsteadOfExtendingAccount(){
        var rights=new Rights("scoped",List.of(rule("com/firma","overwrite")));
        var reader=new Access.User("ci","read","","",rights,null,UUID.randomUUID());
        var writer=new Access.User("ci","deploy","libs","com/firma/app",rights,null,UUID.randomUUID());
        assertFalse(reader.writable("libs"));
        assertThrows(ResponseStatusException.class,()->reader.checkPut("libs","com/firma/app/file.jar"));
        assertThrows(ResponseStatusException.class,()->writer.checkPut("libs","com/firma/other/file.jar"));
        assertThrows(ResponseStatusException.class,()->writer.checkPut("other","com/firma/app/file.jar"));
        writer.checkPut("libs","com/firma/app/file.jar");
        assertFalse(rights.writable("libs","com/firma2"));
        assertTrue(rights.writable("libs","com"));
    }

}
