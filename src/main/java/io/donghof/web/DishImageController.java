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
        int h = DishCache.normalizeKey(clean).hashCode() & 0x7fffffff;
        // 따뜻한 색만 쓴다(초록·파랑 음식은 맛없어 보인다). {윗색, 아랫색, 건더기색}
        String[][] warm = {
                {"#f0b045", "#b56a1c", "#f9d58a"}, {"#e0502f", "#96280f", "#f59a5c"},
                {"#c98445", "#7a4519", "#e9b97a"}, {"#f4d993", "#cfa043", "#fff1c4"}};
        String[] c = warm[h % warm.length];
        StringBuilder bits = new StringBuilder();
        for (int i = 0; i < 9; i++) {
            double a = ((h >>> (i * 3)) & 0xff) / 255.0 * Math.PI * 2 + i * 0.7;
            int r = 12 + ((h >>> (i + 3)) & 31);
            double cx = 128 + Math.cos(a) * r * 1.5;
            double cy = 112 + Math.sin(a) * r * 0.55;
            bits.append(String.format(
                    "<ellipse cx='%.1f' cy='%.1f' rx='%d' ry='%d' transform='rotate(%d %.1f %.1f)' fill='%s' stroke='%s' stroke-width='2.5'/>",
                    cx, cy, 11 + (i * 7 + h) % 9, 8 + (i * 5 + h) % 6, ((h >>> i) % 60) - 30, cx, cy,
                    i % 3 != 0 ? c[2] : c[0], c[1]));
        }
        String svg = """
                <svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 256 200' width='256' height='200'>
                  <defs><radialGradient id='pl' cx='50%%' cy='40%%' r='65%%'>
                    <stop offset='0' stop-color='#fffaf0'/><stop offset='1' stop-color='#e2d5bf'/></radialGradient>
                  <linearGradient id='food' x1='0' y1='0' x2='0' y2='1'>
                    <stop offset='0' stop-color='%1$s'/><stop offset='1' stop-color='%2$s'/></linearGradient></defs>
                  <ellipse cx='128' cy='150' rx='112' ry='40' fill='#000' fill-opacity='.19'/>
                  <ellipse cx='128' cy='138' rx='110' ry='44' fill='url(#pl)' stroke='#b9a686' stroke-width='3'/>
                  <ellipse cx='128' cy='136' rx='84' ry='31' fill='#f6ecd9' stroke='#e0d2b8' stroke-width='2'/>
                  <path d='M58 132 q4 -46 70 -48 q66 2 70 48 q-8 26 -70 26 q-62 0 -70 -26 z' fill='url(#food)' stroke='%2$s' stroke-width='3'/>
                  %3$s
                  <path d='M82 100 q46 -22 92 0' stroke='#ffffff66' stroke-width='5' fill='none' stroke-linecap='round'/>
                  <path d='M92 52 q10 -16 0 -32 M128 46 q10 -16 0 -34 M164 52 q10 -16 0 -32' stroke='#ffffffb0' stroke-width='5' fill='none' stroke-linecap='round'/>
                </svg>
                """.formatted(c[0], c[1], bits);
        return ResponseEntity.ok()
                .contentType(MediaType.valueOf("image/svg+xml"))
                .cacheControl(CacheControl.maxAge(30, TimeUnit.DAYS).cachePublic())
                .header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'")
                .body(svg);
    }
}
