package dev.depot;

import java.util.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.ResponseEntity;

@RestControllerAdvice
class Errors {
    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<?> status(ResponseStatusException e){
        return error(e.getStatusCode().value(),Objects.toString(e.getReason(),"Anfrage fehlgeschlagen"));
    }
    @ExceptionHandler(DuplicateKeyException.class)
    ResponseEntity<?> conflict(){
        return error(409,"Schlüssel bereits vorhanden");
    }
    private ResponseEntity<?> error(int code,String message){
        return ResponseEntity.status(code).body(Map.of("message",message,
            "errors",List.of(Map.of("status",code,"message",message))));
    }
}
