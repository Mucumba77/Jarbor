package dev.jarbor.configuration;

import dev.jarbor.shared.AccountPrincipal;
import java.util.List;

/** Settings changes require a browser-bound ticket and a fresh admin check under lock. */
public interface SettingsAccess {
    List<String> groupNames();
    void lockAdmin(AccountPrincipal actor);
}
