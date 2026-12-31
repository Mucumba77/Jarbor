package dev.jarbor.repositories;

import tools.jackson.databind.JsonNode;
import java.util.*;
import org.springframework.web.server.ResponseStatusException;
import static dev.jarbor.shared.Inputs.require;
import static dev.jarbor.repositories.RepoOptions.*;
import static org.springframework.http.HttpStatus.*;

/** Validate just the routing fields for a preview. Reject credentials and unrelated settings. */
public final class RepositoryDraft {
    private RepositoryDraft(){}

    private static final Set<String> REQUIRED=Set.of("key","type","enabled","offline","includes","excludes","members");

    public static Catalog.Repo draft(JsonNode body,Map<String,Catalog.Repo> routes){
        require(body.isObject() && body.size()==REQUIRED.size()+(body.has("revision")?1:0)
                && REQUIRED.stream().allMatch(body::has),"Nur die vollständigen Angaben zur Quellenauswahl senden.");
        var key=text(body,"key","");
        var type=text(body,"type","");
        var old=routes.get(key);
        require(key.matches("[a-z][a-z0-9-]{0,62}") && !key.equals("api") && (!key.equals("test")||old!=null),
                "Ungültiger oder reservierter Schlüssel");
        require(Set.of("virtual","local","remote").contains(type),"Ungültiger Typ");
        if(body.has("revision")){
            if(old==null) throw new ResponseStatusException(NOT_FOUND,"Repository nicht gefunden");
            RepositoryManagement.revision(old,body);
            require(old.type().equals(type),"Der Typ bleibt unverändert.");
        }else if(old!=null) throw new ResponseStatusException(CONFLICT,"Repository existiert bereits");
        var offline=flag(body,"offline",false);
        require(!offline||type.equals("remote"),"Nur Remote-Quellen unterstützen den Offline-Modus");
        var members=body.path("members");
        require(type.equals("virtual")||members.isArray()&&members.isEmpty(),"Nur virtuelle Gruppen haben Mitglieder.");
        var opts=RepoOptions.parse(body,false);
        return new Catalog.Repo(key,type,"mixed","",
                type.equals("virtual")?RepositoryManagement.members(members,routes.values()):List.of(),
                offline,0,0,flag(body,"enabled",true),0,opts,"",null);
    }
}
