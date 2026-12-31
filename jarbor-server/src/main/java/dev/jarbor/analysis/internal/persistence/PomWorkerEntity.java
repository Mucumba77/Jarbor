package dev.jarbor.analysis.internal.persistence;

import jakarta.persistence.*;

/** Flyway creates the single worker state row for this installation. */
@Entity
@Table(name="pom_worker")
class PomWorkerEntity {
    @Id boolean singleton;
    boolean paused;

    protected PomWorkerEntity(){}
}
