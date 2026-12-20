package io.donghof.ws;

import io.donghof.core.Player;
import io.donghof.core.VenueState;
import io.donghof.service.CounterService;
import io.donghof.service.SpaceService;
import org.springframework.context.event.EventListener;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.messaging.SessionConnectedEvent;
import org.springframework.web.socket.messaging.SessionDisconnectEvent;

import java.security.Principal;

/** STOMP 세션 생명주기 → 도메인 상태 반영. */
@Component
public class StompEventListener {

    private final VenueState venue;
    private final SpaceService spaces;
    private final CounterService counter;

    public StompEventListener(VenueState venue, SpaceService spaces, CounterService counter) {
        this.venue = venue;
        this.spaces = spaces;
        this.counter = counter;
    }

    @EventListener
    public void onConnected(SessionConnectedEvent event) {
        Principal user = event.getUser();
        if (user == null) {
            return;
        }
        String sessionId = StompHeaderAccessor.wrap(event.getMessage()).getSessionId();
        venue.bindSession(user.getName(), sessionId);
        venue.find(user.getName()).filter(Player::isMaster).ifPresent(counter::onMasterConnected);
    }

    @EventListener
    public void onDisconnect(SessionDisconnectEvent event) {
        Principal user = event.getUser();
        if (user == null) {
            return;
        }
        venue.disconnect(user.getName(), event.getSessionId()).ifPresent(change -> {
            spaces.applyChange(change);
            if (change.player().isMaster()) {
                counter.onMasterDisconnected(change.player());
            }
        });
    }
}
