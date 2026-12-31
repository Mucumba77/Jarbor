package dev.jarbor.shared;

import tools.jackson.databind.*;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import org.springframework.web.server.ResponseStatusException;
import static dev.jarbor.shared.Inputs.require;
import static org.springframework.http.HttpStatus.*;

/** Bounded object input. Reject duplicate keys before mapping to domain values. */
public final class JsonInput {
    public static String text(JsonNode body,String field){
        require(body.path(field).isString(),"Angabe fehlt: "+field);
        return body.path(field).stringValue();
    }

    private static final int CAP=2*1024*1024;
    private static final ObjectReader JSON=Inputs.json.reader()
            .with(DeserializationFeature.FAIL_ON_READING_DUP_TREE_KEY,DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
    public static JsonNode body(HttpServletRequest request) throws IOException {
        byte[] bytes=request.getInputStream().readNBytes(CAP+1);
        if(bytes.length>CAP) throw new ResponseStatusException(CONTENT_TOO_LARGE,"JSON-Anfragen sind auf 2 MiB begrenzt.");
        try{
            JsonNode result=JSON.readTree(bytes);
            require(result!=null && result.isObject(),"JSON-Objekt erforderlich.");
            return result;
        }catch(tools.jackson.core.JacksonException e){
            throw new ResponseStatusException(BAD_REQUEST,"Ungültige JSON-Daten.");
        }
    }
}
