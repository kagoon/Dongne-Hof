package io.donghof.config;

import io.donghof.core.VenueRules;
import org.springframework.boot.context.properties.ConfigurationProperties;

import java.util.List;

/**
 * application.yml 의 donghof.* 설정.
 *
 * @param masterSecret 마스터 입장 비밀값. 비어 있으면 마스터 입장 자체가 비활성(안전한 기본값).
 *                     운영에선 반드시 환경변수 DONGHOF_MASTER_SECRET 로 주입하고 저장소에 커밋하지 않는다.
 */
@ConfigurationProperties(prefix = "donghof")
public record DonghofProperties(
        int hallCapacity,
        int roomMinCapacity,
        int roomMaxCapacity,
        int maxRooms,
        long pendingEntryTtlMs,
        long emptyRoomTtlMs,
        long cheersCooldownMs,
        long masterGraceMs,
        String masterSecret,
        List<String> allowedOrigins
) {
    public VenueRules toRules() {
        return new VenueRules(hallCapacity, roomMinCapacity, roomMaxCapacity, maxRooms,
                pendingEntryTtlMs, emptyRoomTtlMs, cheersCooldownMs);
    }
}
