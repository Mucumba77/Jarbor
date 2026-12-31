package dev.jarbor.operations;

import dev.jarbor.artifacts.ArtifactUsageIndex;
import dev.jarbor.maven.Retrievals;
import java.util.List;

record Performance(Index index,Cache cache,int windowMinutes,long requests,int slowThresholdMs,long slowCount,List<Retrievals.Slow> slow) {
    record Index(long total,long pending,long failed,long partial,boolean paused){}
    record Cache(long hits,long remote,long offline,long stale){}

    static Performance snapshot(ArtifactUsageIndex.Coverage coverage,boolean paused,Retrievals.Metrics metrics){
        var index=new Index(coverage.total(),coverage.pending(),coverage.failed(),coverage.partial(),paused);
        return new Performance(index,new Cache(metrics.hits(),metrics.remote(),metrics.offline(),metrics.stale()),
                Retrievals.WINDOW_MINUTES,metrics.requests(),Retrievals.SLOW_THRESHOLD_MS,metrics.slowCount(),metrics.slow());
    }
}
