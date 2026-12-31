package dev.jarbor;

import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.junit.AnalyzeClasses;
import com.tngtech.archunit.junit.ArchTest;
import com.tngtech.archunit.lang.ArchRule;
import jakarta.persistence.Entity;
import jakarta.persistence.EntityManager;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.data.repository.Repository;
import static com.tngtech.archunit.base.DescribedPredicate.not;
import static com.tngtech.archunit.core.domain.JavaClass.Predicates.resideInAPackage;
import static com.tngtech.archunit.core.domain.JavaClass.Predicates.resideInAnyPackage;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;
import static dev.jarbor.JarborModules.FEATURES;
import static org.junit.jupiter.api.Assertions.*;

/** Check production bytecode, including signatures, annotations and method bodies. */
@AnalyzeClasses(packages="dev.jarbor",importOptions=ImportOption.DoNotIncludeTests.class)
class PersistenceArchitectureTest {
    private static final String[] PERSISTENCE=FEATURES.stream()
            .sorted().map(name->"dev.jarbor."+name+".internal.persistence").toArray(String[]::new);
    private static final String INFRASTRUCTURE="dev.jarbor.infrastructure";
    private static final String MIGRATIONS=INFRASTRUCTURE+".database.DatabaseMigrations";
    private static final String INDEXES=INFRASTRUCTURE+".database.SearchIndexes";
    private static final String BACKUP=INFRASTRUCTURE+".BackupData";
    private static final String ARCHIVE="dev.jarbor.operations.BackupArchive";
    private static final String CRITERIA="dev.jarbor.shared.PathCriteria";

    @ArchTest static final ArchRule onlyDatabaseInfrastructureUsesJdbc=
            noClasses().that().doNotHaveFullyQualifiedName(MIGRATIONS)
                    .and().doNotHaveFullyQualifiedName(INDEXES)
                    .and().doNotHaveFullyQualifiedName(BACKUP)
                    .should().dependOnClassesThat().resideInAnyPackage(
                            "java.sql..","javax.sql..","org.springframework.jdbc..","org.postgresql..");

    @ArchTest static final ArchRule flywayBelongsToTheMigrationInitializer=
            noClasses().that().doNotHaveFullyQualifiedName(MIGRATIONS)
                    .should().dependOnClassesThat().resideInAnyPackage("org.flywaydb..","org.springframework.boot.flyway..");

    @ArchTest static final ArchRule springDataStaysInFeaturePersistence=
            noClasses().that().resideOutsideOfPackages(PERSISTENCE)
                    .should().dependOnClassesThat().resideInAnyPackage("org.springframework.data.jpa..",
                            "org.springframework.data.repository..","org.springframework.orm.jpa..");

    @ArchTest static final ArchRule jpaAndHibernateStayInFeaturePersistenceOrTheCopyAdapter=
            noClasses().that().resideOutsideOfPackages(PERSISTENCE)
                    .and().doNotHaveFullyQualifiedName(BACKUP)
                    .should().dependOnClassesThat(resideInAnyPackage("jakarta.persistence..","org.hibernate..")
                            .and(not(resideInAPackage("jakarta.persistence.criteria"))));

    @ArchTest static final ArchRule onlySharedPathPredicatesMayUseCriteriaOutsideFeaturePersistence=
            noClasses().that().resideOutsideOfPackages(PERSISTENCE)
                    .and().doNotHaveFullyQualifiedName(CRITERIA)
                    .should().dependOnClassesThat().resideInAPackage("jakarta.persistence.criteria");

    @ArchTest static void everyFeatureHasItsOwnJpaModelAndStore(JavaClasses code){
        for(var pkg:PERSISTENCE){
            var local=code.stream().filter(type->type.getPackageName().equals(pkg)).toList();
            assertTrue(local.stream().anyMatch(type->type.isAnnotatedWith(Entity.class)),pkg+" has no @Entity");
            assertTrue(local.stream().anyMatch(type->isJpaStore(type,local)),pkg+" has no Spring Data JPA repository");
        }
    }

    private static boolean isJpaStore(JavaClass type,List<JavaClass> local){
        if(!type.isInterface() || !type.isAssignableTo(Repository.class))return false;
        if(type.getDirectDependenciesFromSelf().stream().anyMatch(dependency->
                dependency.getTargetClass().getPackageName().equals("org.springframework.data.jpa.repository")))
            return true;
        // A Spring Data repository can delegate all queries to a local JPA fragment.
        // Require the actual interface, matching implementation and EntityManager calls.
        return type.getRawInterfaces().stream().filter(local::contains).anyMatch(fragment->
                local.stream().anyMatch(impl->impl.getName().equals(fragment.getName()+"Impl")
                        && impl.getRawInterfaces().contains(fragment)
                        && impl.getMethodCallsFromSelf().stream().anyMatch(call->
                                call.getTargetOwner().isEquivalentTo(EntityManager.class)
                                && call.getName().startsWith("create"))));
    }

    @ArchTest static void internalsArePrivateToTheirFeature(JavaClasses code){
        for(var name:FEATURES){
            var feature="dev.jarbor."+name;
            noClasses().that().resideOutsideOfPackage(feature+"..")
                    .should().dependOnClassesThat().resideInAPackage(feature+".internal..").check(code);
        }
    }

    // Only the archive calls into infrastructure. The bootstrap and backup adapter
    // may read their local configuration, but must not depend on feature services.
    private static final Map<String,Set<String>> DATABASE_LINKS=Map.of(
            "dev.jarbor.operations.ServerChecks",Set.of(INFRASTRUCTURE+".UpdateDatabase"),
            ARCHIVE,Set.of(BACKUP,BACKUP+"$Contents",BACKUP+"$Snapshot"),
            ARCHIVE+"$Manifest",Set.of(BACKUP,BACKUP+"$Contents"),
            MIGRATIONS,Set.of("dev.jarbor.configuration.InstanceConfig"),
            BACKUP,Set.of("dev.jarbor.configuration.LocalDatabase"));

    private static boolean infrastructure(JavaClass type){
        return type.getPackageName().equals(INFRASTRUCTURE) || type.getPackageName().startsWith(INFRASTRUCTURE+".");
    }

    @ArchTest static void databaseLinksAreLimitedToOfflineChecksArchivesAndLocalConfiguration(JavaClasses code){
        for(var source:code){
            for(var dependency:source.getDirectDependenciesFromSelf()){
                var target=dependency.getTargetClass();
                if(!target.getName().startsWith("dev.jarbor."))continue;
                if(infrastructure(source)==infrastructure(target))continue;
                assertTrue(DATABASE_LINKS.getOrDefault(source.getName(),Set.of()).contains(target.getName()),
                        dependency::getDescription);
            }
        }
    }
}
