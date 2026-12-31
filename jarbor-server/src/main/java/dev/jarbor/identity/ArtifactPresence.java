package dev.jarbor.identity;

/** Used only after a permission check allows publication to the given path. */
@FunctionalInterface
public interface ArtifactPresence {
    boolean exists(String repo,String path);
}
