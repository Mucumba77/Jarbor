package dev.jarbor.maven;

import dev.jarbor.shared.Inputs;
import dev.jarbor.artifactmodel.ArtifactPath;
import dev.jarbor.artifacts.Storage;
import dev.jarbor.artifacts.MavenXml;
import dev.jarbor.identity.Access;
import dev.jarbor.identity.Rights;
import dev.jarbor.repositories.Catalog;
import dev.jarbor.repositories.RepoOptions;
import java.net.URI;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.nio.file.*;
import java.io.*;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static java.nio.charset.StandardCharsets.UTF_8;

class ResolverTest {
    private static final Rights READ=new Rights("read",List.of());
    private static final String POM="org/example/demo/1/demo-1.pom";
    private final Catalog.Repo repo=new Catalog.Repo("test","remote","mixed","https://example.org/",List.of(),false,0,0,true,1,RepoOptions.DEFAULT,"",UUID.randomUUID());
    private final Catalog catalog=new Catalog(null,null,null,null,List.of("example.org"),List.of("com.firma"),null);
    private final Storage storage=mock(Storage.class);

    @Test void virtualLookupUsesCatalogPriorityAndPhysicalLookupNeedsNoMembershipRead() throws Exception {
        var target=new Catalog.Repo("group","virtual","mixed","",List.of("z","a"),false,0,0,true,1,RepoOptions.DEFAULT,"",UUID.randomUUID());
        var local=target.members().stream().map(key->new Catalog.Repo(key,"local","mixed","",List.of(),
                false,0,0,true,1,RepoOptions.DEFAULT,"",UUID.randomUUID())).toList();
        var routes=mock(Catalog.class);
        var resolver=new Resolver(storage,routes);
        var first=new Storage.Item("z",POM,1,"a","b","c","d",Instant.now());
        var last=new Storage.Item("a",POM,1,"e","f","g","h",Instant.now());
        when(storage.find("z",POM)).thenReturn(first,first,null,null);
        when(storage.find("a",POM)).thenReturn(last).thenReturn(null);
        assertEquals(first,resolver.resolve(local.getFirst(),POM,"qa",READ).item());
        verifyNoInteractions(routes);
        when(routes.members(target,READ)).thenReturn(local);
        assertEquals(first,resolver.resolve(target,POM,"qa",READ).item());
        verify(storage,never()).find("a",POM);
        assertEquals(last,resolver.resolve(target,POM,"qa",READ).item());
        assertNull(resolver.cached(target,POM,READ));
        verify(routes,times(3)).members(target,READ);
        verifyNoMoreInteractions(routes);
    }

    @Test void hiddenRemoteNeverTriggersTransfer(){
        var elsewhere=new Rights.Rule(UUID.randomUUID(),"group","team","libs","","read");
        var resolver=new Resolver(storage,catalog){
            @Override Storage.Item fetch(URI uri,Catalog.Repo source,String path){
                throw new AssertionError("Hidden repository triggered a transfer");
            }
        };
        var ex=assertThrows(ResponseStatusException.class,()->resolver.resolve(repo,"org/demo/1/demo.jar","test",
                new Rights("scoped",List.of(elsewhere))));
        assertEquals(404,ex.getStatusCode().value());
        verifyNoInteractions(storage);
    }

    @Test void simultaneousMissUsesOneTransfer() throws Exception {
        var calls=new AtomicInteger();
        var record=new AtomicReference<Storage.Item>();
        var resolver=new Resolver(storage,catalog){
            @Override Storage.Item fetch(URI uri,Catalog.Repo source,String path) {
                calls.incrementAndGet();
                return new Storage.Item(source.key(),path,5,"a","b","c","d",Instant.now());
            }
        };
        when(storage.find("test",POM)).thenAnswer(i->record.get());
        doAnswer(i->{record.set(i.getArgument(0));return null;}).when(storage).cache(any(),eq(repo),anyString());
        var gate=new CyclicBarrier(50);
        var outcomes=new ConcurrentLinkedQueue<String>();
        var user=new Access.User("test","read","","",READ,null,null);
        try(var exec=Executors.newVirtualThreadPerTaskExecutor()){
            var results=new ArrayList<Future<Resolver.Hit>>();
            for(int i=0;i<50;i++) results.add(exec.submit(()->{
                gate.await(10,TimeUnit.SECONDS);
                var trace=new Resolution(user,"GET",repo.key(),POM,"");
                var hit=resolver.resolve(repo,POM,"test",false,READ,trace);
                trace.selected(hit,hit.item().sha256());
                outcomes.add(trace.outcome(200));
                return hit;
            }));
            for(var result:results) assertEquals(POM,result.get(10,TimeUnit.SECONDS).item().path());
        }
        assertEquals(1,calls.get());
        assertEquals(1,Collections.frequency(outcomes,"REMOTE"));
        assertEquals(49,Collections.frequency(outcomes,"CACHE"));
    }

