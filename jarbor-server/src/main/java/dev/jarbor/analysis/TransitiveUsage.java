package dev.jarbor.analysis;

import dev.jarbor.shared.Inputs;
import dev.jarbor.artifacts.ArtifactUsageIndex;
import dev.jarbor.artifactmodel.MavenCoordinates;
import dev.jarbor.repositories.PathVisibility;
import java.util.*;

/** Reverse traversal of visible POM declarations. No remote fetch or Maven version mediation. */
final class TransitiveUsage {
    static final int DEPTH=8;
    private static final int MODULES=2048, EDGES=8192, VISITS=32768, BATCH=32;
    record Step(String repo,String path,String sha256,String groupId,String artifactId,String version,
                String scope,boolean optional,String extension,String classifier){}
    record Chain(List<Step> steps){}
    record Page(int count,boolean truncated,List<Chain> rows){}
    record Gav(String groupId,String artifactId,String version){
        static Gav of(MavenCoordinates c){return new Gav(c.groupId(),c.artifactId(),c.version());}
        String label(){return groupId+":"+artifactId+":"+version;}
    }
    record Source(String repo,String path,String sha256,Gav gav,boolean direct){}
    record Link(Source source,PomUsageIndex.Declaration edge,Set<String> exclusions){
        Link(Source source,PomUsageIndex.Declaration edge){
            this(source,edge,Set.copyOf(edge.exclusions()));
        }
        boolean excludes(Gav child){
            if(exclusions.isEmpty())return false;
            return exclusions.contains("*:*") || exclusions.contains("*:"+child.artifactId())
                    || exclusions.contains(child.groupId()+":*")
                    || exclusions.contains(child.groupId()+":"+child.artifactId());
        }
        Step step(){
            Gav g=source.gav();
            return new Step(source.repo(),source.path(),source.sha256(),g.groupId(),g.artifactId(),g.version(),
                    edge.scope(),edge.optional(),edge.target().extension(),edge.target().classifier());
        }
        boolean propagates(){
            return !edge.optional() && ("compile".equals(edge.scope())||"runtime".equals(edge.scope()));
        }
    }

    // Keep alternative routes: an upstream exclusion can invalidate only the shortest one.
    record Route(List<Link> links){
        Gav head(){return links.getFirst().source().gav();}
        boolean accepts(Link parent){
            Gav from=parent.source().gav();
            if(from.equals(head()))return false;
            for(Link link:links){
                Gav downstream=Gav.of(link.edge().target());
                if(from.equals(downstream)||parent.excludes(downstream))return false;
            }
            return Set.of("compile","runtime","provided","test").contains(parent.edge().scope());
        }
        Route prepend(Link parent){
            var path=new ArrayList<Link>(links.size()+1);
            path.add(parent);
            path.addAll(links);
            return new Route(path);
        }
    }

    private final ArtifactUsageIndex index;
    private final List<PathVisibility> paths;
    private final MavenCoordinates file;
    private int remaining=EDGES;
    private int bytesLeft=8*1024*1024;
    private boolean truncated;

    TransitiveUsage(ArtifactUsageIndex index,List<PathVisibility> paths,MavenCoordinates file){
        this.index=index;
        this.paths=paths;
        this.file=file;
    }

    // Only the final dependency must match the complete file identity. Subsequent steps use module coordinates.
    private List<Link> incoming(List<Gav> modules){
        var targets=modules.stream().map(g->new ArtifactUsageIndex.Module(g.groupId(),g.artifactId(),g.version())).toList();
        var result=new ArrayList<Link>();
        try(var stream=index.incoming(paths,file,targets,remaining+1)){
            var rows=stream.iterator();
            while(rows.hasNext()){
                var row=rows.next();
                byte[] json=row.json();
                bytesLeft-=json.length;
                if(remaining==0||bytesLeft<0){
                    remaining=0;
                    truncated=true;
                    break;
                }
                remaining--;
                var source=new Source(row.repo(),row.path(),row.sha256(),
                        new Gav(row.groupId(),row.artifactId(),row.version()),row.direct());
                result.add(new Link(source,Inputs.json.readValue(json,PomUsageIndex.Declaration.class)));
            }
        }catch(tools.jackson.core.JacksonException ex){
            throw new IllegalStateException("POM-Index nicht lesbar.");
        }
        return result;
    }

    Page find(String term,int offset,int size){
        var current=new ArrayList<Route>();
        for(Link link:incoming(List.of())){
            if(link.propagates()&&!link.source().gav().equals(Gav.of(file)))current.add(new Route(List.of(link)));
        }
        var hits=new TreeMap<Source,Route>(Comparator.comparing(Source::repo).thenComparing(Source::path));
        var reverse=new HashMap<Gav,List<Link>>();
        int visits=0;
        traversal:while(!current.isEmpty()){
            var missing=new LinkedHashSet<Gav>();
            for(Route route:current){
                if(!reverse.containsKey(route.head())&&reverse.size()+missing.size()<MODULES)missing.add(route.head());
            }
            var keys=new ArrayList<>(missing);
            for(int i=0;i<keys.size()&&remaining>0;i+=BATCH){
                var batch=keys.subList(i,Math.min(i+BATCH,keys.size()));
                for(Gav g:batch)reverse.put(g,new ArrayList<>());
                for(Link parent:incoming(batch))reverse.get(Gav.of(parent.edge().target())).add(parent);
            }
            var next=new ArrayList<Route>();
            for(Route route:current){
                var incoming=reverse.get(route.head());
                if(incoming==null){truncated=true;continue;}
                for(Link parent:incoming){
                    if(++visits>VISITS){truncated=true;break traversal;}
                    if(!route.accepts(parent))continue;
                    if(route.links().size()>=DEPTH){truncated=true;continue;}
                    var path=route.prepend(parent);
                    var root=parent.source();
                    if(!root.direct() && (term.isEmpty()||
                            (root.repo()+"/"+root.path()+" "+root.gav().label()).toLowerCase(Locale.ROOT).contains(term)))
                        hits.putIfAbsent(root,path);
                    if(parent.propagates())next.add(path);
                }
            }
            current=next;
        }
        var rows=hits.values().stream().skip(offset).limit(size)
                .map(route->new Chain(route.links().stream().map(Link::step).toList())).toList();
        return new Page(hits.size(),truncated,rows);
    }
}
