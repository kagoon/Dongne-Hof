package io.donghof.ws;

import io.donghof.core.Player;
import io.donghof.core.VenueState;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageChannel;
import org.springframework.messaging.MessageDeliveryException;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.messaging.support.MessageHeaderAccessor;
import org.springframework.stereotype.Component;

/**
 * 인바운드 STOMP 프레임 검사.
 * <ul>
 *   <li>CONNECT: native header "token" 으로 입장 토큰 확인 → Principal(playerId) 설정.</li>
 *   <li>SUBSCRIBE: /user/queue/** 이외 구독 거부(다른 사람 큐·임의 토픽 엿보기 차단).</li>
 *   <li>SEND: 인증된 세션만.</li>
 * </ul>
 */
@Component
public class StompAuthInterceptor implements ChannelInterceptor {

    public static final String TOKEN_HEADER = "token";

    private final VenueState venue;

    public StompAuthInterceptor(VenueState venue) {
        this.venue = venue;
    }

    @Override
    public Message<?> preSend(Message<?> message, MessageChannel channel) {
        StompHeaderAccessor acc = MessageHeaderAccessor.getAccessor(message, StompHeaderAccessor.class);
        if (acc == null || acc.getCommand() == null) {
            return message;
        }
        StompCommand cmd = acc.getCommand();
        if (StompCommand.CONNECT.equals(cmd)) {
            String token = acc.getFirstNativeHeader(TOKEN_HEADER);
            Player p = venue.authenticate(token)
                    .orElseThrow(() -> new MessageDeliveryException("UNAUTHORIZED"));
            acc.setUser(new StompPrincipal(p.id()));
        } else if (StompCommand.SUBSCRIBE.equals(cmd)) {
            String dest = acc.getDestination();
            if (acc.getUser() == null || dest == null || !dest.startsWith("/user/queue/")) {
                throw new MessageDeliveryException("FORBIDDEN_DESTINATION");
            }
        } else if (StompCommand.SEND.equals(cmd)) {
            if (acc.getUser() == null) {
                throw new MessageDeliveryException("UNAUTHORIZED");
            }
        }
        return message;
    }
}