    @Test void privateGroupsAndNegativeCache() {
        var calls=new AtomicInteger();
        var resolver=new Resolver(storage,catalog){
            @Override Storage.Item fetch(URI uri,Catalog.Repo source,String path){
                calls.incrementAndGet();
                return null;
            }
        };
        for(String suffix:List.of("demo.jar","demo.jar.sha1","maven-metadata.xml")){
            assertThrows(ResponseStatusException.class,()->resolver.resolve(repo,"com/firma/"+suffix,"qa",READ));
        }
        assertEquals(0,calls.get());
        for(int i=0;i<3;i++){
            var ex=assertThrows(ResponseStatusException.class,()->resolver.resolve(repo,"com/firmabc/demo.jar","qa",READ));
            assertEquals(404,ex.getStatusCode().value());
        }
        assertEquals(1,calls.get());
    }

    @Test void failedTransferDoesNotBecomeMissing(){
        var calls=new AtomicInteger();
        var resolver=new Resolver(storage,catalog){
            @Override Storage.Item fetch(URI uri,Catalog.Repo source,String path) throws IOException {
                calls.incrementAndGet();
                throw new IOException("unavailable");
            }
        };
        for(int i=0;i<2;i++){
            var ex=assertThrows(ResponseStatusException.class,()->resolver.resolve(repo,POM,"qa",READ));
            assertEquals(502,ex.getStatusCode().value());
        }
        assertEquals(4,calls.get(),"Beide Aufrufe müssen jeweils einen neuen Versuch auslösen");
    }

    @Test void classifyVersionSegment(){
        assertFalse(ArtifactPath.snapshot("com/firma/name-SNAPSHOT/1.0/name-SNAPSHOT-1.0.jar"));
        assertTrue(ArtifactPath.snapshot("com/firma/demo/1-SNAPSHOT/maven-metadata.xml"));
        assertTrue(ArtifactPath.snapshot("com/firma/demo/1-SNAPSHOT/demo-1-20260101.120000-1.jar"));
    }

    @Test void interruptedFileNotPublished(@TempDir Path temp) throws Exception {
        var store=new Storage(null,null,catalog,temp,event->{});
        assertThrows(EOFException.class,()->store.store(repo,POM,new ByteArrayInputStream(new byte[4]),32,Map.of()));
        try(var files=Files.list(temp.resolve("objects"))){assertTrue(files.findAny().isEmpty());}
    }

    @Test void mergedMetadataUsesMavenVersionOrder() throws Exception {
        var pattern="<metadata><groupId>com.firma</groupId><artifactId>demo</artifactId>"+
                "<versioning><versions><version>%s</version></versions></versioning></metadata>";
        var bytes=MavenXml.merge(List.of("1.10","1.9","1.11-SNAPSHOT","1.10").stream()
                .map(v->pattern.formatted(v).getBytes(UTF_8)).toList());
        var versions=MavenXml.parse(bytes).getVersioning();
        assertEquals("1.10",versions.getRelease());
        assertEquals("1.11-SNAPSHOT",versions.getLatest());
        assertEquals(List.of("1.9","1.10","1.11-SNAPSHOT"),versions.getVersions());
    }

    @Test void allowedSourcesOnly(){
        assertThrows(ResponseStatusException.class,()->catalog.endpoint("http://example.org/"));
        assertThrows(ResponseStatusException.class,()->catalog.endpoint("https://example.net/"));
        assertEquals("example.org",catalog.endpoint("https://example.org/").getHost());
    }

    @Test void retryAndGroupBoundaries(){
        assertEquals(2000L,Resolver.retryAfter("2"));
        assertTrue(Resolver.retryAfter("9999999999")>2000);
        assertTrue(Resolver.retryAfter("Fri, 31 Dec 9999 23:59:59 GMT")>2000);
        assertEquals(-1L,Resolver.retryAfter("invalid"));
        var options=RepoOptions.parse(Inputs.json.valueToTree(Map.of("includes",List.of("org.team"),
                "excludes",List.of("org.team.private"),"snapshotSeconds",21)),true);
        assertTrue(options.accepts("org/team/module/demo.jar"));
        assertFalse(options.accepts("org/team2/module/demo.jar"));
        assertFalse(options.accepts("org/team/private/demo.jar"));
        assertEquals(120,options.metadataSeconds());
        assertEquals(21,options.snapshotSeconds());
    }

    @Test void unrelatedMetadataCannotBeCombined(){
        byte[] left="<metadata><groupId>com.firma</groupId></metadata>".getBytes(UTF_8);
        byte[] right="<metadata><groupId>org.other</groupId></metadata>".getBytes(UTF_8);
        assertThrows(ResponseStatusException.class,()->MavenXml.merge(List.of(left,right)));
    }

    @Test void endpointRejectsCredentialsAndUnlistedPorts(){
        for(String url:List.of("https://user@example.org/", "https://example.org:8443/",
                "https://example.org/../", "https://example.org/repo?secret=1", "https://example.org/%2F"))
            assertThrows(ResponseStatusException.class,()->catalog.endpoint(url));
    }
}
