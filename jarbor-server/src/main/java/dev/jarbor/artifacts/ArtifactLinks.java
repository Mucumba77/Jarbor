package dev.jarbor.artifacts;

import dev.jarbor.artifactmodel.ArtifactPath;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;

/** Artifactory-compatible links and response fields shared by search and storage. */
public final class ArtifactLinks {
    private ArtifactLinks() {}

    public static String root(HttpServletRequest request){
        return request.getRequestURL().toString().split("/artifactory/",2)[0]+"/artifactory";
    }
    public static Map<String,Object> info(Storage.Item i,HttpServletRequest request){
        return info(i,root(request));
    }
    static Map<String,Object> info(Storage.Item i,String url){
        String suffix="/"+i.repo()+"/"+i.path();
        return Map.of("repo",i.repo(),"path","/"+i.path(),"created",i.created(),"lastModified",i.created(),
                "size",Long.toString(i.size()),"checksums",i.hashes(),"downloadUri",url+suffix,
                "uri",url+"/api/storage"+suffix,"mimeType",mime(i.path()));
    }
    public static String mime(String path){
        if(ArtifactPath.metadata(path)||path.endsWith(".pom")) return "application/xml";
        if(path.endsWith(".jar")) return "application/java-archive";
        return "application/octet-stream";
    }
}
