package io.donghof.core;

import java.text.Normalizer;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicLong;

/**
 * 한 번 만든 AI 요리. key(정규화된 메뉴명)로 재사용한다.
 * 1단계는 메모리 저장, 2단계에서 JPA 엔티티 + 이미지 오브젝트 스토리지(S3 등)로 옮긴다.
 */
public final class DishCache {
    private final String key;
    private final String displayName;
    private final String imageUrl;
    private final String description;
    private final String generator;     // "placeholder", "openai-image", ... 출처 추적용
    private final long createdAt;
    private final AtomicLong servedCount = new AtomicLong();

    public DishCache(String key, String displayName, String imageUrl, String description,
                     String generator, long createdAt) {
        this.key = key;
        this.displayName = displayName;
        this.imageUrl = imageUrl;
        this.description = description;
        this.generator = generator;
        this.createdAt = createdAt;
    }

    /** "  골뱅이   무침 " / "골뱅이무침" 처럼 표기만 다른 주문을 같은 캐시로 모은다. */
    public static String normalizeKey(String dishName) {
        String s = Normalizer.normalize(dishName == null ? "" : dishName, Normalizer.Form.NFC)
                .toLowerCase(Locale.ROOT)
                .replaceAll("[\\s\\p{Punct}]+", "");
        return s;
    }

    public long markServed() {
        return servedCount.incrementAndGet();
    }

    public String key() { return key; }
    public String displayName() { return displayName; }
    public String imageUrl() { return imageUrl; }
    public String description() { return description; }
    public String generator() { return generator; }
    public long createdAt() { return createdAt; }
    public long servedCount() { return servedCount.get(); }
}
