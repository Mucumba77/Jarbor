package dev.jarbor.repositories;

/** Performs a single connectivity check against a validated remote repository. */
public interface RepositoryProbe {
    record Probe(boolean ok,int status,long elapsedMs,String message){}
    Probe probe(Catalog.Repo repo,String path);
}
