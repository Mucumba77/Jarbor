package dev.depot;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.util.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import static dev.depot.Catalog.require;
import static org.springframework.http.HttpStatus.*;

@RestController
class ArtifactProperties {
    static final String STORAGE="/artifactory/api/storage/{key}/{*raw}";
    private final Catalog c;
    private final Storage store;
    ArtifactProperties(Catalog c,Storage store){this.c=c;this.store=store;}

    record Result(Map<String,List<String>> properties,UUID revision){}

    static boolean editable(Catalog.Repo repo,String path){
        return repo.local() && !Versions.name(path).equals("maven-metadata.xml") && MavenController.sidecar(path).isEmpty();
    }

    static void key(String name){
        require(name!=null && name.matches("[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}"),"Ungültiger Eigenschaftsschlüssel.");
    }
    static void value(String v){
        require(v!=null && v.length()<=256 && !v.isBlank() && v.equals(v.strip())
                && v.codePoints().noneMatch(n->Character.isISOControl(n) || n>=0xd800 && n<=0xdfff),
                "Werte benötigen 1 bis 256 Zeichen ohne Steuerzeichen oder äußere Leerzeichen.");
    }
    static Map<String,List<String>> validate(JsonNode data){
        require(data.isObject() && data.size()<=32,"Bis zu 32 Eigenschaften sind zulässig.");
        var result=new TreeMap<String,List<String>>();
        data.fields().forEachRemaining(field->{
            key(field.getKey());
            var items=field.getValue();
            require(items.isArray() && !items.isEmpty() && items.size()<=16,"Pro Schlüssel sind 1 bis 16 Werte zulässig.");
            var values=new LinkedHashSet<String>();
            for(var item:items){
                value(item.textValue());
                require(values.add(item.textValue()),"Doppelter Wert.");
            }
            result.put(field.getKey(),List.copyOf(values));
        });
        return result;
    }

    static Map<String,List<String>> read(Storage.Item item){
        if("{}".equals(item.propertyJson())) return Map.of();
        try{return validate(Catalog.json.readTree(item.propertyJson()));}
        catch(IOException e){throw new IllegalStateException("Eigenschaften nicht lesbar.",e);}
    }

    // PostgreSQL containment also matches one element within a multi-valued property.
    static String condition(String name,String v,List<Object> args){
        key(name);
        if(v==null){
            args.add(name);
            return " and properties ?? ?";
        }
        value(v);
        args.add(Catalog.json.valueToTree(Map.of(name,List.of(v))).toString());
        return " and properties @> ?::jsonb";
    }

    private Storage.Item lock(Access.User user,String repo,String path){
        Catalog.safePath(path);
        c.db.execute("lock table accounts in share mode");
        var current=user.refresh(c.db);
        current.checkPut(repo,path);
        var source=c.get(repo);
        require(editable(source,path),"Eigenschaften sind nur für lokale Dateien verfügbar.");
        c.guard(source,true);
        return ArtifactBrowser.selected(current,source,path,c,store);
    }
    private Result save(Access.User user,Storage.Item item,Map<String,List<String>> next){
        require(next.size()<=32,"Bis zu 32 Eigenschaften sind zulässig.");
        if(read(item).equals(next)) return new Result(next,item.propertyRevision());
        var revision=c.db.queryForObject("""
                update artifacts set properties=?::jsonb,property_revision=gen_random_uuid()
                where repo=? and path=? returning property_revision
                """,UUID.class,Catalog.json.valueToTree(next).toString(),item.repo(),item.path());
        c.log(user.name(),"PROPERTIES",item.repo(),item.path());
        return new Result(next,revision);
    }

