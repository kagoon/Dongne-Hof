package io.donghof.web;

import io.donghof.core.Avatar;
import io.donghof.core.MasterSession;
import io.donghof.core.Room;
import io.donghof.core.VenueState;
import io.donghof.service.MasterAuthService;
import io.donghof.service.SpaceService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/**
 * 무가입 입장 REST. 입장 성공 시 1회성 세션 토큰을 내려주고, 클라이언트는 이 토큰으로 STOMP CONNECT 한다.
 * 토큰은 30초 안에 WS 로 넘어오지 않으면 회수된다(VenueSweeper).
 */
@RestController
@RequestMapping("/api")
public class EntryController {

    private final VenueState venue;
    private final MasterSession master;
    private final MasterAuthService masterAuth;

    public EntryController(VenueState venue, MasterSession master, MasterAuthService masterAuth) {
        this.venue = venue;
        this.master = master;
        this.masterAuth = masterAuth;
    }

    public record EnterRequest(String nickname, Avatar avatar, String inviteCode) {
    }

    public record MasterLoginRequest(String secret, String nickname, Avatar avatar) {
    }

    public record EnterResponse(String playerId, String token, String spaceId) {
    }

    @PostMapping("/enter")
    public EnterResponse enter(@RequestBody EnterRequest req) {
        VenueState.Entry e = venue.enterGuest(req.nickname(), req.avatar(), req.inviteCode());
        return new EnterResponse(e.player().id(), e.token(), e.player().spaceId());
    }

    @PostMapping("/master/login")
    public EnterResponse masterLogin(@RequestBody MasterLoginRequest req, HttpServletRequest http) {
        VenueState.Entry e = masterAuth.login(http.getRemoteAddr(), req.secret(), req.nickname(), req.avatar());
        return new EnterResponse(e.player().id(), e.token(), e.player().spaceId());
    }

    @GetMapping("/status")
    public Map<String, Object> status() {
        Room hall = venue.hall();
        return Map.of(
                "hall", Map.of("count", hall.guestCount(), "capacity", hall.capacity()),
                "counter", Map.of("mode", master.mode().name(), "name", master.counterName()),
                "rooms", venue.listPrivateRooms().size());
    }

    /** 공개 룸 목록. 초대 코드/비번 해시는 포함하지 않는다. */
    @GetMapping("/rooms")
    public List<Map<String, Object>> rooms() {
        return venue.listPrivateRooms().stream()
                .limit(100)
                .map(r -> SpaceService.spaceView(r, false))
                .toList();
    }

    /** 초대 링크 미리보기(입장 화면에서 방 이름 표시용). */
    @GetMapping("/invite")
    public ResponseEntity<Map<String, Object>> invite(@RequestParam String code) {
        return venue.findByInvite(code)
                .map(r -> ResponseEntity.ok(Map.<String, Object>of(
                        "name", r.name(), "count", r.guestCount(), "capacity", r.capacity())))
                .orElse(ResponseEntity.notFound().build());
    }
}
