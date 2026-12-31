package dev.jarbor.analysis;

import dev.jarbor.artifactmodel.MavenCoordinates;
import java.util.List;
import org.junit.jupiter.api.Test;
import static dev.jarbor.analysis.TransitiveUsage.*;
import static org.junit.jupiter.api.Assertions.*;

class TransitiveUsageTest {
    private static Link link(String name,String dependency,String scope,boolean optional,String... exclusions){
        var source=new Source("local",name+".pom","sha",new Gav("app",name,"1"),false);
        var target=new MavenCoordinates("app",dependency,"1","","jar");
        return new Link(source,new PomUsageIndex.Declaration(target,scope,optional,List.of(exclusions)));
    }
    private static final Route path=new Route(List.of(link("bridge","middle","compile",false),
            link("middle","file","runtime",false)));

    @Test void testAndProvidedCanStartButCannotExtendAChain(){
        for(String scope:List.of("compile","runtime","provided","test")){
            var edge=link("root","bridge",scope,false);
            assertTrue(path.accepts(edge));
            assertEquals(List.of("compile","runtime").contains(scope),edge.propagates());
        }
        for(String scope:List.of("import","system","unbekannt"))
            assertFalse(path.accepts(link("root","bridge",scope,false)));
    }
    @Test void optionalStartsAChainButIsNeverPassedOn(){
        var edge=link("root","bridge","compile",true);
        assertTrue(path.accepts(edge));
        assertFalse(edge.propagates());
        assertTrue(path.prepend(edge).links().getFirst().step().optional());
    }
    @Test void cyclesIncludeTheOriginalTargetAndAllIntermediateModules(){
        for(String name:List.of("bridge","middle","file"))
            assertFalse(path.accepts(link(name,"bridge","compile",false)));
    }
    @Test void exclusionsReferToDescendantsOnly(){
        for(String rule:List.of("app:middle","app:file","*:middle","app:*","*:*"))
            assertFalse(path.accepts(link("root","bridge","compile",false,rule)));
        assertTrue(path.accepts(link("root","bridge","compile",false,"other:middle","app:bridge")));
    }
    @Test void locallyManagedOptionalAndExclusionsSurviveIndexing(){
        String dep="<dependency>"+PomUsageIndexTest.EDGE;
        var result=PomUsageIndexTest.parse("<dependencyManagement><dependencies>"+dep+
                "<version>1.2</version><optional>true</optional><exclusions><exclusion><groupId>app</groupId>"+
                "<artifactId>*</artifactId></exclusion></exclusions></dependency></dependencies></dependencyManagement>"+
                "<dependencies>"+dep+"</dependency></dependencies>");
        var entry=result.entries().getFirst();
        assertTrue(entry.optional());
        assertEquals(List.of("app:*"),entry.exclusions());
    }
}
