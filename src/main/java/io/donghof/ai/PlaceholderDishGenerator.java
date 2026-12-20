package io.donghof.ai;

import org.springframework.stereotype.Component;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import io.donghof.core.DishCache;

import java.util.List;
import java.util.Map;

/**
 * 외부 API 없이 동작하는 자리표시 생성기.
 * 이미지는 /api/dishes/image 가 메뉴명 해시로 결정적인 SVG 접시를 그려 준다(그래서 저장소가 필요 없다).
 */
@Component
public class PlaceholderDishGenerator implements DishGenerator {

    private static final List<String> TEMPLATES = List.of(
            "%s, 갓 나와서 김이 모락모락 나요.",
            "%s 한 접시면 오늘 하루 수고한 보람이 있죠.",
            "사장님 손맛 그대로, %s 나왔습니다.",
            "%s에 시원한 한 잔이면 딱이에요.",
            "%s, 밤이 깊을수록 더 맛있는 안주예요.");

    /** 메뉴판 안주는 그려 둔 그림을 쓴다(static/assets/dishes). 흔한 다른 이름도 같은 그림으로. */
    private static final Map<String, String> MENU_ART = Map.ofEntries(
            Map.entry("계란말이", "gyeranmari"), Map.entry("달걀말이", "gyeranmari"),
            Map.entry("치킨", "chicken"), Map.entry("후라이드치킨", "chicken"), Map.entry("프라이드치킨", "chicken"), Map.entry("통닭", "chicken"),
            Map.entry("감자튀김", "fries"), Map.entry("감튀", "fries"),
            Map.entry("오뎅탕", "odeng"), Map.entry("어묵탕", "odeng"), Map.entry("오뎅", "odeng"), Map.entry("어묵", "odeng"),
            Map.entry("골뱅이무침", "golbaengi"), Map.entry("골뱅이", "golbaengi"), Map.entry("골뱅이소면", "golbaengi"),
            Map.entry("노가리", "nogari"));

    @Override
    public Result generate(String key, String displayName) {
        int h = Math.abs(key.hashCode());
        String desc = String.format(TEMPLATES.get(h % TEMPLATES.size()), displayName);
        String art = MENU_ART.get(DishCache.normalizeKey(displayName));
        if (art != null) {
            return new Result("/assets/dishes/" + art + ".svg", desc, "menu-art");
        }
        String url = "/api/dishes/image?v=2&name=" + URLEncoder.encode(displayName, StandardCharsets.UTF_8);
        return new Result(url, desc, "placeholder");
    }
}
