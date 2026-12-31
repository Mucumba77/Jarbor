package dev.jarbor.analysis;

import dev.jarbor.shared.Inputs;
import java.util.*;
import org.eclipse.aether.artifact.DefaultArtifact;
import org.eclipse.aether.graph.*;
import org.eclipse.aether.util.graph.transformer.ConflictResolver;
import org.eclipse.aether.util.version.GenericVersionScheme;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;
import static org.junit.jupiter.api.Assertions.*;

class DependencyGraphTest {
    private static DefaultDependencyNode node(String name,String version,String scope,DependencyNode... children){
        var n=new DefaultDependencyNode(new Dependency(new DefaultArtifact("org.qa",name,"jar",version),scope));
        n.setChildren(List.of(children));
        return n;
    }
    private static DependencyGraph graph(String scope,DependencyNode... children){
        return DependencyGraph.project(node("project","1","compile",children),scope,List.of("profil"),
                a->new MavenResolution.Pom("libs",a.getArtifactId()+".pom","a".repeat(64),
                        a.getGroupId(),a.getArtifactId(),a.getVersion()));
    }
    @Test void graphHasOnlyOnePhysicalInput(){
        var body=Inputs.json.createObjectNode();
        var project=body.putObject("project").put("repo","libs").put("path","org/demo/1/demo-1.pom")
                .put("sha256","1".repeat(64));
        assertNull(MavenResolution.parse(body,true).target());
        assertThrows(ResponseStatusException.class,()->MavenResolution.parse(body));
        body.set("target",project);
        assertThrows(ResponseStatusException.class,()->MavenResolution.parse(body,true));
        assertFalse(Inputs.json.valueToTree(MavenResolution.Report.failed("issue")).has("graph"));
    }

    @Test void winnerOnLaterBranchCanHaveAnExcludedParent(){
        var old=node("lib","1","test");
        var chosen=node("lib","2","compile");
        old.setData(ConflictResolver.NODE_DATA_WINNER,chosen);
        var g=graph("runtime",node("omit","1","test"),node("left","1","test",old),node("right","1","compile",chosen));
        assertEquals(2,g.dependencyCount());
        assertEquals(1,g.conflictCount());
        assertEquals(List.of("context","selected","conflict","selected"),g.nodes().stream().map(DependencyGraph.Node::state).toList());
        assertEquals(4,g.nodes().get(2).winnerId());
        assertEquals(1,g.nodes().get(2).parentId());
        assertEquals(2,g.nodes().get(3).parentId());
    }

    @Test void rangeCandidatesAreOneDeclarationEvenIfAnotherPathWins()throws Exception{
        var first=node("lib","1","compile");
        var second=node("lib","2","compile");
        var range=new GenericVersionScheme().parseVersionConstraint("[1,3)");
        first.setVersionConstraint(range);
        second.setVersionConstraint(range);
        first.setData(ConflictResolver.NODE_DATA_WINNER,second);
        var g=graph("all",first,second);
        assertEquals(0,g.conflictCount());
        assertEquals(1,g.nodes().size());
        assertEquals("[1,3)",g.nodes().getFirst().constraint());
        var direct=node("lib","2","compile");
        first.setData(ConflictResolver.NODE_DATA_WINNER,direct);
        second.setData(ConflictResolver.NODE_DATA_WINNER,direct);
        var h=graph("all",direct,node("mid","1","compile",first,second));
        assertEquals(0,h.conflictCount());
        assertEquals(3,h.nodes().size());
        assertEquals("duplicate",h.nodes().getLast().state());
        assertEquals(1,h.nodes().getLast().winnerId());
    }

    @Test void sharedSubtreeHasOneExpansionAndOneReference(){
        var shared=node("common","1","compile",node("leaf","1","compile"));
        var g=graph("all",node("left","1","compile",shared),node("right","1","compile",shared));
        assertEquals(4,g.dependencyCount());
        assertEquals(5,g.nodes().size());
        assertEquals(3,g.nodes().get(3).winnerId());
        assertEquals(3,g.nodes().getLast().parentId());
        assertEquals(0,g.conflictCount());
    }

    @Test void unresolvedWinnerProducesNoPartialGraph(){
        var old=node("lib","1","compile");
        old.setData(ConflictResolver.NODE_DATA_WINNER,node("lib","2","compile"));
        var g=graph("all",old);
        assertEquals("incomplete",g.status());
        assertTrue(g.nodes().isEmpty());
        assertFalse(g.issues().isEmpty());
    }

    @Test void repeatedNodesCountAgainstLimit(){
        var leaf=node("lib","1","compile");
        var root=node("project","1","compile");
        root.setChildren(Collections.nCopies(20001,leaf));
        var g=DependencyGraph.project(root,"all",List.of(),a->fail("limit must precede projection"));
        assertEquals("incomplete",g.status());
        assertTrue(g.nodes().isEmpty());
    }
}
