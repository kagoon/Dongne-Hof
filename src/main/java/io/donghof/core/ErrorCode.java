package io.donghof.core;

/** 클라이언트에 그대로 내려가는 오류 코드. 메시지는 한국어 기본 문구. */
public enum ErrorCode {
    INVALID_NICKNAME("닉네임은 1~12자로 입력해 주세요."),
    INVALID_AVATAR("선택할 수 없는 아바타 파츠예요."),
    HALL_FULL("홀이 꽉 찼어요. 잠시 후 다시 들러 주세요."),
    ROOM_FULL("이 테이블은 자리가 다 찼어요."),
    ROOM_NOT_FOUND("방을 찾을 수 없어요. 이미 문을 닫았을 수도 있어요."),
    INVALID_ROOM("방 이름(1~16자)과 정원(4~6명)을 확인해 주세요."),
    INVALID_PASSWORD_FORMAT("비밀번호는 숫자 4자리예요."),
    WRONG_PASSWORD("비밀번호가 틀렸어요."),
    TOO_MANY_ATTEMPTS("비밀번호를 너무 많이 틀렸어요. 1분 뒤 다시 시도해 주세요."),
    TOO_MANY_ROOMS("지금은 방을 더 만들 수 없어요."),
    RATE_LIMITED("조금만 천천히요~"),
    NOT_IN_SPACE("현재 공간 정보를 찾을 수 없어요."),
    UNAUTHORIZED("세션이 만료됐어요. 다시 입장해 주세요."),
    MASTER_DISABLED("마스터 입장이 설정되어 있지 않아요."),
    MASTER_AUTH_FAILED("마스터 인증에 실패했어요."),
    MASTER_ALREADY_ONLINE("이미 마스터가 카운터에 있어요."),
    NOT_MASTER("마스터만 할 수 있어요."),
    ORDER_NOT_FOUND("이미 처리된 주문이에요."),
    INVALID_DISH("안주 이름은 1~20자로 입력해 주세요.");

    private final String defaultMessage;

    ErrorCode(String defaultMessage) {
        this.defaultMessage = defaultMessage;
    }

    public String defaultMessage() {
        return defaultMessage;
    }
}
