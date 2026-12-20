package io.donghof.ws;

import java.security.Principal;

/** STOMP 세션의 사용자 = playerId. convertAndSendToUser(playerId, ...) 의 키가 된다. */
public record StompPrincipal(String playerId) implements Principal {
    @Override
    public String getName() {
        return playerId;
    }
}
