package io.donghof.ai;

/**
 * 알바 AI '서아'의 대사 생성기. 1단계는 {@link ScriptedAlbaAi}(대본).
 * LLM 구현 시 주의:
 * <ul>
 *   <li>손님 입력(닉네임·메뉴·채팅)은 반드시 "데이터"로 감싸 프롬프트 인젝션을 막는다.</li>
 *   <li>응답 길이 상한(말풍선 60자 내외)과 타임아웃(2~3초)을 두고, 실패 시 대본으로 폴백한다.</li>
 *   <li>호출은 aiExecutor 에서 이뤄진다.</li>
 * </ul>
 */
public interface AlbaAiClient {

    String greet(String nickname);

    String takeOrder(String nickname, String dish);

    String serve(String nickname, String dish, String description);

    /** 손님이 "서아"를 부르며 말을 걸었을 때. 응답하지 않으려면 null. */
    String reply(String nickname, String message);
}
