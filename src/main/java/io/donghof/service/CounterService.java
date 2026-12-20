package io.donghof.service;

import io.donghof.ai.AlbaAiClient;
import io.donghof.config.DonghofProperties;
import io.donghof.core.DishCache;
import io.donghof.core.ErrorCode;
import io.donghof.core.MasterSession;
import io.donghof.core.Player;
import io.donghof.core.TextSanitizer;
import io.donghof.core.VenueException;
import io.donghof.core.VenueState;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Service;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * 카운터 운영: 마스터 모드 ↔ 알바 AI '서아' 모드, 주문 접수와 서빙.
 */
@Service
public class CounterService {
    private static final Logger log = LoggerFactory.getLogger(CounterService.class);
    public static final String ALBA_NAME = "알바 서아";

    private final VenueState venue;
    private final MasterSession master;
    private final Broadcaster out;
    private final DishService dishes;
    private final AlbaAiClient alba;
    private final ScheduledExecutorService scheduler;
    private final ExecutorService aiExecutor;
    private final long graceMs;

    /** 마스터 모드에서 대기 중인 주문. 알바 모드는 즉시 처리하므로 쌓이지 않는다. */
    private final Map<String, PendingOrder> pending = new ConcurrentHashMap<>();

    record PendingOrder(String id, String playerId, String nickname, String dish, long createdAt) {
    }

    public CounterService(VenueState venue, MasterSession master, Broadcaster out, DishService dishes,
                          AlbaAiClient alba,
                          @Qualifier("venueScheduler") ScheduledExecutorService scheduler,
                          @Qualifier("aiExecutor") ExecutorService aiExecutor,
                          DonghofProperties props) {
        this.venue = venue;
        this.master = master;
        this.out = out;
        this.dishes = dishes;
        this.alba = alba;
        this.scheduler = scheduler;
        this.aiExecutor = aiExecutor;
        this.graceMs = props.masterGraceMs();
    }

    // ------------------------------------------------------------ 마스터 출퇴근

    public void onMasterConnected(Player p) {
        MasterSession.Mode before = master.mode();
        master.attach(p, System.currentTimeMillis());
        if (before != MasterSession.Mode.MASTER) {
            broadcastCounter();
            out.toSpace(VenueState.HALL_ID, "npc.say",
                    npc(ALBA_NAME, "앗, 마스터 오셨다! 저는 주방 정리하러 가볼게요~ 👋"));
        }
        // 재접속 시 밀린 주문 다시 전달
        pending.values().forEach(o -> out.toUser(p.id(), "order.new", orderView(o)));
    }

    public void onMasterDisconnected(Player p) {
        long deadline = master.beginDetach(p.id(), System.currentTimeMillis(), graceMs);
        if (deadline == 0) {
            return;
        }
        scheduler.schedule(() -> {
            try {
                if (master.completeDetachIfDue(System.currentTimeMillis())) {
                    broadcastCounter();
                    out.toSpace(VenueState.HALL_ID, "npc.say",
                            npc(ALBA_NAME, "마스터는 잠깐 퇴근! 지금부터 서아가 카운터 지킬게요~ ✨"));
                    drainPendingToAlba();
                }
            } catch (RuntimeException e) {
                log.warn("master detach task failed", e);
            }
        }, graceMs + 50, TimeUnit.MILLISECONDS);
    }

    private void broadcastCounter() {
        out.toEveryone("counter", Map.of("mode", master.mode().name(), "name", master.counterName()));
    }

    // ------------------------------------------------------------ 손님 응대

    /** 홀에 새 손님이 들어오면(알바 모드일 때) 서아가 인사. */
    public void greet(Player guest) {
        if (master.mode() != MasterSession.Mode.ALBA || guest.isMaster()
                || !VenueState.HALL_ID.equals(guest.spaceId())) {
            return;
        }
        CompletableFuture.supplyAsync(() -> alba.greet(guest.nickname()), aiExecutor)
                .thenAccept(line -> out.toUser(guest.id(), "npc.say", npc(ALBA_NAME, line)));
    }

    /** 홀 채팅에서 "서아"를 부르면 응답(알바 모드). */
    public void maybeReplyToChat(Player p, String text) {
        if (master.mode() != MasterSession.Mode.ALBA || !text.contains("서아")) {
            return;
        }
        String space = p.spaceId();
        CompletableFuture.supplyAsync(() -> alba.reply(p.nickname(), text), aiExecutor)
                .thenAccept(line -> {
                    if (line != null) {
                        out.toSpace(space, "npc.say", npc(ALBA_NAME, line));
                    }
                });
    }

