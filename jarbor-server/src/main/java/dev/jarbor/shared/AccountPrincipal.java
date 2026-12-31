package dev.jarbor.shared;

import java.security.Principal;
import java.util.UUID;

/** Identity and session binding for operations requiring a current administrator. */
public interface AccountPrincipal extends Principal {
    UUID revision();
    void admin();
    String sessionKey(String sessionId);
}
