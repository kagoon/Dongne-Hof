package io.donghof.web;

import io.donghof.core.DishCache;
import io.donghof.core.TextSanitizer;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.concurrent.TimeUnit;

/**
 * PlaceholderDishGenerator 용 SVG 접시 렌더러. 메뉴명 해시로 색/모양이 결정되므로 같은 메뉴는 항상 같은 그림.
 * 실제 이미지 생성 AI 로 교체하면 이 엔드포인트는 쓰이지 않는다(imageUrl 이 스토리지 URL 이 됨).
 */
@RestController
public class DishImageController {

    @GetMapping(value = "/api/dishes/image", produces = "image/svg+xml")
    public ResponseEntity<String> image(@RequestParam String name) {
        String clean = TextSanitizer.clean(name, 20);
        int h = DishCache.normalizeKey(clean).hashCode();
        float hue = Math.floorMod(h, 360);
        float hue2 = Math.floorMod(h >> 8, 360);
        int bits = Math.abs(h);
        StringBuilder bits3 = new StringBuilder();
        for (int i = 0; i < 7; i++) {
            double a = (bits >> (i * 3) & 0xff) / 255.0 * Math.PI * 2 + i;
            double r = 18 + ((bits >> i) & 15);
            double cx = 128 + Math.cos(a) * r;
            double cy = 118 + Math.sin(a) * r * 0.6;
            bits3.append(String.format(
                    "<ellipse cx='%.1f' cy='%.1f' rx='%d' ry='%d' fill='hsl(%.0f,70%%,%d%%)'/>",
                    cx, cy, 10 + (i * 7 + bits) % 12, 7 + (i * 5 + bits) % 8, (hue + i * 12) % 360, 38 + i * 4));
        }
        String svg = """
                <svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 256 200' width='256' height='200'>
                  <defs><radialGradient id='g' cx='50%%' cy='45%%' r='60%%'>
                    <stop offset='0' stop-color='#fff8ec'/><stop offset='1' stop-color='#d9cbb4'/></radialGradient></defs>
                  <ellipse cx='128' cy='132' rx='112' ry='50' fill='#00000033'/>
                  <ellipse cx='128' cy='122' rx='108' ry='50' fill='url(#g)' stroke='#a8957a' stroke-width='3'/>
                  <ellipse cx='128' cy='120' rx='80' ry='34' fill='hsl(%.0f,45%%,88%%)'/>
                  <ellipse cx='128' cy='116' rx='60' ry='28' fill='hsl(%.0f,65%%,42%%)'/>
                  %s
                  <path d='M100 60 q8 -18 0 -34 M128 56 q8 -18 0 -36 M156 60 q8 -18 0 -34' stroke='#ffffffaa' stroke-width='4' fill='none' stroke-linecap='round'/>
                </svg>
                """.formatted(hue2, hue, bits3);
        return ResponseEntity.ok()
                .contentType(MediaType.valueOf("image/svg+xml"))
                .cacheControl(CacheControl.maxAge(30, TimeUnit.DAYS).cachePublic())
                .header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'")
                .body(svg);
    }
}
