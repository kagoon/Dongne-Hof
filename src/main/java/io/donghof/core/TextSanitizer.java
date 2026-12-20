package io.donghof.core;

import java.text.Normalizer;

/** 닉네임·채팅·메뉴 입력 정리. 제어문자 제거, NFC 정규화, 공백 축약, 길이 제한. */
public final class TextSanitizer {
    private TextSanitizer() {
    }

    public static String clean(String raw, int maxLen) {
        if (raw == null) {
            return "";
        }
        String s = Normalizer.normalize(raw, Normalizer.Form.NFC);
        StringBuilder sb = new StringBuilder(s.length());
        s.codePoints().forEach(cp -> {
            if (Character.isISOControl(cp) || Character.getType(cp) == Character.FORMAT) {
                sb.append(' ');
            } else {
                sb.appendCodePoint(cp);
            }
        });
        String collapsed = sb.toString().replaceAll("\\s+", " ").trim();
        if (collapsed.codePointCount(0, collapsed.length()) > maxLen) {
            int end = collapsed.offsetByCodePoints(0, maxLen);
            collapsed = collapsed.substring(0, end);
        }
        return collapsed;
    }
}
