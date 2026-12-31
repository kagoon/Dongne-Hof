// 실시간 씬: 엔티티 보간, 입력, 말풍선, 건배 이펙트, 요리 서빙 표시.
import { dirFromDelta } from './render/avatarRenderer.js';
import { Scene } from './render/scenes.js';
import { ALBA_AVATAR } from './catalog.js';
import { clink, pop } from './sound.js';
import { WORDS, chance, traitsOf } from './personality.js';

const WALK_SPEED = 170;          // 월드 단위/초
const BUBBLE_MS = 4500;
const CHEERS_MS = 1600;
const DISH_MS = 40_000;          // 서빙된 안주를 다 먹는 데 걸리는 시간(주인이 곁에 있는 동안만 흐른다)
const DISH_KEEP_MS = 6 * 60_000; // 주인이 자리를 떠나 있어도 이 시간이 지나면 치운다
const DISH_REACH = 120;          // 이 거리 안에 있어야 먹는다
const STEER_EVERY_MS = 220;       // 키보드로 걸을 때 목적지를 다시 잡는 간격(서버 이동 제한: 초당 8번)
const STEER_LEAD = 64;            // 그때마다 이만큼 앞을 목적지로 잡는다
const SIT_MS = 900;               // 앉는(일어나는) 데 걸리는 시간
const TABLE_TOP = 38;            // 상판 높이(scenes.js 의 TABLE_H 와 같다)
const DRINKS = new Set(['생맥주', '맥주', '소주', '하이볼', '와인', '물']);
const DRINK_MOTION = { 소주: 'sip', 물: 'sip' };   // 소주만 작은 잔으로, 나머지 술은 모두 맥주 마시는 동작('drink')
const TABLE_REACH = 115;         // 테이블 중심에서 이 거리 안에 서 있으면 그 테이블 사람
// 취기(0~100): 실제로 마신 만큼 오르고, 안주·물·시간으로 내려간다.
//   주문 하나는 12모금쯤이다. 맥주 한 잔 +10, 소주 한 잔 +15(한 병은 일곱 잔), 안주 한 입 -5, 물 한 잔 -10, 30초마다 -2.
const SIPS = 12;
const BUZZ = { 생맥주: 10 / SIPS, 맥주: 10 / SIPS, 하이볼: 10 / SIPS, 와인: 12 / SIPS, 소주: (15 * 7) / SIPS, 물: -10 / SIPS };
const BUZZ_SNACK = 5;            // 안주 한 입에 깨는 양
const BUZZ_DECAY = [30_000, 2];  // 이 시간마다 이만큼 깬다
const BUZZ_MERRY = 20;           // 기분 좋음: 웃음이 늘어난다
const BUZZ_TIPSY = 40;           // 알딸딸: 서 있을 때 몸이 흔들리고 딸꾹질
const BUZZ_DRUNK = 60;           // 취함: 비틀거리며 걷는다
const BUZZ_HEAVY = 80;           // 많이 취함: 가끔 존다
const BUZZ_OUT = 90;             // 만취: 멈추면 존다
const HICCUP_MS = [9000, 16000]; // 알딸딸 이상일 때 딸꾹질 간격
// 동작 우선순위(작을수록 먼저): 이동 1 > 먹고 마시기 2 > 상호작용 3 > 채팅 반응 4 > 캐릭터 버릇 5 > 졸기 6 > 두리번 7 > 숨쉬기 8
const PRI = { direct: 2, social: 3, chat: 4, habit: 5, doze: 6, look: 7 };
const SAME_MOTION_MS = 5000;     // 같은 동작을 연달아 하지 않는다
const CHAT_MOTION_MS = 3000;     // 채팅으로 나오는 동작 사이의 간격
const NEAR = 320;                // 남에게 저절로 반응하는 거리
const MOTION_MS = { special: 1700, lapel: 1400, bow: 1500, order: 2000, guide: 1800, serve: 1600, polish: 2000, laugh: 1500, wave: 1400, heart: 1600, primp: 1800, fold: 2600, look: 2000, blink: 600, wink: 1000, sigh: 1800, hair: 1400, sleeve: 1400, watch: 1700, flower: 1600 };
const DOZE_AFTER_MS = 180_000;   // 이만큼 가만히 있으면 존다
const DISH_ARRIVE_MS = 700;      // 카운터에서 날아오는 시간
const BITE_EVERY_MS = 3200;      // 한 입 먹는 간격
const NPC_HOME = { x: 600, y: 240 };   // 알바의 제자리(카운터 안)
const NPC_SPEED = 150;
// 알바의 홀 순회: 주문이 없으면 가끔 테이블을 돌며 한마디 건넨다.
// 모든 화면에서 같은 때 같은 테이블로 가도록, 시각(40초 단위)에서 정한다.
const ROUND_MS = 40_000;
const ROUND_CHANCE = 0.65;
const SMALL_TALK = [
  '더 필요한 거 없으세요?',
  '안주 맛은 괜찮으세요?',
  '오늘 하루도 고생 많으셨어요.',
  '천천히 드세요, 자리는 넉넉해요.',
  '물 한 잔 가져다 드릴까요?',
  '오늘은 오뎅탕이 유난히 잘 나가요.',
  '빈 접시는 제가 치워 드릴게요.',
  '추우시면 말씀하세요, 난로 켜 드릴게요.',
  '건배 소리가 여기까지 들리던데요? 🍻',
  '다음 잔은 뭘로 하시겠어요?',
  '처음 오셨죠? 편하게 계세요.',
  '저희 계란말이가 은근히 인기예요.',
];
const COUNTER_ENDS = [212, 988];       // 카운터 양 끝 바깥(알바가 홀로 나오는 길)
const COUNTER_LINE_Y = 278;
const BOTTOM_BAR = 66;           // 화면 아래 채팅 바 높이(px). 장면이 그 밑에 깔리지 않게 비워 둔다      // 이보다 위(y 작음)는 카운터 앞판 뒤에 그린다

export class Game {
  constructor(canvas, renderer, hooks) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.renderer = renderer;
    this.hooks = hooks;            // { onMove, onDoor, onSnapshot, onChatLog, onCounter, onDish }
    this.selfId = null;
    this.space = null;
    this.scene = null;
    this.entities = new Map();
    this.particles = [];
    this.counter = { mode: 'ALBA', name: '알바' };
    this.npc = this.#makeEntity({ id: '__npc', nickname: '알바', avatar: ALBA_AVATAR, role: 'NPC', ...NPC_HOME });
    Object.assign(this.npc, { state: 'idle', jobs: [], route: [], waitUntil: 0, retries: 0, byeUntil: 0, carry: false, idleAt: 0, roundSlot: 0 });
    this.dishImages = new Map();
    this.dishes = [];              // 테이블 위에 놓인 안주·술
    this.hoverTable = null;
    this.cam = { x: 0, y: 0, scale: 1 };
    this.textScale = 1;
    this.dpr = 1;
    this.time = 0;
    this.last = performance.now();
    this.pendingAction = null;     // 걸어가서 도착하면 실행: 'door' | 'exit'
    this.touch = null;

