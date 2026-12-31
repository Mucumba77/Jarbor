package dev.jarbor.builds;

import dev.jarbor.shared.Inputs;
import dev.jarbor.shared.JsonInput;
import dev.jarbor.artifactmodel.ArtifactPath;
import dev.jarbor.artifacts.ArtifactLookup;
import dev.jarbor.identity.Access;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import static dev.jarbor.shared.Inputs.require;

@Service
class BuildInfo {
    private final Builds builds;
    private final ArtifactLookup lookup;
    private final TransactionTemplate tx;
    BuildInfo(Builds builds,ArtifactLookup lookup,TransactionTemplate tx){
        this.builds=builds;this.lookup=lookup;this.tx=tx;}

    private ObjectNode resolve(JsonNode file,String module,ArtifactLookup.BuildFiles scope,boolean dependency){
        String sha=BuildReport.sha(file);
        String repo=file.has("repo")?JsonInput.text(file,"repo"):null;
        String path=file.has("path")?Inputs.safePath(JsonInput.text(file,"path")):null;
        String name=file.has("name")?JsonInput.text(file,"name"):null;
        if(repo==null || path==null){
            var hits=scope.matching(sha,dependency,repo,path,name);
            Builds.conflict(hits.size()!=1,"Keine eindeutige Datei. Bitte repo und path angeben.");
            repo=hits.getFirst().repo();
            path=hits.getFirst().path();
        }
        require(name==null || ArtifactPath.name(path).equals(name),"Dateiname und Pfad stimmen nicht überein.");
        return Inputs.json.createObjectNode().put("module",module).put("repo",repo).put("path",path).put("sha256",sha);
    }

    void upload(Access.User user,JsonNode data){
        require(!data.has("project") && !data.has("projectKey"),"Projektbereiche werden nicht unterstützt.");
        var modules=data.path("modules");
        require(modules.isArray() && modules.size()>0 && modules.size()<=1000,"Build-Module erforderlich.");
        var report=Inputs.json.createObjectNode().put("name",BuildReport.label(data,"name"))
                .put("number",BuildReport.label(data,"number"));
        var outputs=report.putArray("artifacts");
        var inputs=report.putArray("dependencies");
        tx.executeWithoutResult(status->{
            var current=builds.lock(user);
            Builds.allow(!current.role().equals("read"));
            var scope=lookup.buildFiles(current.rights());
            for(var module:modules){
                String id=JsonInput.text(module,"id");
                for(String key:List.of("artifacts","dependencies")){
                    if(!module.has(key)) continue;
                    var entries=module.get(key);
                    require(entries.isArray() && entries.size()+outputs.size()+inputs.size()<=1000,"Ungültige Dateiliste.");
                    boolean dep=key.equals("dependencies");
                    for(var item:entries) (dep?inputs:outputs).add(resolve(item,id,scope,dep));
                }
            }
            builds.publishLocked(current,BuildReport.parse(report));
        });
    }

    Map<String,Object> runs(Access.User user,String name,String uri){
        var rows=builds.runs(user,name).stream()
                .map(r->Map.of("uri","/"+r.key(),name==null?"lastStarted":"started",r.latest())).toList();
        return Map.of("uri",uri,name==null?"builds":"buildsNumbers",rows);
    }

    private record Module(String id,List<Object> artifacts,List<Object> dependencies){
        Module(String id){this(id,new ArrayList<>(),new ArrayList<>());}
        void add(Builds.File file,boolean dependency){
            String name=ArtifactPath.name(file.path());
            var version=ArtifactPath.version(file.path());
            String label=dependency && version!=null?version.coordinates():name;
            (dependency?dependencies:artifacts).add(Map.of(dependency?"id":"name",label,
                    "type",name.substring(name.lastIndexOf('.')+1),"sha256",file.sha256(),
                    "repo",file.repo(),"path",file.path()));
        }
    }

    Map<String,Object> info(Access.User user,String name,String number,String uri){
        var data=builds.detail(user,name,number);
        var modules=new LinkedHashMap<String,Module>();
        for(var file:data.artifacts()) modules.computeIfAbsent(file.module(),Module::new).add(file,false);
        for(var file:data.dependencies()) modules.computeIfAbsent(file.module(),Module::new).add(file,true);
        return Map.of("uri",uri,"buildInfo",Map.of(
                "name",name,"number",number,"started",data.build().created(),"modules",modules.values()));
    }
}
