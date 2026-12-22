// 공용 유틸: 오류 코드, 입력 정리, 아바타 화이트리스트, 토큰 서명, 레이트리밋.
// Spring 쪽 core 패키지(ErrorCode, TextSanitizer, AvatarCatalog, TokenBucket)와 같은 규칙.

import characters from '../../src/main/resources/static/assets/characters/characters.json';

export const HALL_ID = 'hall';
export const ROOM_ID_RE = /^r-[A-Za-z0-9_-]{8,24}$/;

export const RULES = {
  hallCapacity: 30,
  roomMinCapacity: 4,
  roomMaxCapacity: 6,
  maxRooms: 500,
  emptyRoomTtlMs: 5 * 60_000,
  cheersCooldownMs: 3_000,
  masterGraceMs: 15_000,
  unauthSocketTtlMs: 30_000,
  tokenTtlMs: 12 * 3600_000,
};

export const GEOMETRY = {
  HALL: { width: 1200, height: 800, bounds: [40, 300, 1160, 770], spawn: [600, 700, 160], counterMinY: 232 },
  PRIVATE: { width: 640, height: 480, bounds: [50, 170, 590, 450], spawn: [320, 380, 120] },
};

// 걸어서 통과할 수 없는 테이블(타원). 프론트 js/render/scenes.js 의 배치와 같아야 한다.
const HALL_TABLES = [[235, 440], [480, 455], [725, 440], [970, 455], [355, 650], [600, 665], [845, 650]];
export const TABLES = {
  HALL: HALL_TABLES.map(([x, y]) => ({ x, y, rx: 40, ry: 13 })),
  PRIVATE: [{ x: 212, y: 305, rx: 40, ry: 13 }, { x: 428, y: 305, rx: 40, ry: 13 }],
};

/** 목적지가 테이블 안이면 가장자리 밖으로 밀어낸다(정상 클라이언트는 애초에 자리로 보낸다) */
export function outsideTables(type, x, y) {
  for (const t of TABLES[type]) {
    const ux = (x - t.x) / t.rx, uy = (y - t.y) / t.ry;
    const d = Math.hypot(ux, uy);
    if (d >= 1) continue;
    const a = d < 1e-3 ? Math.PI / 2 : Math.atan2(uy, ux);
    return { x: t.x + Math.cos(a) * (t.rx + 4), y: t.y + Math.sin(a) * (t.ry + 4) };
  }
  return { x, y };
}

const MESSAGES = {
  INVALID_NICKNAME: '닉네임은 1~12자로 입력해 주세요.',
  INVALID_AVATAR: '선택할 수 없는 아바타 파츠예요.',
  HALL_FULL: '홀이 꽉 찼어요. 잠시 후 다시 들러 주세요.',
  WHISPER_GONE: '그분은 지금 이 자리에 없어요.',
  CHARACTER_RETIRED: '고르신 캐릭터가 지금은 쉬는 중이에요. 다른 캐릭터로 다시 들어와 주세요.',
  CHARACTER_TAKEN: '방금 다른 손님이 그 캐릭터로 들어왔어요. 다른 캐릭터를 골라 주세요.',
  ROOM_FULL: '이 테이블은 자리가 다 찼어요.',
  ROOM_NOT_FOUND: '방을 찾을 수 없어요. 이미 문을 닫았을 수도 있어요.',
  INVALID_ROOM: '방 이름(1~16자)과 정원(4~6명)을 확인해 주세요.',
  INVALID_PASSWORD_FORMAT: '비밀번호는 숫자 4자리예요.',
  WRONG_PASSWORD: '비밀번호가 틀렸어요.',
  TOO_MANY_ATTEMPTS: '비밀번호를 너무 많이 틀렸어요. 잠시 뒤 다시 시도해 주세요.',
  TOO_MANY_ROOMS: '지금은 방을 더 만들 수 없어요.',
  RATE_LIMITED: '조금만 천천히요~',
  UNAUTHORIZED: '세션이 만료됐어요. 다시 입장해 주세요.',
  MASTER_DISABLED: '마스터 입장이 설정되어 있지 않아요.',
  MASTER_AUTH_FAILED: '마스터 인증에 실패했어요.',
  MASTER_ALREADY_ONLINE: '이미 마스터가 카운터에 있어요.',
  MASTER_HALL_ONLY: '마스터는 카운터를 지켜야 해요.',
  NOT_MASTER: '마스터만 할 수 있어요.',
  ORDER_NOT_FOUND: '이미 처리된 주문이에요.',
  INVALID_DISH: '안주 이름은 1~20자로 입력해 주세요.',
  BAD_REQUEST: '요청 형식이 올바르지 않아요.',
};

export class VenueError extends Error {
  constructor(code) {
    super(MESSAGES[code] || code);
    this.code = code;
  }
}

/** RPC 경계를 넘을 땐 예외 대신 {error} 로 돌려준다(예외 클래스가 직렬화되지 않으므로). */
export const fail = (code) => ({ error: code });
export const errorView = (code) => ({ code, message: MESSAGES[code] || code });

// ------------------------------------------------------------------ 입력 정리

/** 제어문자 제거, NFC 정규화, 공백 축약, 코드포인트 기준 길이 제한 */
export function clean(raw, maxLen) {
  if (typeof raw !== 'string') return '';
  const s = raw.normalize('NFC').replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim();
  return [...s].slice(0, maxLen).join('');
}