    canvas.addEventListener('pointerdown', (e) => this.#onPointerDown(e));
    canvas.addEventListener('pointerup', (e) => this.#onPointerUp(e));
    canvas.addEventListener('pointercancel', () => this.#clearTouch());
    canvas.addEventListener('pointermove', (e) => {
      if (this.touch && Math.hypot(e.clientX - this.touch.x, e.clientY - this.touch.y) > 12) this.#clearTouch();
      if (e.pointerType === 'mouse' && this.scene) {     // 마우스를 올린 테이블의 빈자리를 보여 준다
        const { x, y } = this.#toWorld(e.clientX, e.clientY);
        this.hoverTable = this.scene.tableHit(x, y);
      }
    });
    canvas.addEventListener('pointerleave', () => { this.hoverTable = null; });
    canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      this.#context(e.clientX, e.clientY);
    });
    window.addEventListener('resize', () => this.resize());
    this.resize();
    requestAnimationFrame((t) => this.#frame(t));
  }

  // ------------------------------------------------------------ 서버 이벤트

  handle(ev) {
    const d = ev.data;
    switch (ev.type) {
      case 'snapshot': return this.#snapshot(d);
      case 'player.join':
        this.entities.set(d.id, this.#makeEntity(d));
        this.hooks.onPresence?.('join', d.id, d.nickname);
        this.#newcomer(this.entities.get(d.id));
        if (this.#npcFree()) this.#npcMotion('bow');            // 손님 입장: 알바가 허리 숙여 인사
        this.hooks.onRoster?.(this.#guestCount());
        return;
      case 'player.leave':
        this.hooks.onPresence?.('leave', d.id, this.entities.get(d.id)?.nickname);
        if (this.#npcFree()) this.#npcMotion('wave');           // 손님 퇴장: 손 흔들기
        this.entities.delete(d.id);
        this.hooks.onRoster?.(this.#guestCount());
        return;
      case 'player.move': {
        const e = this.entities.get(d.id);
        if (!e) return;
        this.#active(e);
        // 키보드로 걷는 동안 돌아오는 내 이동 확인은 이미 지난 목적지라서 무시한다(되돌려 놓으면 걸음이 덜컥거린다)
        if (d.id === this.selfId && performance.now() < (this.steerQuiet ?? 0)) return;
        if (d.id !== this.selfId || Math.hypot(e.tx - d.x, e.ty - d.y) > 2) {
          e.tx = d.x; e.ty = d.y;
        }
        return;
      }
      case 'chat': {
        const e = this.entities.get(d.id);
        if (e) {
          this.#active(e);
          this.#say(e, d.text);
          this.#chatReactions(e, d.text);
        }
        this.hooks.onChatLog?.(d.nickname, d.text);
        return;
      }
      case 'npc.say': {
        // 누군가 알바를 불렀으면(toId) 그 손님 곁으로 걸어가서 말한다
        const canWalk = this.space?.type === 'PRIVATE' || this.counter.mode === 'ALBA';
        if (d.toId && canWalk && this.entities.has(d.toId)) this.npc.jobs.push({ visit: true, forId: d.toId, text: d.text });
        else if (this.#npcVisible()) this.#say(this.npc, d.text, 6500);
        this.hooks.onChatLog?.(d.name, d.text, 'npc', d.suggest ? { suggest: d.suggest } : null);
        return;
      }
      case 'whisper': {
        const e = this.entities.get(d.id);
        if (e) this.#say(e, `🤫 ${d.text}`);
        const mine = d.id === this.selfId;
        this.hooks.onChatLog?.(mine ? `🤫 ${d.targetNickname}님에게` : `🤫 ${d.nickname}님의 귓속말`, d.text, 'whisper');
        return;
      }
      case 'cheers': return this.#cheers(d);
      case 'act': return this.#act(d);
      case 'player.prop': {
        const e = this.entities.get(d.id);
        if (e) e.avatar = { ...e.avatar, prop: d.prop };
        if (d.id === this.selfId) this.hooks.onSelfProp?.(d.prop);
        return;
      }
      case 'counter': {
        const was = this.counter.mode;
        this.counter = d;
        if (d.mode === 'ALBA') this.npc.nickname = d.name;   // 사장님이 오면 알바는 제 이름표 그대로 인사하고 들어간다
        if (this.space?.type === 'HALL') {
          if (d.mode !== 'ALBA') {              // 사장님 복귀: 알바는 인사하고 들어간다
            this.#npcReset(true);
            if (was === 'ALBA' && this.#npcMotion('wave')) this.npc.byeUntil = performance.now() + MOTION_MS.wave;
          } else if (was !== 'ALBA') {          // 사장님 부재: 알바가 나와서 인사
            this.npc.byeUntil = 0;
            this.#npcMotion('bow');
          }
        }
        this.hooks.onCounter?.(d);
        return;
      }
      case 'dish.served': return this.#dish(d);
      default:
        this.hooks.onOther?.(ev);
    }
  }

  #snapshot(d) {
    this.selfId = d.self.id;
    this.space = d.space;
    this.scene = new Scene(d.space.type, d.space.width, d.space.height);
    this.scene.build(this.dpr);
    this.entities.clear();
    for (const p of d.players) this.entities.set(p.id, this.#makeEntity(p));
    this.counter = d.counter;
    this.npc.nickname = d.counter.name;
    this.#npcReset(false);
    this.dishes = [];
    this.hoverTable = null;
    this.particles = [];
    const me = this.entities.get(this.selfId);
    if (me) { this.cam.x = me.x; this.cam.y = me.y; }
    this.resize();
    this.hooks.onSnapshot?.(d);
    this.hooks.onCounter?.(d.counter);
  }

  #guestCount() {
    let n = 0;
    for (const e of this.entities.values()) if (e.role !== 'MASTER') n++;
    return n;
  }

  #makeEntity(p) {
    return {
      id: p.id, nickname: p.nickname, avatar: p.avatar, role: p.role,
      x: p.x, y: p.y, tx: p.x, ty: p.y,
      dir: 'down', moving: false, t: Math.random() * 10,
      bubble: null, emote: null, cheersUntil: 0, danceUntil: 0, flip: null, path: null,
      motion: null, lastActive: performance.now(), buzz: 0, tipsy: false, buzzAt: performance.now(), hiccupAt: 0,
      autoAt: 0, stoppedAt: performance.now(), lastMotion: null, chatMotionAt: 0, wasMoving: false,
    };
  }

  /** 취기 올리고 내리기(0~100). 취하는 선을 넘는 순간 표시한다. */
  #buzz(e, delta) {
    const before = e.buzz;
    e.buzz = Math.max(0, Math.min(100, e.buzz + delta));
    e.tipsy = e.buzz >= BUZZ_DRUNK;
    if (before < BUZZ_DRUNK && e.tipsy) {
      e.hiccupAt = performance.now() + 1500;
      e.emote = { text: '🥴', from: performance.now(), until: performance.now() + 2200 };
    }
  }

  /**
   * 그려 둔 동작 재생. 그 그림이 없는 캐릭터는 아무 일도 없다.
   * 우선순위가 더 높은 동작이 재생 중이면 끼어들지 않고, 버릇·채팅 반응은 같은 동작을 연달아 하지 않는다.
   */
  #motion(e, name, ms, loop = false, pri = PRI.chat) {
    const now = performance.now();
    if (e.motion && e.motion.until > now && e.motion.pri < pri) return false;
    if (pri >= PRI.chat && e.lastMotion?.name === name && now - e.lastMotion.at < SAME_MOTION_MS) return false;
    e.motion = { name, start: now, until: now + ms, loop, pri };
    e.lastMotion = { name, at: now };
    return true;
  }

  /** 목록에서 이 캐릭터에게 그림이 있는 첫 동작을 재생한다 */
  #react(e, names, pri) {
    if (!e || e.moving || !names) return false;
    const name = (Array.isArray(names) ? names : [names]).find((n) => this.renderer.hasMotion(e.avatar, n, !!e.seat));
    return name ? this.#motion(e, name, MOTION_MS[name] ?? 1600, false, pri) : false;
  }

  /** 채팅에 반응: 말한 사람은 낱말에 맞는 동작을, 주변 사람은 칭찬·인사에 답한다 */
  #chatReactions(e, text) {
    const now = performance.now();
    const tr = traitsOf(e.avatar);
    if (WORDS.toast.test(text)) e.cheersUntil = now + CHEERS_MS;      // "짠", "건배", "위하여" → 잔을 든다
    if (now - e.chatMotionAt >= CHAT_MOTION_MS) {
      const own = tr.words.find(([re]) => re.test(text))?.[1]
        ?? (WORDS.love.test(text) ? tr.love : WORDS.offwork.test(text) ? tr.offwork : WORDS.bye.test(text) ? tr.bye : null);
      const done = (own && this.#react(e, own, PRI.chat)) || (WORDS.laugh.test(text) && this.#react(e, 'laugh', PRI.chat));
      if (done) e.chatMotionAt = now;
    }
    for (const o of this.entities.values()) {
      if (o === e || Math.hypot(o.x - e.x, o.y - e.y) > NEAR || now - o.chatMotionAt < CHAT_MOTION_MS) continue;
      const ot = traitsOf(o.avatar);
      // 칭찬은 상대 이름을 불렀을 때만 그 사람이 받는다
      if (WORDS.praise.test(text) && o.nickname && text.includes(o.nickname)) {
        if (this.#react(o, ot.praise, PRI.chat)) o.chatMotionAt = now;
      } else if (ot.greetBack && WORDS.greet.test(text) && chance(o.id + text + e.id) < 0.5) {
        if (this.#react(o, ot.greetBack, PRI.chat)) o.chatMotionAt = now;
      }
    }
  }

  /** 새 손님이 근처로 들어오면 캐릭터마다 다르게 맞이한다(대부분은, 잠깐 뜸을 들였다가) */
  #newcomer(n) {
    if (!n) return;
    for (const o of this.entities.values()) {
      if (o === n || Math.hypot(o.x - n.x, o.y - n.y) > NEAR || chance(o.id + n.id) > 0.7) continue;
      setTimeout(() => {
        if (!this.entities.has(o.id) || !this.entities.has(n.id)) return;
        if (this.#react(o, traitsOf(o.avatar).newcomer, PRI.social) && Math.abs(n.x - o.x) > 8) o.flip = n.x < o.x;
      }, 500 + chance(n.id + o.id) * 1200);
    }
  }

  /** 누가 걸어와 곁에 멈췄을 때(가까이 다가옴) */
  #arrived(e) {
    for (const o of this.entities.values()) {
      const tr = traitsOf(o.avatar);
      if (o === e || !tr.approach || Math.hypot(o.x - e.x, o.y - e.y) > 110) continue;
      if (chance(o.id + e.id + Math.round(e.x) + Math.round(e.y)) < 0.35) this.#react(o, tr.approach, PRI.habit);
    }
  }

  /** 가만히 있을 때 저절로 나오는 동작: 오래 있을수록 그 캐릭터의 버릇이, 취기에 따라 웃음·졸음이 섞인다 */
  #autoIdle(e, idleMs) {
    const tr = traitsOf(e.avatar);
    if (e.buzz >= BUZZ_HEAVY && Math.random() < 0.5) return this.#motion(e, 'doze', 6000, true, PRI.doze);
    if (e.buzz >= BUZZ_MERRY && e.buzz < BUZZ_TIPSY && Math.random() < 0.3) return this.#react(e, 'laugh', PRI.habit);
    if (idleMs >= 60_000) return this.#react(e, tr.idle60, PRI.habit);
    if (idleMs >= 30_000) return this.#react(e, tr.idle30, PRI.habit);
    return this.#react(e, 'look', PRI.look);
  }

  #active(e) {
    e.lastActive = performance.now();
    e.stoppedAt = e.lastActive;                       // 만취해서 졸다가도 뭔가 하면 잠깐은 깨어 있다
    if (e.motion?.name === 'doze') e.motion = null;   // 뭔가 하면 잠에서 깬다
  }

  #say(e, text, ms = BUBBLE_MS) {
    e.bubble = { text, until: performance.now() + ms };
    pop();
  }

  #cheers(d) {
    const now = performance.now();
    const all = [...this.entities.values()];
    if (this.#npcVisible()) all.push(this.npc);
    all.forEach((e, i) => {
      this.#active(e);
      e.cheersUntil = now + CHEERS_MS + i * 40;
      e.bubble = { text: e.id === d.id ? '건배!! 🍻' : '건배!', until: now + 2200 };
      for (let k = 0; k < 10; k++) this.#spark(e.x, e.y - this.renderer.height(e.avatar) + 10);
    });
    clink(0);
    clink(0.12);
    this.hooks.onChatLog?.(d.nickname, '🍻 건배를 외쳤다!', 'system');
  }

  /** 우클릭 상호작용 연출 */
  #act(d) {
    const now = performance.now();
    const a = this.entities.get(d.id);
    const t = d.targetId ? this.entities.get(d.targetId) : null;
    if (!a) return;
    this.#active(a);
    if (t) this.#active(t);
    const face = (from, to) => { from.dir = Math.abs(to.x - from.x) > 6 ? (to.x < from.x ? 'left' : 'right') : from.dir; };
    const emote = (e, text, ms = 2200) => { e.emote = { text, from: now, until: now + ms }; };
    const fly = (text) => this.particles.push({ fly: true, text, x0: a.x, y0: a.y - 60, x1: t.x, y1: t.y - 60, life: 0.7, max: 0.7 });
    const you = d.targetId === this.selfId;
    const to = you ? '나' : `${d.targetNickname}님`;
    let line = null;
    switch (d.kind) {
      case 'wave':
        if (!t) return;
        face(a, t); emote(a, '👋'); fly('👋'); pop(); this.#motion(a, 'wave', 1400, false, PRI.social);
        line = `${to}에게 인사했어요 👋`;
        break;
      case 'clink':
        if (!t) return;
        face(a, t); face(t, a);
        a.cheersUntil = t.cheersUntil = now + CHEERS_MS;
        for (let k = 0; k < 14; k++) this.#spark((a.x + t.x) / 2, (a.y + t.y) / 2 - 70);
        emote(a, '🍻', 1600); emote(t, '🍻', 1600);
        clink(0);
        line = `${to}와 짠! 🍻`;
        break;
      case 'pour':
        if (!t) return;
        face(a, t); fly('🍶'); emote(t, '🍺+1'); pop();
        if (!this.#react(t, traitsOf(t.avatar).gift, PRI.social)) this.#motion(t, 'drink', 2500, false, PRI.social);   // 선물 받은 반응
        line = `${to}에게 한 잔 따라줬어요 🍶`;
        break;
      case 'highfive':
        if (!t) return;
        face(a, t); face(t, a);
        a.cheersUntil = t.cheersUntil = now + 700;
        this.particles.push({ fly: true, text: '🙌', x0: (a.x + t.x) / 2, y0: (a.y + t.y) / 2 - 70, x1: (a.x + t.x) / 2, y1: (a.y + t.y) / 2 - 110, life: 0.9, max: 0.9 });
        pop();
        line = `${to}와 하이파이브! 🙌`;
        break;
      case 'laugh': emote(a, '😂', 2600); this.#motion(a, 'laugh', 1500, false, PRI.social); line = '크게 웃었어요 😂'; break;
      case 'clap': emote(a, '👏', 2600); pop(); line = '박수를 쳤어요 👏'; break;
      case 'sleep': emote(a, '💤', 4000); this.#motion(a, 'doze', 8000, true, PRI.social); line = '꾸벅꾸벅 졸아요 💤'; break;
      case 'dance': emote(a, '🎶', 3600); a.danceUntil = now + 3600; line = '신나게 춤을 춰요 💃'; break;
      default: return;
    }
    this.hooks.onChatLog?.(d.nickname, line, you ? 'npc' : 'system');
  }

  #dish(d) {
    const e = this.entities.get(d.forId);
    let img = this.dishImages.get(d.dish.imageUrl);
    if (!img) {
      img = new Image();
      img.src = d.dish.imageUrl;
      this.dishImages.set(d.dish.imageUrl, img);
    }
    // 알바가 직접 들고 간다: 홀은 알바 근무 중일 때, 별실은 언제나(마스터의 요리도 알바가 나른다)
    const carried = this.space?.type === 'PRIVATE' || this.counter.mode === 'ALBA';
    if (e && carried) {
      this.npc.jobs.push({ d, img });
      return;
    }
    // 홀에서 마스터가 낸 요리는 카운터에서 바로 건넨다
    if (e) this.#putDish(e, img, d.dish.name, { x: 600, y: 200 });
    this.hooks.onDish?.(d);
  }

