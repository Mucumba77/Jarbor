package dev.jarbor.configuration;

import java.util.List;

/** Validate both proposed and active settings before applying any release rules. */
public final class ReleaseSettings {
    private ReleaseSettings(){}

    public static final String LICENSE="[a-zA-Z0-9][a-zA-Z0-9.+-]{0,99}";

    public static void validate(List<String> targets,List<String> denied,int days){
        if(days<1 || days>365 || targets.stream().anyMatch(s->!s.matches("[a-z][a-z0-9-]{0,62}"))
                || denied.stream().anyMatch(s->!s.matches(LICENSE)))
            throw new IllegalArgumentException("DEPOT_RELEASE_REPOS, DEPOT_SCAN_DAYS und DEPOT_DENIED_LICENSES prüfen.");
    }
}
