package dev.depot;

import jakarta.servlet.http.HttpServletRequest;
import java.time.*;
import java.util.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;
import static dev.depot.Catalog.require;

@RestController
class Api {
    private final Catalog c;
    private final Resolver resolver;
    private final ReleaseChecks checks;
    Api(Catalog catalog,Resolver resolver,ReleaseChecks checks){this.c=catalog;this.resolver=resolver;this.checks=checks;}

    @GetMapping("/api/v1/overview")
    Map<String,Object> overview(@RequestAttribute Access.User user){
        boolean admin=user.role().equals("admin");
        var repositories=c.inventory(user.rights(),admin);
        var args=new ArrayList<Object>();
        String condition="where "+Activities.visible(c,user,args);
        var result=new LinkedHashMap<String,Object>(Map.of("name",user.name(),"role",user.role(),"repositories",repositories,
                "removable",repositories.stream().filter(r->r.local() && r.enabled() && user.remove(r.key(),null))
                        .map(Catalog.Repo::key).toList(),
                "writable",repositories.stream().filter(r->r.local() && r.enabled() && user.writable(r.key()) && !checks.protectedTarget(r.key()))
                        .map(Catalog.Repo::key).toList(),
                "proxies",admin?c.connections.proxies:List.of(),"certificates",admin?c.connections.certificates():List.of(),
                "privateGroups",c.groups,"allowedHosts",admin?c.hosts:List.of(),
                "events",c.db.queryForList("select time,actor,action,repo,path from events "+condition+
                        " order by id desc limit 60",args.toArray())));
        var ids=new LinkedHashMap<String,UUID>();
        if(admin) for(var repo:repositories) ids.put(repo.key(),repo.instanceId());
        result.put("repositoryIds",ids);
        result.put("releaseProtected",repositories.stream().filter(r->r.local() && checks.protectedTarget(r.key()))
                .map(Catalog.Repo::key).toList());
        result.put("releaseWritable",repositories.stream().filter(r->r.local() && r.enabled() && user.writable(r.key())
                && checks.protectedTarget(r.key())).map(Catalog.Repo::key).toList());
        result.put("federated",user.tokenId()==null && user.name().startsWith("oidc:"));
        return result;
    }

    record Grant(String name,String role,String repo,String prefix,int days,String owner){}
    @PostMapping("/api/v1/tokens")
    @ResponseStatus(CREATED)
    @Transactional
    Map<String,Object> grant(@RequestAttribute Access.User user,@RequestBody Grant g){
        user.lockAdmin(c.db);
        require(g.name!=null && !g.name.isBlank() && g.name.matches("[^\\p{Cntrl}]{1,64}") &&
                g.days>=1 && g.days<=365 && ("deploy".equals(g.role)||"read".equals(g.role)),"Ungültiger Token-Antrag");
        String repo=Objects.toString(g.repo,""), prefix=Objects.toString(g.prefix,"");
        String owner=Objects.toString(g.owner,"");
        if(!owner.isEmpty()){
            require(!c.db.queryForList("select username from accounts where username=? and role='scoped' for share",
                    String.class,owner).isEmpty(),"Gebundene Zugänge brauchen ein Konto mit individuellen Freigaben.");
        }
        if(!repo.isEmpty()){
            var target=c.get(repo);
            require(target.local(),"Schreibziel muss lokal sein");
            c.guard(target,false);
        }
        if(!prefix.isEmpty()) Catalog.safePath(prefix);
        var token=Depot.randomToken();
        UUID id=UUID.randomUUID();
        c.db.update("insert into tokens(id,name,role,repo,prefix,digest,expires,owner) values(?,?,?,?,?,?,?,?)",
                id,g.name,g.role,repo,prefix,Access.digest(token),OffsetDateTime.now().plusDays(g.days),owner.isEmpty()?null:owner);
        c.log(user.name(),"CREATE_TOKEN",repo,g.name);
        return Map.of("token",token,"id",id);
    }

    @GetMapping("/api/v1/tokens")
    List<?> tokens(@RequestAttribute Access.User user){
        user.admin();
        return c.db.queryForList("select id,name,role,repo,prefix,expires,coalesce(owner,'') as owner from tokens order by expires desc");
    }
    @DeleteMapping("/api/v1/tokens/{id}")
    @ResponseStatus(NO_CONTENT)
    @Transactional
    void delete(@RequestAttribute Access.User user,@PathVariable UUID id){
        user.lockAdmin(c.db);
        String name=c.db.query("delete from tokens where id=? returning name",(r,i)->r.getString(1),id)
                .stream().findFirst().orElseThrow(()->new ResponseStatusException(NOT_FOUND,"Token fehlt"));
        c.log(user.name(),"REVOKE_TOKEN","",name);
    }

