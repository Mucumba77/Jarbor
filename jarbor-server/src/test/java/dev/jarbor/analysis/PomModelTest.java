package dev.jarbor.analysis;

import dev.jarbor.artifactmodel.MavenCoordinates;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

import static org.junit.jupiter.api.Assertions.*;

class PomModelTest {
    private static final MavenCoordinates SOURCE=MavenCoordinates.of("org/example/site/2/site-2.pom");
    private static PomModel parse(String xml){
        return PomModel.read(xml.getBytes(StandardCharsets.UTF_8),SOURCE);
    }
    private static String wrap(String declarations){
        return "<project><dependencies>"+declarations+"</dependencies></project>";
    }
    private static void rejection(int status,String xml){
        assertEquals(status,assertThrows(ResponseStatusException.class,()->parse(xml)).getStatusCode().value());
    }

    @Test void declaredModelKeepsScopesAndUsesLocalValuesOnly(){
        var model=parse("""
            <project xmlns="http://maven.apache.org/POM/4.0.0">
              <parent><groupId>org.parent</groupId><version>3</version></parent>
              <properties><api.version>${project.version}.5</api.version></properties>
              <dependencyManagement><dependencies>
                <dependency><groupId>org.parent</groupId><artifactId>api</artifactId>
                  <version>${api.version}</version><scope>provided</scope></dependency>
                <dependency><artifactId>platform</artifactId><scope>import</scope><type>pom</type></dependency>
              </dependencies></dependencyManagement>
              <dependencies>
                <dependency><groupId>${project.groupId}</groupId><artifactId>api</artifactId>
                  <optional>true</optional><exclusions><exclusion>
                    <groupId>${project.parent.groupId}</groupId><artifactId>old</artifactId>
                  </exclusion></exclusions></dependency>
                <dependency><groupId>org.parent</groupId><artifactId>api</artifactId>
                  <version>4</version><scope>test</scope></dependency>
                <dependency><groupId>org.parent</groupId><artifactId>api</artifactId>
                  <classifier>sources</classifier></dependency>
              </dependencies>
              <profiles><profile><dependencies><dependency/></dependencies></profile></profiles>
              <build><plugins><plugin><dependencies><dependency/></dependencies></plugin></plugins></build>
            </project>""");
        assertEquals(3,model.dependencies().size());
        var first=model.dependencies().getFirst();
        assertTrue(first.optional()&&first.managed());
        assertEquals("3.5",first.version());
        assertEquals("provided",first.scope());
        assertEquals("org.parent:old",first.exclusions().getFirst());
        var second=model.dependencies().get(1);
        assertEquals("4",second.version());
        assertFalse(second.managed());
        assertEquals("test",second.scope());
        var last=model.dependencies().getLast();
        assertEquals("",last.version());
        assertEquals("compile",last.scope());
        assertEquals(4,model.notes().size());
    }

    @Test void keepsUnknownExpressionsAndCyclesWithoutLoadingSystemProperties(){
        var model=parse("""
            <project><properties><a>${b}</a><b>${a}</b></properties>
              <dependencies><dependency>
                <groupId>${user.home}</groupId><artifactId>${env.PATH}</artifactId><version>${a}</version>
              </dependency></dependencies>
            </project>""");
        var edge=model.dependencies().getFirst();
        assertEquals("${user.home}",edge.groupId());
        assertEquals("${env.PATH}",edge.artifactId());
        assertTrue(edge.version().startsWith("${"));
        assertEquals(1,model.notes().size());
    }

    @Test void rejectsUntrustedXmlAndIgnoresForeignNames(){
        rejection(400,"<!DOCTYPE project [<!ENTITY x 'example'>]><project>&x;</project>");
        rejection(400,"<project>");
        rejection(400,"<project xmlns='urn:unknown'/>");
        rejection(400,"<project>"+"<d>".repeat(65)+"</d>".repeat(65)+"</project>");
        assertTrue(parse(wrap("<x:dependency xmlns:x='urn:other'/>")).dependencies().isEmpty());
    }

    @Test void limitsSizeStructureAndExpansion(){
        assertEquals(250,parse(wrap("<dependency/>".repeat(250))).dependencies().size());
        rejection(413,wrap("<dependency/>".repeat(251)));
        rejection(413,"<project/>"+" ".repeat(PomModel.MAX_BYTES));
        rejection(413,wrap(("<dependency><exclusions>"+"<exclusion/>".repeat(100)
                +"</exclusions></dependency>").repeat(21)));
        rejection(413,"<project><properties><x>"+"a".repeat(520)+"</x></properties>"
                +"<dependencies><dependency><version>${x}${x}</version></dependency></dependencies></project>");
    }
}
