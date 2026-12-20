package io.donghof.service;

import io.donghof.core.MasterSession;
import io.donghof.core.Player;
import io.donghof.core.Room;
import io.donghof.core.VenueState;
import org.springframework.stereotype.Service;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** 공간 진입/이탈 시 스냅샷과 join/leave 브로드캐스트를 일관되게 처리한다. */
@Service
public class SpaceService {

    private final VenueState venue;
    private final Broadcaster out;
    private final MasterSession masterSession;

    public SpaceService(VenueState venue, Broadcaster out, MasterSession masterSession) {
        this.venue = venue;
        this.out = out;
        this.masterSession = masterSession;
    }

    /** 공간 이동 결과를 반영: 이전 공간엔 leave, 새 공간엔 join, 본인에겐 snapshot. */
    public void applyChange(VenueState.SpaceChange change) {
        Player p = change.player();
        String from = change.fromSpaceId();
        String to = change.toSpaceId();
        if (from != null && !from.equals(to)) {
            out.toSpace(from, "player.leave", Map.of("id", p.id()));
        }
        if (to != null) {
            if (!to.equals(from)) {
                out.toSpaceExcept(to, p.id(), "player.join", p.view());
            }
            sendSnapshot(p);
        }
    }

    public void sendSnapshot(Player p) {
        Room room = venue.currentRoom(p);
        Map<String, Object> snap = new LinkedHashMap<>();
        snap.put("self", p.view());
        snap.put("space", spaceView(room, true));
        snap.put("players", room.members().stream().map(Player::view).toList());
        snap.put("counter", counterView());
        out.toUser(p.id(), "snapshot", snap);
    }

    public Map<String, Object> counterView() {
        return Map.of("mode", masterSession.mode().name(), "name", masterSession.counterName());
    }

    /** includeSecret=true 는 해당 방 멤버에게만(초대 링크 공유용). 목록 API 에는 절대 false. */
    public static Map<String, Object> spaceView(Room r, boolean includeSecret) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", r.id());
        m.put("type", r.type().name());
        m.put("name", r.name());
        m.put("capacity", r.capacity());
        m.put("count", r.guestCount());
        m.put("locked", r.locked());
        Room.Geometry g = r.geometry();
        m.put("width", g.width());
        m.put("height", g.height());
        m.put("bounds", List.of(g.minX(), g.minY(), g.maxX(), g.maxY()));
        if (includeSecret && r.inviteCode() != null) {
            m.put("inviteCode", r.inviteCode());
        }
        return m;
    }
}
