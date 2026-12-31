package dev.jarbor.maven.internal.persistence;

import dev.jarbor.maven.Retrievals.Metrics;
import java.time.Instant;
import java.util.*;
import org.springframework.transaction.annotation.*;

public interface RetrievalQueries {
    record Filter(Long before,UUID requestId,String repo,String source,String path,String method,Integer status,
                  String outcome,String actor,Instant start,Instant end,String text){}
    record Row(Long id,UUID requestId,Instant time,String actor,String identity,String method,String repo,boolean virtual,
               String path,String checksum,int status,long durationMs,String source,String outcome,String rule,
               String sha256,boolean stale,String steps){}

    List<Row> search(Filter filter,int limit);
    Optional<Row> byRequest(UUID requestId);

    @Transactional
    void append(RetrievalStore.Capture event,int capacity);

    @Transactional
    int expire();

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    Metrics performance();
}
