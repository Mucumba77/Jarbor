package dev.jarbor;

import dev.jarbor.shared.ApiError;
import java.util.Objects;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.ResponseEntity;

@RestControllerAdvice
class Errors {
    @ExceptionHandler(ResponseStatusException.class)
    ResponseEntity<ApiError> status(ResponseStatusException e){
        var status=e.getStatusCode();
        return ResponseEntity.status(status).headers(e.getHeaders())
                .body(ApiError.of(status.value(),Objects.toString(e.getReason(),"Anfrage fehlgeschlagen")));
    }
    @ExceptionHandler(DuplicateKeyException.class)
    ResponseEntity<ApiError> conflict(){
        return ResponseEntity.status(409).body(ApiError.of(409,"Schlüssel bereits vorhanden"));
    }

    // Conversion errors may include raw request values. Never expose parser diagnostics.
    @ExceptionHandler({HttpMessageNotReadableException.class,MethodArgumentNotValidException.class})
    ResponseEntity<ApiError> unreadable(){
        return ResponseEntity.badRequest().body(ApiError.of(400,"Anfrageinhalt fehlt oder ist ungültig."));
    }

    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    ResponseEntity<ApiError> invalidArgument(){
        return ResponseEntity.badRequest().body(ApiError.of(400,"Ungültiger Anfrageparameter."));
    }
}
