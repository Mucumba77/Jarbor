package dev.jarbor.maven;

import dev.jarbor.artifacts.ArtifactLookup;
import dev.jarbor.artifacts.Storage;
import dev.jarbor.identity.Access;
import dev.jarbor.repositories.Catalog;
import dev.jarbor.shared.Inputs;
import java.io.IOException;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.NOT_FOUND;
import static dev.jarbor.shared.Inputs.require;

@Service
class ArtifactoryCatalog {
    private final ArtifactLookup lookup;
    private final Catalog c;
    private final Resolver resolver;
    ArtifactoryCatalog(ArtifactLookup lookup,Catalog c,Resolver resolver){
        this.lookup=lookup;
        this.c=c;
        this.resolver=resolver;
    }

    List<Catalog.Repo> repositories(Access.User user,String type,String packageType){
        return c.list(false).stream().filter(r->user.rights().visible(r.key()))
                .filter(r->type.isEmpty()||type.equalsIgnoreCase(r.type()))
                .filter(r->packageType.isEmpty()||"maven".equalsIgnoreCase(packageType)).toList();
    }

    sealed interface Entry permits File,Folder {}
    record File(Storage.Item item) implements Entry {}
    record Folder(String path,List<ArtifactLookup.Child> children) implements Entry {}

    Entry storage(Access.User user,String key,String raw) throws IOException {
        user.rights().requireVisible(key);
        var target=c.get(key);
        target.checkEnabled();
        String path=raw.replaceFirst("^/","").replaceFirst("/$","");
        if(!path.isEmpty()) Inputs.safePath(path);
        String pinned=null;
        if(!path.isEmpty()){
            var hit=resolver.cached(target,path,user.rights());
            if(hit!=null) return new File(MavenContent.effective(hit,key));
        }
        if(target.virtual() && path.endsWith("-SNAPSHOT")){
            var meta=resolver.cached(target,path+"/maven-metadata.xml",user.rights());
            if(meta!=null)pinned=meta.item().repo();
        }
        var children=lookup.children(user.rights(),target,path.isEmpty()?"":path+"/",pinned);
        if(children.isEmpty()&&!path.isEmpty()) throw new ResponseStatusException(NOT_FOUND,"Pfad nicht gefunden");
        return new Folder(path,children);
    }

    List<ArtifactLookup.Location> search(Access.User user,Map<String,String> params,boolean checksum){
        var allowed=checksum?List.of("sha256","sha1","md5"):List.of("name");
        List<String> filters=params.keySet().stream().filter(k->!k.equals("repos")).toList();
        require(filters.size()==1 && allowed.contains(filters.getFirst()),"Genau ein Suchkriterium erforderlich");
        String field=filters.getFirst(),value=params.get(field).toLowerCase(Locale.ROOT);
        require(!value.isBlank()&&value.length()<512,"Ungültiger Suchwert");
        String repos=params.getOrDefault("repos","");
        return lookup.search(user.rights(),field,value,repos);
    }
}
