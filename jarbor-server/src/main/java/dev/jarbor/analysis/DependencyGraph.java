package dev.jarbor.analysis;

import dev.jarbor.analysis.MavenResolution.Pom;
import java.util.*;
import java.util.function.Function;
import org.eclipse.aether.artifact.Artifact;
import org.eclipse.aether.graph.DependencyNode;
import org.eclipse.aether.util.filter.DependencyFilterUtils;
import org.eclipse.aether.util.graph.manager.DependencyManagerUtils;
import org.eclipse.aether.util.graph.transformer.ConflictResolver;

/** Flat, response-local references keep shared paths finite and avoid recursive JSON. */
record DependencyGraph(String status,List<String> issues,List<String> activeProfiles,List<Node> nodes,
                       int dependencyCount,int conflictCount,int managedCount) {
    record Node(int id,int parentId,String groupId,String artifactId,String version,String extension,
                String classifier,String scope,boolean optional,Pom pom,String state,Integer winnerId,
                String managedFrom,String constraint){}
    private record Edge(int parent,DependencyNode node,DependencyNode winner){}

    static DependencyGraph failed(List<String> issues){
        return new DependencyGraph("incomplete",issues,List.of(),List.of(),0,0,0);
    }

    static DependencyGraph project(DependencyNode root,String scope,List<String> profiles,Function<Artifact,Pom> source){
        var accepted=DependencyFilterUtils.classpathFilter(scope);
        var index=new IdentityHashMap<DependencyNode,Integer>();
        var edges=new ArrayList<Edge>();
        var selected=new BitSet();
        int visited=0;
        edges.add(new Edge(-1,root,null));
        index.put(root,0);
        // Maven sometimes retains several references to one child. Expand it only once.
        for(int i=0;i<edges.size();i++){
            var parent=edges.get(i);
            if(parent.winner()!=null)continue;
            for(var node:parent.node().getChildren()){
                if(++visited>20000)return failed(List.of("Der Abhängigkeitsgraph ist zu groß."));
                var winner=(DependencyNode)node.getData().get(ConflictResolver.NODE_DATA_WINNER);
                // FULL exposes each available version of a range on the same path. Only the
                // candidate matching Maven's choice represents that dependency declaration.
                var constraint=node.getVersionConstraint();
                if(winner!=null&&constraint!=null&&constraint.getRange()!=null
                        &&!node.getArtifact().getVersion().equals(winner.getArtifact().getVersion()))continue;
                if(winner==null){
                    if(index.putIfAbsent(node,edges.size())!=null)winner=node;
                    else if(scope.equals("all")||accepted.accept(node,List.of()))selected.set(edges.size());
                }
                edges.add(new Edge(i,node,winner));
            }
        }

        // Resolve forward winner references first. Filter on the effective winner, then keep
        // ancestors as path context even when their own scope is excluded.
        var visible=(BitSet)selected.clone();
        for(int i=edges.size()-1;i>0;i--){
            var edge=edges.get(i);
            if(edge.winner()!=null){
                var winner=index.get(edge.winner());
                if(winner==null||winner==0)return failed(List.of("Die Versionsauswahl ist nicht vollständig nachvollziehbar."));
                if(selected.get(winner))visible.set(i);
            }
            if(visible.get(i))visible.set(edge.parent());
        }
        int[] ids=new int[edges.size()];
        int count=0,conflicts=0,managed=0;
        for(int i=1;i<edges.size();i++)if(visible.get(i))ids[i]=++count;
        var nodes=new ArrayList<Node>(count);
        for(int i=1;i<edges.size();i++){
            if(!visible.get(i))continue;
            var edge=edges.get(i);
            var node=edge.node();
            var a=node.getArtifact();
            var dep=node.getDependency();
            String state=selected.get(i)?"selected":"context";
            Integer winnerId=null;
            if(edge.winner()!=null){
                winnerId=ids[index.get(edge.winner())];
                state=a.getVersion().equals(edge.winner().getArtifact().getVersion())?"duplicate":"conflict";
                if(state.equals("conflict"))conflicts++;
            }
            var vc=node.getVersionConstraint();
            String range=vc!=null&&vc.getRange()!=null?vc.toString():null;
            String before=DependencyManagerUtils.getPremanagedVersion(node);
            if(Objects.equals(before,range==null?a.getVersion():range))before=null;
            if(before!=null)managed++;
            nodes.add(new Node(ids[i],ids[edge.parent()],a.getGroupId(),a.getArtifactId(),a.getVersion(),
                    a.getExtension(),a.getClassifier(),dep.getScope(),dep.isOptional(),source.apply(a),state,
                    winnerId,before,range));
        }
        return new DependencyGraph("complete",List.of(),profiles,nodes,selected.cardinality(),conflicts,managed);
    }
}
