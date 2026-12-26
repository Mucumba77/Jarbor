package dev.depot;

import java.sql.SQLException;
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

    private final Catalog c;
    private final String visible;
    private final List<Object> visibility;
    private final MavenCoordinates file;
    private final String exact;
    private int remaining=EDGES;
    private int bytesLeft=8*1024*1024;
    private boolean truncated;

    TransitiveUsage(Catalog c,String visible,List<Object> visibility,MavenCoordinates file){
        this.c=c;
        this.visible=visible;
        this.visibility=List.copyOf(visibility);
        this.file=file;
        this.exact=Catalog.json.valueToTree(List.of(Map.of("target",file))).toString();
    }

    // Use the reverse GIN index to select candidates before expanding JSON. A module descriptor
    // governs all its classifiers. Only the final dependency must match the complete file identity.
    private List<Link> incoming(List<Gav> modules){
        boolean first=modules.isEmpty();
        var args=new ArrayList<Object>();
        args.add(exact);
        args.addAll(visibility);
        var conditions=new StringJoiner(" or ","(",")");
        var matches=new StringJoiner(" or ","(",")");
        List<?> targets=first?List.of(file):modules;
        for(var target:targets){
            conditions.add("usage_edges @> ?::jsonb");
            args.add(Catalog.json.valueToTree(List.of(Map.of("target",target))).toString());
            matches.add("e.edge->'target' @> ?::jsonb");
        }
        for(var target:targets)args.add(Catalog.json.valueToTree(target).toString());
        args.add(remaining+1);
        String sql="""
                select p.repo,p.path,p.sha256,p.maven->>'groupId',p.maven->>'artifactId',p.maven->>'version',
                       p.direct,e.edge::text
                from (select repo,path,sha256,maven,usage_edges,usage_edges @> ?::jsonb as direct
                """+visible+" and usage_format=2 and usage_edges is not null and "+conditions+"""
                ) p cross join lateral jsonb_array_elements(p.usage_edges) with ordinality as e(edge,ord)
                where
                """+matches+" order by p.repo,p.path,e.ord limit ?";
        // A single declaration may contain 100 long exclusions. Stream the rows in this
        // transaction instead of letting JDBC buffer the full edge limit before decoding.
        return c.db.query(sql,ps->{
            ps.setFetchSize(16);
            for(int i=0;i<args.size();i++)ps.setObject(i+1,args.get(i));
        },r->{
            var result=new ArrayList<Link>();
            while(r.next()){
                byte[] json=r.getBytes(8);
                bytesLeft-=json.length;
                if(remaining==0||bytesLeft<0){
                    remaining=0;
                    truncated=true;
                    break;
                }
                remaining--;
                var source=new Source(r.getString(1),r.getString(2),r.getString(3),
                        new Gav(r.getString(4),r.getString(5),r.getString(6)),r.getBoolean(7));
                try{
                    result.add(new Link(source,Catalog.json.readValue(json,PomUsageIndex.Declaration.class)));
                }catch(java.io.IOException ex){throw new SQLException("POM-Index nicht lesbar",ex);}
            }
            return result;
        });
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
