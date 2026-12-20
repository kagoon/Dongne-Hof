package io.donghof.core;

import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.LongSupplier;
import java.util.regex.Pattern;

/**
 * 가게 전체의 인메모리 상태(단일 인스턴스 기준).
 *
 * <h3>동시성 규칙</h3>
 * <ul>
 *   <li>조회용 맵은 ConcurrentHashMap.</li>
 *   <li>정원 체크+입장은 {@link Room} 모니터에서 원자적으로.</li>
 *   <li>한 플레이어의 공간 이동/퇴장은 {@link Player} 모니터로 직렬화 → "두 방에 동시에 존재" 방지.</li>
 *   <li>락 순서는 항상 Player → Room. Room 안에서 Player 락을 잡지 않으므로 데드락이 없다.</li>
 * </ul>
 * 스케일아웃(다중 인스턴스) 시에는 이 클래스를 Redis 기반 구현으로 교체하고 STOMP 브로커를 외부 브로커로 바꾼다.
 */
public final class VenueState {
    public static final String HALL_ID = "hall";

    private static final Pattern PASSWORD = Pattern.compile("^\\d{4}$");
    private static final char[] INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789".toCharArray();

    private final VenueRules rules;
    private final LongSupplier clock;
    private final SecureRandom random = new SecureRandom();

    private final Room hall;
    private final Map<String, Room> rooms = new ConcurrentHashMap<>();       // hall 포함
    private final Map<String, String> inviteToRoom = new ConcurrentHashMap<>();
    private final Map<String, Player> players = new ConcurrentHashMap<>();
    private final Map<String, String> tokenToPlayer = new ConcurrentHashMap<>();

    public VenueState(VenueRules rules, LongSupplier clock) {
        this.rules = rules;
        this.clock = clock;
        this.hall = new Room(HALL_ID, Room.Type.HALL, "동네호프 홀", rules.hallCapacity(),
                Room.Geometry.HALL, null, null, null, clock.getAsLong());
        rooms.put(HALL_ID, hall);
    }

    public record Entry(Player player, String token) {
    }

    public record SpaceChange(Player player, String fromSpaceId, String toSpaceId) {
    }

    public record Move(Player player, String spaceId, double fromX, double fromY, double toX, double toY) {
    }

    // ------------------------------------------------------------------ 입장/퇴장

    /** 무가입 입장. inviteCode 가 있으면 해당 룸으로 바로(홀 정원과 무관), 없으면 홀로. */
    public Entry enterGuest(String rawNickname, Avatar avatar, String inviteCode) {
        String nickname = TextSanitizer.clean(rawNickname, 12);
        if (nickname.isEmpty()) {
            throw new VenueException(ErrorCode.INVALID_NICKNAME);
        }
        Avatar valid = AvatarCatalog.validate(avatar);
        Room target = hall;
        if (inviteCode != null && !inviteCode.isBlank()) {
            target = findByInvite(inviteCode).orElseThrow(() -> new VenueException(ErrorCode.ROOM_NOT_FOUND));
        }
        return admit(nickname, valid, Player.Role.GUEST, target);
    }

    /** 마스터 입장. 인증은 호출 측(MasterAuthService)에서 끝낸 뒤 호출한다. 정원에 포함되지 않는다. */
    public Entry enterMaster(String rawNickname, Avatar avatar) {
        String nickname = TextSanitizer.clean(rawNickname, 12);
        if (nickname.isEmpty()) {
            nickname = "마스터";
        }
        // 마스터 전용 차림(두건 + 작업복). 손님은 화이트리스트에 없어서 고를 수 없다.
        Avatar v = AvatarCatalog.validate(avatar);
        Avatar look = new Avatar(v.body(), "master_bandana", v.hairColor(), "master", v.outfitColor(), v.prop());
        return admit(nickname, look, Player.Role.MASTER, hall);
    }

