package io.donghof.ai;

import org.springframework.stereotype.Component;

import java.util.List;
import java.util.concurrent.ThreadLocalRandom;

/** 알바의 대본 버전. LLM 연결 전까지 이걸로 영업한다. */
@Component
public class ScriptedAlbaAi implements AlbaAiClient {

    private static final List<String> GREETS = List.of(
            "어서 오세요, %s님. 편한 자리에 앉으세요.",
            "%s님 오셨네요. 주문은 🍢 버튼으로 하시면 됩니다.",
            "어서 오세요, %s님. 오늘도 수고 많으셨습니다.");
    private static final List<String> ORDERS = List.of(
            "%s 하나, 주문 받았습니다.",
            "%s 바로 준비하겠습니다.",
            "네, %s 주문 넣었습니다.");
    private static final List<String> SERVES = List.of(
            "%s 나왔습니다. %s",
            "주문하신 %s입니다. %s");
    private static final List<String> REPLIES = List.of(
            "네, 부르셨어요? 주문은 🍢 버튼으로 하시면 됩니다.",
            "마스터는 잠시 자리를 비웠습니다. 필요한 게 있으면 말씀하세요.",
            "건배 버튼을 누르면 다 같이 잔을 들 수 있습니다. 🍻");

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
