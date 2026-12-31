package io.donghof.core;

import java.util.Set;
import java.util.regex.Pattern;

/**
 * 서버측 파츠 화이트리스트. 프론트 js/catalog.js 의 ID 와 반드시 일치시킨다.
 * 파츠 추가 시: 여기 ID 추가 → catalog.js 에 정의 추가 → (선택) sprites/manifest.json 에 시트 등록.
 */
public final class AvatarCatalog {
    public static final Set<String> BODIES = Set.of("female", "male", "plush");
    public static final Set<String> HAIRS = Set.of(
            "dandy", "parted_perm", "straight_bang", "ponytail",
            "bob", "long_straight", "wave", "beanie_cap");
    public static final Set<String> OUTFITS = Set.of(
            "sweatshirt", "hoodie", "shirt", "cardigan",
            "leather_jacket", "tracksuit", "dress", "suit");
    public static final Set<String> PROPS = Set.of("beer", "soju", "highball", "plate", "none");

    /**
     * 고를 수 있는 캐릭터 그림. static/assets/characters/characters.json 의 guests·masters 와 같아야 한다.
     * 캐릭터를 추가하면(아틀라스 재생성) 여기도 함께 고친다. Cloudflare 판은 json 을 직접 읽어 자동으로 따라간다.
     */
    public static final Set<String> GUEST_SPRITES = Set.of("c39", "c40", "c41", "c42", "c43", "c44", "c45", "c46", "c47", "c48", "c49", "c50", "c51", "c52", "c53", "c54", "c55", "c56", "c57", "c58")   // 시험 기간: 셔츠남만. 꺼 둔 손님은 tools/characters/cuts/active.json 의 off;
    public static final Set<String> MASTER_SPRITES = Set.of("m1");
    private static final Pattern HEX_COLOR = Pattern.compile("^#[0-9a-fA-F]{6}$");

    private AvatarCatalog() {
    }

    /** 마스터 전용 캐릭터. 고르지 않았거나 엉뚱한 값이면 m1 */
    public static Avatar master(Avatar a) {
        return Avatar.ofSprite(a != null && a.sprite() != null && MASTER_SPRITES.contains(a.sprite()) ? a.sprite() : "m1");
    }

    public static Avatar validate(Avatar a) {
        if (a != null && a.sprite() != null) {
            if (!GUEST_SPRITES.contains(a.sprite())) {
                throw new VenueException(ErrorCode.INVALID_AVATAR);
            }
            return Avatar.ofSprite(a.sprite());
        }
        if (a == null
                || !BODIES.contains(a.body())
                || !HAIRS.contains(a.hair())
                || !OUTFITS.contains(a.outfit())
                || !PROPS.contains(a.prop())
                || !isColor(a.hairColor())
                || !isColor(a.outfitColor())) {
            throw new VenueException(ErrorCode.INVALID_AVATAR);
        }
        return new Avatar(a.body(), a.hair(), a.hairColor().toLowerCase(),
                a.outfit(), a.outfitColor().toLowerCase(), a.prop(), null);
    }

    private static boolean isColor(String c) {
        return c != null && HEX_COLOR.matcher(c).matches();
    }
}
