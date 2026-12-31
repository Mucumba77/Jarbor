package dev.jarbor.analysis;

import java.util.*;
import org.apache.maven.artifact.versioning.ComparableVersion;

import static dev.jarbor.analysis.PomModel.Edge;

/** Pure comparisons. Neither the order of exclusions nor the order of property values is significant. */
public final class MavenDiff {
    private MavenDiff(){}
    public record Property(String key,List<String> before,List<String> after){}
    public record Dependency(String change,Edge before,Edge after,List<String> fields){}
    private record Key(String group,String artifact,String type,String classifier){
        Key(Edge e){this(e.groupId(),e.artifactId(),e.type(),e.classifier());}
    }

    public static String order(String base,String target){
        int n=new ComparableVersion(target).compareTo(new ComparableVersion(base));
        return n>0?"higher":n<0?"lower":"equal";
    }

    public static List<Property> properties(Map<String,List<String>> base,Map<String,List<String>> target){
        var keys=new TreeSet<>(base.keySet());
        keys.addAll(target.keySet());
        var result=new ArrayList<Property>();
        for(String key:keys){
            var before=base.getOrDefault(key,List.of());
            var after=target.getOrDefault(key,List.of());
            if(!new HashSet<>(before).equals(new HashSet<>(after)))result.add(new Property(key,before,after));
        }
        return result;
    }

    private static Edge normalized(Edge e){
        return new Edge(e.groupId(),e.artifactId(),e.version(),e.scope(),e.type(),e.classifier(),e.optional(),
                e.managed(),e.exclusions().stream().sorted().toList());
    }

    private static Dependency pair(Edge a,Edge b){
        if(a==null)return new Dependency("added",null,b,List.of());
        if(b==null)return new Dependency("removed",a,null,List.of());
        var fields=new ArrayList<String>();
        if(!a.version().equals(b.version()))fields.add("version");
        if(!a.scope().equals(b.scope()))fields.add("scope");
        if(a.optional()!=b.optional())fields.add("optional");
        if(a.managed()!=b.managed())fields.add("managed");
        if(!a.exclusions().equals(b.exclusions()))fields.add("exclusions");
        return new Dependency(fields.isEmpty()?"unchanged":"changed",a,b,fields);
    }

    private static Map<Key,List<Edge>> group(List<Edge> edges){
        var result=new LinkedHashMap<Key,List<Edge>>();
        for(var e:edges)result.computeIfAbsent(new Key(e),k->new ArrayList<>()).add(normalized(e));
        return result;
    }

    public static List<Dependency> dependencies(List<Edge> base,List<Edge> target){
        var left=group(base);
        var right=group(target);
        var keys=new LinkedHashSet<>(left.keySet());
        keys.addAll(right.keySet());
        var result=new ArrayList<Dependency>();
        for(var key:keys){
            // Preserve duplicate declarations. Match all equal occurrences before pairing changes.
            var remaining=new ArrayList<>(right.getOrDefault(key,List.of()));
            var unmatched=new ArrayList<Edge>();
            for(var entry:left.getOrDefault(key,List.of())){
                if(remaining.remove(entry))result.add(pair(entry,entry));
                else unmatched.add(entry);
            }
            var candidates=remaining.iterator();
            for(var entry:unmatched)result.add(pair(entry,candidates.hasNext()?candidates.next():null));
            candidates.forEachRemaining(entry->result.add(pair(null,entry)));
        }
        return result;
    }
}
