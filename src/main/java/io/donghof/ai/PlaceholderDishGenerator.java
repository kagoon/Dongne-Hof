package io.donghof.ai;

import org.springframework.stereotype.Component;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.List;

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

    @Override
    public Result generate(String key, String displayName) {
        int h = Math.abs(key.hashCode());
        String desc = String.format(TEMPLATES.get(h % TEMPLATES.size()), displayName);
        String url = "/api/dishes/image?name=" + URLEncoder.encode(displayName, StandardCharsets.UTF_8);
        return new Result(url, desc, "placeholder");
    }
}