    @GetMapping("/api/v1/artifacts")
    @Transactional(readOnly=true,isolation=org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    Map<String,Object> artifacts(@RequestAttribute Access.User user,@RequestParam Map<String,String> params,
            HttpServletRequest request,@RequestParam(defaultValue="0") int offset,@RequestParam(defaultValue="50") int limit){
        return search(user,params,request,offset,limit,false);
    }

    @GetMapping("/api/v1/artifacts/modules")
    @Transactional(readOnly=true,isolation=org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    Map<String,Object> modules(@RequestAttribute Access.User user,@RequestParam Map<String,String> params,
            HttpServletRequest request,@RequestParam(defaultValue="0") int offset,@RequestParam(defaultValue="50") int limit){
        return search(user,params,request,offset,limit,true);
    }

    private Map<String,Object> search(Access.User user,Map<String,String> params,HttpServletRequest request,
                                      int offset,int limit,boolean modules){
        String q=params.getOrDefault("q",""),repo=params.getOrDefault("repo","");
        String property=params.get("property"),value=params.get("value");
        require(offset>=0 && limit>0 && limit<=200 && q.length()<512,"Ungültiger Suchbereich");
        var args=new ArrayList<Object>();
        String where=" where "+c.visible(repo.isBlank()?null:c.get(repo),args,user.rights());
        require(property!=null || value==null,"Schlüssel für die Eigenschaft fehlt.");
        if(property!=null) where+=ArtifactProperties.condition(property,value,args);
        require(request.getParameterMap().values().stream().allMatch(v->v.length==1),"Suchfelder nur einmal angeben.");
        String match=params.getOrDefault("match","contains");
        require(match.equals("contains") || match.equals("exact"),"Suchmodus muss contains oder exact sein.");
        var fields=new LinkedHashMap<>(params);
        fields.keySet().removeAll(Set.of("repo","q","offset","limit","property","value","match","mainPom"));
        if(params.containsKey("mainPom")){
            require(Set.of("true","false").contains(params.get("mainPom")),"Ungültiger Haupt-POM-Filter.");
            if("true".equals(params.get("mainPom")))where+=" and "+PomUsageIndex.POMS;
        }
        String group=modules?fields.remove("moduleGroup"):null;
        String artifact=modules?fields.remove("moduleArtifact"):null;
        boolean exact=match.equals("exact");
        var advanced=AdvancedSearch.take(fields,args);
        where+=advanced.condition();
        where+=MavenCoordinates.condition(fields,exact,args);
        if(q.contains(":")){
            where+=MavenCoordinates.condition(MavenCoordinates.fragments(q),exact,args);
        }else if(!q.isBlank()){
            String term=q.strip().toLowerCase(Locale.ROOT);
            String pattern=MavenCoordinates.contains(term);
            where+=" and (lower(path) like ? escape '!' or lower(maven->>'groupId') like ? escape '!'";
            args.addAll(List.of(pattern,pattern));
            if(term.matches("[0-9a-f]{32}|[0-9a-f]{40}|[0-9a-f]{64}|[0-9a-f]{128}")){
                String hash=switch(term.length()){case 32->"md5";case 40->"sha1";case 64->"sha256";default->"sha512";};
                where+=" or "+hash+"=?";
                args.add(term);
            }
            where+=")";
        }
        // A generic plan cannot distinguish a rare trigram from a fragment matching the entire catalog.
        if(!exact && (!fields.isEmpty() || !q.isBlank()))c.db.execute("set local plan_cache_mode=force_custom_plan");
        if(modules)return ModuleExplorer.list(c.db,where,args,group,artifact,offset,limit,advanced.order());
        var page=new ArrayList<>(args);
        page.add(limit+1);page.add(offset);
        var items=c.db.query("select "+Storage.SUMMARY+" from artifacts"+where+
                " order by "+advanced.order().files+" limit ? offset ?",Storage::row,page.toArray());
        // The last non-empty page already gives the exact count in this snapshot.
        long total=items.size()<=limit && (offset==0 || !items.isEmpty()) ? (long)offset+items.size()
                : c.db.queryForObject("select count(*) from artifacts"+where,Long.class,args.toArray());
        return Map.of("total",total,"items",items.size()>limit?items.subList(0,limit):items);
    }

    @GetMapping("/artifactory/api/system/ping")
    String ping(){return "OK";}

    @GetMapping("/artifactory/api/repositories")
    List<?> repositories(@RequestAttribute Access.User user,@RequestParam(defaultValue="") String type,@RequestParam(defaultValue="") String packageType,
                          HttpServletRequest request,jakarta.servlet.http.HttpServletResponse response){
        var items=c.list(false).stream().filter(r->user.rights().visible(r.key()))
                .filter(r->type.isEmpty()||type.equalsIgnoreCase(r.type()))
                .filter(r->packageType.isEmpty()||"maven".equalsIgnoreCase(packageType))
                .map(r->Map.of("key",r.key(),"type",r.type().toUpperCase(Locale.ROOT),"packageType","Maven",
                        "url",r.remote()?r.url():MavenController.root(request)+"/"+r.key())).toList();
        require(Set.of("type","packageType","limit","offset").containsAll(request.getParameterMap().keySet()),"Unbekannter Filter");
        String limit=request.getParameter("limit"),offset=request.getParameter("offset");
        if(limit==null && offset==null) return items;
        require(limit!=null && limit.matches("[0-9]{1,4}") && (offset==null||offset.matches("[0-9]{1,9}")),"Ungültige Seitengröße");
        int n=Integer.parseInt(limit),start=offset==null?0:Integer.parseInt(offset);
        require(n>=1&&n<=1000,"Limit muss zwischen 1 und 1000 liegen");
        response.setIntHeader("X-Total-Count",items.size());
        response.setIntHeader("X-Result-Offset",start);
        response.setIntHeader("X-Result-Limit",n);
        return items.stream().skip(start).limit(n).toList();
    }

    @GetMapping("/artifactory/api/storage/{key}/{*raw}")
    Map<String,Object> storage(@RequestAttribute Access.User user,@PathVariable String key,@PathVariable String raw,HttpServletRequest request) throws java.io.IOException {
        user.rights().requireVisible(key);
        var target=c.get(key);
        target.checkEnabled();
        String path=raw.replaceFirst("^/","").replaceFirst("/$","");
        if(!path.isEmpty()) Catalog.safePath(path);
        var args=new ArrayList<Object>();
        String visible=c.visible(target,args,user.rights());
        if(!path.isEmpty()){
            var hit=resolver.cached(target,path,user.rights());
            if(hit!=null) return MavenController.info(MavenController.effective(hit,key),request);
        }
        if(target.virtual() && path.endsWith("-SNAPSHOT")){
            var meta=resolver.cached(target,path+"/maven-metadata.xml",user.rights());
            if(meta!=null){
                visible+=" and repo=?";
                args.add(meta.item().repo());
            }
        }
        String prefix=path.isEmpty()?"":path+"/";
        args.add(0,prefix.length()+1);
        args.add(1,prefix);
        var children=c.db.query("""
                select split_part(relative,'/',1),bool_or(strpos(relative,'/')>0)
                from (select substr(path,?) as relative from artifacts where starts_with(path,?) and
                """+visible+") a group by 1 order by 1",
                (r,i)->Map.of("uri","/"+r.getString(1),"folder",r.getBoolean(2)),args.toArray());
        if(children.isEmpty()&&!path.isEmpty()) throw new ResponseStatusException(NOT_FOUND,"Pfad nicht gefunden");
        return Map.of("repo",key,"path","/"+path,"children",children,"uri",MavenController.root(request)+"/api/storage/"+key+"/"+path);
    }

    @GetMapping({"/artifactory/api/search/artifact","/artifactory/api/search/checksum"})
    Map<String,Object> search(@RequestAttribute Access.User user,@RequestParam Map<String,String> params,HttpServletRequest request){
        var allowed=request.getRequestURI().endsWith("/checksum")?List.of("sha256","sha1","md5"):List.of("name");
        List<String> filters=params.keySet().stream().filter(k->!k.equals("repos")).toList();
        require(filters.size()==1 && allowed.contains(filters.getFirst()),"Genau ein Suchkriterium erforderlich");
        String field=filters.getFirst(),value=params.get(field).toLowerCase(Locale.ROOT);
        require(!value.isBlank()&&value.length()<512,"Ungültiger Suchwert");
        String condition=field.equals("name")?"strpos(lower(split_part(path,'/',-1)),?)>0":field+"=?";
        String repos=params.getOrDefault("repos","");
        String url=MavenController.root(request)+"/api/storage/";
        var args=new ArrayList<Object>(List.of(value,repos,repos));
        return Map.of("results",c.db.query("select repo,path from artifacts where "+condition+
                        " and (?='' or repo=any(string_to_array(?,','))) and "+c.visible(null,args,user.rights())+" order by repo,path limit 1000",
                (r,i)->Map.of("uri",url+r.getString(1)+"/"+r.getString(2)),args.toArray()));
    }
}
