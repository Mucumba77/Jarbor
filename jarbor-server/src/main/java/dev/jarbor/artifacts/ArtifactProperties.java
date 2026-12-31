package dev.jarbor.artifacts;

import dev.jarbor.shared.Inputs;
import dev.jarbor.identity.IdentityAccess;
import dev.jarbor.artifacts.internal.persistence.ArtifactMutations;
import dev.jarbor.shared.JsonInput;
import dev.jarbor.artifactmodel.ArtifactPath;
import dev.jarbor.identity.Access;
import dev.jarbor.repositories.Catalog;
import tools.jackson.databind.JsonNode;
import java.util.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import static dev.jarbor.shared.Inputs.require;
import static org.springframework.http.HttpStatus.*;

@Service
class ArtifactProperties {
    private final IdentityAccess identities;
    private final ArtifactMutations mutations;
    private final Catalog c;
    private final Storage store;
    ArtifactProperties(IdentityAccess identities,ArtifactMutations mutations,Catalog c,Storage store){
        this.identities=identities;
        this.mutations=mutations;
        this.c=c;this.store=store;}

    record Result(Map<String,List<String>> properties,UUID revision){}

    static boolean editable(Catalog.Repo repo,String path){
        return repo.local() && !ArtifactPath.name(path).equals("maven-metadata.xml") && ArtifactPath.sidecar(path).isEmpty();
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
        data.properties().forEach(field->{
            key(field.getKey());
            var items=field.getValue();
            require(items.isArray() && !items.isEmpty() && items.size()<=16,"Pro Schlüssel sind 1 bis 16 Werte zulässig.");
            var values=new LinkedHashSet<String>();
            for(var item:items){
                value(item.stringValue(null));
                require(values.add(item.stringValue(null)),"Doppelter Wert.");
            }
            result.put(field.getKey(),List.copyOf(values));
        });
        return result;
    }

    static Map<String,List<String>> read(Storage.Item item){
        if("{}".equals(item.propertyJson())) return Map.of();
        try{return validate(Inputs.json.readTree(item.propertyJson()));}
        catch(tools.jackson.core.JacksonException e){throw new IllegalStateException("Eigenschaften nicht lesbar.",e);}
    }

    static void validateFilter(String name,String v){
        key(name);
        if(v!=null)value(v);
    }

    private Storage.Item lock(Access.User user,String repo,String path){
        Inputs.safePath(path);
        var current=identities.lockForPublication(user);
        current.checkPut(repo,path);
        var source=c.get(repo);
        require(editable(source,path),"Eigenschaften sind nur für lokale Dateien verfügbar.");
        c.guard(source,true);
        return store.selected(current,source,path);
    }
    private Result save(Access.User user,Storage.Item item,Map<String,List<String>> next){
        require(next.size()<=32,"Bis zu 32 Eigenschaften sind zulässig.");
        if(read(item).equals(next)) return new Result(next,item.propertyRevision());
        var revision=mutations.properties(item,Inputs.json.valueToTree(next).toString());
        c.log(user.name(),"PROPERTIES",item.repo(),item.path());
        return new Result(next,revision);
    }

    @Transactional
    Result replace(Access.User user,JsonNode body){
        require(body.size()==4,"Repository, Pfad, Revision und Eigenschaften angeben.");
        String repo=JsonInput.text(body,"repo"),path=JsonInput.text(body,"path");
        String revision=JsonInput.text(body,"revision");
        require(!revision.isBlank(),"Revision fehlt.");
        var properties=validate(body.path("properties"));
        var item=lock(user,repo,path);
        if(!item.propertyRevision().toString().equals(revision))
            throw new ResponseStatusException(CONFLICT,"Die Datei oder ihre Eigenschaften wurden geändert. Bitte neu laden.");
        return save(user,item,properties);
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
        var data=Inputs.json.createObjectNode();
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
        return Inputs.safePath(raw.substring(1));
    }

    Map<String,Object> get(Access.User user,String key,String raw,String filter,String root){
        var source=c.get(key);
        require(!source.virtual(),"Physisches Repository angeben.");
        String path=filePath(raw);
        var properties=new TreeMap<>(read(store.selected(user,source,path)));
        if(!filter.isEmpty()) properties.keySet().retainAll(names(filter));
        if(properties.isEmpty()) throw new ResponseStatusException(NOT_FOUND,"Keine Eigenschaften gefunden.");
        return Map.of("properties",properties,"uri",root+"/api/storage/"+key+"/"+path);
    }

    @Transactional
    void patch(Access.User user,String key,String raw,String spec,boolean put){
        var item=lock(user,key,filePath(raw));
        var next=new TreeMap<>(read(item));
        if(put) next.putAll(parse(spec));
        else next.keySet().removeAll(names(spec));
        save(user,item,next);
    }
}
