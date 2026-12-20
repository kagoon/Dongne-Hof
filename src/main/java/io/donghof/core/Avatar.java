package io.donghof.core;

/**
 * 아바타. sprite 가 있으면 통짜 캐릭터 그림(c01~c30, 마스터 m1·m2)이고 나머지 필드는 null 이다.
 * sprite 가 없으면 슬롯형 파츠 조합(도트 캐릭터)으로, 각 필드는 "파츠 ID"이며 렌더링은 클라이언트의 PartsCatalog/SpriteSource 가 담당한다.
 * 서버는 화이트리스트({@link AvatarCatalog}) 검증만 한다.
 */
public record Avatar(
        String body,
        String hair,
        String hairColor,
        String outfit,
        String outfitColor,
        String prop,
        String sprite
) {
    public static Avatar ofSprite(String sprite) {
        return new Avatar(null, null, null, null, null, null, sprite);
    }
}
