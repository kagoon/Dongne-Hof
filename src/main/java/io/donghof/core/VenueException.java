package io.donghof.core;

public class VenueException extends RuntimeException {
    private final ErrorCode code;

    public VenueException(ErrorCode code) {
        super(code.defaultMessage());
        this.code = code;
    }

    public ErrorCode code() {
        return code;
    }
}
