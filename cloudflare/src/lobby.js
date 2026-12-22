// Lobby: 가게 전체에 하나뿐인 Durable Object.
//  - 세션 토큰 서명 키 보관(최초 1회 생성) → 별도 시크릿 설정 없이 배포 가능
//  - 별실 등록부(목록, 초대코드 → 방 ID)
//  - 방 생성, 마스터 로그인 시도 제한
// 손님이 입장하거나 별실 목록을 볼 때만 깨어나고, 평소에는 휴면한다.
import { DurableObject } from 'cloudflare:workers';
import {
  Buckets, RULES, clean, fail, masterAvatar, randomId, signToken, validateAvatar, verifyToken, VenueError,
} from './util.js';

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PASSWORD_RE = /^\d{4}$/;
const RESERVE_MS = 30_000;   // 토큰을 받고 실제로 들어오기까지 캐릭터를 잡아 두는 시간
const RELEASE_MS = 8_000;    // 나간 뒤 캐릭터를 풀어 주기까지의 여유(새로고침·재접속 동안 남이 가져가지 않게)

export class Lobby extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.keyBytes = null;
    this.createBuckets = new Buckets(3, 0.2);
    this.masterBuckets = new Buckets(5, 5 / 60);
    // 같은 IP(회사·카페 공유기, 통신사 NAT)에서 여럿이 들어올 수 있어 넉넉하게 둔다
    this.enterBuckets = new Buckets(40, 2);
  }

  async signingKey() {
    if (!this.keyBytes) {
      let key = await this.ctx.storage.get('signingKey');
      if (!key) {
        key = crypto.getRandomValues(new Uint8Array(32));
        await this.ctx.storage.put('signingKey', key);
      }
      this.keyBytes = key;
    }
    return this.keyBytes;
  }

  /** 무가입 입장: 닉네임·아바타 검증 후 세션 토큰 발급. role 은 호출자(Worker)가 인증을 끝낸 값. */
  async issueToken(ip, rawNickname, avatar, role) {
    try {
      if (!this.enterBuckets.take(ip)) throw new VenueError('RATE_LIMITED');
      let nickname = clean(rawNickname, 12);
      if (!nickname) {
        if (role !== 'MASTER') throw new VenueError('INVALID_NICKNAME');
        nickname = '마스터';
      }
      // 마스터는 전용 캐릭터(m1·m2)만. 손님은 화이트리스트에 없어서 고를 수 없다.
      const look = role === 'MASTER' ? masterAvatar(avatar) : validateAvatar(avatar);
      const claims = {
        id: randomId('p-'), n: nickname, a: look, r: role,
        exp: Date.now() + RULES.tokenTtlMs,
      };
      // 손님 캐릭터는 가게 전체(홀+별실)에서 한 명만 쓴다. 확인과 예약 사이에 await 가 없어야 둘이 동시에 못 잡는다.
      if (role !== 'MASTER' && look.sprite) {
        await this.#verify();
        const taken = await this.#taken();
        if (alive(taken[look.sprite])) throw new VenueError('CHARACTER_TAKEN');
        taken[look.sprite] = { pid: claims.id, spaces: [], until: Date.now() + RESERVE_MS, since: Date.now() };
        await this.ctx.storage.put('taken', taken);
      }
      return { playerId: claims.id, token: await signToken(await this.signingKey(), claims) };
    } catch (e) {
      if (e instanceof VenueError) return fail(e.code);
      throw e;
    }
  }

  /** 지금 누군가 쓰고 있어서 고를 수 없는 손님 캐릭터 */
  async takenSprites() {
    await this.#verify();
    const taken = await this.#taken();
    return Object.keys(taken).filter((k) => alive(taken[k]));
  }

  /**
   * 공간이 손님의 입장·퇴장을 알려 온다. 입장인데 그 캐릭터를 이미 다른 사람이 쓰고 있으면 false.
   * (자리를 오래 비웠다 돌아온 사이에 남이 같은 캐릭터로 들어온 경우)
   */
  async presence(pid, sprite, spaceId, joined) {
    const taken = await this.#taken();
    const cur = taken[sprite];
    if (joined) {
      if (cur && cur.pid !== pid && alive(cur)) return false;
      const spaces = cur?.pid === pid ? cur.spaces.filter((s) => s !== spaceId) : [];
      taken[sprite] = { pid, spaces: [...spaces, spaceId], until: 0, since: Date.now() };
    } else {
      if (!cur || cur.pid !== pid) return true;
      cur.spaces = cur.spaces.filter((s) => s !== spaceId);
      if (cur.spaces.length === 0) cur.until = Date.now() + RELEASE_MS;
    }
    for (const k of Object.keys(taken)) if (!alive(taken[k])) delete taken[k];
    await this.ctx.storage.put('taken', taken);
    return true;
  }

  /**
   * 명부 점검: 배포나 장애로 공간이 다시 뜨면 퇴장 알림 없이 연결만 끊길 수 있다.
   * 그대로 두면 아무도 안 쓰는 캐릭터가 계속 잠긴다 → 들어와 있다고 적힌 손님이 정말 있는지 공간에 물어본다.
   */
  async #verify() {
    const taken = await this.#taken();
    const now = Date.now();
    let changed = false;
    for (const [sprite, entry] of Object.entries(taken)) {
      // 방금 들어온 사람은 아직 연결을 확정하는 중일 수 있으니 건드리지 않는다
      if (!entry.spaces.length || now - entry.since < 10_000 || now - (entry.checked ?? 0) < 15_000) continue;
      entry.checked = now;
      const here = [];
      for (const spaceId of entry.spaces) {
        try {
          if (await this.env.SPACE.get(this.env.SPACE.idFromName(spaceId)).hasPlayer(entry.pid)) here.push(spaceId);
        } catch { here.push(spaceId); }   // 물어보지 못했으면 있는 것으로 둔다
      }
      if (taken[sprite] !== entry) continue;          // 기다리는 사이 다른 사람 것으로 바뀌었다
      if (here.length !== entry.spaces.length) {
        entry.spaces = here;
        if (!here.length) entry.until = now + RELEASE_MS;
      }
      changed = true;
    }
    if (changed) await this.ctx.storage.put('taken', taken);
  }

  async #taken() {
    this.takenCache ??= (await this.ctx.storage.get('taken')) ?? {};
    return this.takenCache;
  }

  /** IP당 분당 5회 */
  masterAttemptAllowed(ip) {
    return this.masterBuckets.take(ip);
  }

  async createRoom(token, rawName, capacity, rawPassword) {
    const claims = await verifyToken(await this.signingKey(), token);
    if (!claims) return fail('UNAUTHORIZED');
    if (claims.r === 'MASTER') return fail('MASTER_HALL_ONLY');
    const name = clean(rawName, 16);
    if (!name || !Number.isInteger(capacity)
      || capacity < RULES.roomMinCapacity || capacity > RULES.roomMaxCapacity) {
      return fail('INVALID_ROOM');
    }
    const password = typeof rawPassword === 'string' && rawPassword.trim() ? rawPassword.trim() : null;
    if (password && !PASSWORD_RE.test(password)) return fail('INVALID_PASSWORD_FORMAT');
    if (!this.createBuckets.take(claims.id)) return fail('RATE_LIMITED');

    const existing = await this.ctx.storage.list({ prefix: 'room:', limit: RULES.maxRooms + 1 });
    if (existing.size >= RULES.maxRooms) return fail('TOO_MANY_ROOMS');

    const id = randomId('r-');
    const invite = await this.#uniqueInvite();
    const now = Date.now();
    // 방 객체가 먼저 준비된 뒤에 등록부에 올린다
    const space = this.env.SPACE.get(this.env.SPACE.idFromName(id));
    await space.init({ id, name, capacity, password, invite, ownerId: claims.id, createdAt: now });
    await this.ctx.storage.put({
      [`room:${id}`]: { id, name, capacity, locked: !!password, invite, count: 0, createdAt: now },
      [`invite:${invite}`]: id,
    });
    return { roomId: id, inviteCode: invite };
  }

  /** 공개 목록. 초대 코드는 절대 포함하지 않는다. 최근 생성 순 100개. */
  async listRooms() {
    const rooms = [...(await this.ctx.storage.list({ prefix: 'room:' })).values()];
    rooms.sort((a, b) => b.createdAt - a.createdAt);
    return rooms.slice(0, 100).map(({ id, name, capacity, locked, count }) => (
      { id, type: 'PRIVATE', name, capacity, locked, count }
    ));
  }

  /** 입장 화면용: 별실 수와 쓰는 중인 캐릭터를 한 번의 호출로 */
  async status() {
    return { rooms: await this.roomCount(), taken: await this.takenSprites() };
  }

  async roomCount() {
    return (await this.ctx.storage.list({ prefix: 'room:' })).size;
  }

  async findInvite(code) {
    if (typeof code !== 'string' || code.length > 16) return null;
    const id = await this.ctx.storage.get(`invite:${code.trim().toUpperCase()}`);
    const room = id ? await this.ctx.storage.get(`room:${id}`) : null;
    return room ? { id: room.id, name: room.name, count: room.count, capacity: room.capacity } : null;
  }

  /** 방이 인원 변동을 알려 온다(목록 표시용) */
  async report(roomId, count) {
    const room = await this.ctx.storage.get(`room:${roomId}`);
    if (room && room.count !== count) {
      room.count = count;
      await this.ctx.storage.put(`room:${roomId}`, room);
    }
  }

  async removeRoom(roomId) {
    const room = await this.ctx.storage.get(`room:${roomId}`);
    if (room) await this.ctx.storage.delete([`room:${roomId}`, `invite:${room.invite}`]);
  }

  async #uniqueInvite() {
    for (let attempt = 0; attempt < 20; attempt++) {
      const bytes = crypto.getRandomValues(new Uint8Array(8));
      // 32진이라 바이트의 하위 5비트를 쓰면 편향이 없다
      const code = Array.from(bytes, (b) => INVITE_ALPHABET[b & 31]).join('');
      if (!(await this.ctx.storage.get(`invite:${code}`))) return code;
    }
    throw new Error('invite code space exhausted');
  }
}

/** 캐릭터 점유가 유효한가: 어느 공간엔가 들어와 있거나(토큰 수명 안에서), 예약·유예 시간이 남아 있다 */
function alive(entry) {
  if (!entry) return false;
  const now = Date.now();
  if (entry.spaces.length > 0) return now - entry.since < RULES.tokenTtlMs;
  return entry.until > now;
}
