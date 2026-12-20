package io.donghof.ai;

/**
 * 요리 이미지 + 한 줄 설명 생성기. 1단계는 {@link PlaceholderDishGenerator}.
 * 실제 구현(예: 이미지 생성 API → S3 업로드 → CDN URL)은 이 인터페이스만 구현해 @Primary 로 등록하면 된다.
 * 호출은 aiExecutor 스레드에서 이뤄지므로 블로킹 I/O 를 해도 된다.
 */
public interface DishGenerator {

    Result generate(String key, String displayName);

    record Result(String imageUrl, String description, String generatorName) {
    }
}
