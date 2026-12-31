package dev.jarbor;

import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.junit.AnalyzeClasses;
import com.tngtech.archunit.junit.ArchTest;
import com.tngtech.archunit.lang.ArchRule;
import java.util.TreeMap;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;
import static com.tngtech.archunit.library.Architectures.layeredArchitecture;

@AnalyzeClasses(packages="dev.jarbor",importOptions=ImportOption.DoNotIncludeTests.class)
class ModuleArchitectureTest {
    @ArchTest static final ArchRule directDependencies=moduleBoundaries();

    private static ArchRule moduleBoundaries(){
        var imports=new TreeMap<>(JarborModules.FEATURE_IMPORTS);
        imports.putAll(JarborModules.TECHNICAL_IMPORTS);
        var architecture=layeredArchitecture().consideringOnlyDependenciesInLayers()
                .layer("application").definedBy("dev.jarbor");
        for(String name:imports.keySet()){
            architecture=architecture.layer(name).definedBy("dev.jarbor."+name+"..");
        }
        for(var entry:imports.entrySet()){
            var layer=architecture.whereLayer(entry.getKey());
            architecture=entry.getValue().isEmpty()?layer.mayNotAccessAnyLayer()
                    :layer.mayOnlyAccessLayers(entry.getValue().toArray(String[]::new));
        }
        return architecture.whereLayer("application").mayNotBeAccessedByAnyLayer()
                .ensureAllClassesAreContainedInArchitecture();
    }

    @ArchTest static final ArchRule legacyLauncherIsAnEntryPointOnly=
            noClasses().should().dependOnClassesThat().resideInAPackage("dev.depot..");
}
