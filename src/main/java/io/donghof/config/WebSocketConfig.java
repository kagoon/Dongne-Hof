package io.donghof.config;

import io.donghof.ws.StompAuthInterceptor;
import org.springframework.context.annotation.Configuration;
import org.springframework.messaging.simp.config.ChannelRegistration;
import org.springframework.messaging.simp.config.MessageBrokerRegistry;
import org.springframework.web.socket.config.annotation.EnableWebSocketMessageBroker;
import org.springframework.web.socket.config.annotation.StompEndpointRegistry;
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketTransportRegistration;

/**
 * STOMP 구성.
 * <ul>
 *   <li>클라이언트 → 서버: /app/** (GameMessageController)</li>
 *   <li>서버 → 클라이언트: 오직 /user/queue/events (개인 큐) 하나.</li>
 * </ul>
 * 공간별 /topic 을 쓰지 않고 "멤버 목록으로 개인 큐 팬아웃"을 하는 이유:
 * 방을 나간 클라이언트가 예전 /topic 구독을 유지해 엿듣는 문제를 원천 차단하기 위해서다.
 * 공간당 최대 30명이라 팬아웃 비용은 무시할 수준.
 */
@Configuration
@EnableWebSocketMessageBroker
public class WebSocketConfig implements WebSocketMessageBrokerConfigurer {

    private final StompAuthInterceptor authInterceptor;
    private final DonghofProperties props;

    public WebSocketConfig(StompAuthInterceptor authInterceptor, DonghofProperties props) {
        this.authInterceptor = authInterceptor;
        this.props = props;
    }

    @Override
    public void registerStompEndpoints(StompEndpointRegistry registry) {
        registry.addEndpoint("/ws")
                .setAllowedOriginPatterns(props.allowedOrigins().toArray(String[]::new));
    }

    @Override
    public void configureMessageBroker(MessageBrokerRegistry registry) {
        registry.enableSimpleBroker("/queue");
        registry.setApplicationDestinationPrefixes("/app");
        registry.setUserDestinationPrefix("/user");
    }

    @Override
    public void configureClientInboundChannel(ChannelRegistration registration) {
        registration.interceptors(authInterceptor);
    }

    @Override
    public void configureWebSocketTransport(WebSocketTransportRegistration registration) {
        registration.setMessageSizeLimit(8 * 1024);
        registration.setSendBufferSizeLimit(512 * 1024);
        registration.setSendTimeLimit(10_000);
    }
}
