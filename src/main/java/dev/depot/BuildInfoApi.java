package dev.depot;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.util.*;
import org.springframework.transaction.annotation.*;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.*;
import static dev.depot.Catalog.require;
import static org.springframework.http.HttpStatus.NO_CONTENT;

/** Restricted Build Info adapter. Shares the native model, permissions and immutable run keys. */
@RestController
@RequestMapping("/artifactory/api/build")
class BuildInfoApi {
    private final Builds builds;
    private final Catalog c;
    private final TransactionTemplate tx;
    BuildInfoApi(Builds builds,Catalog c,TransactionTemplate tx){this.builds=builds;this.c=c;this.tx=tx;}

    private static void options(HttpServletRequest request){
        require(request.getQueryString()==null || request.getQueryString().isBlank(),
                "Projektbereiche und weitere Build-Parameter werden nicht unterstützt.");
    }
    private record Scope(String where,List<Object> args){}
    private ObjectNode resolve(JsonNode file,String module,Scope scope,boolean dependency){
        String sha=BuildReport.sha(file);
        String repo=file.has("repo")?StorageAdmin.text(file,"repo"):null;
        String path=file.has("path")?Catalog.safePath(StorageAdmin.text(file,"path")):null;
        String name=file.has("name")?StorageAdmin.text(file,"name"):null;
        if(repo==null || path==null){
            var args=new ArrayList<Object>(scope.args);
            args.add(sha);
            String where=scope.where+" and sha256=?";
            if(!dependency) where+=" and repo in (select key from repos where type='local')";
            if(repo!=null){where+=" and repo=?";args.add(repo);}
            if(path!=null){where+=" and path=?";args.add(path);}
            if(name!=null){where+=" and split_part(path,'/',-1)=?";args.add(name);}
            var hits=c.db.query("select "+Storage.SUMMARY+" from artifacts where "+where+" limit 2",Storage::row,args.toArray());
            Builds.conflict(hits.size()!=1,"Keine eindeutige Datei. Bitte repo und path angeben.");
            repo=hits.getFirst().repo();
            path=hits.getFirst().path();
        }
        require(name==null || Versions.name(path).equals(name),"Dateiname und Pfad stimmen nicht überein.");
        return Catalog.json.createObjectNode().put("module",module).put("repo",repo).put("path",path).put("sha256",sha);
    }

    @PutMapping
    @ResponseStatus(NO_CONTENT)
    void upload(@RequestAttribute Access.User user,HttpServletRequest request) throws IOException {
        options(request);
        var data=BuildReport.body(request);
        require(!data.has("project") && !data.has("projectKey"),"Projektbereiche werden nicht unterstützt.");
        var modules=data.path("modules");
        require(modules.isArray() && modules.size()>0 && modules.size()<=1000,"Build-Module erforderlich.");
        var report=Catalog.json.createObjectNode().put("name",BuildReport.label(data,"name"))
                .put("number",BuildReport.label(data,"number"));
        var outputs=report.putArray("artifacts");
        var inputs=report.putArray("dependencies");
        tx.executeWithoutResult(status->{
            var current=builds.lock(user);
            Builds.allow(!current.role().equals("read"));
            var args=new ArrayList<Object>();
            var scope=new Scope(c.visible(null,args,current.rights()),args);
            for(var module:modules){
                String id=StorageAdmin.text(module,"id");
                for(String key:List.of("artifacts","dependencies")){
                    if(!module.has(key)) continue;
                    var entries=module.get(key);
                    require(entries.isArray() && entries.size()+outputs.size()+inputs.size()<=1000,"Ungültige Dateiliste.");
                    boolean dep=key.equals("dependencies");
                    for(var item:entries) (dep?inputs:outputs).add(resolve(item,id,scope,dep));
                }
            }
            builds.publish(current,BuildReport.parse(report));
        });
    }

    @GetMapping({"","/{name}"})
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    Map<String,Object> runs(@RequestAttribute Access.User user,@PathVariable(required=false) String name,
                            HttpServletRequest request){
        options(request);
        var args=new ArrayList<Object>();
        String condition=builds.visible(user,args);
        String key=name==null?"b.name":"b.number";
        if(name!=null){condition+=" and b.name=?";args.add(name);}
        var rows=c.db.query("select "+key+",max(created) as latest from builds b where "+condition+
                        " group by "+key+" order by latest desc,"+key+" limit 1000",
                (r,i)->Map.of("uri","/"+r.getString(1),name==null?"lastStarted":"started",r.getTimestamp(2).toInstant()),
                args.toArray());
        if(name!=null && rows.isEmpty()) throw Builds.missing();
        return Map.of("uri",request.getRequestURL().toString(),name==null?"builds":"buildsNumbers",rows);
    }

    private record Module(String id,List<Object> artifacts,List<Object> dependencies){
        Module(String id){this(id,new ArrayList<>(),new ArrayList<>());}
        void add(Builds.File file,boolean dependency){
            String name=Versions.name(file.path());
            var version=Versions.of(file.path());
            String label=dependency && version!=null?version.coordinates():name;
            (dependency?dependencies:artifacts).add(Map.of(dependency?"id":"name",label,
                    "type",name.substring(name.lastIndexOf('.')+1),"sha256",file.sha256(),
                    "repo",file.repo(),"path",file.path()));
        }
    }

    @GetMapping("/{name}/{number}")
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    Map<String,Object> info(@RequestAttribute Access.User user,@PathVariable String name,
                            @PathVariable String number,HttpServletRequest request){
        options(request);
        var id=c.db.queryForList("select id from builds where name=? and number=?",UUID.class,name,number)
                .stream().findFirst().orElseThrow(Builds::missing);
        var data=builds.detail(user,id);
        var modules=new LinkedHashMap<String,Module>();
        for(var file:data.artifacts()) modules.computeIfAbsent(file.module(),Module::new).add(file,false);
        for(var file:data.dependencies()) modules.computeIfAbsent(file.module(),Module::new).add(file,true);
        return Map.of("uri",request.getRequestURL().toString(),"buildInfo",Map.of(
                "name",name,"number",number,"started",data.build().created(),"modules",modules.values()));
    }
}
