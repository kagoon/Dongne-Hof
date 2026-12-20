package io.donghof.service;

import io.donghof.core.VenueState;
import io.donghof.ws.ServerEvent;
import org.springframework.messaging.simp.SimpMessagingTemplate;
import org.springframework.stereotype.Component;

import java.util.List;

/** 모든 서버 → 클라이언트 전송의 단일 출구. 공간 브로드캐스트 = 현재 멤버 개인 큐 팬아웃. */
@Component
public class Broadcaster {
    public static final String USER_QUEUE = "/queue/events";

    private final SimpMessagingTemplate template;
    private final VenueState venue;

    public Broadcaster(SimpMessagingTemplate template, VenueState venue) {
        this.template = template;
        this.venue = venue;
    }

    public void toUser(String playerId, String type, Object data) {
        template.convertAndSendToUser(playerId, USER_QUEUE, ServerEvent.of(type, data));
    }

    public void toSpace(String spaceId, String type, Object data) {
        toSpaceExcept(spaceId, null, type, data);
    }

    public void toSpaceExcept(String spaceId, String exceptPlayerId, String type, Object data) {
        ServerEvent event = ServerEvent.of(type, data);
        List<String> ids = venue.memberIds(spaceId);
        for (String id : ids) {
            if (!id.equals(exceptPlayerId)) {
                template.convertAndSendToUser(id, USER_QUEUE, event);
            }
        }
    }

    public void toEveryone(String type, Object data) {
        ServerEvent event = ServerEvent.of(type, data);
        venue.players().forEach(p -> template.convertAndSendToUser(p.id(), USER_QUEUE, event));
    }
}
