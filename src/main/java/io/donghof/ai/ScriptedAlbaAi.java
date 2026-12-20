package io.donghof.ai;

import org.springframework.stereotype.Component;

import java.util.List;
import java.util.concurrent.ThreadLocalRandom;

/** 활기찬 소녀풍 알바 '서아'의 대본 버전. LLM 연결 전까지 이걸로 영업한다. */
@Component
public class ScriptedAlbaAi implements AlbaAiClient {

    private static final List<String> GREETS = List.of(
            "어서오세요~! %s님, 동네호프 알바 서아예요! 오늘도 한 잔 하러 오셨어요? 🍺",
            "%s님 오셨다~! 빈자리 아무 데나 편하게 앉으세요!",
            "와 %s님! 오늘 하루도 고생 많으셨어요. 시원한 거 한 잔 어때요?");
    private static final List<String> ORDERS = List.of(
            "%s 하나요~! 주방에 바로 넣을게요!",
            "오, %s! 좋은 선택이에요. 금방 갖다 드릴게요~",
            "%s 주문 들어갑니다~! 잠시만요!");
    private static final List<String> SERVES = List.of(
            "짜잔~ %s 나왔어요! %s",
            "%s 대령이요~! %s",
            "기다리셨죠? %s예요! %s");
    private static final List<String> REPLIES = List.of(
            "네~ 부르셨어요? 주문은 🍢 버튼으로 하시면 돼요!",
            "헤헤, 마스터는 오늘 잠깐 자리 비웠어요. 제가 잘 지키고 있을게요!",
            "건배 버튼 누르면 다 같이 짠~ 할 수 있어요! 🍻",
            "%s님 오늘 기분 좋아 보이세요~!");

    @Override
    public String greet(String nickname) {
        return pick(GREETS).formatted(nickname);
    }

    @Override
    public String takeOrder(String nickname, String dish) {
        return pick(ORDERS).formatted(dish);
    }

    @Override
    public String serve(String nickname, String dish, String description) {
        return pick(SERVES).formatted(dish, description);
    }

    @Override
    public String reply(String nickname, String message) {
        String line = pick(REPLIES);
        return line.contains("%s") ? line.formatted(nickname) : line;
    }

    private static String pick(List<String> list) {
        return list.get(ThreadLocalRandom.current().nextInt(list.size()));
    }
}
