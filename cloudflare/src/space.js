// Space: 공간 하나 = Durable Object 하나. 'hall'(정원 30)과 별실(4~6명)이 같은 클래스다.
//
// 동시성: 객체 하나는 한 번에 한 이벤트만 처리하므로 락이 필요 없다.
//         단, await 지점에서는 다른 메시지가 끼어들 수 있으므로
//         "정원 확인 → 입장 확정"은 반드시 await 없이 한 덩어리로 처리한다.
// 휴면:   WebSocket Hibernation API 를 쓴다. 메시지가 없으면 객체가 메모리에서 내려가고 과금도 멈춘다.
//         그래서 접속자 상태는 소켓 attachment 에, 방 설정은 storage 에 둔다.
//         메모리에만 두는 것(레이트리밋, 건배 쿨다운, 비번 실패 횟수)은 휴면 시 초기화돼도 되는 값뿐이다.
// 전송:   이 공간에 연결된 소켓에만 보낸다. 방을 나간 사람은 소켓이 닫혔으므로 엿들을 수 없다.
import { DurableObject } from 'cloudflare:workers';
import {
  ACTS, Buckets, GEOMETRY, GUEST_SPRITES, HALL_ID, PROPS, RULES, outsideTables, VenueError, b64url, clamp, clean, dishKey, errorView,
  randomId, sha256, timingSafeEqual, verifyToken,
} from './util.js';
import { ALBA_NAME, alba, generateDish } from './dish.js';

const MAX_FAILS = 5;
const LOCK_MS = 60_000;
const MAX_FAILS_ROOM_WIDE = 20;
const LOCK_MS_ROOM_WIDE = 5 * 60_000;
const MAX_MESSAGE_CHARS = 4096;
const COUNTER_SPOT = [600, 236];

