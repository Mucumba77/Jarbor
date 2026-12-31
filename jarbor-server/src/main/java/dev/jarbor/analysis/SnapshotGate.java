package dev.jarbor.analysis;

/** Keep object files stable while the background indexer reads a snapshot. */
public interface SnapshotGate {
    void beginSnapshot();
    void endSnapshot();
}
