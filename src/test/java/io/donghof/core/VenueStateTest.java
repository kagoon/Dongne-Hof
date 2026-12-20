package io.donghof.core;

import org.junit.jupiter.api.Test;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

import static org.junit.jupiter.api.Assertions.*;

class VenueStateTest {
    private static final Avatar AVATAR = new Avatar("female", "ponytail", "#3b2a20", "hoodie", "#c0392b", "beer", null);

    private final AtomicLong now = new AtomicLong(1_000_000);
    private final VenueState venue = new VenueState(VenueRules.defaults(), now::get);

    @Test
    void hallCapacityHoldsUnderConcurrentEntry() throws Exception {
        int attempts = 200;
        ExecutorService pool = Executors.newFixedThreadPool(16);
        CountDownLatch start = new CountDownLatch(1);
        AtomicInteger ok = new AtomicInteger();
        AtomicInteger full = new AtomicInteger();
        for (int i = 0; i < attempts; i++) {
            int n = i;
            pool.submit(() -> {
                start.await();
                try {
                    venue.enterGuest("손님" + n, AVATAR, null);
                    ok.incrementAndGet();
                } catch (VenueException e) {
                    if (e.code() == ErrorCode.HALL_FULL) full.incrementAndGet();
                }
                return null;
            });
        }
        start.countDown();
        pool.shutdown();
        assertTrue(pool.awaitTermination(10, TimeUnit.SECONDS));
        assertEquals(30, ok.get());
        assertEquals(attempts - 30, full.get());
        assertEquals(30, venue.hall().guestCount());
    }

    @Test
    void masterDoesNotCountTowardHallCapacity() {
        for (int i = 0; i < 30; i++) venue.enterGuest("g" + i, AVATAR, null);
        VenueState.Entry master = venue.enterMaster("사장님", AVATAR);
        assertEquals(30, venue.hall().guestCount());
        assertEquals(31, venue.hall().memberIds().size());
        assertTrue(master.player().isMaster());
    }

    @Test
    void privateRoomCapacityPasswordAndInvite() {
        String owner = venue.enterGuest("방장", AVATAR, null).player().id();
        Room room = venue.createRoom(owner, "2차 테이블", 4, "1234");
        venue.joinAsOwner(owner, room);
        assertEquals(room.id(), venue.require(owner).spaceId());
        assertEquals(0, venue.hall().guestCount());

        String wrong = venue.enterGuest("틀림", AVATAR, null).player().id();
        VenueException ex = assertThrows(VenueException.class, () -> venue.joinRoom(wrong, room.id(), "0000"));
        assertEquals(ErrorCode.WRONG_PASSWORD, ex.code());

        venue.joinRoom(wrong, room.id(), "1234");
        String a = venue.enterGuest("초대1", AVATAR, room.inviteCode()).player().id();
        String b = venue.enterGuest("초대2", AVATAR, null).player().id();
        venue.joinByInvite(b, room.inviteCode().toLowerCase());
        assertEquals(4, room.guestCount());

        String c = venue.enterGuest("늦은손님", AVATAR, null).player().id();
        assertEquals(ErrorCode.ROOM_FULL,
                assertThrows(VenueException.class, () -> venue.joinByInvite(c, room.inviteCode())).code());
        assertNotNull(a);
    }

    @Test
    void passwordBruteForceIsLockedOut() {
        String owner = venue.enterGuest("방장", AVATAR, null).player().id();
        Room room = venue.createRoom(owner, "비밀방", 6, "4321");
        String attacker = venue.enterGuest("공격자", AVATAR, null).player().id();
        for (int i = 0; i < 4; i++) {
            assertThrows(VenueException.class, () -> venue.joinRoom(attacker, room.id(), "0000"));
        }
        assertEquals(ErrorCode.TOO_MANY_ATTEMPTS,
                assertThrows(VenueException.class, () -> venue.joinRoom(attacker, room.id(), "0001")).code());
        assertEquals(ErrorCode.TOO_MANY_ATTEMPTS,
                assertThrows(VenueException.class, () -> venue.joinRoom(attacker, room.id(), "4321")).code());
    }

    @Test
    void emptyRoomIsRetiredAndPendingEntryExpires() {
        String owner = venue.enterGuest("방장", AVATAR, null).player().id();
        venue.bindSession(owner, "s1");
        Room room = venue.createRoom(owner, "잠깐방", 4, null);
        venue.joinAsOwner(owner, room);
        venue.leaveToHall(owner);

        venue.enterGuest("유령", AVATAR, null); // WS 미접속
        now.addAndGet(5 * 60_000 + 1);
        assertEquals(1, venue.sweep().size());
        assertTrue(venue.room(room.id()).isEmpty());
        assertTrue(venue.findByInvite(room.inviteCode()).isEmpty());
        assertEquals(1, venue.hall().guestCount());
    }

    @Test
    void moveIsClampedToSpaceBounds() {
        String id = venue.enterGuest("걷는이", AVATAR, null).player().id();
        VenueState.Move m = venue.move(id, -500, 99999);
        assertEquals(Room.Geometry.HALL.minX(), m.toX());
        assertEquals(Room.Geometry.HALL.maxY(), m.toY());
    }
}
