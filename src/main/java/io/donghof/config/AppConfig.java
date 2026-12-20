package io.donghof.config;

import io.donghof.core.MasterSession;
import io.donghof.core.VenueState;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * 순수 Java 코어(VenueState, MasterSession)를 빈으로 등록.
 * 스케줄러/실행기는 STOMP 브로커가 만드는 TaskScheduler 빈과 이름·타입이 겹치지 않게 직접 만든다.
 */
@Configuration
public class AppConfig {

    @Bean
    public VenueState venueState(DonghofProperties props) {
        return new VenueState(props.toRules(), System::currentTimeMillis);
    }

    @Bean
    public MasterSession masterSession() {
        return new MasterSession();
    }

    /** 방 청소, 마스터 유예 전환 등 가벼운 예약 작업. */
    @Bean(destroyMethod = "shutdownNow")
    public ScheduledExecutorService venueScheduler() {
        return Executors.newSingleThreadScheduledExecutor(named("venue-sched"));
    }

    /** AI 호출(요리 이미지 생성, LLM 응답) 전용. 메시지 처리 스레드를 막지 않기 위함. */
    @Bean(destroyMethod = "shutdownNow")
    public ExecutorService aiExecutor() {
        return Executors.newFixedThreadPool(4, named("ai"));
    }

    private static ThreadFactory named(String prefix) {
        AtomicInteger n = new AtomicInteger();
        return r -> {
            Thread t = new Thread(r, prefix + "-" + n.incrementAndGet());
            t.setDaemon(true);
            return t;
        };
    }
}
