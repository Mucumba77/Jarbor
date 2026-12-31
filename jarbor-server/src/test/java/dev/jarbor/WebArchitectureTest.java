package dev.jarbor;

import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ImportOption;
import com.tngtech.archunit.junit.AnalyzeClasses;
import com.tngtech.archunit.junit.ArchTest;
import com.tngtech.archunit.lang.ArchRule;
import dev.jarbor.shared.AccountPrincipal;
import dev.jarbor.shared.AdminOnly;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.stereotype.Controller;
import org.springframework.stereotype.Service;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.RequestMapping;
import static com.tngtech.archunit.base.DescribedPredicate.describe;
import static com.tngtech.archunit.core.domain.JavaClass.Predicates.resideInAnyPackage;
import static com.tngtech.archunit.lang.syntax.ArchRuleDefinition.noClasses;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

@AnalyzeClasses(packages="dev.jarbor",importOptions=ImportOption.DoNotIncludeTests.class)
class WebArchitectureTest {
    private static boolean controller(JavaClass type){
        return !type.isAnnotation() && (type.isAnnotatedWith(Controller.class)
                || type.isMetaAnnotatedWith(Controller.class));
    }

    @ArchTest static final ArchRule controllersDoNotManageStorageTransactionsOrScheduling=
            noClasses().that(describe("Spring MVC controllers",WebArchitectureTest::controller))
                    .should().dependOnClassesThat(resideInAnyPackage("dev.jarbor..internal.persistence..",
                            "org.springframework.data.repository..","org.springframework.data.jpa..",
                            "org.springframework.transaction..","jakarta.transaction..","jakarta.persistence..",
                            "org.hibernate..","org.springframework.scheduling.."));

    @ArchTest static final ArchRule applicationServicesAreIndependentOfServletsAndMvc=
            noClasses().that().areAnnotatedWith(Service.class)
                    .should().dependOnClassesThat(resideInAnyPackage("jakarta.servlet..","javax.servlet..",
                            "org.springframework.web.servlet..","org.springframework.web.bind.annotation.."));

    // Detect reversed dependencies even when the caller has no stereotype, or uses a controller's static API.
    @ArchTest static void controllersAreOnlyHttpEntryPoints(JavaClasses code){
        for(var type:code){
            for(var dependency:type.getDirectDependenciesFromSelf()){
                var target=dependency.getTargetClass();
                assertFalse(controller(target) && !type.getName().startsWith(target.getName()+"$"),
                        dependency::getDescription);
            }
            if(!controller(type))continue;
            assertTrue(type.getDirectDependenciesFromSelf().stream().map(d->d.getTargetClass())
                    .anyMatch(target->target.isAnnotatedWith(Service.class) || target.isMetaAnnotatedWith(Service.class)),
                    ()->type.getName()+" must delegate to an application service");
            assertFalse(type.isMetaAnnotatedWith(Transactional.class),type::getName);
            for(var method:type.getMethods()){
                assertFalse(method.isMetaAnnotatedWith(Transactional.class)
                        || method.isMetaAnnotatedWith(Scheduled.class),method::getFullName);
            }
        }
    }

    @ArchTest static void springSecurityBelongsToIdentity(JavaClasses code){
        for(var source:code){
            var pkg=source.getPackageName();
            if(pkg.equals("dev.jarbor.identity") || pkg.startsWith("dev.jarbor.identity."))continue;
            for(var dependency:source.getDirectDependenciesFromSelf()){
                var target=dependency.getTargetClass();
                var security=target.getPackageName();
                if(!security.equals("org.springframework.security") && !security.startsWith("org.springframework.security."))continue;
                assertTrue(target.isEquivalentTo(AuthenticationPrincipal.class)
                        || source.isEquivalentTo(AdminOnly.class) && target.isEquivalentTo(PreAuthorize.class),
                        dependency::getDescription);
            }
        }
    }

    @ArchTest static final ArchRule persistenceIsIndependentOfServletsAndControllers=
            noClasses().that().resideInAPackage("dev.jarbor..internal.persistence..")
                    .should().dependOnClassesThat(resideInAnyPackage("jakarta.servlet..","javax.servlet..",
                            "org.springframework.web.servlet..","org.springframework.web.bind.annotation..")
                            .or(describe("Spring MVC controllers",target->target.isAnnotatedWith(Controller.class)
                                    || target.isMetaAnnotatedWith(Controller.class))));

    // Both Access.User and the shared interface are bound by Spring Security, never as request data.
    @ArchTest static void mappedAccountParametersUseAuthenticationPrincipal(JavaClasses code){
        for(var type:code)for(var method:type.getMethods()){
            if(!method.isAnnotatedWith(RequestMapping.class) && !method.isMetaAnnotatedWith(RequestMapping.class))continue;
            for(var parameter:method.getParameters()){
                if(!parameter.getRawType().isAssignableTo(AccountPrincipal.class))continue;
                assertTrue(parameter.isAnnotatedWith(AuthenticationPrincipal.class)
                                || parameter.isMetaAnnotatedWith(AuthenticationPrincipal.class),
                        ()->method.getFullName()+" parameter "+parameter.getIndex()+" requires @AuthenticationPrincipal");
            }
        }
    }
}
