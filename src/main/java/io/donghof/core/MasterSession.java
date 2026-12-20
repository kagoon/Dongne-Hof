package io.donghof.core;

import java.util.Optional;

/**
 * 카운터 담당 상태. 마스터가 접속해 있으면 MASTER, 아니면 알바 AI 서아(ALBA).
 * 마스터 연결이 끊기면 곧바로 ALBA 로 넘기지 않고 유예(grace) 후 전환한다(새로고침 깜빡임 방지).
 */
public final class MasterSession {
    public enum Mode { MASTER, ALBA }

    private String masterPlayerId;   // guarded by this
    private String masterNickname;   // guarded by this
    private long since;              // guarded by this
    private long detachDeadline;     // 0 이면 유예 중 아님

    public synchronized void attach(Player master, long now) {
        if (!master.isMaster()) {
            throw new VenueException(ErrorCode.NOT_MASTER);
        }
        this.masterPlayerId = master.id();
        this.masterNickname = master.nickname();
        this.since = now;
        this.detachDeadline = 0;
    }

    /** 로그인 직전 체크: 다른 마스터가 접속 중(유예 아님)이면 거절. */
    public synchronized void ensureVacant() {
        if (masterPlayerId != null && detachDeadline == 0) {
            throw new VenueException(ErrorCode.MASTER_ALREADY_ONLINE);
        }
    }

    /** 연결 종료 표시. 유예 마감 시각 반환. */
    public synchronized long beginDetach(String playerId, long now, long graceMs) {
        if (playerId.equals(masterPlayerId)) {
            detachDeadline = now + graceMs;
        }
        return detachDeadline;
    }

    /** 유예가 끝났고 그 사이 재접속이 없으면 ALBA 로 전환. 전환했으면 true. */
    public synchronized boolean completeDetachIfDue(long now) {
        if (masterPlayerId != null && detachDeadline != 0 && now >= detachDeadline) {
            masterPlayerId = null;
            masterNickname = null;
            detachDeadline = 0;
            since = now;
            return true;
        }
        return false;
    }

    public synchronized Mode mode() {
        return masterPlayerId == null ? Mode.ALBA : Mode.MASTER;
    }

    public synchronized Optional<String> masterPlayerId() {
        return Optional.ofNullable(masterPlayerId);
    }

    public synchronized String counterName() {
        return masterPlayerId == null ? "알바 서아" : "마스터 " + masterNickname;
    }

    public synchronized long since() {
        return since;
    }
}
