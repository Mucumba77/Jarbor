package dev.jarbor;

import java.util.HashSet;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Test;
import org.springframework.modulith.core.ApplicationModules;
import static org.junit.jupiter.api.Assertions.assertEquals;

class ModulithArchitectureTest {
    @Test void modulesRespectTheirBoundaries(){
        var modules=ApplicationModules.of(Jarbor.class);
        // Include the three reactor libraries, regardless of whether Maven supplies classes or JARs.
        var expected=new HashSet<>(JarborModules.FEATURES);
        expected.addAll(JarborModules.TECHNICAL_IMPORTS.keySet());
        var actual=modules.stream().map(module->module.getIdentifier().toString()).collect(Collectors.toSet());
        assertEquals(expected,actual,"Unexpected module or incomplete production classpath");
        modules.verify();
    }
}
