package dev.jarbor.artifacts.internal.persistence;

import java.io.Serializable;

record ArtifactId(String repo,String path) implements Serializable {}