    private Entry admit(String nickname, Avatar avatar, Player.Role role, Room target) {
        long now = clock.getAsLong();
        String token = randomToken();
        Player p = new Player(newId("p-"), nickname, avatar, role, token, now);
        synchronized (p) {
            if (!target.tryJoin(p)) {
                throw new VenueException(target.type() == Room.Type.HALL ? ErrorCode.HALL_FULL : ErrorCode.ROOM_FULL);
            }
            p.spaceId(target.id());
            placeAtSpawn(p, target, role == Player.Role.MASTER);
            players.put(p.id(), p);
            tokenToPlayer.put(token, p.id());
        }
        return new Entry(p, token);
    }

    public Optional<Player> authenticate(String token) {
        if (token == null || token.isBlank()) {
            return Optional.empty();
        }
        String id = tokenToPlayer.get(token);
        return id == null ? Optional.empty() : Optional.ofNullable(players.get(id));
    }

    /** STOMP 세션 바인딩. 같은 토큰으로 새 탭을 열면 마지막 세션이 이긴다. */
    public void bindSession(String playerId, String sessionId) {
        Player p = players.get(playerId);
        if (p != null) {
            p.sessionId(sessionId);
        }
    }

    /** WS 종료. 다른 세션으로 이미 갈아탄 경우(탭 교체)는 무시한다. */
    public Optional<SpaceChange> disconnect(String playerId, String sessionId) {
        Player p = players.get(playerId);
        if (p == null || (p.sessionId() != null && !p.sessionId().equals(sessionId))) {
            return Optional.empty();
        }
        return remove(p);
    }

    private Optional<SpaceChange> remove(Player p) {
        synchronized (p) {
            if (players.remove(p.id()) == null) {
                return Optional.empty();
            }
            tokenToPlayer.remove(p.token());
            String from = p.spaceId();
            Room room = from == null ? null : rooms.get(from);
            if (room != null) {
                room.leave(p.id(), clock.getAsLong());
            }
            return Optional.of(new SpaceChange(p, from, null));
        }
    }

    // ------------------------------------------------------------------ 프라이빗 룸

    public Room createRoom(String playerId, String rawName, int capacity, String password) {
        Player p = require(playerId);
        String name = TextSanitizer.clean(rawName, 16);
        if (name.isEmpty() || capacity < rules.roomMinCapacity() || capacity > rules.roomMaxCapacity()) {
            throw new VenueException(ErrorCode.INVALID_ROOM);
        }
        String pw = (password == null || password.isBlank()) ? null : password.trim();
        if (pw != null && !PASSWORD.matcher(pw).matches()) {
            throw new VenueException(ErrorCode.INVALID_PASSWORD_FORMAT);
        }
        if (!p.actionBucket.tryConsume(clock.getAsLong())) {
            throw new VenueException(ErrorCode.RATE_LIMITED);
        }
        if (rooms.size() - 1 >= rules.maxRooms()) {
            throw new VenueException(ErrorCode.TOO_MANY_ROOMS);
        }
        String id = newId("r-");
        String invite = uniqueInviteCode();
        Room room = new Room(id, Room.Type.PRIVATE, name, capacity, Room.Geometry.PRIVATE,
                p.id(), invite, pw, clock.getAsLong());
        rooms.put(id, room);
        inviteToRoom.put(invite, id);
        return room;
    }

    public SpaceChange joinRoom(String playerId, String roomId, String password) {
        Player p = require(playerId);
        Room room = rooms.get(roomId);
        if (room == null || room.type() != Room.Type.PRIVATE || room.isRetired()) {
            throw new VenueException(ErrorCode.ROOM_NOT_FOUND);
        }
        if (!roomId.equals(p.spaceId())) {
            room.verifyPassword(p.id(), password, clock.getAsLong());
        }
        return moveTo(p, room);
    }