/** "골뱅이 무침" / "골뱅이무침" 을 같은 캐시 키로 */
export function dishKey(name) {
  return name.normalize('NFC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
}

const BODIES = new Set(['female', 'male', 'plush']);
const HAIRS = new Set(['dandy', 'parted_perm', 'straight_bang', 'ponytail', 'bob', 'long_straight', 'wave', 'beanie_cap']);
const OUTFITS = new Set(['sweatshirt', 'hoodie', 'shirt', 'cardigan', 'leather_jacket', 'tracksuit', 'dress', 'suit']);
export const PROPS = new Set(['beer', 'soju', 'highball', 'plate', 'none']);
const HEX = /^#[0-9a-fA-F]{6}$/;

// 고를 수 있는 캐릭터는 아틀라스 목록을 그대로 따른다 → 그림을 추가하고 아틀라스만 다시 만들면 서버도 함께 바뀐다.
export const GUEST_SPRITES = new Set(characters.guests);
const MASTER_SPRITES = new Set(characters.masters);

/** 마스터 전용 캐릭터. 고르지 않았거나 엉뚱한 값이면 첫 번째 */
export const masterAvatar = (a) => ({ sprite: MASTER_SPRITES.has(a?.sprite) ? a.sprite : characters.masters[0] });

/**
 * 아바타 검증. 통과하면 정규화된 새 객체를 돌려준다.
 *  - { sprite: 'c07' }  통짜 캐릭터 그림(기본)
 *  - { body, hair, … }  파츠 조합(도트 캐릭터). 프론트 js/catalog.js 의 ID 와 일치해야 한다.
 */
export function validateAvatar(a) {
  if (a && typeof a === 'object' && a.sprite !== undefined && a.sprite !== null) {
    if (typeof a.sprite !== 'string' || !GUEST_SPRITES.has(a.sprite)) throw new VenueError('INVALID_AVATAR');
    return { sprite: a.sprite };
  }
  if (!a || typeof a !== 'object'
    || !BODIES.has(a.body) || !HAIRS.has(a.hair) || !OUTFITS.has(a.outfit) || !PROPS.has(a.prop)
    || typeof a.hairColor !== 'string' || !HEX.test(a.hairColor)
    || typeof a.outfitColor !== 'string' || !HEX.test(a.outfitColor)) {
    throw new VenueError('INVALID_AVATAR');
  }
  return {
    body: a.body, hair: a.hair, hairColor: a.hairColor.toLowerCase(),
    outfit: a.outfit, outfitColor: a.outfitColor.toLowerCase(), prop: a.prop,
  };
}

// ------------------------------------------------------------------ 토큰

const enc = new TextEncoder();
const dec = new TextDecoder();

export function b64url(bytes) {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function unb64url(str) {
  const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export function randomId(prefix, bytes = 9) {
  return prefix + b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

const importKey = (raw) =>
  crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

/** payload(JSON) 에 HMAC-SHA256 서명을 붙인 세션 토큰 */
export async function signToken(keyBytes, payload) {
  const body = b64url(enc.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign('HMAC', await importKey(keyBytes), enc.encode(body));
  return `${body}.${b64url(sig)}`;
}

/** 서명·만료 확인. 실패하면 null */
export async function verifyToken(keyBytes, token) {
  if (typeof token !== 'string' || token.length > 2000) return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  try {
    const body = token.slice(0, dot);
    const ok = await crypto.subtle.verify('HMAC', await importKey(keyBytes), unb64url(token.slice(dot + 1)), enc.encode(body));
    if (!ok) return null;
    const claims = JSON.parse(dec.decode(unb64url(body)));
    return typeof claims.exp === 'number' && claims.exp > Date.now() ? claims : null;
  } catch {
    return null;
  }
}

export async function sha256(text) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)));
}

/** 상수 시간 비교. 문자열끼리 또는 바이트열끼리. */
export function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  const at = typeof a === 'string' ? (i) => a.charCodeAt(i) : (i) => a[i];
  const bt = typeof b === 'string' ? (i) => b.charCodeAt(i) : (i) => b[i];
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= at(i) ^ bt(i);
  return diff === 0;
}

// ------------------------------------------------------------------ 레이트리밋

export class TokenBucket {
  constructor(capacity, perSecond) {
    this.capacity = capacity;
    this.perMs = perSecond / 1000;
    this.tokens = capacity;
    this.last = Date.now();
  }

  take() {
    const now = Date.now();
    this.tokens = Math.min(this.capacity, this.tokens + (now - this.last) * this.perMs);
    this.last = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

/** 키별 버킷 모음. 메모리에만 두며, 객체가 휴면하면(=아무도 없으면) 초기화된다. */
export class Buckets {
  constructor(capacity, perSecond, maxKeys = 5000) {
    this.capacity = capacity;
    this.perSecond = perSecond;
    this.maxKeys = maxKeys;
    this.map = new Map();
  }

  take(key) {
    let b = this.map.get(key);
    if (!b) {
      if (this.map.size >= this.maxKeys) this.map.clear();
      b = new TokenBucket(this.capacity, this.perSecond);
      this.map.set(key, b);
    }
    return b.take();
  }

  drop(key) {
    this.map.delete(key);
  }
}

/** 우클릭 상호작용. targeted 는 같은 공간의 다른 손님을 대상으로 한다. */
export const ACTS = {
  wave: { targeted: true },
  clink: { targeted: true },
  pour: { targeted: true },
  highfive: { targeted: true },
  laugh: {}, clap: {}, dance: {}, sleep: {},
};

export const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
