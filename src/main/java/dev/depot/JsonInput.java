package dev.depot;

import com.fasterxml.jackson.databind.*;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import org.springframework.web.server.ResponseStatusException;
import static dev.depot.Catalog.require;
import static org.springframework.http.HttpStatus.*;

/** Bounded object input. Reject duplicate keys before mapping to domain values. */
final class JsonInput {
    private static final int CAP=2*1024*1024;
    private static final ObjectReader JSON=Catalog.json.reader()
            .with(DeserializationFeature.FAIL_ON_READING_DUP_TREE_KEY,DeserializationFeature.FAIL_ON_TRAILING_TOKENS);
    static JsonNode body(HttpServletRequest request) throws IOException {
        byte[] bytes=request.getInputStream().readNBytes(CAP+1);
        if(bytes.length>CAP) throw new ResponseStatusException(PAYLOAD_TOO_LARGE,"JSON-Anfragen sind auf 2 MiB begrenzt.");
        try{
            JsonNode result=JSON.readTree(bytes);
            require(result!=null && result.isObject(),"JSON-Objekt erforderlich.");
            return result;
        }catch(com.fasterxml.jackson.core.JsonProcessingException e){
            throw new ResponseStatusException(BAD_REQUEST,"Ungültige JSON-Daten.");
        }
    }
}