  /** 안주는 손님과 가장 가까운 테이블 위, 손님 쪽 가장자리에 놓인다(따라다니지 않는다) */
  #putDish(e, img, name, from) {
    const now = performance.now();
    // 한 사람 앞에는 술 한 잔과 안주 한 접시까지: 같은 종류를 또 시키면 새것으로 바뀐다
    this.dishes = this.dishes.filter((x) => x.ownerId !== e.id || x.drink !== DRINKS.has(name));
    const table = [...this.scene.tables].sort((p, q) => Math.hypot(p.x - e.x, p.y - e.y) - Math.hypot(q.x - e.x, q.y - e.y))[0];
    let x = e.x, y = e.y - 60;
    if (table) {
      // 테이블 한가운데부터 놓고, 이미 놓인 것이 있으면 그 옆으로 번갈아 가며 채운다
      const others = this.dishes.filter((o) => o.table === table);
      const step = Math.min(30, (table.rx * 1.3) / 2);
      const slots = [0, -1, 1, -2, 2].map((k) => table.x + k * step);
      x = slots.find((sx) => !others.some((o) => Math.abs(o.x - sx) < step - 4)) ?? table.x;
      y = table.y - (table.top ?? TABLE_TOP) - 4;
    }
    this.dishes.push({
      ownerId: e.id, nickname: e.nickname, img, name, from, table, x, y,
      start: now, eaten: 0, bites: 0, landed: false, drink: DRINKS.has(name),
    });
  }

  // ------------------------------------------------------------ 알바: 제자리는 카운터, 주문이 나오면 손님 곁까지 들고 간다

  /** 홀에서는 알바 근무 중일 때 늘 보이고, 별실에서는 서빙하러 들어와 있는 동안만 보인다 */
  #npcVisible() {
    if (!this.space) return false;
    // 홀: 알바 근무 중이거나, 사장님이 돌아와 인사하고 들어가는 잠깐 동안
    return this.space.type === 'HALL' ? (this.counter.mode === 'ALBA' || performance.now() < this.npc.byeUntil) : this.npc.state !== 'idle';
  }

  /** 알바가 제자리(카운터)에 한가하게 서 있는가 */
  #npcFree() {
    return this.space?.type === 'HALL' && this.counter.mode === 'ALBA' && this.npc.state === 'idle' && !this.npc.jobs.length;
  }

  /** 알바 동작(인사·주문 받아 적기·잔 닦기 등). 그 그림이 없으면 아무 일도 없다. */
  #npcMotion(name) {
    const n = this.npc;
    if (!this.renderer.hasMotion(n.avatar, name)) return false;
    const now = performance.now();
    n.motion = { name, start: now, until: now + (MOTION_MS[name] ?? 1600), loop: false, pri: PRI.social };
    return true;
  }

  /** 제자리로 되돌린다. deliver 면 들고 있던 주문은 그 자리에서 건넨 것으로 친다. */
  #npcReset(deliver) {
    const n = this.npc;
    if (deliver) for (const job of n.jobs) if (!job.visit) this.#handOver(job, { x: 600, y: 200 });
    Object.assign(n, { ...NPC_HOME, tx: NPC_HOME.x, ty: NPC_HOME.y, state: 'idle', jobs: [], route: [], moving: false, flip: null, dir: 'down', bubble: null, motion: null, carry: false, idleAt: 0 });
  }

  #handOver(job, from) {
    const e = this.entities.get(job.d.forId);
    if (e) this.#putDish(e, job.img, job.d.dish.name, from);
    this.hooks.onDish?.(job.d);
    return e;
  }

  /** 손님 곁(다가가는 쪽 옆자리)까지의 길. 카운터 안에 있으면 카운터 끝으로 돌아 나온다. */
  #npcRouteTo(e) {
    const n = this.npc;
    const [minX, minY, maxX, maxY] = this.space.bounds;
    const pts = [];
    let from = { x: n.x, y: n.y };
    if (this.space.type === 'HALL' && n.y < COUNTER_LINE_Y) {
      const endX = e.x < NPC_HOME.x ? COUNTER_ENDS[0] : COUNTER_ENDS[1];
      pts.push({ x: endX, y: n.y }, { x: endX, y: minY + 6 });
      from = pts[1];
    }
    const spot = (side) => ({
      x: Math.max(minX, Math.min(maxX, e.x + side * 54)),
      y: Math.max(minY, Math.min(maxY, e.y + 4)),
    });
    const side = from.x <= e.x ? -1 : 1;
    let dest = spot(side);
    if (this.scene.tableAt(dest.x, dest.y) || Math.abs(dest.x - e.x) < 30) {
      const other = spot(-side);
      if (!this.scene.tableAt(other.x, other.y) && Math.abs(other.x - e.x) >= 30) dest = other;
    }
    return [...pts, ...this.scene.route(from, dest)];
  }

  /** 순회 나갈 때가 됐으면 갈 테이블과 건넬 말을 정해 일감으로 넣는다 */
  #npcRound() {
    const n = this.npc;
    const slot = Math.floor(Date.now() / ROUND_MS);
    if (slot === n.roundSlot) return false;
    n.roundSlot = slot;
    // 구간이 시작된 직후에만 출발한다(중간에 들어온 화면이 혼자 늦게 출발하지 않게)
    if (Date.now() % ROUND_MS > 4000 || chance('round' + slot) > ROUND_CHANCE) return false;
    const tables = this.scene.tables;
    const busy = tables.filter((t) => [...this.entities.values()].some((e) => e.role !== 'MASTER' && Math.hypot(e.tx - t.x, e.ty - t.y) <= TABLE_REACH));
    const pick = Math.floor(chance('table' + slot) * 1000);
    const table = busy.length ? busy[pick % busy.length] : tables[pick % tables.length];
    if (!table) return false;
    const text = busy.length ? SMALL_TALK[Math.floor(chance('talk' + slot) * SMALL_TALK.length)] : '';
    n.jobs.push({ visit: true, spot: { x: table.x, y: table.y + 8 }, text });
    return true;
  }

  #npcDepart() {
    const n = this.npc;
    const gone = (job) => !job.spot && !this.entities.get(job.visit ? job.forId : job.d.forId);
    while (n.jobs.length && gone(n.jobs[0])) {      // 그새 나간 손님
      const job = n.jobs.shift();
      if (!job.visit) this.#handOver(job, null);
    }
    if (!n.jobs.length) return n.state === 'idle' ? undefined : this.#npcReturn();
    if (this.space.type === 'PRIVATE' && n.state === 'idle') {   // 별실: 문으로 들어온다
      const door = this.scene.exitSpot();
      n.x = door.x; n.y = door.y;
    }
    n.retries = 0;
    n.carry = !n.jobs[0].visit;                 // 음식을 나를 때는 쟁반을 들고 걷는다
    const go = () => {
      n.state = 'going';
      n.route = this.#npcRouteTo(n.jobs[0].spot ?? this.entities.get(n.jobs[0].visit ? n.jobs[0].forId : n.jobs[0].d.forId));
    };
    // 카운터에서 출발할 때는 먼저 수첩에 주문을 받아 적는다
    if (n.state === 'idle' && this.space.type === 'HALL' && n.carry && this.#npcMotion('order')) {
      n.state = 'noting';
      n.waitUntil = performance.now() + MOTION_MS.order;
      n.afterNote = go;
    } else go();
  }

  #npcReturn() {
    const n = this.npc;
    n.state = 'returning';
    if (this.space.type === 'HALL') {
      const endX = n.x < NPC_HOME.x ? COUNTER_ENDS[0] : COUNTER_ENDS[1];
      const gate = { x: endX, y: this.space.bounds[1] + 6 };
      n.route = [...this.scene.route({ x: n.x, y: n.y }, gate), { x: endX, y: NPC_HOME.y }, { ...NPC_HOME }];
    } else {
      n.route = this.scene.route({ x: n.x, y: n.y }, this.scene.exitSpot());
    }
  }

  #npcUpdate(dt, now) {
    const n = this.npc;
    n.t += dt;
    if (!this.space || !this.scene) return;
    if (this.space.type === 'HALL' && this.counter.mode !== 'ALBA') return;
    if (n.motion && n.motion.until <= now) n.motion = null;
    if (n.state === 'idle') {
      if (n.jobs.length) return this.#npcDepart();
      if (this.space.type === 'HALL' && this.#npcRound()) return this.#npcDepart();
      // 주문이 없을 때: 잔을 닦거나 두리번거린다
      if (!n.idleAt) n.idleAt = now + 5000 + Math.random() * 6000;
      else if (now >= n.idleAt && !n.motion) {
        n.idleAt = now + 7000 + Math.random() * 8000;
        if (this.space.type === 'HALL') this.#npcMotion(Math.random() < 0.65 ? 'polish' : 'look');
      }
      return;
    }
    if (n.state === 'noting') {
      if (now >= n.waitUntil) { const go = n.afterNote; n.afterNote = null; n.motion = null; go?.(); }
      return;
    }
    if (n.state === 'serving') {
      if (now >= n.waitUntil) this.#npcDepart();   // 다음 주문이 있으면 이어서, 없으면 돌아간다
      return;
    }
    const wp = n.route[0];
    if (wp) {
      const dx = wp.x - n.x, dy = wp.y - n.y;
      const dist = Math.hypot(dx, dy);
      const step = NPC_SPEED * dt;
      if (dist <= step) { n.x = wp.x; n.y = wp.y; n.route.shift(); }
      else { n.x += (dx / dist) * step; n.y += (dy / dist) * step; }
      n.dir = dirFromDelta(dx, dy, n.dir);
      if (Math.abs(dx) > 4) n.flip = dx < 0;
      n.moving = true;
      return;
    }
    n.moving = false;
    if (n.state === 'returning') {
      Object.assign(n, { state: 'idle', flip: null, dir: 'down', idleAt: 0 });
      return;
    }
    // 손님 곁에 도착: 그새 자리를 옮겼으면 두 번까지 다시 따라간다
    const job = n.jobs[0];
    const e = job && (job.spot ?? this.entities.get(job.visit ? job.forId : job.d.forId));
    if (e && Math.hypot(e.x - n.x, e.y - n.y) > 100 && n.retries < 2) {
      n.retries++;
      n.route = this.#npcRouteTo(e);
      return;
    }
    n.jobs.shift();
    if (e) {
      n.flip = e.x < n.x;
      n.dir = n.flip ? 'left' : 'right';
      if (!job.spot || job.text) this.#say(n, job.visit ? job.text : '맛있게 드세요!', job.visit ? (job.spot ? 3800 : 6000) : 2600);
    }
    if (!job.visit) this.#handOver(job, { x: n.x + (n.flip ? -28 : 28), y: n.y - 70 });
    n.carry = false;
    // 음식은 내려놓는 동작, 불려 왔을 때는 손짓, 순회 중 빈 테이블에서는 행주질
    this.#npcMotion(!job.visit ? 'serve' : job.spot && !job.text ? 'polish' : 'guide');
    n.state = 'serving';
    n.waitUntil = now + (!job.visit ? 1600 : job.spot ? 3600 : 4200);
  }

  #spark(x, y, color) {
    const a = Math.random() * Math.PI * 2;
    const v = 60 + Math.random() * 120;
    this.particles.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 80, life: 0.9 + Math.random() * 0.5,
      color: color || ['#ffd36b', '#fff0b8', '#ff9f5a'][Math.floor(Math.random() * 3)],
    });
  }

  // ------------------------------------------------------------ 입력

  #toWorld(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left - rect.width / 2) / this.cam.scale + this.cam.x,
      y: (clientY - rect.top - (rect.height - BOTTOM_BAR) / 2) / this.cam.scale + this.cam.y,
    };
  }

  // 마우스: 왼쪽 버튼은 누르는 즉시 이동, 오른쪽 버튼은 contextmenu 이벤트가 메뉴를 연다.
  // 터치: 짧게 탭하면 이동, 길게 누르면 우클릭 메뉴.
  #onPointerDown(e) {
    if (!this.space) return;
    if (e.pointerType === 'touch') {
      const { clientX: x, clientY: y } = e;
      this.#clearTouch();
      this.touch = { x, y, timer: setTimeout(() => { this.touch = null; this.#context(x, y); }, 480) };
      return;
    }
    if (e.button === 0) this.#primary(e.clientX, e.clientY);
  }

  #onPointerUp(e) {
    if (e.pointerType !== 'touch' || !this.touch) return;
    const { x, y } = this.touch;
    this.#clearTouch();
    this.#primary(x, y);
  }

  #clearTouch() {
    if (this.touch) clearTimeout(this.touch.timer);
    this.touch = null;
  }

  #primary(clientX, clientY) {
    this.hooks.onPrimary?.();
    const me = this.entities.get(this.selfId);
    if (!me) return;
    const { x: wx, y: wy } = this.#toWorld(clientX, clientY);
    // 사람(나 포함)을 누르면 걸어가서 겹치지 않고 메뉴를 연다. 카운터도 마찬가지.
    if (this.#entityAt(wx, wy) || this.scene.hitCounter(wx, wy)) return this.#context(clientX, clientY);
    if (this.scene.hitDoor(wx, wy)) return this.goDoor();
    if (this.scene.hitExit(wx, wy)) return this.goExit();
    this.walk(wx, wy);
  }

  #entityAt(x, y) {
    let hit = null;
    for (const e of this.entities.values()) {
      if (Math.abs(x - e.x) < 26 && y > e.y - this.renderer.height(e.avatar) - 22 && y < e.y + 10 && (!hit || e.y > hit.y)) hit = e;
    }
    return hit;
  }

  /** 합석: 상대가 선 테이블의 빈자리로, 테이블이 없으면 바로 옆으로 */
  joinNear(id) {
    const me = this.entities.get(this.selfId);
    const t = this.entities.get(id);
    if (!me || !t) return;
    this.pendingAction = null;
    const table = this.scene.tableAt(t.tx, t.ty, 46);
    let dest;
    if (table) dest = this.#freeSeat(table, me, t.tx, t.ty);
    else {
      const [minX, minY, maxX, maxY] = this.space.bounds;
      const side = me.x < t.x ? -1 : 1;
      dest = { x: Math.max(minX, Math.min(maxX, t.tx + side * 52)), y: Math.max(minY, Math.min(maxY, t.ty)) };
    }
    this.#go(me, dest);
    this.#ripple(dest.x, dest.y);
  }

  /** 우클릭(길게 누르기)·사람 누르기 대상 판정 → 메뉴는 main.js 가 그린다 */
  #context(clientX, clientY) {
    if (!this.space) return;
    const { x, y } = this.#toWorld(clientX, clientY);
    let target = { kind: 'floor', x, y };
    const hit = this.#entityAt(x, y);
    if (hit) {
      target = { kind: hit.id === this.selfId ? 'self' : 'player', id: hit.id, nickname: hit.nickname, role: hit.role };
    } else if (this.scene.hitDoor(x, y)) {
      target = { kind: 'door' };
    } else if (this.scene.hitExit(x, y)) {
      target = { kind: 'exit' };
    } else if (this.scene.hitCounter(x, y)) {
      target = { kind: 'counter', name: this.counter.name, mode: this.counter.mode };
    }
    this.hooks.onContext?.(target, clientX, clientY);
  }

  /** 바닥의 한 지점으로 걷기(경계는 서버가 다시 확인). 테이블은 돌아가고, 테이블을 누르면 둘레의 빈 자리에 선다. */
  walk(wx, wy) {
    const me = this.entities.get(this.selfId);
    if (!me) return;
    this.pendingAction = null;
    const [minX, minY, maxX, maxY] = this.space.bounds;
    const floorMinY = me.role === 'MASTER' && this.space.type === 'HALL' ? 232 : minY;
    let tx = Math.max(minX, Math.min(maxX, wx));
    let ty = Math.max(floorMinY, Math.min(maxY, wy));
    const table = this.scene.tableHit(wx, wy) ?? this.scene.tableAt(tx, ty);
    if (table) ({ x: tx, y: ty } = this.#freeSeat(table, me, tx, ty));
    this.#go(me, { x: tx, y: ty });
    this.#ripple(tx, ty);
  }

  /** 테이블 둘레에서 누른 곳과 가장 가까운 빈 자리 */
  #freeSeat(table, me, x, y) {
    const taken = (s) => [...this.entities.values()].some((e) => e !== me && Math.hypot(e.tx - s.x, e.ty - s.y) < 16);
    const [minX, minY, maxX, maxY] = this.space.bounds;
    const canSit = this.renderer.canSit(me.avatar);
    const free = table.seats
      .filter((s) => canSit || !s.side)
      .filter((s) => s.x >= minX && s.x <= maxX && s.y >= minY && s.y <= maxY && !taken(s))
      .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));
    // 앉을 수 있으면 스툴이 먼저다(테이블 어디를 눌러도 앉는다). 스툴이 다 찼을 때만 곁에 선다.
    const seats = [...free.filter((s) => s.side), ...free.filter((s) => !s.side)];
    if (seats.length) return seats[0];
    // 만석이면 테이블 가장자리 바로 밖에 선다
    const a = Math.atan2((y - table.y) / table.ry, (x - table.x) / table.rx);
    return { x: table.x + Math.cos(a) * (table.rx + 10), y: table.y + Math.sin(a) * (table.ry + 10) };
  }

  /** 길을 잡고 첫 구간부터 걷는다. 다음 구간은 #update 가 도착할 때마다 이어 준다. */
  #go(me, dest) {
    const [minX, minY, maxX, maxY] = this.space.bounds;
    const floorMinY = me.role === 'MASTER' && this.space.type === 'HALL' ? 232 : minY;
    const path = this.scene.route({ x: me.x, y: me.y }, dest).map((p) => (
      { x: Math.max(minX, Math.min(maxX, p.x)), y: Math.max(floorMinY, Math.min(maxY, p.y)) }
    ));
    const first = path.shift();
    me.path = path;
    this.#walkTo(me, first.x, first.y);
  }

  goDoor() {
    const door = this.scene.door;
    if (door) this.#approach({ x: door.x - 30, y: door.y + door.h + 20 }, 'door');
  }

  goExit() {
    this.#approach(this.scene.exitSpot(), 'exit');
  }

  /** 가까이 있으면 바로, 멀면 걸어가서 도착했을 때 실행 */
  #approach(spot, action) {
    const me = this.entities.get(this.selfId);
    if (!me) return;
    if (Math.hypot(me.x - spot.x, me.y - spot.y) < 60) {
      this.pendingAction = null;
      this.#fire(action);
      return;
    }
    this.pendingAction = action;
    this.#go(me, spot);
    this.#ripple(spot.x, spot.y);
  }

  #fire(action) {
    if (action === 'door') this.hooks.onDoor?.();
    if (action === 'exit') this.hooks.onExit?.();
  }

  #walkTo(me, x, y) {
    me.tx = x; me.ty = y;           // 로컬 즉시 반응(서버 확정 좌표가 오면 보정)
    this.hooks.onMove?.(Math.round(x), Math.round(y));
  }

  #ripple(x, y) {
    this.particles.push({ ripple: true, x, y, life: 0.5, max: 0.5 });
  }

  // ------------------------------------------------------------ 루프

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    if (dpr !== this.dpr && this.scene) this.scene.build(dpr);
    this.dpr = dpr;
    if (this.space) {
      const vh = Math.max(240, h - BOTTOM_BAR);
      const fit = Math.min(w / this.space.width, vh / this.space.height);
      // 세로 화면(폰): 전체를 다 보여 주면 캐릭터가 너무 작아진다 → 가로 400 정도만 보이게 키우고 카메라가 따라다닌다
      this.cam.scale = w < h ? Math.max(fit, Math.min(vh / this.space.height, w / (this.space.type === 'PRIVATE' ? 290 : 400))) : fit;
      // 화면이 작아 축소된 경우에도 이름표·말풍선 글자는 읽을 수 있는 크기를 유지한다
      this.textScale = Math.min(1.8, Math.max(1, 1 / this.cam.scale));
      // 조작 버튼·채팅을 장면 폭에 맞춘다(가로로 아주 넓은 모니터에서 양 끝으로 흩어지지 않게)
      const width = Math.min(w, this.space.width * this.cam.scale);
      this.hooks.onLayout?.({ left: (w - width) / 2, width, viewport: w });
    }
  }

  #frame(ts) {
    const dt = Math.min(0.05, (ts - this.last) / 1000);
    this.last = ts;
    this.time += dt;
    this.#update(dt);
    this.#render();
    requestAnimationFrame((t) => this.#frame(t));
  }

  /** 지금 화면에 보이는 장면 범위(월드 좌표) */
  #view() {
    const hw = this.canvas.clientWidth / this.cam.scale / 2;
    const top = this.cam.y - (this.canvas.clientHeight - BOTTOM_BAR) / this.cam.scale / 2;
    return {
      minX: Math.max(0, this.cam.x - hw), maxX: Math.min(this.space.width, this.cam.x + hw),
      minY: Math.max(0, top),
    };
  }

  /** 키보드(WASD·방향키)로 걷기: 누르고 있는 방향. (0,0) 이면 멈춘다. */
  steer(dx, dy) {
    const was = this.steerDir;
    this.steerDir = dx || dy ? { x: dx, y: dy } : null;
    if (was && !this.steerDir) {                 // 키를 떼면 그 자리에 선다
      const me = this.entities.get(this.selfId);
      if (me && me.moving) { me.path = []; this.steerQuiet = performance.now() + 500; this.#walkTo(me, me.x, me.y); }
    }
    if (!was && this.steerDir) this.steerAt = 0;  // 누르자마자 출발
  }

  #steer() {
    const d = this.steerDir, me = this.entities.get(this.selfId);
    const now = performance.now();
    if (!d || !me || !this.space || now < (this.steerAt ?? 0)) return;
    this.steerAt = now + STEER_EVERY_MS;
    const [minX, minY, maxX, maxY] = this.space.bounds;
    const floorMinY = me.role === 'MASTER' && this.space.type === 'HALL' ? 232 : minY;
    const n = Math.hypot(d.x, d.y);
    // 테이블에 막히면 덜 가 보고, 그래도 막히면 벽을 타듯 한 축으로만 간다
    const tryDir = (ux, uy) => {
      for (const len of [STEER_LEAD, 40, 20]) {
        const x = Math.max(minX, Math.min(maxX, me.x + ux * len)), y = Math.max(floorMinY, Math.min(maxY, me.y + uy * len));
        const clear = [0.5, 1].every((k) => !this.scene.tableAt(me.x + (x - me.x) * k, me.y + (y - me.y) * k, 3));
        if (clear && Math.hypot(x - me.x, y - me.y) > 2) return { x, y };
      }
      return null;
    };
    const to = tryDir(d.x / n, d.y / n) ?? (d.x && d.y ? tryDir(Math.sign(d.x), 0) ?? tryDir(0, Math.sign(d.y)) : null);
    if (!to) return;
    this.pendingAction = null;
    me.path = [];
    this.steerQuiet = now + 500;
    this.#walkTo(me, to.x, to.y);
  }

  /**
   * 같은 자리에 둘이 겹쳤으면 늦게 온 쪽이 옆 빈자리로 옮긴다.
   * 걷는 중인 사람의 최종 목적지는 다른 화면에서 알 수 없어서(경유점만 오간다), 둘이 거의 동시에 같은 자리를 고르면 겹칠 수 있다.
   * 각자 자기 캐릭터만 옮기므로 "누가 먼저 멈췄나"로 정하고, 거의 동시면 id 가 큰 쪽이 옮긴다.
   */
  #unstack() {
    const now = performance.now();
    if (now < (this.unstackAt ?? 0)) return;
    this.unstackAt = now + 600;
    const me = this.entities.get(this.selfId);
    if (!me || me.moving || me.path?.length || this.steerDir || !this.scene) return;
    const table = this.scene.tables.find((t) => t.seats.some((q) => Math.hypot(q.x - me.x, q.y - me.y) < 3));
    if (!table) return;
    const other = [...this.entities.values()].find((o) => o !== me && !o.moving && Math.hypot(o.x - me.x, o.y - me.y) < 16);
    if (!other) return;
    const lead = (me.arrivedAt ?? 0) - (other.arrivedAt ?? 0);       // 양수: 상대가 먼저 와 있었다
    if (lead < -300 || (Math.abs(lead) <= 300 && me.id < other.id)) return;   // 내가 먼저다 → 상대가 옮긴다
    const dest = this.#freeSeat(table, me, me.x, me.y);
    if (Math.hypot(dest.x - me.x, dest.y - me.y) > 3) this.#go(me, dest);
  }

  #update(dt) {
    this.#steer();
    this.#unstack();
    for (const e of this.entities.values()) {
      const dx = e.tx - e.x;
      const dy = e.ty - e.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 1 && e.seat && (e.riseAt ??= performance.now()) + SIT_MS > performance.now()) {
        e.moving = false;                          // 일어나는 동안은 제자리
      } else if (dist > 1) {
        e.seat = null; e.riseAt = null;
        const step = Math.min(dist, WALK_SPEED * dt);
        e.x += (dx / dist) * step;
        e.y += (dy / dist) * step;
        e.dir = dirFromDelta(dx, dy, e.dir);
        if (Math.abs(dx) > 4) e.flip = dx < 0;     // 위아래로 걸을 때도 가는 쪽(좌우)을 본다
        e.moving = true;
        e.motion = null;
      } else {
        e.x = e.tx; e.y = e.ty;
        e.moving = false;
      }
      e.t += dt;
      const t = performance.now();
      if (e.motion && e.motion.until <= t) e.motion = null;
      if (e.moving && this.scene?.stoolAt(e.tx, e.ty)) this.renderer.prepareSeat(e.avatar);   // 스툴로 가는 중이면 앉은 그림을 미리 받는다
      if (e.wasMoving && !e.moving) { e.stoppedAt = t; e.arrivedAt = t; this.#arrived(e); }
      // 스툴 자리에 멈춰 있고 앉는 그림이 있는 캐릭터는 앉는다(처음 보는 순간 이미 앉아 있던 사람은 앉은 채로)
      if (!e.moving && !e.seat && dist <= 1) {
        const stool = this.renderer.canSit(e.avatar) ? this.scene?.stoolAt(e.x, e.y) : null;
        if (stool) { e.seat = { stool, at: e.wasMoving ? t : -Infinity }; e.riseAt = null; e.flip = stool.side > 0; }
      }
      // 일어나다 말고 다시 그 자리를 고르면 도로 앉는다
      if (e.seat && e.riseAt && dist <= 1) { e.riseAt = null; e.seat.at = t; }
      e.wasMoving = e.moving;
      // 취기는 시간이 지나면 조금씩 깬다. 알딸딸해지면 가끔 딸꾹질.
      if (e.buzz > 0 && t - e.buzzAt >= BUZZ_DECAY[0]) { e.buzzAt = t; this.#buzz(e, -BUZZ_DECAY[1]); }
      else if (e.buzz === 0) e.buzzAt = t;
      if (e.buzz >= BUZZ_TIPSY && t >= e.hiccupAt) {
        e.hiccupAt = t + HICCUP_MS[0] + Math.random() * (HICCUP_MS[1] - HICCUP_MS[0]);
        if (!e.emote || e.emote.until < t) e.emote = { text: '딸꾹', from: t, until: t + 1100 };
      }
      // 한참(3분) 가만히 있거나, 만취해서 멈춰 서면 존다. 무언가 하면 깬다.
      const idle = t - e.lastActive;
      const out = e.buzz >= BUZZ_OUT && t - e.stoppedAt > 2500;
      if (!e.motion && !e.moving && e.cheersUntil < t && (idle > DOZE_AFTER_MS || out)) {
        e.motion = { name: 'doze', start: t, until: Infinity, loop: true, pri: PRI.doze };
      }
      // 저절로 나오는 대기 동작: 캐릭터마다 간격이 다르다(15~40초 안팎)
      const [lo, hi] = traitsOf(e.avatar).auto;
      if (!e.autoAt || e.moving) e.autoAt = t + (lo + Math.random() * (hi - lo)) * 1000;
      else if (t >= e.autoAt) {
        e.autoAt = t + (lo + Math.random() * (hi - lo)) * 1000;
        if (!e.motion && e.cheersUntil < t) this.#autoIdle(e, Math.min(idle, t - e.stoppedAt));
      }
    }
    this.#npcUpdate(dt, performance.now());
    const me = this.entities.get(this.selfId);
    if (me && !me.moving) {
      if (me.path?.length) {                 // 경유점 도착 → 다음 구간
        const next = me.path.shift();
        this.#walkTo(me, next.x, next.y);
      } else if (!me.seatChecked) {          // 자리에 도착하면 테이블 쪽을 본다
        me.seatChecked = true;
        const t = this.scene.tableAt(me.x, me.y, 30);
        if (t && Math.abs(t.x - me.x) > 8) me.flip = t.x < me.x;
      }
    } else if (me) {
      me.seatChecked = false;
    }
    if (me && this.pendingAction && !me.moving && !me.path?.length) {
      const action = this.pendingAction;
      this.pendingAction = null;
      this.#fire(action);
    }
    // 카메라 추적(월드 경계로 클램프)
    if (me && this.space) {
      const vw = this.canvas.clientWidth / this.cam.scale;
      const vh = (this.canvas.clientHeight - BOTTOM_BAR) / this.cam.scale;
      const clampC = (v, size, view) => (view >= size ? size / 2 : Math.max(view / 2, Math.min(size - view / 2, v)));
      const cx = clampC(me.x, this.space.width, vw);
      const cy = clampC(me.y - 40, this.space.height, vh);
      this.cam.x += (cx - this.cam.x) * Math.min(1, dt * 6);
      this.cam.y += (cy - this.cam.y) * Math.min(1, dt * 6);
    }
    this.#updateDishes(dt);
    for (const p of this.particles) {
      p.life -= dt;
      if (!p.ripple && !p.fly) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 260 * dt; }
    }
    this.particles = this.particles.filter((p) => p.life > 0);
  }

  /**
   * 테이블에 놓인 술과 안주는 그 테이블에 선 사람들이 돌아가며 같이 먹고 마신다(사람이 많을수록 빨리 줄어든다).
   * 곁에 사람이 있을 때만 줄어들고, 다 먹으면 치운다.
   */
  #updateDishes(dt) {
    const now = performance.now();
    this.dishes = this.dishes.filter((d) => {
      if (now - d.start > DISH_KEEP_MS) return false;
      if (now - d.start < DISH_ARRIVE_MS) return true;
      if (!d.landed) {
        d.landed = true;
        for (let k = 0; k < 12; k++) this.#spark(d.x, d.y, '#fff3c4');
      }
      const cx = d.table ? d.table.x : d.x, cy = d.table ? d.table.y : d.y;
      const reach = d.table ? TABLE_REACH : DISH_REACH;
      // 모든 화면에서 같은 차례가 되도록 id 순으로 줄을 세운다
      const eaters = [...this.entities.values()]
        .filter((e) => e.role !== 'MASTER' && !e.moving && Math.hypot(e.x - cx, e.y - cy) <= reach)
        .sort((p, q) => (p.id < q.id ? -1 : 1));
      if (!eaters.length) return true;
      d.eaten += dt * 1000 * Math.min(eaters.length, 4);
      const bite = Math.floor(d.eaten / BITE_EVERY_MS);
      if (bite > d.bites) {
        d.bites = bite;
        const who = eaters[bite % eaters.length];
        who.emote = { text: d.drink ? '꿀꺽' : '냠', from: now, until: now + 900 };
        this.#buzz(who, d.drink ? (BUZZ[d.name] ?? 10 / SIPS) : -BUZZ_SNACK);
        this.#motion(who, d.drink ? (DRINK_MOTION[d.name] ?? 'drink') : 'eat', 2500, false, PRI.direct);
        if (Math.abs(d.x - who.x) > 8) who.flip = d.x < who.x;
        for (let k = 0; k < 4; k++) this.#spark(d.x, d.y - 6, d.drink ? '#ffe9a8' : '#e8b56a');
      }
      if (d.eaten >= DISH_MS) {
        for (const e of eaters) e.emote = { text: d.drink ? '캬~' : '😋', from: now, until: now + 1800 };
        return false;
      }
      return true;
    });
  }

  /** 가까이 있거나 마우스를 올린 테이블의 빈자리 표시 */
  #drawSeats(me) {
    const { ctx } = this;
    const [minX, minY, maxX, maxY] = this.space.bounds;
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 3);
    for (const t of this.scene.tables) {
      const hover = t === this.hoverTable;
      const near = me && Math.hypot(me.x - t.x, me.y - t.y) < 150;
      if (!hover && !near) continue;
      for (const seat of t.seats) {
        if (seat.side || t.sit) continue;          // 스툴은 그림이 자리 표시다. 앉는 테이블의 서는 자리는 만석일 때만 쓰니 표시하지 않는다
        if (seat.x < minX || seat.x > maxX || seat.y < minY || seat.y > maxY) continue;
        let taken = false;
        for (const e of this.entities.values()) if (Math.hypot(e.tx - seat.x, e.ty - seat.y) < 18) { taken = true; break; }
        if (taken) continue;
        ctx.strokeStyle = `rgba(255,214,140,${hover ? 0.55 + 0.3 * pulse : 0.28})`;
        ctx.lineWidth = hover ? 2 : 1.5;
        ctx.setLineDash([5, 4]);
        ctx.beginPath(); ctx.ellipse(seat.x, seat.y, 15, 6.5, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }

  #drawDishOnTable(d, now) {
    const { ctx } = this;
    const age = now - d.start;
    let x = d.x, y = d.y, size = 1 - 0.4 * Math.min(1, d.eaten / DISH_MS);
    if (age < DISH_ARRIVE_MS) {    // 알바 손에서 테이블로
      const k = age / DISH_ARRIVE_MS;
      const ease = 1 - (1 - k) ** 3;
      x = d.from.x + (d.x - d.from.x) * ease;
      y = d.from.y + (d.y - d.from.y) * ease - Math.sin(k * Math.PI) * 30;
      size = 0.7 + 0.3 * ease;
    }
    const w = 50 * size, h = 39 * size;
    if (d.img.complete && d.img.naturalWidth) {
      ctx.drawImage(d.img, x - w / 2, y - h * 0.72, w, h);
    } else {
      ctx.fillStyle = '#f8f4ec';
      ctx.beginPath(); ctx.ellipse(x, y, w * 0.4, h * 0.2, 0, 0, Math.PI * 2); ctx.fill();
    }
  }

  /** 접시 이름표: 누구의 무엇인지 */
  #drawDishLabel(d, now) {
    if (now - d.start < DISH_ARRIVE_MS) return;
    const { ctx } = this;
    const ts = this.textScale;
    const mine = d.ownerId === this.selfId;
    const text = `${d.nickname} · ${d.name}`;
    ctx.font = `600 ${10 * ts}px "Noto Sans KR", sans-serif`;
    ctx.textAlign = 'center';
    const w = ctx.measureText(text).width + 10 * ts;
    // 같은 테이블의 이름표끼리 겹치지 않게 한 줄씩 엇갈린다
    const row = this.dishes.filter((o) => o.table === d.table).sort((p, q) => p.x - q.x).indexOf(d) % 2;
    const top = d.y + 13 + row * 15 * ts;
    ctx.fillStyle = mine ? 'rgba(255,236,190,0.95)' : 'rgba(255,244,226,0.82)';
    ctx.beginPath(); ctx.roundRect(d.x - w / 2, top, w, 14 * ts, 7 * ts); ctx.fill();
    ctx.fillStyle = '#3a2412';
    ctx.fillText(text, d.x, top + 10.5 * ts);
  }

  #render() {
    const { ctx, canvas } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#120a16';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (!this.scene) return;

    const s = this.cam.scale * this.dpr;
    ctx.setTransform(s, 0, 0, s,
      canvas.width / 2 - this.cam.x * s,
      (canvas.height - BOTTOM_BAR * this.dpr) / 2 - this.cam.y * s);

    this.#drawBeyond(ctx);
    this.scene.drawBackground(ctx);
    const now = performance.now();
    this.#drawSeats(this.entities.get(this.selfId));
    const list = [...this.entities.values()];
    if (this.#npcVisible()) list.push(this.npc);
    list.sort((a, b) => a.y - b.y);

    const behind = list.filter((e) => e.y < COUNTER_LINE_Y && this.space.type === 'HALL');
    const front = list.filter((e) => !(e.y < COUNTER_LINE_Y && this.space.type === 'HALL'));
    behind.forEach((e) => this.#drawEntity(e, now));
    // 테이블 상판을 캐릭터와 섞어 y 순서로 그린다 → 뒤쪽 자리에 앉은 사람은 상판에 다리가 가려진다
    const tables = this.scene.tables.map((t) => ({ table: t, y: t.y }));
    // 접시는 놓인 테이블 상판 바로 다음에 그린다(날아오는 중에는 맨 위)
    const plates = this.dishes.map((d) => ({ plate: d, y: d.table && now - d.start >= DISH_ARRIVE_MS ? d.table.y + 0.5 : Infinity }));
    // 스툴: 뒤 조각 → 앉은 사람 → 앞 조각 순서(스툴 자리의 y 에서 이 차례가 되게 조금씩 앞당겨 둔다). 안쪽 자리는 테이블보다 먼저, 바깥쪽 자리는 나중에 그려진다.
    const stools = this.scene.tables.filter((t) => t.sit).flatMap((t) => t.seats.filter((q) => q.side).flatMap((q) => [
      { stool: q, part: 'back', y: q.y - 0.3 }, { stool: q, part: 'front', y: q.y - 0.1 }]));
    const order = (o) => (o.seat && !o.moving ? o.y - 0.2 : o.y);
    const layered = [...front, ...stools, ...tables, ...plates].sort((a, b) => order(a) - order(b));
    this.scene.drawForeground(ctx);
    layered.forEach((o) => {
      if (o.table) this.scene.drawTable(ctx, o.table);
      else if (o.stool) this.scene.drawStool(ctx, o.stool, o.part);
      else if (o.plate) this.#drawDishOnTable(o.plate, now);
      else this.#drawEntity(o, now);
    });

    for (const p of this.particles) {
      if (p.ripple) {
        const k = 1 - p.life / p.max;
        ctx.strokeStyle = `rgba(255,220,150,${1 - k})`;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(p.x, p.y, 6 + k * 18, 3 + k * 7, 0, 0, Math.PI * 2); ctx.stroke();
      } else if (p.fly) {
        const k = 1 - p.life / p.max;
        const fx = p.x0 + (p.x1 - p.x0) * k;
        const fy = p.y0 + (p.y1 - p.y0) * k - Math.sin(k * Math.PI) * 34;
        ctx.font = '22px sans-serif';
        ctx.textAlign = 'center';
        ctx.globalAlpha = Math.min(1, p.life * 4);
        ctx.fillText(p.text, fx, fy);
        ctx.globalAlpha = 1;
      } else {
        ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, p.y, 2.4, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
    this.scene.drawLighting(ctx, this.time);

    // 라벨/말풍선은 조명 위에 선명하게
    this.dishes.forEach((d) => this.#drawDishLabel(d, now));
    list.forEach((e) => this.#drawLabels(e, now));
  }

  /** 장면 위아래로 화면이 남으면(세로 화면의 별실 등) 벽과 바닥을 이어 그려 검은 띠를 없앤다 */
  #drawBeyond(ctx) {
    const bg = this.scene.bg;
    const { width: W, height: H } = this.space;
    const spare = ((this.canvas.clientHeight - BOTTOM_BAR) / this.cam.scale - H) / 2;
    if (!bg || spare < 4) return;
    const far = spare + BOTTOM_BAR / this.cam.scale + 4;
    ctx.drawImage(bg, 0, 0, bg.width, 2, 0, -far, W, far + 1);
    ctx.drawImage(bg, 0, bg.height - 2, bg.width, 2, 0, H - 1, W, far + 1);
    ctx.fillStyle = 'rgba(12,6,14,0.45)';
    ctx.fillRect(0, -far, W, far);
    ctx.fillRect(0, H, W, far);
  }

  #drawEntity(e, now) {
    const anim = e.cheersUntil > now ? 'cheers' : e.moving ? 'walk' : 'idle';
    let dir = anim === 'cheers' && e.dir === 'up' ? 'down' : e.dir;
    let y = e.y;
    if (e.danceUntil > now && !e.moving) {       // 춤: 방향을 돌리며 통통 뛴다
      dir = ['down', 'left', 'up', 'right'][Math.floor(e.t * 5) % 4];
      y -= Math.abs(Math.sin(e.t * 10)) * 7;
    }
    if (!e.moving) { if (e.dir === 'left') e.flip = true; else if (e.dir === 'right') e.flip = false; }
    // 통짜 그림은 건배 동작을 시작 시점부터의 시간으로 재생한다
    const t = anim === 'cheers' && e.avatar.sprite ? (now - (e.cheersUntil - CHEERS_MS)) / 1000 : e.t;
    const flip = e.danceUntil > now && !e.moving ? Math.floor(e.t * 5) % 2 === 0 : e.flip;
    let pose = { dir, anim, t: Math.max(0, t), flip, still: (now - (e.stoppedAt ?? 0)) / 1000 };
    if (e.seat && !e.moving) {
      // 앉기 → 앉아 숨쉬기 → (떠날 때) 앉기를 거꾸로. 앉은 동안에는 앉은 그림이 있는 동작만 한다.
      const sat = (now - e.seat.at) / 1000, rise = e.riseAt ? (now - e.riseAt) / 1000 : null;
      const motion = rise != null ? { name: 'sit', t: Math.max(0, SIT_MS / 1000 - rise), loop: false }
        : sat < SIT_MS / 1000 ? { name: 'sit', t: sat, loop: false }
        : e.cheersUntil > now ? { name: 'cheers', t: (now - (e.cheersUntil - CHEERS_MS)) / 1000, loop: false }
        : e.motion && this.renderer.hasMotion(e.avatar, e.motion.name, true) ? { name: e.motion.name, t: (now - e.motion.start) / 1000, loop: e.motion.loop }
        : e.buzz >= BUZZ_TIPSY ? { name: 'sway', t: e.t, loop: true }      // 알딸딸하면 앉은 채로 흔들린다
        : null;
      pose = { dir: 'down', anim: 'idle', t: e.t, flip: e.seat.stool.side > 0, seated: true, motion };
      this.renderer.draw(this.ctx, e.avatar, e.x, e.y, pose);
      return;
    }
    if (anim === 'walk' && e.tipsy) pose.motion = { name: 'stagger' };
    else if (anim === 'walk' && e.carry) pose.motion = { name: 'carry' };
    else if (anim === 'idle' && e.motion) pose.motion = { name: e.motion.name, t: (now - e.motion.start) / 1000, loop: e.motion.loop };
    // 알딸딸하면 서 있을 때 몸이 좌우로 흔들린다(취할수록 크게)
    const sway = anim === 'idle' && e.buzz >= BUZZ_TIPSY && e.motion?.name !== 'doze';
    if (sway) {
      const { ctx } = this;
      ctx.save();
      ctx.translate(e.x, y);
      ctx.rotate(Math.sin(e.t * 2.1) * (e.buzz >= BUZZ_DRUNK ? 0.06 : 0.035));
      ctx.translate(-e.x, -y);
    }
    this.renderer.draw(this.ctx, e.avatar, e.x, y, pose);
    if (sway) this.ctx.restore();
  }

  #drawLabels(e, now) {
    const { ctx } = this;
    const isMe = e.id === this.selfId;
    const tag = e.role === 'MASTER' ? '🍶 ' : e.role === 'NPC' ? '🧑‍🍳 ' : '';
    const ts = this.textScale;
    ctx.font = `600 ${11 * ts}px "Noto Sans KR", sans-serif`;
    ctx.textAlign = 'center';
    const label = tag + e.nickname;
    const w = ctx.measureText(label).width + 10 * ts;
    ctx.fillStyle = isMe ? 'rgba(255,190,90,0.92)' : e.role === 'NPC' ? 'rgba(150,200,170,0.92)' : 'rgba(20,12,20,0.7)';
    // 이름표는 머리 위(발밑에 두면 테이블 다리·접시와 겹친다)
    const head = e.y - this.renderer.height(e.avatar) + (e.seat && !e.moving ? 11 : 0);   // 앉으면 머리가 낮아진다
    const tagTop = head - 6 - 16 * ts;
    ctx.beginPath(); ctx.roundRect(e.x - w / 2, tagTop, w, 16 * ts, 8 * ts); ctx.fill();
    ctx.fillStyle = isMe || e.role === 'NPC' ? '#2a1408' : '#fff4e2';
    ctx.fillText(label, e.x, tagTop + 12 * ts);
    ctx.textAlign = 'center';
    if (e.emote && e.emote.until > now) {
      const k = (now - e.emote.from) / (e.emote.until - e.emote.from);
      ctx.font = 'bold 24px sans-serif';
      ctx.globalAlpha = k > 0.8 ? (1 - k) * 5 : 1;
      ctx.fillStyle = '#fff3c4';
      ctx.fillText(e.emote.text, e.x + 30, head + 22 - k * 16);
      ctx.globalAlpha = 1;
    } else if (e.emote) {
      e.emote = null;
    }
    if (e.bubble && e.bubble.until > now) {
      // 말풍선이 화면이나 장면 밖으로 나가지 않게(위쪽은 상단 버튼 줄 아래로)
      const v = this.#view();
      drawBubble(ctx, e.bubble.text, e.x, tagTop - 9, ts, v.minX + 6, v.maxX - 6, v.minY + 46 / this.cam.scale);
    } else if (e.bubble) {
      e.bubble = null;
    }
  }
}

function drawBubble(ctx, text, x, y, ts = 1, minX = -Infinity, maxX = Infinity, minY = -Infinity) {
  ctx.font = `${12 * ts}px "Noto Sans KR", sans-serif`;
  const maxW = Math.min(190 * ts, maxX - minX - 16 * ts);
  const lines = wrap(ctx, text, maxW).slice(0, 7);   // 80자까지 잘리지 않게
  const lh = 16 * ts;
  const w = Math.min(maxW, Math.max(...lines.map((l) => ctx.measureText(l).width))) + 16 * ts;
  const h = lines.length * lh + 10 * ts;
  const bx = Math.max(minX, Math.min(maxX - w, x - w / 2));
  const by = Math.max(minY, y - h);
  const cx = bx + w / 2;
  ctx.fillStyle = 'rgba(255,250,240,0.96)';
  ctx.strokeStyle = 'rgba(60,30,20,0.6)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(bx, by, w, h, 9 * ts);
  ctx.moveTo(x - 5, by + h); ctx.lineTo(x, by + h + 7); ctx.lineTo(x + 5, by + h);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#2a1a12';
  ctx.textAlign = 'center';
  lines.forEach((l, i) => ctx.fillText(l, cx, by + 5 * ts + 12 * ts + i * lh));
}

/** 띄어쓰기에서 줄을 바꾼다(한 낱말이 너무 길 때만 글자 단위). 줄 길이는 비슷하게 맞춘다. */
function wrap(ctx, text, maxW) {
  const fit = (limit) => {
    const out = [];
    let line = '';
    for (const word of text.trim().split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width <= limit) { line = next; continue; }
      if (line) out.push(line);
      line = '';
      for (const ch of [...word]) {           // 낱말 하나가 한 줄을 넘으면 글자 단위로
        if (ctx.measureText(line + ch).width > limit && line) { out.push(line); line = ch; } else line += ch;
      }
    }
    if (line) out.push(line);
    return out;
  };
  const lines = fit(maxW);
  if (lines.length < 2) return lines;
  // 같은 줄 수로 들어가는 가장 좁은 폭을 찾아, 마지막 줄에 한두 글자만 남는 일을 줄인다
  let lo = maxW / lines.length, hi = maxW;
  for (let i = 0; i < 8; i++) {
    const mid = (lo + hi) / 2;
    if (fit(mid).length <= lines.length) hi = mid; else lo = mid;
  }
  return fit(hi);
}
