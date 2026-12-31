package dev.jarbor.analysis;

import dev.jarbor.builds.Builds;
import dev.jarbor.identity.IdentityAccess;
import dev.jarbor.artifacts.ArtifactUsageIndex;
import dev.jarbor.artifactmodel.MavenCoordinates;
import dev.jarbor.repositories.PathVisibility;
import dev.jarbor.artifacts.Storage;
import dev.jarbor.identity.Access;
import dev.jarbor.repositories.Catalog;
import tools.jackson.databind.JsonNode;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import static dev.jarbor.shared.Inputs.require;
import static dev.jarbor.analysis.MavenResolution.*;
import static org.springframework.http.HttpStatus.*;
import static org.springframework.transaction.TransactionDefinition.ISOLATION_REPEATABLE_READ;

/** Compare selected effective models with one physical file. No change is authorised by this report. */
@Service
class ArtifactImpact {
    private static final int LIMIT=6;
    private final IdentityAccess identities;
    private final ArtifactUsageIndex index;
    private final Catalog c;
    private final MavenResolution maven;
    private final Builds builds;
    private final TransactionTemplate snapshot;
    private final Map<Key,Run> active=new ConcurrentHashMap<>();
    private record Key(String owner,UUID id){}
    record Batch(UUID id,List<Request> requests){}
    record Result(Ref project,String status,String selectedVersion,String scope,List<TransitiveUsage.Step> steps,
                  List<String> activeProfiles,List<String> issues){
        boolean match(){return status.equals("selected") || status.equals("model");}
    }
    record Impact(List<Result> results,long matchCount,long openCount,long buildCount,List<Builds.Consumer> builds,
                  ArtifactUsageIndex.Coverage coverage,boolean restricted){}
    private record Visibility(UUID instance,List<String> includes,List<String> excludes){}
    private record Review(Impact report,Set<Visibility> routes,List<Ref> inputs){}

    ArtifactImpact(IdentityAccess identities,ArtifactUsageIndex index,Catalog c,MavenResolution maven,Builds builds,PlatformTransactionManager tx){
        this.identities=identities;
        this.index=index;
        this.c=c;
        this.maven=maven;
        this.builds=builds;
        snapshot=new TransactionTemplate(tx);
        snapshot.setIsolationLevel(ISOLATION_REPEATABLE_READ);
        snapshot.setReadOnly(true);
    }

    static Batch batch(JsonNode body){
        require(body.isObject()&&!body.has("project"),"Eine Liste von Projekt-POMs angeben.");
        var projects=body.path("projects");
        require(projects.isArray()&&!projects.isEmpty()&&projects.size()<=LIMIT,"Eine bis sechs Projekt-POMs auswählen.");
        UUID id=UUID.randomUUID();
        if(body.has("requestId")){
            String text=body.path("requestId").stringValue("");
            require(text.matches("(?i)[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}"),"Ungültige Prüf-ID.");
            id=UUID.fromString(text);
        }
        var common=((tools.jackson.databind.node.ObjectNode)body).deepCopy();
        common.remove(List.of("projects","requestId"));
        var seen=new HashSet<List<String>>();
        var requests=new ArrayList<Request>();
        for(var project:projects){
            common.set("project",project);
            var request=MavenResolution.parse(common);
            var ref=request.project();
            var pom=MavenCoordinates.of(ref.path());
            require(pom!=null&&pom.extension().equals("pom")&&pom.classifier().isEmpty(),"Eine Haupt-POM auswählen.");
            require(seen.add(List.of(ref.repo(),ref.path())),"Projekt-POM nur einmal auswählen.");
            requests.add(request);
        }
        return new Batch(id,List.copyOf(requests));
    }

    void cancel(Access.User user,UUID id){
        var run=active.get(new Key(user.receiptOwner(),id));
        if(run!=null)run.cancel();
    }

    Impact analyse(Access.User user,JsonNode body){
        var batch=batch(body);
        var key=new Key(user.receiptOwner(),batch.id());
        return maven.withSlot(()->{
            var run=new Run();
            if(active.putIfAbsent(key,run)!=null)throw new ResponseStatusException(CONFLICT,"Diese Prüfung läuft bereits.");
            try{
                var review=snapshot.execute(tx->evaluate(user,batch.requests(),run));
                run.check();
                // Recheck outside the snapshot. Long model evaluation can outlive a permission grant.
                var current=identities.refresh(user);
                if(!current.rights().equals(user.rights()))
                    throw new ResponseStatusException(FORBIDDEN,"Zugriffsrechte geändert. Bitte erneut prüfen.");
                // New repositories cannot expose anything from the earlier snapshot.
                if(!routes(current).containsAll(review.routes()))
                    throw new ResponseStatusException(CONFLICT,"Repository-Konfiguration geändert. Bitte erneut prüfen.");
                for(var ref:review.inputs())maven.selected(current,ref);
                run.check();
                return review.report();
            }finally{active.remove(key,run);}
        });
    }

    private Set<Visibility> routes(Access.User user){
        var visible=new HashSet<Visibility>();
        for(var repo:c.routes()){
            if(repo.enabled() && !repo.virtual() && user.rights().visible(repo.key()))
                visible.add(new Visibility(repo.instanceId(),repo.options().includes(),repo.options().excludes()));
        }
        return visible;
    }

    private Review evaluate(Access.User user,List<Request> requests,Run run){
        Ref ref=requests.getFirst().target();
        var target=maven.selected(user,ref);
        var coords=MavenCoordinates.of(target.path());
        require(coords!=null,"Eine Maven-Datei auswählen.");
        // Check all pinned inputs before starting an isolated worker, including the last project.
        var inputs=new ArrayList<Storage.Item>();
        for(var request:requests){
            try{inputs.add(maven.selected(user,request.project()));}
            catch(ResponseStatusException e){
                if(!Set.of(FORBIDDEN,NOT_FOUND,SERVICE_UNAVAILABLE).contains(e.getStatusCode()))throw e;
                inputs.add(null);
            }
        }
        var evidence=builds.evidence(user,c.get(ref.repo()),target,"",true,0,10);
        var coverage=index.coverage(PathVisibility.physical(c.routes(),c.groups,null,user.rights()));
        var results=new ArrayList<Result>();
        var pinned=new ArrayList<Ref>();
        pinned.add(ref);
        for(int i=0;i<requests.size();i++){
            run.check();
            var request=requests.get(i);
            var project=inputs.get(i);
            if(project!=null)pinned.add(request.project());
            var report=project==null?Report.failed("Projekt-POM fehlt oder ist nicht lesbar."):
                    maven.evaluate(request,project,coords,user.rights(),run);
            results.add(result(request,report));
        }
        var report=new Impact(results,results.stream().filter(Result::match).count(),
                results.stream().filter(r->r.status().equals("incomplete")).count(),
                evidence.count(),evidence.rows(),coverage,user.rights().scoped());
        return new Review(report,routes(user),pinned);
    }

    static Result result(Request request,Report report){
        var ref=request.target();
        String status=report.status();
        // A parent, descriptor or imported BOM can affect the model without appearing on the classpath.
        if(!status.equals("incomplete")&&!status.equals("selected")&&report.sources().stream().anyMatch(p->
                p.repo().equals(ref.repo())&&p.path().equals(ref.path())&&p.sha256().equals(ref.sha256())))status="model";
        return new Result(request.project(),status,report.selectedVersion(),report.scope(),
                report.steps(),report.activeProfiles(),report.issues());
    }
}