    /** 초대 코드는 비밀번호를 대신하는 비밀 값이다(링크를 받은 사람은 비번 없이 입장). */
    public SpaceChange joinByInvite(String playerId, String inviteCode) {
        Player p = require(playerId);
        Room room = findByInvite(inviteCode).orElseThrow(() -> new VenueException(ErrorCode.ROOM_NOT_FOUND));
        return moveTo(p, room);
    }

    /** 생성자가 방 생성 직후 바로 들어갈 때(비번 확인 생략). */
    public SpaceChange joinAsOwner(String playerId, Room room) {
        Player p = require(playerId);
        if (!p.id().equals(room.ownerId())) {
            throw new VenueException(ErrorCode.ROOM_NOT_FOUND);
        }
        return moveTo(p, room);
    }

    public SpaceChange leaveToHall(String playerId) {
        return moveTo(require(playerId), hall);
    }

    private SpaceChange moveTo(Player p, Room target) {
        synchronized (p) {
            if (!players.containsKey(p.id())) {
                throw new VenueException(ErrorCode.UNAUTHORIZED);
            }
            String from = p.spaceId();
            if (target.id().equals(from)) {
                return new SpaceChange(p, from, from);
            }
            if (!target.tryJoin(p)) {
                if (target.isRetired()) {
                    throw new VenueException(ErrorCode.ROOM_NOT_FOUND);
                }
                throw new VenueException(target.type() == Room.Type.HALL ? ErrorCode.HALL_FULL : ErrorCode.ROOM_FULL);
            }
            Room source = from == null ? null : rooms.get(from);
            if (source != null) {
                source.leave(p.id(), clock.getAsLong());
            }
            p.spaceId(target.id());
            placeAtSpawn(p, target, false);
            return new SpaceChange(p, from, target.id());
        }
    }

    // ------------------------------------------------------------------ 실시간 액션

    public Move move(String playerId, double x, double y) {
        Player p = require(playerId);
        if (!Double.isFinite(x) || !Double.isFinite(y)) {
            throw new VenueException(ErrorCode.RATE_LIMITED);
        }
        if (!p.moveBucket.tryConsume(clock.getAsLong())) {
            throw new VenueException(ErrorCode.RATE_LIMITED);
        }
        synchronized (p) {
            Room room = currentRoom(p);
            Room.Geometry g = room.geometry();
            double fx = p.x();
            double fy = p.y();
            double tx = clamp(x, g.minX(), g.maxX());
            double minY = p.isMaster() && room.type() == Room.Type.HALL ? Room.Geometry.COUNTER_MIN_Y : g.minY();
            double ty = clamp(y, minY, g.maxY());
            p.position(tx, ty);
            return new Move(p, room.id(), fx, fy, tx, ty);
        }
    }

    public String chat(String playerId, String rawText) {
        Player p = require(playerId);
        String text = TextSanitizer.clean(rawText, 80);
        if (text.isEmpty()) {
            return null;
        }
        if (!p.chatBucket.tryConsume(clock.getAsLong())) {
            throw new VenueException(ErrorCode.RATE_LIMITED);
        }
        return text;
    }

    /** 건배 쿨다운 체크. 통과하면 현재 공간 ID 반환. */
    public String cheers(String playerId) {
        Player p = require(playerId);
        long now = clock.getAsLong();
        synchronized (p) {
            if (now - p.lastCheersAt() < rules.cheersCooldownMs()) {
                throw new VenueException(ErrorCode.RATE_LIMITED);
            }
            p.lastCheersAt(now);
            return p.spaceId();
        }
    }

    /** 주문·생성 같은 비싼 액션용 레이트리밋. */
    public void consumeAction(String playerId) {
        if (!require(playerId).actionBucket.tryConsume(clock.getAsLong())) {
            throw new VenueException(ErrorCode.RATE_LIMITED);
        }
    }

    // ------------------------------------------------------------------ 조회

