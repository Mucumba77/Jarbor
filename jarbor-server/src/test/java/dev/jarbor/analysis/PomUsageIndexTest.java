package dev.jarbor.analysis;

import dev.jarbor.artifactmodel.MavenCoordinates;
import java.nio.charset.StandardCharsets;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class PomUsageIndexTest {
    private static MavenCoordinates match(String type,String classifier,String version){
        return PomUsageIndex.target(new PomModel.Edge("io.team","tool",version,"runtime",type,classifier,
                false,false,List.of()));
    }
    private static MavenCoordinates jar(String classifier){
        return new MavenCoordinates("io.team","tool","1.2",classifier,"jar");
    }
    @Test void classifierAndTypeArePartOfTheMatch(){
        assertEquals(jar("tests"),match("test-jar","","1.2"));
        assertEquals(jar("linux"),match("test-jar","linux","1.2"));
        assertEquals(jar("sources"),match("java-source","","1.2"));
        assertEquals(jar("javadoc"),match("javadoc","","1.2"));
        assertEquals(jar("client"),match("ejb-client","","1.2"));
        assertEquals(jar(""),match("maven-plugin","","1.2"));
        assertNotEquals(jar(""),match("war","","1.2"));
        assertNotEquals(jar(""),match("jar","","1.20"));
    }

    @Test void unknownAndDynamicVersionsAreNotExactReferences(){
        for(String v:List.of("","LATEST","RELEASE","[1.2,2)","(,1.2]","1.2-${revision}"))
            assertNull(match("jar","",v));
        assertNull(match("jar","${os}","1.2"));
        assertEquals("1.2-SNAPSHOT",match("jar","","1.2-SNAPSHOT").version());
    }

    static PomUsageIndex.Result parse(String body){
        return PomUsageIndex.declarations(PomModel.read(("<project>"+body+"</project>").getBytes(StandardCharsets.UTF_8),
                new MavenCoordinates("de.app","demo","2","","pom")));
    }
    static final String EDGE="<groupId>io.team</groupId><artifactId>tool</artifactId>";
    @Test void usesLocalManagementAndPropertiesButSkipsUnusedManagement(){
        String setup="<properties><v>1.2</v></properties><dependencyManagement><dependencies>"
                +"<dependency>"+EDGE+"<version>${v}</version></dependency></dependencies></dependencyManagement>";
        assertTrue(parse(setup).entries().isEmpty());
        var result=parse(setup+"<dependencies><dependency>"+EDGE+"</dependency></dependencies>");
        assertEquals("ok",result.state());
        assertEquals(List.of(new PomUsageIndex.Declaration(jar(""),"compile",false,List.of())),result.entries());
    }
    @Test void partialModelKeepsKnownEdgesAndDistinctScopes(){
        String versioned=EDGE+"<version>1.2</version>";
        String dep="<dependency>"+versioned+"</dependency>";
        var result=parse("<dependencies>"+dep+dep+"<dependency>"+EDGE+"</dependency>"
                +"<dependency>"+versioned+"<scope>test</scope><optional>true</optional></dependency></dependencies>");
        assertEquals("partial",result.state());
        assertEquals(List.of("compile","test"),result.entries().stream().map(PomUsageIndex.Declaration::scope).toList());
    }
    @Test void inactiveProfilesAndExternalParentsMarkCoveragePartial(){
        var result=parse("<parent><artifactId>common</artifactId></parent><profiles><profile><dependencies>"
                +"<dependency>"+EDGE+"<version>1.2</version></dependency></dependencies></profile></profiles>");
        assertEquals("partial",result.state());
        assertTrue(result.entries().isEmpty());
    }
}
