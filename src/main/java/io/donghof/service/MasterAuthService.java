package io.donghof.service;

import io.donghof.config.DonghofProperties;
import io.donghof.core.Avatar;
import io.donghof.core.ErrorCode;
import io.donghof.core.MasterSession;
import io.donghof.core.TokenBucket;
import io.donghof.core.VenueException;
import io.donghof.core.VenueState;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 마스터 별도 인증. 1단계는 공유 비밀값(환경변수). 2단계에서 운영자 계정 + TOTP 로 교체 권장.
 * <ul>
 *   <li>비밀값 미설정 → 마스터 입장 비활성</li>
 *   <li>SHA-256 다이제스트 비교 + MessageDigest.isEqual 로 타이밍 공격 방지</li>
 *   <li>IP 당 분당 5회 시도 제한</li>
 * </ul>
 */
@Service
public class MasterAuthService {
    private static final Logger log = LoggerFactory.getLogger(MasterAuthService.class);

    private final VenueState venue;
    private final MasterSession master;
    private final byte[] secretDigest;
    private final Map<String, TokenBucket> attemptsByIp = new ConcurrentHashMap<>();

    public MasterAuthService(VenueState venue, MasterSession master, DonghofProperties props) {
        this.venue = venue;
        this.master = master;
        String secret = props.masterSecret();
        if (secret == null || secret.isBlank()) {
            this.secretDigest = null;
            log.warn("donghof.master-secret 미설정: 마스터 입장 비활성. 알바 AI 서아가 상시 근무합니다.");
        } else {
            if (secret.length() < 12) {
                log.warn("마스터 비밀값이 짧습니다(12자 이상 권장).");
            }
            this.secretDigest = sha256(secret);
        }
    }

    public VenueState.Entry login(String clientIp, String secret, String nickname, Avatar avatar) {
        if (secretDigest == null) {
            throw new VenueException(ErrorCode.MASTER_DISABLED);
        }
        long now = System.currentTimeMillis();
        if (attemptsByIp.size() > 10_000) {
            attemptsByIp.clear();
        }
        TokenBucket bucket = attemptsByIp.computeIfAbsent(clientIp, k -> new TokenBucket(5, 5.0 / 60, now));
        if (!bucket.tryConsume(now)) {
            throw new VenueException(ErrorCode.RATE_LIMITED);
        }
        if (secret == null || !MessageDigest.isEqual(sha256(secret), secretDigest)) {
            log.warn("master login failed ip={}", clientIp);
            throw new VenueException(ErrorCode.MASTER_AUTH_FAILED);
        }
        master.ensureVacant();
        return venue.enterMaster(nickname, avatar);
    }

    private static byte[] sha256(String s) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
