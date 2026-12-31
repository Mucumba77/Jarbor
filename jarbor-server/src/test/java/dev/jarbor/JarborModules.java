package dev.jarbor;

import java.util.Map;
import java.util.Set;
import static java.util.Map.entry;

/** Direct imports permitted by the architecture. A dependency never grants transitive access. */
final class JarborModules {
    private JarborModules(){}

    static final Map<String,Set<String>> FEATURE_IMPORTS=Map.ofEntries(
            entry("configuration",Set.of("shared","artifactmodel")),
            entry("identity",Set.of("shared","artifactmodel","configuration")),
            entry("repositories",Set.of("shared","artifactmodel","configuration","identity")),
            entry("audit",Set.of("shared","identity","repositories")),
            entry("artifacts",Set.of("shared","artifactmodel","identity","repositories","audit")),
            entry("builds",Set.of("shared","artifactmodel","identity","repositories","artifacts")),
            entry("analysis",Set.of("shared","artifactmodel","identity","repositories","artifacts","builds")),
            entry("maven",Set.of("shared","artifactmodel","configuration","identity","repositories","audit","artifacts")),
            entry("webhooks",Set.of("shared","configuration","identity","repositories","artifacts")),
            entry("operations",Set.of("shared","artifactmodel","configuration","identity","repositories","artifacts",
                    "analysis","maven","infrastructure","setup")));

    static final Set<String> FEATURES=FEATURE_IMPORTS.keySet();
    static final Map<String,Set<String>> TECHNICAL_IMPORTS=Map.of(
            "shared",Set.of("artifactmodel"),
            "infrastructure",Set.of("configuration"),
            "artifactmodel",Set.of(),
            "cli",Set.of("artifactmodel"),
            "setup",Set.of("artifactmodel"));
}
