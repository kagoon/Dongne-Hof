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

    private static final Pattern HEX_COLOR = Pattern.compile("^#[0-9a-fA-F]{6}$");

    private AvatarCatalog() {
    }

    public static Avatar validate(Avatar a) {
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
                a.outfit(), a.outfitColor().toLowerCase(), a.prop());
    }

    private static boolean isColor(String c) {
        return c != null && HEX_COLOR.matcher(c).matches();
    }
}
