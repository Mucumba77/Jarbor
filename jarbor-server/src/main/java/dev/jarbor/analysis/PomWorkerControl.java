package dev.jarbor.analysis;

import dev.jarbor.analysis.internal.persistence.PomWorkerStore;
import dev.jarbor.artifacts.ArtifactUsageIndex;
import dev.jarbor.repositories.Catalog;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/** Installation-wide worker state and coverage for the administrative dashboard. */
@Service
public class PomWorkerControl {
    private final PomWorkerStore store;
    private final Catalog catalog;
    private final ArtifactUsageIndex index;

    PomWorkerControl(PomWorkerStore store,Catalog catalog,ArtifactUsageIndex index){
        this.store=store;
        this.catalog=catalog;
        this.index=index;
    }

    public boolean paused(){return store.paused();}

    public ArtifactUsageIndex.Coverage globalCoverage(){return index.globalCoverage();}

    @Transactional(propagation=Propagation.MANDATORY)
    public void setPaused(String actor,boolean paused){
        if(store.setPaused(paused)>0)catalog.log(actor,paused?"PAUSE_INDEX":"RESUME_INDEX","","");
    }
}
