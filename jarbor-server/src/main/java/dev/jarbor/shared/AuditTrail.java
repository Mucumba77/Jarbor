package dev.jarbor.shared;

/** Append an event within the caller's transaction. */
public interface AuditTrail {
    void log(String actor,String action,String repo,String path);
}