    public void order(Player p, String rawDish) {
        String dish = DishService.cleanDishName(rawDish);
        venue.consumeAction(p.id());
        PendingOrder o = new PendingOrder("o-" + UUID.randomUUID(), p.id(), p.nickname(), dish,
                System.currentTimeMillis());

        String masterId = master.masterPlayerId().orElse(null);
        boolean masterReachable = masterId != null && venue.find(masterId).isPresent();
        if (masterReachable) {
            pending.put(o.id(), o);
            out.toUser(p.id(), "order.ack", Map.of("orderId", o.id(), "dish", dish,
                    "message", "마스터가 주문을 확인하고 있어요."));
            out.toUser(masterId, "order.new", orderView(o));
            return;
        }
        handleByAlba(o);
    }

    private void handleByAlba(PendingOrder o) {
        venue.find(o.playerId()).ifPresent(p -> out.toUser(p.id(), "order.ack",
                Map.of("orderId", o.id(), "dish", o.dish(), "message", "서아가 주문을 받았어요.")));
        CompletableFuture.supplyAsync(() -> alba.takeOrder(o.nickname(), o.dish()), aiExecutor)
                .thenAccept(line -> sayToOrderer(o, line));
        dishes.getOrCreate(o.dish())
                .thenAccept(d -> {
                    String comment = alba.serve(o.nickname(), d.displayName(), d.description());
                    serveTo(o, d, ALBA_NAME, comment);
                })
                .exceptionally(err -> {
                    sayToOrderer(o, "앗, 주방에 불이 났나 봐요… 🥲 다시 한번 주문해 주실래요?");
                    return null;
                });
    }

    /** 마스터가 대기 주문을 서빙. */
    public void serveByMaster(Player masterPlayer, String orderId, String rawComment) {
        if (!masterPlayer.isMaster()) {
            throw new VenueException(ErrorCode.NOT_MASTER);
        }
        PendingOrder o = pending.remove(orderId);
        if (o == null) {
            throw new VenueException(ErrorCode.ORDER_NOT_FOUND);
        }
        String comment = TextSanitizer.clean(rawComment, 60);
        out.toUser(masterPlayer.id(), "order.done", Map.of("orderId", orderId));
        dishes.getOrCreate(o.dish())
                .thenAccept(d -> serveTo(o, d, "마스터 " + masterPlayer.nickname(),
                        comment.isEmpty() ? d.description() : comment))
                .exceptionally(err -> {
                    out.toUser(masterPlayer.id(), "error",
                            Map.of("code", "DISH_FAILED", "message", "요리 생성에 실패했어요: " + o.dish()));
                    return null;
                });
    }

    private void drainPendingToAlba() {
        for (String id : pending.keySet()) {
            PendingOrder o = pending.remove(id);
            if (o != null) {
                handleByAlba(o);
            }
        }
    }

    /** 주문자가 지금 있는 공간(홀/룸)에 요리를 올린다. 주문자가 이미 나갔으면 조용히 버린다. */
    private void serveTo(PendingOrder o, DishCache d, String by, String comment) {
        venue.find(o.playerId()).ifPresent(p -> {
            d.markServed();
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("forId", p.id());
            data.put("nickname", p.nickname());
            data.put("dish", DishService.view(d));
            data.put("by", by);
            data.put("comment", comment);
            out.toSpace(p.spaceId(), "dish.served", data);
        });
    }

    private void sayToOrderer(PendingOrder o, String line) {
        venue.find(o.playerId()).ifPresent(p -> out.toSpace(p.spaceId(), "npc.say", npc(ALBA_NAME, line)));
    }

    private Map<String, Object> orderView(PendingOrder o) {
        String spaceName = venue.find(o.playerId())
                .flatMap(p -> venue.room(p.spaceId()))
                .map(r -> r.name())
                .orElse("-");
        return Map.of("orderId", o.id(), "dish", o.dish(), "nickname", o.nickname(),
                "spaceName", spaceName, "createdAt", o.createdAt());
    }

    private static Map<String, Object> npc(String name, String text) {
        return Map.of("name", name, "text", text);
    }
}