    @PutMapping(value="/api/v1/artifacts/properties",consumes="application/json")
    @Transactional
    Result replace(@RequestAttribute Access.User user,HttpServletRequest request) throws IOException {
        var body=JsonInput.body(request);
        require(body.size()==4,"Repository, Pfad, Revision und Eigenschaften angeben.");
        String repo=StorageAdmin.text(body,"repo"),path=StorageAdmin.text(body,"path");
        String revision=StorageAdmin.text(body,"revision");
        require(!revision.isBlank(),"Revision fehlt.");
        var properties=validate(body.path("properties"));
        var item=lock(user,repo,path);
        if(!item.propertyRevision().toString().equals(revision))
            throw new ResponseStatusException(CONFLICT,"Die Datei oder ihre Eigenschaften wurden geändert. Bitte neu laden.");
        return save(user,item,properties);
    }

    private static String parameters(HttpServletRequest request,boolean write){
        var params=request.getParameterMap();
        require(params.containsKey("properties") && params.values().stream().allMatch(v->v.length==1)
                && (write?Set.of("properties","recursive"):Set.of("properties")).containsAll(params.keySet())
                && (!params.containsKey("recursive") || "0".equals(request.getParameter("recursive"))),
                "Nur einzelne Dateien und keine rekursiven Änderungen werden unterstützt.");
        return request.getParameter("properties");
    }
    static Set<String> names(String raw){
        Set<String> selected=new LinkedHashSet<>();
        for(String name:raw.split(",",-1)){
            key(name);
            require(selected.add(name) && selected.size()<=32,"Bis zu 32 unterschiedliche Schlüssel angeben.");
        }
        return selected;
    }

    // Split only unescaped delimiters after URL decoding. Reject partial or ambiguous writes.
    static Map<String,List<String>> parse(String raw){
        var data=Catalog.json.createObjectNode();
        var token=new StringBuilder();
        String name=null;
        for(int i=0;i<=raw.length();i++){
            char ch=i==raw.length()?'|':raw.charAt(i);
            if(ch=='\\'){
                require(++i<raw.length() && "\\,|;=".indexOf(raw.charAt(i))>=0,"Ungültige Maskierung.");
                token.append(raw.charAt(i));
            }else if(ch=='='){
                require(name==null && !data.has(token.toString()),"Schlüssel doppelt oder Wert nicht maskiert.");
                name=token.toString();
                key(name);
                token.setLength(0);
            }else if(ch==',' || ch=='|' || ch==';'){
                require(name!=null,"Zuweisung fehlt.");
                data.withArray(name).add(token.toString());
                token.setLength(0);
                if(ch!=',') name=null;
            }else token.append(ch);
        }
        return validate(data);
    }

    private static String filePath(String raw){
        require(raw!=null && raw.startsWith("/") && raw.length()>1,"Dateipfad fehlt.");
        return Catalog.safePath(raw.substring(1));
    }

    @GetMapping(value=STORAGE,params="properties")
    Map<String,Object> get(@RequestAttribute Access.User user,@PathVariable String key,
                           @PathVariable String raw,HttpServletRequest request){
        String filter=parameters(request,false);
        var source=c.get(key);
        require(!source.virtual(),"Physisches Repository angeben.");
        String path=filePath(raw);
        var properties=new TreeMap<>(read(ArtifactBrowser.selected(user,source,path,c,store)));
        if(!filter.isEmpty()) properties.keySet().retainAll(names(filter));
        if(properties.isEmpty()) throw new ResponseStatusException(NOT_FOUND,"Keine Eigenschaften gefunden.");
        return Map.of("properties",properties,"uri",MavenController.root(request)+"/api/storage/"+key+"/"+path);
    }

    @RequestMapping(value=STORAGE,method={RequestMethod.PUT,RequestMethod.DELETE})
    @ResponseStatus(NO_CONTENT)
    @Transactional
    void patch(@RequestAttribute Access.User user,@PathVariable String key,
               @PathVariable String raw,HttpServletRequest request){
        String spec=parameters(request,true);
        var item=lock(user,key,filePath(raw));
        var next=new TreeMap<>(read(item));
        if(request.getMethod().equals("PUT")) next.putAll(parse(spec));
        else next.keySet().removeAll(names(spec));
        save(user,item,next);
    }
}
