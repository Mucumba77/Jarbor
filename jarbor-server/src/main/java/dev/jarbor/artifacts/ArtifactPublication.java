package dev.jarbor.artifacts;

/** Published synchronously while the previous artifact is still visible to the upload transaction. */
public record ArtifactPublication(String repo,String path,String sha256,long size) {}