    public Player require(String playerId) {
        Player p = playerId == null ? null : players.get(playerId);
        if (p == null) {
            throw new VenueException(ErrorCode.UNAUTHORIZED);
        }
        return p;
    }

    public Optional<Player> find(String playerId) {
        return Optional.ofNullable(players.get(playerId));
    }

    public Room hall() {
        return hall;
    }

    public Optional<Room> room(String roomId) {
        return Optional.ofNullable(roomId == null ? null : rooms.get(roomId));
    }

    public Room currentRoom(Player p) {
        Room r = p.spaceId() == null ? null : rooms.get(p.spaceId());
        if (r == null) {
            throw new VenueException(ErrorCode.NOT_IN_SPACE);
        }
        return r;
    }

    public List<String> memberIds(String spaceId) {
        Room r = spaceId == null ? null : rooms.get(spaceId);
        return r == null ? List.of() : r.memberIds();
    }

    /** 공개 룸 목록(초대코드·비번 정보 제외). 최근 생성 순. */
    public List<Room> listPrivateRooms() {
        List<Room> list = new ArrayList<>();
        for (Room r : rooms.values()) {
            if (r.type() == Room.Type.PRIVATE && !r.isRetired()) {
                list.add(r);
            }
        }
        list.sort(Comparator.comparingLong(Room::createdAt).reversed());
        return list;
    }

    public Collection<Player> players() {
        return players.values();
    }

    public Optional<Room> findByInvite(String inviteCode) {
        if (inviteCode == null) {
            return Optional.empty();
        }
        String id = inviteToRoom.get(inviteCode.trim().toUpperCase());
        return id == null ? Optional.empty() : room(id).filter(r -> !r.isRetired());
    }

    // ------------------------------------------------------------------ 청소

    /** 주기 호출: WS 미접속 입장 예약 회수, 오래 빈 룸 폐쇄. 제거된 플레이어 목록 반환. */
    public List<SpaceChange> sweep() {
        long now = clock.getAsLong();
        List<SpaceChange> removed = new ArrayList<>();
        for (Player p : players.values()) {
            if (p.sessionId() == null && now - p.createdAt() > rules.pendingEntryTtlMs()) {
                remove(p).ifPresent(removed::add);
            }
        }
        for (Room r : rooms.values()) {
            if (r.tryRetire(now, rules.emptyRoomTtlMs())) {
                rooms.remove(r.id());
                if (r.inviteCode() != null) {
                    inviteToRoom.remove(r.inviteCode());
                }
            }
        }
        return removed;
    }

    // ------------------------------------------------------------------ util

    private void placeAtSpawn(Player p, Room room, boolean atCounter) {
        Room.Geometry g = room.geometry();
        if (atCounter) {
            p.position(600, 236);
            return;
        }
        double sx = g.spawnX() + (random.nextDouble() * 2 - 1) * g.spawnSpread();
        double sy = g.spawnY() + (random.nextDouble() * 2 - 1) * 30;
        p.position(clamp(sx, g.minX(), g.maxX()), clamp(sy, g.minY(), g.maxY()));
    }

    private String uniqueInviteCode() {
        for (int attempt = 0; attempt < 20; attempt++) {
            StringBuilder sb = new StringBuilder(8);
            for (int i = 0; i < 8; i++) {
                sb.append(INVITE_ALPHABET[random.nextInt(INVITE_ALPHABET.length)]);
            }
            String code = sb.toString();
            if (!inviteToRoom.containsKey(code)) {
                return code;
            }
        }
        throw new IllegalStateException("invite code space exhausted");
    }

    private String randomToken() {
        byte[] b = new byte[32];
        random.nextBytes(b);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(b);
    }

    private String newId(String prefix) {
        byte[] b = new byte[9];
        random.nextBytes(b);
        return prefix + Base64.getUrlEncoder().withoutPadding().encodeToString(b);
    }

    private static double clamp(double v, double min, double max) {
        return Math.max(min, Math.min(max, v));
    }
}
