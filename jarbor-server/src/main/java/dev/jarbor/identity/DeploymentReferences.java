package dev.jarbor.identity;

/** Whether a repository key is reserved by a still valid, scoped deployment token. */
public interface DeploymentReferences {
    boolean hasDeploymentToken(String key);
}
