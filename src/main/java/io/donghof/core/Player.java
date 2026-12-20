package io.donghof.core;

/**
 * 접속 중인 손님 또는 마스터. 회원 정보가 아니라 "이번 방문"의 세션 객체다.
 * 위치/공간 필드는 volatile 이고, 공간 이동(멤버십 변경)은 VenueState 가 이 객체를 모니터로 직렬화한다.
 */
public final class Player {
    public enum Role { GUEST, MASTER }

    private final String id;
    private final String nickname;
    private final Avatar avatar;
    private final Role role;
    private final String token;
    private final long createdAt;

    private volatile String spaceId;
    private volatile double x;
    private volatile double y;
    private volatile String sessionId;      // 바인딩된 STOMP 세션. null 이면 아직 WS 미접속
    private volatile long lastCheersAt;

    final TokenBucket moveBucket;
    final TokenBucket chatBucket;
    final TokenBucket actionBucket;

    Player(String id, String nickname, Avatar avatar, Role role, String token, long now) {
        this.id = id;
        this.nickname = nickname;
        this.avatar = avatar;
        this.role = role;
        this.token = token;
        this.createdAt = now;
        this.moveBucket = new TokenBucket(10, 8, now);
        this.chatBucket = new TokenBucket(4, 1, now);
        this.actionBucket = new TokenBucket(3, 0.2, now);
    }

    public String id() { return id; }
    public String nickname() { return nickname; }
    public Avatar avatar() { return avatar; }
    public Role role() { return role; }
    public boolean isMaster() { return role == Role.MASTER; }
    String token() { return token; }
    public long createdAt() { return createdAt; }
    public String spaceId() { return spaceId; }
    public double x() { return x; }
    public double y() { return y; }
    public String sessionId() { return sessionId; }

    void spaceId(String spaceId) { this.spaceId = spaceId; }
    void position(double x, double y) { this.x = x; this.y = y; }
    void sessionId(String sessionId) { this.sessionId = sessionId; }
    long lastCheersAt() { return lastCheersAt; }
    void lastCheersAt(long t) { this.lastCheersAt = t; }

    public PlayerView view() {
        return new PlayerView(id, nickname, avatar, role.name(), Math.round(x), Math.round(y));
    }

    /** 클라이언트로 내려가는 공개 정보. 토큰·세션ID는 절대 포함하지 않는다. */
    public record PlayerView(String id, String nickname, Avatar avatar, String role, long x, long y) {
    }
}
