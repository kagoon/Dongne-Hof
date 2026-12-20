package io.donghof.ws;

import io.donghof.core.ErrorCode;
import io.donghof.core.Player;
import io.donghof.core.Room;
import io.donghof.core.VenueException;
import io.donghof.core.VenueState;
import io.donghof.service.Broadcaster;
import io.donghof.service.CounterService;
import io.donghof.service.SpaceService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.messaging.handler.annotation.MessageExceptionHandler;
import org.springframework.messaging.handler.annotation.MessageMapping;
import org.springframework.messaging.handler.annotation.Payload;
import org.springframework.messaging.simp.annotation.SendToUser;
import org.springframework.stereotype.Controller;

import java.security.Principal;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 실시간 명령 처리. 모든 핸들러는 Principal(playerId) 만 신뢰하고, 페이로드의 신원 정보는 쓰지 않는다.
 */
@Controller
public class GameMessageController {
    private static final Logger log = LoggerFactory.getLogger(GameMessageController.class);

    private final VenueState venue;
    private final Broadcaster out;
    private final SpaceService spaces;
    private final CounterService counter;

    public GameMessageController(VenueState venue, Broadcaster out, SpaceService spaces, CounterService counter) {
        this.venue = venue;
        this.out = out;
        this.spaces = spaces;
        this.counter = counter;
    }

    /** 구독 직후 클라이언트가 보냄: 스냅샷 수신 + 공간에 join 알림. */
    @MessageMapping("/hello")
    public void hello(Principal principal) {
        Player p = venue.require(principal.getName());
        out.toSpaceExcept(p.spaceId(), p.id(), "player.join", p.view());
        spaces.sendSnapshot(p);
        counter.greet(p);
    }

    @MessageMapping("/move")
    public void move(Principal principal, @Payload Commands.Move cmd) {
        VenueState.Move m = venue.move(principal.getName(), cmd.x(), cmd.y());
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("id", m.player().id());
        data.put("fromX", Math.round(m.fromX()));
        data.put("fromY", Math.round(m.fromY()));
        data.put("x", Math.round(m.toX()));
        data.put("y", Math.round(m.toY()));
        out.toSpace(m.spaceId(), "player.move", data);
    }

    @MessageMapping("/chat")
    public void chat(Principal principal, @Payload Commands.Chat cmd) {
        String text = venue.chat(principal.getName(), cmd.text());
        if (text == null) {
            return;
        }
        Player p = venue.require(principal.getName());
        out.toSpace(p.spaceId(), "chat", Map.of("id", p.id(), "nickname", p.nickname(), "text", text));
        counter.maybeReplyToChat(p, text);
    }

    @MessageMapping("/cheers")
    public void cheers(Principal principal) {
        String spaceId = venue.cheers(principal.getName());
        Player p = venue.require(principal.getName());
        out.toSpace(spaceId, "cheers", Map.of("id", p.id(), "nickname", p.nickname()));
    }

    @MessageMapping("/order")
    public void order(Principal principal, @Payload Commands.Order cmd) {
        counter.order(venue.require(principal.getName()), cmd.dish());
    }

    @MessageMapping("/room.create")
    public void createRoom(Principal principal, @Payload Commands.RoomCreate cmd) {
        Room room = venue.createRoom(principal.getName(), cmd.name(), cmd.capacity(), cmd.password());
        out.toUser(principal.getName(), "room.created",
                Map.of("roomId", room.id(), "inviteCode", room.inviteCode()));
        spaces.applyChange(venue.joinAsOwner(principal.getName(), room));
    }

    @MessageMapping("/room.join")
    public void joinRoom(Principal principal, @Payload Commands.RoomJoin cmd) {
        VenueState.SpaceChange change;
        if (cmd.inviteCode() != null && !cmd.inviteCode().isBlank()) {
            change = venue.joinByInvite(principal.getName(), cmd.inviteCode());
        } else if (cmd.roomId() != null) {
            change = venue.joinRoom(principal.getName(), cmd.roomId(), cmd.password());
        } else {
            throw new VenueException(ErrorCode.ROOM_NOT_FOUND);
        }
        spaces.applyChange(change);
    }

    @MessageMapping("/room.leave")
    public void leaveRoom(Principal principal) {
        spaces.applyChange(venue.leaveToHall(principal.getName()));
    }

    @MessageMapping("/master.serve")
    public void serve(Principal principal, @Payload Commands.Serve cmd) {
        counter.serveByMaster(venue.require(principal.getName()), cmd.orderId(), cmd.comment());
    }

    // ------------------------------------------------------------ 오류 → 본인 큐

    @MessageExceptionHandler(VenueException.class)
    @SendToUser(destinations = Broadcaster.USER_QUEUE, broadcast = false)
    public ServerEvent onVenueError(VenueException e) {
        return ServerEvent.of("error", Map.of("code", e.code().name(), "message", e.getMessage()));
    }

    @MessageExceptionHandler(Exception.class)
    @SendToUser(destinations = Broadcaster.USER_QUEUE, broadcast = false)
    public ServerEvent onUnexpected(Exception e) {
        log.warn("unexpected ws error", e);
        return ServerEvent.of("error", Map.of("code", "INTERNAL", "message", "잠시 문제가 생겼어요."));
    }
}
