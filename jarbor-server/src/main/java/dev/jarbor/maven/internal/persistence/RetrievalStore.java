package dev.jarbor.maven.internal.persistence;

import java.time.Instant;
import java.util.UUID;
import org.springframework.data.repository.Repository;

public interface RetrievalStore extends Repository<RetrievalEntity,Long>,RetrievalQueries {
    record Capture(UUID requestId,Instant time,String actor,String identity,String method,String repo,boolean virtual,
                   String path,String checksum,int status,long durationMs,String source,String outcome,String rule,
                   String sha256,boolean stale,String sources,String steps){}
}
