package io.donghof.core;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 하나의 "공간". 홀(HALL)도 정원 30짜리 Room 이고, 프라이빗 룸(PRIVATE)은 무한히 생성되는 가상 인스턴스다.
 * 멤버십 변경은 이 객체의 모니터로 원자화한다(정원 체크와 추가가 한 번에 일어나야 하므로).
 * 마스터는 정원에 포함하지 않는다.
 */
public final class Room {
    public enum Type { HALL, PRIVATE }

    /** 공간 좌표계. 서버는 이 범위로 이동 목표를 클램프한다(장애물 판정은 클라이언트 몫). */
    public record Geometry(int width, int height, int minX, int minY, int maxX, int maxY,
                           int spawnX, int spawnY, int spawnSpread) {
        public static final Geometry HALL = new Geometry(1200, 800, 40, 300, 1160, 770, 600, 700, 160);
        /** 홀 카운터 안쪽(마스터 전용) 최소 y */
        public static final int COUNTER_MIN_Y = 232;
        public static final Geometry PRIVATE = new Geometry(640, 480, 50, 170, 590, 450, 320, 380, 120);
    }

    private static final int MAX_FAILS = 5;
    private static final long LOCK_MS = 60_000;
    private static final int MAX_FAILS_ROOM_WIDE = 20;
    private static final long LOCK_MS_ROOM_WIDE = 5 * 60_000;
    private static final String ROOM_WIDE = "*";

    private final String id;
    private final Type type;
    private final String name;
    private final int capacity;
    private final Geometry geometry;
    private final String ownerId;
    private final String inviteCode;
    private final byte[] passwordSalt;
    private final byte[] passwordHash;
    private final long createdAt;

    private final Map<String, Player> members = new LinkedHashMap<>(); // guarded by this
    private int guestCount;                                            // guarded by this
    private long emptySince;                                           // guarded by this
    private boolean retired;                                           // guarded by this

    private final Map<String, Attempts> attempts = new ConcurrentHashMap<>();

    Room(String id, Type type, String name, int capacity, Geometry geometry,
         String ownerId, String inviteCode, String password, long now) {
        this.id = id;
        this.type = type;
        this.name = name;
        this.capacity = capacity;
        this.geometry = geometry;
        this.ownerId = ownerId;
        this.inviteCode = inviteCode;
        if (password != null) {
            this.passwordSalt = PasswordHasher.newSalt();
            this.passwordHash = PasswordHasher.hash(password, passwordSalt);
        } else {
            this.passwordSalt = null;
            this.passwordHash = null;
        }
        this.createdAt = now;
        this.emptySince = now;
    }

    public String id() { return id; }
    public Type type() { return type; }
    public String name() { return name; }
    public int capacity() { return capacity; }
    public Geometry geometry() { return geometry; }
    public String ownerId() { return ownerId; }
    public String inviteCode() { return inviteCode; }
    public boolean locked() { return passwordHash != null; }
    public long createdAt() { return createdAt; }

    /** 정원 체크 + 추가를 원자적으로. 이미 멤버면 true. 폐쇄된 방이면 false. */
    synchronized boolean tryJoin(Player p) {
        if (retired) {
            return false;
        }
        if (members.containsKey(p.id())) {
            return true;
        }
        boolean counted = !p.isMaster();
        if (counted && guestCount >= capacity) {
            return false;
        }
        members.put(p.id(), p);
        if (counted) {
            guestCount++;
        }
        return true;
    }

    synchronized void leave(String playerId, long now) {
        Player removed = members.remove(playerId);
        if (removed != null && !removed.isMaster()) {
            guestCount--;
        }
        if (members.isEmpty()) {
            emptySince = now;
        }
    }

    /** 일정 시간 비어 있던 방을 폐쇄. 폐쇄 이후 tryJoin 은 실패하므로 "폐쇄 중 입장" 경쟁이 없다. */
    synchronized boolean tryRetire(long now, long emptyTtlMs) {
        if (type == Type.HALL || retired) {
            return retired;
        }
        if (members.isEmpty() && now - emptySince >= emptyTtlMs) {
            retired = true;
        }
        return retired;
    }

    synchronized boolean isRetired() { return retired; }

    public synchronized int guestCount() { return guestCount; }

    public synchronized List<Player> members() { return new ArrayList<>(members.values()); }

    public synchronized List<String> memberIds() { return new ArrayList<>(members.keySet()); }

    // ---- 비밀번호 시도 제한 (플레이어별) ----

    void verifyPassword(String playerId, String password, long now) {
        if (!locked()) {
            return;
        }
        // 방 전체 한도: 닉네임을 바꿔 재입장하며 개인 한도를 우회하는 무차별 대입 방지
        Attempts global = attempts.computeIfAbsent(ROOM_WIDE, k -> new Attempts());
        synchronized (global) {
            if (global.lockedUntil > now) {
                throw new VenueException(ErrorCode.TOO_MANY_ATTEMPTS);
            }
        }
        Attempts a = attempts.computeIfAbsent(playerId, k -> new Attempts());
        synchronized (a) {
            if (a.lockedUntil > now) {
                throw new VenueException(ErrorCode.TOO_MANY_ATTEMPTS);
            }
            if (PasswordHasher.matches(password, passwordSalt, passwordHash)) {
                attempts.remove(playerId);
                return;
            }
            synchronized (global) {
                if (++global.fails >= MAX_FAILS_ROOM_WIDE) {
                    global.fails = 0;
                    global.lockedUntil = now + LOCK_MS_ROOM_WIDE;
                }
            }
            a.fails++;
            if (a.fails >= MAX_FAILS) {
                a.fails = 0;
                a.lockedUntil = now + LOCK_MS;
                throw new VenueException(ErrorCode.TOO_MANY_ATTEMPTS);
            }
            throw new VenueException(ErrorCode.WRONG_PASSWORD);
        }
    }

    private static final class Attempts {
        int fails;
        long lockedUntil;
    }
}
