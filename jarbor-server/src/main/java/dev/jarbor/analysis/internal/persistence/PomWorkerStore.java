package dev.jarbor.analysis.internal.persistence;

import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

public interface PomWorkerStore extends Repository<PomWorkerEntity,Boolean> {
    @Query("select w.paused from PomWorkerEntity w where w.singleton=true")
    boolean paused();

    @Transactional(propagation=Propagation.MANDATORY)
    @Modifying
    @Query("update PomWorkerEntity w set w.paused=:paused where w.singleton=true and w.paused<>:paused")
    int setPaused(boolean paused);
}
