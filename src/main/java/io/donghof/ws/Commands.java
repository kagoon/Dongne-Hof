package io.donghof.ws;

/** 클라이언트 → 서버 STOMP 페이로드 모음 (/app/**). */
public final class Commands {
    private Commands() {
    }

    /** /app/move — 클릭/탭한 목적지. 서버가 공간 경계로 클램프해 확정 좌표를 브로드캐스트한다. */
    public record Move(double x, double y) {
    }

    /** /app/chat */
    public record Chat(String text) {
    }

    /** /app/order — 메뉴판 항목이든 자유 입력이든 dish 이름 하나. */
    public record Order(String dish) {
    }

    /** /app/room.create */
    public record RoomCreate(String name, int capacity, String password) {
    }

    /** /app/room.join — roomId+password 또는 inviteCode 중 하나. */
    public record RoomJoin(String roomId, String inviteCode, String password) {
    }

    /** /app/master.serve — 마스터가 주문을 서빙. comment 는 즉석 멘트. */
    public record Serve(String orderId, String comment) {
    }
}
