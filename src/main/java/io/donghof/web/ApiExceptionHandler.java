package io.donghof.web;

import io.donghof.core.VenueException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import java.util.Map;

@RestControllerAdvice
public class ApiExceptionHandler {

    @ExceptionHandler(VenueException.class)
    public ResponseEntity<Map<String, String>> venue(VenueException e) {
        HttpStatus status = switch (e.code()) {
            case HALL_FULL, ROOM_FULL, MASTER_ALREADY_ONLINE -> HttpStatus.CONFLICT;
            case ROOM_NOT_FOUND -> HttpStatus.NOT_FOUND;
            case RATE_LIMITED, TOO_MANY_ATTEMPTS -> HttpStatus.TOO_MANY_REQUESTS;
            case MASTER_AUTH_FAILED, UNAUTHORIZED -> HttpStatus.UNAUTHORIZED;
            case MASTER_DISABLED -> HttpStatus.FORBIDDEN;
            default -> HttpStatus.BAD_REQUEST;
        };
        return ResponseEntity.status(status).body(Map.of("code", e.code().name(), "message", e.getMessage()));
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<Map<String, String>> badBody() {
        return ResponseEntity.badRequest().body(Map.of("code", "BAD_REQUEST", "message", "요청 형식이 올바르지 않아요."));
    }
}
