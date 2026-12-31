package dev.jarbor.artifacts;

import dev.jarbor.artifacts.internal.persistence.ArtifactSearchPersistence;
import dev.jarbor.artifactmodel.MavenCoordinates;
import dev.jarbor.identity.Access;
import java.util.*;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.stereotype.Service;
import static dev.jarbor.shared.Inputs.require;

/** Exact, local index searches. Never contact an upstream or resolve a missing file here. */
@Service
class ArtifactSearch {
    private static final int LIMIT=1000;
    private final ArtifactSearchPersistence queries;
    ArtifactSearch(ArtifactSearchPersistence queries){
        this.queries=queries;
    }

    static boolean matches(String path,Map<String,String> params){
        var v=MavenCoordinates.of(path);
        return v!=null && v.groupId().equals(params.getOrDefault("g",v.groupId()))
                && v.artifactId().equals(params.getOrDefault("a",v.artifactId()))
                && v.version().equals(params.getOrDefault("v",v.version()))
                && v.classifier().equals(params.getOrDefault("c",v.classifier()));
    }

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    Map<String,Object> search(Access.User user,Map<String,String> params,int offset,int limit,boolean modules,boolean unique){
        require(offset>=0 && limit>0 && limit<=200 && params.getOrDefault("q","").length()<512,"Ungültiger Suchbereich");
        require(unique,"Suchfelder nur einmal angeben.");
        String property=params.get("property"),value=params.get("value");
        require(property!=null || value==null,"Schlüssel für die Eigenschaft fehlt.");
        if(property!=null) ArtifactProperties.validateFilter(property,value);
        return queries.search(user.rights(),params,offset,limit,modules);
    }

    @Transactional(readOnly=true)
    Map<String,Object> exact(Access.User user,Map<String,String> filters,boolean gavc,
                             List<String> detail,boolean unique,String root){
        var criteria=new LinkedHashMap<>(filters);
        String specific=gavc?criteria.remove("specific"):null;
        require(specific==null || specific.equals("true") || specific.equals("false"),"specific muss true oder false sein.");
        boolean compact="true".equals(specific);
        boolean info=gavc && !detail.isEmpty();
        require(!info || !compact && detail.equals(List.of("info")),"Nur X-Result-Detail: info ohne specific=true möglich.");
        String repos=criteria.remove("repos");
        require(!criteria.isEmpty() && criteria.size()<=32 && unique,"Eindeutige Suchkriterien erforderlich.");
        if(repos!=null) require(!repos.isBlank(),"Repository fehlt.");
        if(gavc) require(Set.of("g","a","v","c").containsAll(criteria.keySet()),"Nur g, a, v, c und repos sind zulässig.");
        else criteria.replaceAll((key,value)->{
            String term=value.isEmpty() || value.equals("*")?null:value;
            ArtifactProperties.validateFilter(key,term);
            return term;
        });
        var results=new ArrayList<Map<String,?>>();
        for(var hit:queries.exact(user.rights(),repos,criteria,gavc,info,LIMIT,path->matches(path,criteria))){
            String suffix="/"+hit.repo()+"/"+hit.path();
            if(info) results.add(ArtifactLinks.info(hit.item(),root));
            else if(compact){
                var m=MavenCoordinates.of(hit.path());
                results.add(Map.of("downloadUrl",root+suffix,"ext",m.extension(),"version",m.version(),"classifier",m.classifier()));
            }else results.add(Map.of("uri",root+"/api/storage"+suffix));
        }
        return Map.of("results",results);
    }
}
