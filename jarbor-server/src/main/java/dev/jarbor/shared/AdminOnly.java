package dev.jarbor.shared;

import java.lang.annotation.*;
import org.springframework.security.access.prepost.PreAuthorize;

/** Coarse-grained gate. Mutations still lock and recheck the account in their transaction. */
@Target({ElementType.TYPE,ElementType.METHOD})
@Retention(RetentionPolicy.RUNTIME)
@Documented
@PreAuthorize("hasAuthority('ROLE_ADMIN')")
public @interface AdminOnly {}
