package dev.jarbor.maven;

import dev.jarbor.shared.Inputs;
import dev.jarbor.artifactmodel.ArtifactPath;
import dev.jarbor.artifacts.Storage;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import dev.jarbor.repositories.Catalog;
import dev.jarbor.repositories.RepoOptions;
import static dev.jarbor.repositories.RepositoryDraft.draft;
import static dev.jarbor.maven.RepositoryPreview.*;
import static org.junit.jupiter.api.Assertions.*;

class RepositoryPreviewTest {
    private static final Instant NOW=Instant.parse("2026-01-02T03:04:05Z");
    private static final String JAR="org/example/x/1/x-1.jar";
    private static final String META="org/example/x/maven-metadata.xml";
    private final Catalog c=new Catalog(null,null,null,null,List.of(),List.of("internal"),null);
    private final Map<String,Catalog.Repo> routes=new LinkedHashMap<>();
    private final Catalog.Repo a=repo("a","local"), b=repo("b","local"), origin=repo("origin","remote");

    private Catalog.Repo repo(String name,String type,String... members){
        var r=new Catalog.Repo(name,type,"mixed","",List.of(members),false,0,0,true,1,RepoOptions.DEFAULT,"",UUID.randomUUID());
        routes.put(name,r);
        return r;
    }
    private Catalog.Repo draftGroup(String... members){
        var node=Inputs.json.valueToTree(Map.of("key","group","type","virtual","enabled",true,"offline",false,
                "includes",List.of(),"excludes",List.of(),"members",members,"revision",1));
        return draft(node,routes);
    }
    private Storage.Item file(Catalog.Repo repo,String path,String hash,long age){
        return new Storage.Item(repo.key(),path,1,hash,"","","",NOW.minusSeconds(age));
    }
    private Inventory stock(String path,Storage.Item... items){
        return new Inventory(c,path,routes,List.of(items),NOW);
    }

    @Test void identicalBytesAndChangedBytesAreDistinct(){
        repo("group","virtual","a","b");
        var reordered=draftGroup("b","a");
        for(var hash:List.of("same","different")){
            var result=stock(JAR,file(a,JAR,"same",0),file(b,JAR,hash,0)).compare("group",reordered);
            assertEquals(hash.equals("same")?Change.ROUTE:Change.CONTENT,result.change());
            assertEquals(List.of("a"),result.before().sources());
            assertEquals(List.of("b"),result.after().sources());
        }
    }

    @Test void remoteOnlyMattersIfReached(){
        repo("group","virtual","a","origin");
        var result=stock(JAR,file(a,JAR,"hash",0)).compare("group",draftGroup("origin","a"));
        assertFalse(result.before().uncertain());
        assertTrue(result.after().uncertain());
        assertEquals(Decision.REMOTE_UNKNOWN,result.after().steps().getFirst().result());
        assertEquals(List.of("a"),result.after().sources());
    }

    @Test void noRemoteLookupForInternalGroupEvenWithACachedEntry(){
        var path="internal/x/1/x-1.jar";
        var result=stock(path,file(origin,path,"stored",0)).compare("origin",origin).after();
        assertEquals(State.PRIVATE,result.state());
        assertTrue(result.sources().isEmpty());
        assertFalse(result.uncertain());
    }

    @Test void expiryMatchesDownloadBoundaryAndDoesNotExpireReleases(){
        for(long age:new long[]{119,120,121}){
            var preview=stock(META,file(origin,META,"hash",age)).compare("origin",origin).after();
            assertEquals(State.HIT,preview.state());
            assertEquals(age>=120,preview.uncertain());
            assertEquals(age>=120?Decision.EXPIRED:Decision.CACHE,preview.steps().getFirst().result());
        }
        assertFalse(stock(JAR,file(origin,JAR,"hash",100000)).compare("origin",origin).after().uncertain());
    }

    @Test void metadataCanPinASnapshotToASourceWithoutTheJar(){
        String path="org/example/x/1-SNAPSHOT/x-1-20260101.120000-1.jar";
        String metadata=ArtifactPath.parent(path)+"/maven-metadata.xml";
        repo("group","virtual","a","b");
        var comparison=stock(path,file(a,metadata,"m1",0),file(b,metadata,"m2",0),file(a,path,"jar",0))
                .compare("group",draftGroup("b","a"));
        assertEquals(Change.LOST,comparison.change());
        assertEquals(List.of(new Step("b",true,Decision.LOCAL),new Step("b",false,Decision.MISS)),comparison.after().steps());
    }

    @Test void mergedMetadataDoesNotBorrowAHashFromTheFirstSource(){
        repo("group","virtual","a","b");
        var comparison=stock(META,file(a,META,"one",0),file(b,META,"two",0)).compare("group",draftGroup("a"));
        assertEquals(State.MERGED,comparison.before().state());
        assertEquals("",comparison.before().sha256());
        assertEquals(Change.SOURCES,comparison.change());
        assertEquals("one",comparison.after().sha256());
    }

    @Test void savedRevisionAndDraftMembershipAreChecked(){
        repo("group","virtual","a");
        assertThrows(ResponseStatusException.class,()->draftGroup("a","a"));
        assertThrows(ResponseStatusException.class,()->draftGroup("group"));
        var input=Inputs.json.createObjectNode().put("key","a").put("type","local").put("enabled",true).put("offline",false);
        for(String field:List.of("members","includes","excludes"))input.putArray(field);
        input.put("revision",2);
        assertEquals(409,assertThrows(ResponseStatusException.class,()->draft(input,routes)).getStatusCode().value());
        input.put("revision",1).put("secret","should-not-be-sent");
        assertEquals(400,assertThrows(ResponseStatusException.class,()->draft(input,routes)).getStatusCode().value());
    }
}
