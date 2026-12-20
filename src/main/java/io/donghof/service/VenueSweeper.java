package io.donghof.service;

import io.donghof.core.VenueState;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Component;

import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/** 5초마다: WS 로 넘어오지 않은 입장 예약 회수, 오래 빈 룸 폐쇄. */
@Component
public class VenueSweeper {
    private static final Logger log = LoggerFactory.getLogger(VenueSweeper.class);

    private final VenueState venue;
    private final SpaceService spaces;
    private final ScheduledExecutorService scheduler;

    public VenueSweeper(VenueState venue, SpaceService spaces,
                        @Qualifier("venueScheduler") ScheduledExecutorService scheduler) {
        this.venue = venue;
        this.spaces = spaces;
        this.scheduler = scheduler;
    }

    @PostConstruct
    void start() {
        scheduler.scheduleWithFixedDelay(this::sweep, 5, 5, TimeUnit.SECONDS);
    }

    void sweep() {
        try {
            venue.sweep().forEach(spaces::applyChange);
        } catch (RuntimeException e) {
            log.warn("sweep failed", e);
        }
    }
}
