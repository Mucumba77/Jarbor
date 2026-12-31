package dev.jarbor.configuration.internal.persistence;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.util.Objects;
import java.util.UUID;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.autoconfigure.ImportAutoConfiguration;
import org.springframework.boot.hibernate.autoconfigure.HibernateJpaAutoConfiguration;
import org.springframework.boot.jdbc.autoconfigure.DataSourceAutoConfiguration;
import org.springframework.boot.persistence.autoconfigure.EntityScan;
import org.springframework.boot.transaction.autoconfigure.TransactionAutoConfiguration;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;

/** No component scan, Flyway, scheduling or HTTP. Only used when a prepared journal survives a restart. */
@ImportAutoConfiguration({DataSourceAutoConfiguration.class,HibernateJpaAutoConfiguration.class,
        TransactionAutoConfiguration.class})
@EntityScan(basePackageClasses=SetupStore.class)
@EnableJpaRepositories(basePackageClasses=SetupStore.class)
public class SettingsRecovery {
    public static boolean confirmed(Path data,String revision,String actor,String[] args) throws IOException {
        var app=new SpringApplication(SettingsRecovery.class);
        app.setWebApplicationType(WebApplicationType.NONE);
        app.setRegisterShutdownHook(false);
        try(var context=app.run(args)){
            var store=context.getBean(SetupStore.class);
            var tx=new TransactionTemplate(context.getBean(PlatformTransactionManager.class));
            tx.setIsolationLevel(TransactionDefinition.ISOLATION_READ_COMMITTED);
            return confirmed(data,store,context.getBean(SettingsEvidence.class),tx,revision,actor);
        }
    }

    public static boolean confirmed(Path data,SetupStore store,SettingsEvidence evidence,TransactionTemplate tx,
                                    String revision,String actor) throws IOException {
        Path marker=data.resolve("objects/.depot-store");
        if(!Files.isRegularFile(marker,LinkOption.NOFOLLOW_LINKS) || Files.size(marker)!=36)
            throw new IOException("Speichermarkierung für offene Einstellungsänderung fehlt.");
        var storeId=UUID.fromString(Files.readString(marker));
        return Objects.requireNonNull(tx.execute(status->{
            store.lockSettings();
            if(!evidence.boundTo(storeId))
                throw new IllegalStateException("Offene Einstellungen gehören zu einer anderen Datenbank.");
            return evidence.confirmed(revision,actor);
        }));
    }
}
