package dev.jarbor;

import dev.jarbor.configuration.InstanceConfig;
import dev.jarbor.shared.DepotProperties;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.context.properties.bind.validation.BindValidationException;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.MapPropertySource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;

class DepotPropertiesTest {
    @Configuration(proxyBeanMethods=false)
    @EnableConfigurationProperties(DepotProperties.class)
    static class Config {}

    @TempDir Path data;

    private ApplicationContextRunner context(Map<String,String> environment) throws Exception {
        var config=new InstanceConfig(data,environment);
        return new ApplicationContextRunner().withUserConfiguration(Config.class)
                .withPropertyValues("depot.data="+data.resolve("ignored"),"depot.scan-days=42","depot.hosts=ignored.example")
                .withInitializer(ctx->ctx.getEnvironment().getPropertySources()
                        .addFirst(new MapPropertySource("jarborInstance",config.properties())));
    }

    @Test void bindsLockedValuesAndLegacyPrivateKey() throws Exception {
        context(Map.of("DEPOT_PRIVATE_GROUPS","org.acme, com.test","DEPOT_SCAN_DAYS","365",
                "DEPOT_RELEASE_REPOS","approved","DEPOT_HOSTS","one.example,two.example"))
                .run(ctx->{
                    assertThat(ctx).hasNotFailed();
                    var props=ctx.getBean(DepotProperties.class);
                    assertThat(props.data()).isEqualTo(data);
                    assertThat(props.scanDays()).isEqualTo(365);
                    assertThat(props.privateGroups()).containsExactly("org.acme","com.test");
                    assertThat(props.hosts()).containsExactly("one.example","two.example");
                    assertThat(props.releaseRepos()).isEqualTo(List.of("approved"));
                    assertThat(props.webhookHosts()).isEmpty();
                    assertThrows(UnsupportedOperationException.class,()->props.hosts().clear());
                });
    }

    @Test void rejectsInvalidEffectiveScanWindow() throws Exception {
        for (String invalid : List.of("0","366")) {
            context(Map.of()).withInitializer(ctx->ctx.getEnvironment().getPropertySources()
                    .addFirst(new MapPropertySource("invalid",Map.of("depot.scan-days",invalid))))
                    .run(ctx->assertThat(ctx.getStartupFailure()).hasRootCauseInstanceOf(BindValidationException.class));
        }
    }
}