export class Space extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.metaCache = null;
    this.keyBytes = null;
    this.moveBuckets = new Buckets(10, 8);
    this.chatBuckets = new Buckets(4, 1);
    this.actionBuckets = new Buckets(3, 0.2);
    this.actBuckets = new Buckets(4, 0.7);
    this.lastCheers = new Map();
    this.pwFails = new Map();
    this.roomFails = { n: 0, lockedUntil: 0 };
    // 'ping' 에는 객체를 깨우지 않고 'pong' 으로 답한다(연결 유지용, 과금 없음)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  // ================================================================ RPC (Worker / Lobby / 다른 Space 가 호출)

  /** Lobby 가 별실을 만들 때 1회 호출 */
  async init({ id, name, capacity, password, invite, ownerId, createdAt }) {
    const meta = { id, type: 'PRIVATE', name, capacity, invite, ownerId, createdAt, locked: !!password };
    if (password) {
      const salt = crypto.getRandomValues(new Uint8Array(16));
      meta.pwSalt = b64url(salt);
      meta.pwHash = b64url(await sha256(meta.pwSalt + ':' + password));
    }
    this.metaCache = meta;
    await this.ctx.storage.put({ meta, emptySince: Date.now() });
    await this.#schedule(Date.now() + RULES.emptyRoomTtlMs);
  }

  /** 홀 전용: 입장 화면 상태 표시와 홀 만석 사전 확인 */
  async hallInfo() {
    const meta = await this.#meta(HALL_ID);
    return {
      count: this.#guestCount(), capacity: meta.capacity,
      counter: await this.#counterView(), masterOnline: !!this.#masterSocket(),
    };
  }

  /** 홀 전용: 별실에서 들어온 주문을 카운터가 받는다 */
  async counterOrder(order) {
    await this.#meta(HALL_ID);
    return this.#takeOrder(order);
  }

  /** Lobby 가 캐릭터 명부를 점검할 때 묻는다: 이 손님이 지금 여기 연결돼 있나 */
  async hasPlayer(playerId) {
    return !!this.#findSocket(playerId);
  }

  /** 마스터가 서빙한 요리를 주문자가 있는 공간에 올린다 */
  async deliver(payload) {
    if (this.#findPlayer(payload.forId)) this.#broadcast('dish.served', payload);
  }

  // ================================================================ WebSocket 수명주기

  async fetch(request) {
    const spaceId = new URL(request.url).searchParams.get('space');
    const meta = await this.#meta(spaceId);
    if (!meta) return new Response('room not found', { status: 404 });
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
    // 인증 전 소켓이 무한정 쌓이지 않게
    if (this.ctx.getWebSockets().length >= meta.capacity + 30) return new Response('busy', { status: 503 });

    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({ auth: false, t: Date.now() });
    await this.#schedule(Date.now() + RULES.unauthSocketTtlMs);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(ws, message) {
    if (typeof message !== 'string' || message.length > MAX_MESSAGE_CHARS) {
      ws.close(1009, 'message too large');
      return;
    }
    const att = ws.deserializeAttachment();
    let msg;
    try {
      msg = JSON.parse(message);
    } catch {
      return this.#send(ws, 'error', errorView('BAD_REQUEST'));
    }
    if (!msg || typeof msg !== 'object') return this.#send(ws, 'error', errorView('BAD_REQUEST'));

    try {
      if (!att?.auth) {
        if (msg.op !== 'hello') throw new VenueError('UNAUTHORIZED');
        await this.#hello(ws, msg);
        return;
      }
      await this.#meta(null);   // 휴면에서 깨어난 직후에는 캐시가 비어 있다
      switch (msg.op) {
        case 'move': return this.#move(ws, att, msg);
        case 'chat': return this.#chat(ws, att, msg);
        case 'cheers': return this.#cheers(att);
        case 'whisper': return this.#whisper(ws, att, msg);
        case 'alba': return this.#alba(att, msg);
        case 'act': return this.#act(att, msg);
        case 'prop': return this.#prop(ws, att, msg);
        case 'order': return await this.#order(ws, att, msg);
        case 'master.serve': return await this.#serve(ws, att, msg);
        default: throw new VenueError('BAD_REQUEST');
      }
    } catch (e) {
      if (!(e instanceof VenueError)) {
        console.error('ws handler failed', e);
        return this.#send(ws, 'error', { code: 'INTERNAL', message: '잠시 문제가 생겼어요.' });
      }
      this.#send(ws, 'error', errorView(e.code));
      if (!att?.auth) ws.close(4003, e.code);   // 입장 실패한 소켓은 닫는다
    }
  }

  async webSocketClose(ws, code) {
    try { ws.close(code === 1005 || code === 1006 ? 1000 : code, 'bye'); } catch { /* 이미 닫힘 */ }
    await this.#left(ws);
  }

  async webSocketError(ws) {
    await this.#left(ws);
  }

  async alarm() {
    const now = Date.now();
    let next = Infinity;
    const meta = await this.#meta(null);

    // 1) 입장(hello)하지 않고 붙어만 있는 소켓 정리
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment();
      if (att?.auth) continue;
      const due = (att?.t ?? 0) + RULES.unauthSocketTtlMs;
      if (due <= now) ws.close(4008, 'hello timeout');
      else next = Math.min(next, due);
    }
    if (!meta) return;

    // 2) 홀: 마스터가 유예 시간 안에 돌아오지 않으면 알바로 전환
    if (meta.type === 'HALL') {
      const counter = await this.ctx.storage.get('counter');
      if (counter?.detachAt) {
        if (counter.detachAt <= now && !this.#masterSocket()) {
          await this.ctx.storage.delete('counter');
          this.#broadcast('counter', { mode: 'ALBA', name: ALBA_NAME });
          this.#broadcast('npc.say', { name: ALBA_NAME, text: '마스터가 자리를 비웠습니다. 지금부터 주문도 제가 받겠습니다.' });
          await this.#drainOrdersToAlba();
        } else if (counter.detachAt > now) {
          next = Math.min(next, counter.detachAt);
        }
      }
    }

    // 3) 별실: 5분 동안 비어 있으면 폐쇄
    if (meta.type === 'PRIVATE' && this.#players().length === 0) {
      const emptySince = await this.ctx.storage.get('emptySince');
      if (emptySince && now - emptySince >= RULES.emptyRoomTtlMs) {
        await this.env.LOBBY.get(this.env.LOBBY.idFromName('lobby')).removeRoom(meta.id);
        for (const ws of this.ctx.getWebSockets()) ws.close(4004, 'room closed');
        await this.ctx.storage.deleteAll();
        this.metaCache = null;
        return;
      }
      if (emptySince) next = Math.min(next, emptySince + RULES.emptyRoomTtlMs);
    }
    if (next !== Infinity) await this.#schedule(next);
  }

  // ================================================================ 입장

  async #hello(ws, msg) {
    const claims = await verifyToken(await this.#key(), msg.token);
    if (!claims) throw new VenueError('UNAUTHORIZED');
    const meta = await this.#meta(null);
    const isMaster = claims.r === 'MASTER';
    let counter = null;

    if (meta.type === 'PRIVATE') {
      if (isMaster) throw new VenueError('MASTER_HALL_ONLY');
      // 초대 코드는 비밀번호를 대신한다(링크를 받은 사람은 비번 없이 입장)
      const invited = typeof msg.invite === 'string' && msg.invite.trim().toUpperCase() === meta.invite;
      if (meta.locked && !invited) await this.#checkPassword(claims.id, msg.password, meta);
    } else if (isMaster) {
      counter = await this.ctx.storage.get('counter');
    }
    const roomCounter = meta.type === 'PRIVATE' ? await this.#hallCounterView() : null;
    // 캐릭터 중복 방지: 가게 전체 명부(Lobby)에 이 공간에 들어왔다고 올린다
    const sprite = !isMaster ? claims.a.sprite : null;
    // 명단에서 빠진 캐릭터로 받은 입장권은 더 받지 않는다(캐릭터를 내린 뒤에도 예전 접속이 남아 있지 않게)
    if (sprite && !GUEST_SPRITES.has(sprite)) throw new VenueError('CHARACTER_RETIRED');
    if (sprite) {
      if (!this.#findSocket(claims.id) && this.#guestCount() >= meta.capacity) {
        throw new VenueError(meta.type === 'HALL' ? 'HALL_FULL' : 'ROOM_FULL');   // 만석이면 명부에 올리지 않는다
      }
      if (!(await this.#lobby().presence(claims.id, sprite, meta.id, true))) throw new VenueError('CHARACTER_TAKEN');
    }

    // ---- 여기서부터 입장 확정까지 await 금지 (정원 확인의 원자성) ----
    const existing = this.#findSocket(claims.id);   // 같은 사람이 새 탭으로 들어오면 마지막 연결이 이긴다
    if (isMaster) {
      const other = this.#masterSocket();
      if (other && other !== existing) throw new VenueError('MASTER_ALREADY_ONLINE');
    } else if (!existing && this.#guestCount() >= meta.capacity) {
      // 명부 확인을 기다리는 사이에 자리가 찼다 → 올려 둔 것을 지운다(응답을 기다리지 않는다)
      if (sprite) this.ctx.waitUntil(this.#lobby().presence(claims.id, sprite, meta.id, false).catch(() => {}));
      throw new VenueError(meta.type === 'HALL' ? 'HALL_FULL' : 'ROOM_FULL');
    }
    const geo = GEOMETRY[meta.type];
    const [minX, minY, maxX, maxY] = geo.bounds;
    const [sx, sy, spread] = geo.spawn;
    // 새로고침 복귀: 클라이언트가 기억한 자리로(경계 안으로 클램프). 소품을 바꿨으면 그것도 유지.
    const resume = msg.resume && Number.isFinite(msg.resume.x) && Number.isFinite(msg.resume.y) ? msg.resume : null;
    const floorMinY = isMaster ? geo.counterMinY : minY;
    const avatar = resume && !claims.a.sprite && PROPS.has(resume.prop) ? { ...claims.a, prop: resume.prop } : claims.a;
    let x = isMaster ? COUNTER_SPOT[0] : sx + (Math.random() * 2 - 1) * spread;
    let y = isMaster ? COUNTER_SPOT[1] : sy + (Math.random() * 2 - 1) * 30;
    if (resume) { x = resume.x; y = resume.y; }
    const att = {
      auth: true, id: claims.id, n: claims.n, a: avatar, r: claims.r,
      x: Math.round(clamp(x, minX, maxX)), y: Math.round(clamp(y, floorMinY, maxY)),
    };
    ws.serializeAttachment(att);
    if (existing) {
      existing.serializeAttachment({ ...existing.deserializeAttachment(), replaced: true });
      existing.close(4001, 'replaced');
    }
    // ---- 입장 확정 ----

    if (isMaster) {
      const wasAlba = !counter;
      await this.ctx.storage.put('counter', { masterId: att.id, nickname: att.n });
      if (wasAlba) {
        this.#broadcast('counter', await this.#counterView());
        this.#broadcast('npc.say', { name: ALBA_NAME, text: '마스터가 오셨습니다. 서빙은 제가 계속 하겠습니다.' }, ws);
      }
    }
    this.#send(ws, 'snapshot', {
      self: view(att),
      space: this.#spaceView(meta),
      players: this.#players().map(view),
      counter: roomCounter ?? await this.#counterView(),
    });
    if (!existing) this.#broadcast('player.join', view(att), ws);

    if (meta.type === 'PRIVATE') {
      await this.ctx.storage.delete('emptySince');
      await this.#reportCount(meta);
    } else if (isMaster) {
      // 재접속한 마스터에게 밀린 주문서를 다시 보여 준다
      for (const o of (await this.ctx.storage.list({ prefix: 'order:' })).values()) this.#send(ws, 'order.new', o);
    } else if (!existing && !resume) {      // 마스터가 있어도 알바가 맞이한다
      this.#send(ws, 'npc.say', { name: ALBA_NAME, text: alba.greet(att.n) });
    }
  }

  /** 4자리 비번은 경우의 수가 1만 개뿐이라 시도 제한이 본체다: 개인 5회/1분 + 방 전체 20회/5분 */
  async #checkPassword(playerId, password, meta) {
    const now = Date.now();
    if (this.roomFails.lockedUntil > now) throw new VenueError('TOO_MANY_ATTEMPTS');
    const mine = this.pwFails.get(playerId) ?? { n: 0, lockedUntil: 0 };
    if (mine.lockedUntil > now) throw new VenueError('TOO_MANY_ATTEMPTS');

    const given = typeof password === 'string' ? password : '';
    const hash = await sha256(meta.pwSalt + ':' + given);
    if (timingSafeEqual(b64url(hash), meta.pwHash)) {
      this.pwFails.delete(playerId);
      return;
    }
    if (++this.roomFails.n >= MAX_FAILS_ROOM_WIDE) {
      this.roomFails = { n: 0, lockedUntil: now + LOCK_MS_ROOM_WIDE };
    }
    if (this.pwFails.size > 2000) this.pwFails.clear();
    mine.n++;
    const locked = mine.n >= MAX_FAILS;
    if (locked) { mine.n = 0; mine.lockedUntil = now + LOCK_MS; }
    this.pwFails.set(playerId, mine);
    throw new VenueError(locked ? 'TOO_MANY_ATTEMPTS' : 'WRONG_PASSWORD');
  }

  async #left(ws) {
    const att = ws.deserializeAttachment();
    if (!att?.auth || att.replaced) return;
    if (this.#findSocket(att.id, ws)) return;   // 같은 사람이 다른 소켓으로 이미 들어와 있음
    this.moveBuckets.drop(att.id);
    this.chatBuckets.drop(att.id);
    this.actBuckets.drop(att.id);
    this.lastCheers.delete(att.id);
    this.#broadcast('player.leave', { id: att.id }, ws);

    const meta = await this.#meta(null);
    if (!meta) return;
    if (att.r !== 'MASTER' && att.a?.sprite) {
      try { await this.#lobby().presence(att.id, att.a.sprite, meta.id, false); } catch (e) { console.warn('presence failed', e); }
    }
    if (meta.type === 'PRIVATE') {
      await this.#reportCount(meta, ws);
      if (this.#players(ws).length === 0) {
        await this.ctx.storage.put('emptySince', Date.now());
        await this.#schedule(Date.now() + RULES.emptyRoomTtlMs);
      }
    } else if (att.r === 'MASTER') {
      // 바로 알바로 넘기지 않고 유예를 둔다(새로고침 깜빡임 방지)
      const counter = await this.ctx.storage.get('counter');
      if (counter?.masterId === att.id) {
        const detachAt = Date.now() + RULES.masterGraceMs;
        await this.ctx.storage.put('counter', { ...counter, detachAt });
        await this.#schedule(detachAt);
      }
    }
  }

  // ================================================================ 실시간 액션

  #move(ws, att, msg) {
    if (!Number.isFinite(msg.x) || !Number.isFinite(msg.y)) throw new VenueError('BAD_REQUEST');
    if (!this.moveBuckets.take(att.id)) throw new VenueError('RATE_LIMITED');
    const type = this.metaCache.type;
    const geo = GEOMETRY[type];
    const [minX, minY, maxX, maxY] = geo.bounds;
    const floorMinY = att.r === 'MASTER' && type === 'HALL' ? geo.counterMinY : minY;
    const from = { x: att.x, y: att.y };
    const free = outsideTables(type, clamp(msg.x, minX, maxX), clamp(msg.y, floorMinY, maxY));
    att.x = Math.round(clamp(free.x, minX, maxX));
    att.y = Math.round(clamp(free.y, floorMinY, maxY));
    ws.serializeAttachment(att);
    this.#broadcast('player.move', { id: att.id, fromX: from.x, fromY: from.y, x: att.x, y: att.y });
  }

  #chat(ws, att, msg) {
    const text = clean(msg.text, 80);
    if (!text) return;
    if (!this.chatBuckets.take(att.id)) throw new VenueError('RATE_LIMITED');
    this.#broadcast('chat', { id: att.id, nickname: att.n, text });
    // 홀에서 "알바"를 부르면 대답(마스터가 없을 때만)
    if (this.metaCache.type === 'HALL' && text.includes('알바') && !this.#masterSocket()) {
      this.#broadcast('npc.say', { name: ALBA_NAME, text: alba.reply() });
    }
  }

  /** 귓속말: 보낸 사람과 받는 사람에게만 간다(같은 공간에 있어야 한다) */
  #whisper(ws, att, msg) {
    const text = clean(msg.text, 80);
    if (!text) return;
    const to = typeof msg.targetId === 'string' ? this.#findSocket(msg.targetId) : null;
    if (!to || to === ws) throw new VenueError('WHISPER_GONE');
    if (!this.chatBuckets.take(att.id)) throw new VenueError('RATE_LIMITED');
    const target = to.deserializeAttachment();
    const data = { id: att.id, nickname: att.n, targetId: target.id, targetNickname: target.n, text };
    this.#send(to, 'whisper', data);
    this.#send(ws, 'whisper', data);
  }

  /** 알바 부르기: 말 걸기 / 오늘의 추천. 알바가 부른 손님 곁으로 온다(toId). */
  #alba(att, msg) {
    if (!this.actBuckets.take(att.id)) throw new VenueError('RATE_LIMITED');
    if (msg.kind === 'recommend') {
      const pick = alba.recommend();
      this.#broadcast('npc.say', { name: ALBA_NAME, text: pick.text, toId: att.id, suggest: pick.dish });
    } else {
      this.#broadcast('npc.say', { name: ALBA_NAME, text: alba.talk(att.n), toId: att.id });
    }
  }

  #cheers(att) {
    const now = Date.now();
    if (now - (this.lastCheers.get(att.id) ?? 0) < RULES.cheersCooldownMs) throw new VenueError('RATE_LIMITED');
    this.lastCheers.set(att.id, now);
    this.#broadcast('cheers', { id: att.id, nickname: att.n });
  }

  /** 우클릭 상호작용: 인사·짠·따라주기·하이파이브(대상 있음), 웃기·박수·춤·졸기(혼자) */
  #act(att, msg) {
    const spec = Object.hasOwn(ACTS, msg.kind) ? ACTS[msg.kind] : null;
    if (!spec) throw new VenueError('BAD_REQUEST');
    if (!this.actBuckets.take(att.id)) throw new VenueError('RATE_LIMITED');
    const data = { id: att.id, nickname: att.n, kind: msg.kind };
    if (spec.targeted) {
      const target = typeof msg.targetId === 'string' ? this.#findPlayer(msg.targetId) : null;
      if (!target || target.id === att.id) return;   // 그새 나갔으면 조용히 무시
      data.targetId = target.id;
      data.targetNickname = target.n;
    }
    this.#broadcast('act', data);
  }

  /** 손에 든 소품 바꾸기 */
  #prop(ws, att, msg) {
    if (att.a.sprite || !PROPS.has(msg.prop)) throw new VenueError('INVALID_AVATAR');   // 통짜 그림은 소품이 그림에 포함
    if (!this.actBuckets.take(att.id)) throw new VenueError('RATE_LIMITED');
    att.a = { ...att.a, prop: msg.prop };
    ws.serializeAttachment(att);
    this.#broadcast('player.prop', { id: att.id, prop: msg.prop });
  }

  async #order(ws, att, msg) {
    const dish = clean(msg.dish, 20);
    if (!dish || !dishKey(dish)) throw new VenueError('INVALID_DISH');
    if (!this.actionBuckets.take(att.id)) throw new VenueError('RATE_LIMITED');
    const meta = this.metaCache;
    const order = {
      orderId: randomId('o-'), dish, playerId: att.id, nickname: att.n,
      spaceId: meta.id, spaceName: meta.name, createdAt: Date.now(),
    };
    const result = meta.type === 'HALL' ? await this.#takeOrder(order) : await this.#hall().counterOrder(order);

    if (result.mode === 'MASTER') {
      this.#send(ws, 'order.ack', { orderId: order.orderId, dish, message: '마스터가 주문을 확인하고 있어요.' });
      return;
    }
    this.#send(ws, 'order.ack', { orderId: order.orderId, dish, message: '알바가 주문을 받았어요.' });
    this.#broadcast('npc.say', { name: ALBA_NAME, text: alba.takeOrder(dish) });
    this.#broadcast('dish.served', servedPayload(order, result.dish, ALBA_NAME, alba.serve(result.dish.name, result.dish.description)));
  }

  /** 홀(카운터)에서 실행: 마스터가 있으면 주문서로, 없으면 알바가 바로 요리 */
  async #takeOrder(order) {
    const master = this.#masterSocket();
    if (master) {
      await this.ctx.storage.put(`order:${order.orderId}`, order);
      this.#send(master, 'order.new', order);
      return { mode: 'MASTER' };
    }
    return { mode: 'ALBA', dish: await this.#dish(order.dish) };
  }

  async #serve(ws, att, msg) {
    if (att.r !== 'MASTER') throw new VenueError('NOT_MASTER');
    const key = `order:${typeof msg.orderId === 'string' ? msg.orderId.slice(0, 40) : ''}`;
    const order = await this.ctx.storage.get(key);
    if (!order) throw new VenueError('ORDER_NOT_FOUND');
    await this.ctx.storage.delete(key);
    this.#send(ws, 'order.done', { orderId: order.orderId });
    const dish = await this.#dish(order.dish);
    const comment = clean(msg.comment, 60) || dish.description;
    await this.#deliverTo(order, servedPayload(order, dish, `마스터 ${att.n}`, comment));
  }

  async #drainOrdersToAlba() {
    const orders = await this.ctx.storage.list({ prefix: 'order:' });
    for (const [key, order] of orders) {
      await this.ctx.storage.delete(key);
      const dish = await this.#dish(order.dish);
      await this.#deliverTo(order, servedPayload(order, dish, ALBA_NAME, alba.serve(dish.name, dish.description)));
    }
  }

  async #deliverTo(order, payload) {
    if (order.spaceId === HALL_ID) return this.deliver(payload);
    try {
      await this.env.SPACE.get(this.env.SPACE.idFromName(order.spaceId)).deliver(payload);
    } catch (e) {
      console.warn('deliver failed', order.spaceId, e);
    }
  }

  /** 요리 캐시: 같은 메뉴는 한 번만 만든다. 객체가 이벤트를 하나씩 처리하므로 동시 주문도 생성은 1회. */
  async #dish(name) {
    const key = `dish2:${dishKey(name)}`;   // 접두어를 바꾸면 예전에 캐시된 요리가 새로 만들어진다
    let dish = await this.ctx.storage.get(key);
    if (!dish) {
      dish = { ...generateDish(name), createdAt: Date.now() };
      await this.ctx.storage.put(key, dish);
    }
    return { name: dish.name, imageUrl: dish.imageUrl, description: dish.description };
  }

  // ================================================================ 내부 도우미

  async #meta(hintId) {
    if (this.metaCache) return this.metaCache;
    let meta = await this.ctx.storage.get('meta');
    if (!meta && hintId === HALL_ID) {
      meta = { id: HALL_ID, type: 'HALL', name: '동네호프 홀', capacity: RULES.hallCapacity, locked: false, createdAt: Date.now() };
      await this.ctx.storage.put('meta', meta);
    }
    // 홀 객체에 별실 ID 로, 또는 그 반대로 접근하는 것을 막는다
    if (meta && hintId && meta.id !== hintId) return null;
    this.metaCache = meta ?? null;
    return this.metaCache;
  }

  async #key() {
    this.keyBytes ??= await this.env.LOBBY.get(this.env.LOBBY.idFromName('lobby')).signingKey();
    return this.keyBytes;
  }

  #lobby() {
    return this.env.LOBBY.get(this.env.LOBBY.idFromName('lobby'));
  }

  #hall() {
    return this.env.SPACE.get(this.env.SPACE.idFromName(HALL_ID));
  }

  async #counterView() {
    const counter = await this.ctx.storage.get('counter');
    return counter ? { mode: 'MASTER', name: `마스터 ${counter.nickname}`, alba: ALBA_NAME } : { mode: 'ALBA', name: ALBA_NAME, alba: ALBA_NAME };
  }

  async #hallCounterView() {
    try {
      return (await this.#hall().hallInfo()).counter;
    } catch {
      return { mode: 'ALBA', name: ALBA_NAME };
    }
  }

  async #reportCount(meta, except) {
    try {
      await this.env.LOBBY.get(this.env.LOBBY.idFromName('lobby')).report(meta.id, this.#guestCount(except));
    } catch (e) {
      console.warn('report failed', e);
    }
  }

  /** 초대 코드는 방 안에 있는 사람에게만 보인다 */
  #spaceView(meta) {
    const geo = GEOMETRY[meta.type];
    const v = {
      id: meta.id, type: meta.type, name: meta.name, capacity: meta.capacity,
      count: this.#guestCount(), locked: !!meta.locked,
      width: geo.width, height: geo.height, bounds: geo.bounds,
    };
    if (meta.invite) v.inviteCode = meta.invite;
    return v;
  }

  #players(except) {
    const list = [];
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue;
      const att = ws.deserializeAttachment();
      if (att?.auth && !att.replaced) list.push(att);
    }
    return list;
  }

  #guestCount(except) {
    return this.#players(except).filter((p) => p.r !== 'MASTER').length;
  }

  #findSocket(playerId, except) {
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue;
      const att = ws.deserializeAttachment();
      if (att?.auth && !att.replaced && att.id === playerId) return ws;
    }
    return null;
  }

  #findPlayer(playerId) {
    return this.#findSocket(playerId)?.deserializeAttachment() ?? null;
  }

  #masterSocket() {
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment();
      if (att?.auth && !att.replaced && att.r === 'MASTER') return ws;
    }
    return null;
  }

  #send(ws, type, data) {
    try {
      ws.send(JSON.stringify({ type, data, ts: Date.now() }));
    } catch { /* 닫히는 중인 소켓 */ }
  }

  #broadcast(type, data, except) {
    const frame = JSON.stringify({ type, data, ts: Date.now() });
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue;
      const att = ws.deserializeAttachment();
      if (!att?.auth || att.replaced) continue;
      try { ws.send(frame); } catch { /* 닫히는 중인 소켓 */ }
    }
  }

  /** 알람은 객체당 하나뿐이라, 더 이른 시각으로만 당긴다 */
  async #schedule(at) {
    const current = await this.ctx.storage.getAlarm();
    if (current === null || current > at) await this.ctx.storage.setAlarm(at);
  }
}

/** 공개 정보만. 토큰은 절대 포함하지 않는다. */
function view(att) {
  return { id: att.id, nickname: att.n, avatar: att.a, role: att.r, x: att.x, y: att.y };
}

function servedPayload(order, dish, by, comment) {
  return { forId: order.playerId, nickname: order.nickname, dish, by, comment };
}
