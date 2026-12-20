package io.donghof.core;

/** 플레이어별 단순 토큰 버킷. 메시지 폭주(이동·채팅·주문) 방지용. */
public final class TokenBucket {
    private final double capacity;
    private final double refillPerMs;
    private double tokens;
    private long lastRefill;

    public TokenBucket(double capacity, double refillPerSecond, long nowMillis) {
        this.capacity = capacity;
        this.refillPerMs = refillPerSecond / 1000.0;
        this.tokens = capacity;
        this.lastRefill = nowMillis;
    }

    public synchronized boolean tryConsume(long nowMillis) {
        long elapsed = Math.max(0, nowMillis - lastRefill);
        tokens = Math.min(capacity, tokens + elapsed * refillPerMs);
        lastRefill = nowMillis;
        if (tokens >= 1.0) {
            tokens -= 1.0;
            return true;
        }
        return false;
    }
}
