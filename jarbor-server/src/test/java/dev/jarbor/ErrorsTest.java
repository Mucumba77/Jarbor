package dev.jarbor;

import dev.jarbor.shared.ApiError;
import dev.jarbor.shared.Inputs;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.server.ResponseStatusException;

import static org.junit.jupiter.api.Assertions.*;

class ErrorsTest {
    private final Errors errors=new Errors();

    private static void verify(ResponseEntity<ApiError> response,int code,String message){
        assertEquals(code,response.getStatusCode().value());
        var json=Inputs.json.valueToTree(response.getBody());
        assertEquals(message,json.path("message").stringValue());
        var entries=json.path("errors");
        assertEquals(1,entries.size());
        assertEquals(code,entries.path(0).path("status").intValue());
        assertEquals(message,entries.path(0).path("message").stringValue());
    }

    @Test void preservesStatusReasonAndResponseHeaders(){
        var failure=new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,"Bitte später erneut versuchen.") {
            @Override public HttpHeaders getHeaders(){
                var headers=new HttpHeaders();
                headers.set(HttpHeaders.RETRY_AFTER,"60");
                return headers;
            }
        };
        var result=errors.status(failure);
        verify(result,429,failure.getReason());
        assertEquals("60",result.getHeaders().getFirst(HttpHeaders.RETRY_AFTER));
    }

    @Test void errorsExposeOnlyClientMessages(){
        verify(errors.status(new ResponseStatusException(HttpStatus.NOT_FOUND,null,new Exception("private"))),
                404,"Anfrage fehlgeschlagen");
        verify(errors.conflict(),409,"Schlüssel bereits vorhanden");
        verify(errors.unreadable(),400,"Anfrageinhalt fehlt oder ist ungültig.");
        verify(errors.invalidArgument(),400,"Ungültiger Anfrageparameter.");
    }
}
