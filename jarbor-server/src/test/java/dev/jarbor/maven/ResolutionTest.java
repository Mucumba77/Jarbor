package dev.jarbor.maven;

import dev.jarbor.artifacts.Storage;
import dev.jarbor.identity.Access;
import dev.jarbor.identity.Rights;
import dev.jarbor.repositories.Catalog;
import dev.jarbor.repositories.RepoOptions;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;
import dev.jarbor.maven.internal.persistence.RetrievalStore;
import org.springframework.web.server.ResponseStatusException;
import static dev.jarbor.maven.Resolution.Result.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class ResolutionTest {
    private static final Rights READ=new Rights("read",List.of());
    private static final Access.User actor=new Access.User("qa","read","","",READ,null,null);
    private static final String path="org/example/demo/maven-metadata.xml";
    private static Catalog.Repo repo(String name){
        return new Catalog.Repo(name,"local","mixed","",List.of(),false,0,0,true,9,
                RepoOptions.DEFAULT,"",UUID.randomUUID());
    }
    private static Resolver.Hit hit(String key,boolean merged){
        return new Resolver.Hit(new Storage.Item(key,path,1,"a","b","c","d",Instant.now()),
                merged?new byte[]{42}:null,false);
    }

    @Test void metadataDoesNotUseTheLastMissAsResult(){
        var trace=new Resolution(actor,"GET","public",path,"");
        trace.step(repo("first"),path,LOCAL,READ);
        trace.step(repo("second"),path,MISS,READ);
        trace.selected(hit("first",false),"hash");
        assertEquals("LOCAL",trace.outcome(304));
        assertEquals(List.of("first"),trace.sources());
        assertEquals("ERROR",trace.outcome(500));
    }

    @Test void combinedMetadataOnlyListsContributingSources(){
        var trace=new Resolution(actor,"HEAD","public",path,"sha1");
        trace.step(repo("first"),path,LOCAL,READ);
        trace.step(repo("disabled"),path,DISABLED,READ);
        trace.step(repo("second"),path,LOCAL,READ);
        trace.selected(hit("first",true),"merged-hash");
        assertEquals("MERGED",trace.outcome(200));
        assertEquals("MERGE",trace.rule);
        assertEquals(List.of("first","second"),trace.sources());
        assertEquals("merged-hash",trace.sha256);
    }

    @Test void failedSnapshotProbeDoesNotAttributeArtifact(){
        var trace=new Resolution(actor,"GET","public","org/example/demo/1-SNAPSHOT/demo-1-SNAPSHOT.jar","");
        trace.step(repo("first"),path,LOCAL,READ);
        trace.step(repo("first"),trace.path,MISS,READ);
        assertTrue(trace.steps.getFirst().metadata());
        assertFalse(trace.steps.getLast().metadata());
        assertTrue(trace.sources().isEmpty());
        assertEquals("MISS",trace.outcome(404));
    }

    @Test void accessIsTheMatchingRuleAtRequestTime(){
        var denied=new Rights.Rule(UUID.randomUUID(),"user","qa","first","org/other","read");
        var allowed=new Rights.Rule(UUID.randomUUID(),"group","team","first","org/example","read");
        var scoped=new Rights("scoped",List.of(denied,allowed));
        assertEquals(allowed.label(),Resolution.access(scoped,"first",path));
        assertEquals("Keine passende Lesefreigabe",Resolution.access(scoped,"first","org/examples/file.jar"));
    }

    @Test void diagnosticsFailureDoesNotReplaceDownloadResult(){
        var db=mock(RetrievalStore.class);
        doThrow(new IllegalStateException("private")).when(db).append(any(),eq(Retrievals.MAX_ENTRIES));
        var trace=new Resolution(actor,"GET","public",path,"");
        var history=new Retrievals(db);
        assertDoesNotThrow(()->history.record(trace,UUID.randomUUID().toString(),404));
        verify(db).append(any(),eq(Retrievals.MAX_ENTRIES));
        assertThrows(ResponseStatusException.class,()->history.export(actor,"invalid"));
    }
}
