package dev.depot;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.*;
import static dev.depot.Catalog.require;

/** The non-secret, versioned part of a repository definition. */
record RepoOptions(String description,List<String> includes,List<String> excludes,
                   String auth,String username,String proxy,String certificate,
                   int metadataSeconds,int snapshotSeconds,int negativeSeconds,int timeoutSeconds,int retries,boolean staleOnError) {
    static final RepoOptions DEFAULT=new RepoOptions("",List.of(),List.of(),"none","","","",120,120,30,30,1,false);

    static int number(JsonNode node,String key,int fallback,int min,int max) {
        if(!node.has(key)) return fallback;
        JsonNode value=node.get(key);
        require(value.isIntegralNumber() && value.canConvertToInt() && value.intValue()>=min && value.intValue()<=max,
                key+" muss zwischen "+min+" und "+max+" liegen.");
        return value.intValue();
    }
    static String text(JsonNode node,String key,String fallback){
        if(!node.has(key)) return fallback;
        require(node.get(key).isTextual(),"Ungültiges Feld: "+key);
        return node.get(key).textValue();
    }
    static boolean flag(JsonNode node,String key,boolean fallback){
        if(!node.has(key)) return fallback;
        require(node.get(key).isBoolean(),"Ungültiges Feld: "+key);
        return node.get(key).booleanValue();
    }
    private static List<String> groups(JsonNode body,String field){
        if(!body.has(field)) return List.of();
        JsonNode list=body.get(field);
        require(list.isArray() && list.size()<=32,"Je Filter sind bis zu 32 Gruppen möglich.");
        Set<String> result=new LinkedHashSet<>();
        for(JsonNode group:list){
            require(group.isTextual() && group.asText().length()<=200 &&
                    group.asText().matches("[A-Za-z0-9_-]+(?:[.][A-Za-z0-9_-]+)*"),"Ungültige Maven-Gruppe");
            result.add(group.asText());
        }
        return List.copyOf(result);
    }

    static RepoOptions parse(JsonNode body,boolean remote){
        String description=text(body,"description","").strip();
        require(description.length()<=240,"Beschreibung zu lang");
        var includes=groups(body,"includes");
        var excludes=groups(body,"excludes");
        JsonNode options=remote?body:com.fasterxml.jackson.databind.node.MissingNode.getInstance();
        String auth=text(options,"auth","none");
        require(Set.of("none","basic","bearer").contains(auth),"Unbekannte Anmeldeart");
        String username=auth.equals("basic")?text(options,"username","").strip():"";
        if(auth.equals("basic")) require(username.matches("[^:\\p{Cntrl}]{1,160}"),"Ungültiger Benutzername der Quelle");
        return new RepoOptions(description,includes,excludes,auth,username,text(options,"proxy",""),
                text(options,"certificate",""),number(options,"metadataSeconds",120,1,86400),
                number(options,"snapshotSeconds",120,1,86400),number(options,"negativeSeconds",30,0,3600),number(options,"timeoutSeconds",30,1,120),
                number(options,"retries",1,0,3),flag(options,"staleOnError",false));
    }

    static boolean matches(List<String> groups,String path){
        return groups.stream().map(g->g.replace('.','/')).anyMatch(g->path.startsWith(g+"/") || path.equals(g));
    }
    boolean accepts(String path){
        return (includes.isEmpty() || matches(includes,path)) && !matches(excludes,path);
    }
    RepoOptions publicView(){
        return new RepoOptions(description,includes,excludes,"none","","","",metadataSeconds,snapshotSeconds,negativeSeconds,
                timeoutSeconds,retries,staleOnError);
    }
}
