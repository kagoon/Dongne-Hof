package io.donghof.core;

/** 영업 규칙. Spring 설정(DonghofProperties)에서 주입된다. */
public record VenueRules(
        int hallCapacity,
        int roomMinCapacity,
        int roomMaxCapacity,
        int maxRooms,
        long pendingEntryTtlMs,
        long emptyRoomTtlMs,
        long cheersCooldownMs
) {
    public static VenueRules defaults() {
        return new VenueRules(30, 4, 6, 500, 30_000, 5 * 60_000, 3_000);
    }
}
