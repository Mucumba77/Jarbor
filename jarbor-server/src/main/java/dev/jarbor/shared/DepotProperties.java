package dev.jarbor.shared;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import java.nio.file.Path;
import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.Name;
import org.springframework.validation.annotation.Validated;

/** Non-secret runtime snapshot. InstanceConfig resolves locked and journaled values before binding. */
@ConfigurationProperties("depot")
@Validated
public record DepotProperties(
        @NotNull Path data,
        List<String> hosts,
        @Name("private") @NotEmpty List<String> privateGroups,
        List<String> proxies,
        List<String> privateHosts,
        List<String> webhookHosts,
        List<String> releaseRepos,
        List<String> deniedLicenses,
        @Min(1) @Max(365) int scanDays) {
    public DepotProperties {
        hosts = List.copyOf(hosts);
        privateGroups = List.copyOf(privateGroups);
        proxies = List.copyOf(proxies);
        privateHosts = List.copyOf(privateHosts);
        webhookHosts = List.copyOf(webhookHosts);
        releaseRepos = List.copyOf(releaseRepos);
        deniedLicenses = List.copyOf(deniedLicenses);
    }
}
