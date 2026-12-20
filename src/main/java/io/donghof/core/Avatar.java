package io.donghof.core;

/**
 * 슬롯형 아바타 구성. 각 필드는 "파츠 ID"이며 렌더링은 클라이언트의 PartsCatalog/SpriteSource 가 담당한다.
 * 서버는 화이트리스트({@link AvatarCatalog}) 검증만 한다.
 */
public record Avatar(
        String body,
        String hair,
        String hairColor,
        String outfit,
        String outfitColor,
        String prop
) {
}
