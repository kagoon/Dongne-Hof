package io.donghof.core;

import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;

/**
 * 방 비밀번호 해시(PBKDF2). 4자리 숫자는 공간이 작아서 해시만으로는 못 막으므로
 * {@link Room} 의 시도 횟수 제한과 반드시 함께 쓴다. 평문은 메모리에 보관하지 않는다.
 */
public final class PasswordHasher {
    private static final int ITERATIONS = 60_000;
    private static final SecureRandom RANDOM = new SecureRandom();

    private PasswordHasher() {
    }

    public static byte[] newSalt() {
        byte[] salt = new byte[16];
        RANDOM.nextBytes(salt);
        return salt;
    }

    public static byte[] hash(String password, byte[] salt) {
        try {
            PBEKeySpec spec = new PBEKeySpec(password.toCharArray(), salt, ITERATIONS, 256);
            return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("PBKDF2 unavailable", e);
        }
    }

    public static boolean matches(String password, byte[] salt, byte[] expected) {
        if (password == null) {
            return false;
        }
        return MessageDigest.isEqual(hash(password, salt), expected);
    }
}
