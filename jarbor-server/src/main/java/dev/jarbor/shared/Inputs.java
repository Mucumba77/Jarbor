package dev.jarbor.shared;

import dev.jarbor.artifactmodel.ArtifactPath;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.BAD_REQUEST;

/** Common input rules for server endpoints and stored JSON. */
public final class Inputs {
    private Inputs(){}

    // Keep the stored JSON format and strict handling of unknown fields across upgrades.
    public static final ObjectMapper json=JsonMapper.builderWithJackson2Defaults().build();

    public static void require(boolean valid,String message){
        if(!valid) throw new ResponseStatusException(BAD_REQUEST,message);
    }
    public static String artifactPath(String raw,String ext){
        return safePath(raw.substring(1,raw.length()-(ext.isEmpty()?0:ext.length()+1)));
    }
    public static String safePath(String path){
        try { return ArtifactPath.validate(path); }
        catch(IllegalArgumentException ex){throw new ResponseStatusException(BAD_REQUEST,ex.getMessage());}
    }
}
