// 실시간 씬: 엔티티 보간, 입력, 말풍선, 건배 이펙트, 요리 서빙 표시.
import { dirFromDelta } from './render/avatarRenderer.js';
import { Scene } from './render/scenes.js';
import { SEOA_AVATAR } from './catalog.js';
import { clink, pop } from './sound.js';

const WALK_SPEED = 170;          // 월드 단위/초
const BUBBLE_MS = 4500;
const CHEERS_MS = 1600;
const DISH_MS = 120_000;
const COUNTER_LINE_Y = 278;      // 이보다 위(y 작음)는 카운터 앞판 뒤에 그린다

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
    this.counter = { mode: 'ALBA', name: '알바 서아' };
    this.npc = this.#makeEntity({ id: '__npc', nickname: '알바 서아', avatar: SEOA_AVATAR, role: 'NPC', x: 600, y: 236 });
    this.dishImages = new Map();
    this.cam = { x: 0, y: 0, scale: 1 };
    this.dpr = 1;
    this.time = 0;
    this.last = performance.now();
    this.pendingDoor = false;

    canvas.addEventListener('pointerdown', (e) => this.#onPointer(e));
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
        this.hooks.onRoster?.(this.#guestCount());
        return;
      case 'player.leave':
        this.entities.delete(d.id);
        this.hooks.onRoster?.(this.#guestCount());
        return;
      case 'player.move': {
        const e = this.entities.get(d.id);
        if (!e) return;
        if (d.id !== this.selfId || Math.hypot(e.tx - d.x, e.ty - d.y) > 2) {
          e.tx = d.x; e.ty = d.y;
        }
        return;
      }
      case 'chat': {
        const e = this.entities.get(d.id);
        if (e) this.#say(e, d.text);
        this.hooks.onChatLog?.(d.nickname, d.text);
        return;
      }
      case 'npc.say': {
        const speaker = this.counter.mode === 'ALBA' ? this.npc : null;
        if (speaker && this.space?.type === 'HALL') this.#say(speaker, d.text, 6500);
        this.hooks.onChatLog?.(d.name, d.text, 'npc');
        return;
      }
      case 'cheers': return this.#cheers(d);
      case 'counter':
        this.counter = d;
        this.npc.nickname = d.name;
        this.hooks.onCounter?.(d);
        return;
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
      bubble: null, cheersUntil: 0, dish: null,
    };
  }

  #say(e, text, ms = BUBBLE_MS) {
    e.bubble = { text, until: performance.now() + ms };
    pop();
  }

  #cheers(d) {
    const now = performance.now();
    const all = [...this.entities.values()];
    if (this.space?.type === 'HALL' && this.counter.mode === 'ALBA') all.push(this.npc);
    all.forEach((e, i) => {
      e.cheersUntil = now + CHEERS_MS + i * 40;
      e.bubble = { text: e.id === d.id ? '건배!! 🍻' : '건배!', until: now + 2200 };
      for (let k = 0; k < 10; k++) this.#spark(e.x, e.y - 70);
    });
    clink(0);
    clink(0.12);
    this.hooks.onChatLog?.(d.nickname, '🍻 건배를 외쳤다!', 'system');
  }

  #dish(d) {
    const e = this.entities.get(d.forId);
    let img = this.dishImages.get(d.dish.imageUrl);
    if (!img) {
      img = new Image();
      img.src = d.dish.imageUrl;
      this.dishImages.set(d.dish.imageUrl, img);
    }
    if (e) {
      e.dish = { img, name: d.dish.name, until: performance.now() + DISH_MS };
      for (let k = 0; k < 14; k++) this.#spark(e.x + 26, e.y - 20, '#fff3c4');
    }
    this.hooks.onDish?.(d);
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

  #onPointer(e) {
    if (!this.space) return;
    const rect = this.canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const wx = (sx - rect.width / 2) / this.cam.scale + this.cam.x;
    const wy = (sy - rect.height / 2) / this.cam.scale + this.cam.y;
    const me = this.entities.get(this.selfId);
    if (!me) return;

    if (this.scene.hitDoor(wx, wy)) {
      const door = this.scene.door;
      const target = { x: door.x - 30, y: door.y + door.h + 20 };
      if (Math.hypot(me.x - target.x, me.y - target.y) < 90) {
        this.hooks.onDoor?.();
      } else {
        this.pendingDoor = true;
        this.#walkTo(me, target.x, target.y);
      }
      this.#ripple(target.x, target.y);
      return;
    }
    this.pendingDoor = false;
    const [minX, minY, maxX, maxY] = this.space.bounds;
    const floorMinY = me.role === 'MASTER' && this.space.type === 'HALL' ? 232 : minY;
    const tx = Math.max(minX, Math.min(maxX, wx));
    const ty = Math.max(floorMinY, Math.min(maxY, wy));
    this.#walkTo(me, tx, ty);
    this.#ripple(tx, ty);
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
      const fit = Math.min(w / this.space.width, h / this.space.height);
      // 세로 모바일: 최소 560 월드 폭을 보이도록 확대하고 카메라가 따라다님
      this.cam.scale = Math.max(fit, w < h ? w / 560 : fit);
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

  #update(dt) {
    for (const e of this.entities.values()) {
      const dx = e.tx - e.x;
      const dy = e.ty - e.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 1) {
        const step = Math.min(dist, WALK_SPEED * dt);
        e.x += (dx / dist) * step;
        e.y += (dy / dist) * step;
        e.dir = dirFromDelta(dx, dy, e.dir);
        e.moving = true;
      } else {
        e.x = e.tx; e.y = e.ty;
        e.moving = false;
      }
      e.t += dt;
    }
    this.npc.t += dt;
    const me = this.entities.get(this.selfId);
    if (me && this.pendingDoor && !me.moving) {
      this.pendingDoor = false;
      this.hooks.onDoor?.();
    }
    // 카메라 추적(월드 경계로 클램프)
    if (me && this.space) {
      const vw = this.canvas.clientWidth / this.cam.scale;
      const vh = this.canvas.clientHeight / this.cam.scale;
      const clampC = (v, size, view) => (view >= size ? size / 2 : Math.max(view / 2, Math.min(size - view / 2, v)));
      const cx = clampC(me.x, this.space.width, vw);
      const cy = clampC(me.y - 40, this.space.height, vh);
      this.cam.x += (cx - this.cam.x) * Math.min(1, dt * 6);
      this.cam.y += (cy - this.cam.y) * Math.min(1, dt * 6);
    }
    for (const p of this.particles) {
      p.life -= dt;
      if (!p.ripple) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 260 * dt; }
    }
    this.particles = this.particles.filter((p) => p.life > 0);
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
      canvas.height / 2 - this.cam.y * s);

    this.scene.drawBackground(ctx);
    const now = performance.now();
    const list = [...this.entities.values()];
    const showNpc = this.space.type === 'HALL' && this.counter.mode === 'ALBA';
    if (showNpc) list.push(this.npc);
    list.sort((a, b) => a.y - b.y);

    const behind = list.filter((e) => e.y < COUNTER_LINE_Y && this.space.type === 'HALL');
    const front = list.filter((e) => !(e.y < COUNTER_LINE_Y && this.space.type === 'HALL'));
    behind.forEach((e) => this.#drawEntity(e, now));
    this.scene.drawForeground(ctx);
    front.forEach((e) => this.#drawEntity(e, now));

    for (const p of this.particles) {
      if (p.ripple) {
        const k = 1 - p.life / p.max;
        ctx.strokeStyle = `rgba(255,220,150,${1 - k})`;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.ellipse(p.x, p.y, 6 + k * 18, 3 + k * 7, 0, 0, Math.PI * 2); ctx.stroke();
      } else {
        ctx.globalAlpha = Math.max(0, Math.min(1, p.life));
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(p.x, p.y, 2.4, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
    this.scene.drawLighting(ctx, this.time);

    // 라벨/말풍선은 조명 위에 선명하게
    list.forEach((e) => this.#drawLabels(e, now));
  }

  #drawEntity(e, now) {
    const anim = e.cheersUntil > now ? 'cheers' : e.moving ? 'walk' : 'idle';
    const dir = anim === 'cheers' && e.dir === 'up' ? 'down' : e.dir;
    this.renderer.draw(this.ctx, e.avatar, e.x, e.y, { dir, anim, t: e.t });
    if (e.dish && e.dish.until > now) this.#drawDish(e);
  }

  #drawDish(e) {
    const { ctx } = this;
    const x = e.x + 30;
    const y = e.y - 6;
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath(); ctx.ellipse(x, y + 4, 20, 6, 0, 0, Math.PI * 2); ctx.fill();
    if (e.dish.img.complete && e.dish.img.naturalWidth) {
      ctx.drawImage(e.dish.img, x - 22, y - 22, 44, 34);
    } else {
      ctx.fillStyle = '#f8f4ec';
      ctx.beginPath(); ctx.ellipse(x, y, 18, 7, 0, 0, Math.PI * 2); ctx.fill();
    }
  }

  #drawLabels(e, now) {
    const { ctx } = this;
    const isMe = e.id === this.selfId;
    const tag = e.role === 'MASTER' ? '🍶 ' : e.role === 'NPC' ? '🙋 ' : '';
    ctx.font = '600 11px "Noto Sans KR", sans-serif';
    ctx.textAlign = 'center';
    const label = tag + e.nickname;
    const w = ctx.measureText(label).width + 10;
    ctx.fillStyle = isMe ? 'rgba(255,190,90,0.92)' : e.role === 'NPC' ? 'rgba(255,140,170,0.9)' : 'rgba(20,12,20,0.7)';
    ctx.beginPath(); ctx.roundRect(e.x - w / 2, e.y + 6, w, 16, 8); ctx.fill();
    ctx.fillStyle = isMe || e.role === 'NPC' ? '#2a1408' : '#fff4e2';
    ctx.fillText(label, e.x, e.y + 18);

    if (e.bubble && e.bubble.until > now) {
      drawBubble(ctx, e.bubble.text, e.x, e.y - 86);
    } else if (e.bubble) {
      e.bubble = null;
    }
    if (e.dish && e.dish.until > now && e.dish.until - now > DISH_MS - 6000) {
      ctx.font = '600 10px "Noto Sans KR", sans-serif';
      ctx.fillStyle = '#fff3c4';
      ctx.fillText(e.dish.name, e.x + 30, e.y - 32);
    }
  }
}

function drawBubble(ctx, text, x, y) {
  ctx.font = '12px "Noto Sans KR", sans-serif';
  const maxW = 170;
  const lines = wrap(ctx, text, maxW).slice(0, 4);
  const lh = 16;
  const w = Math.min(maxW, Math.max(...lines.map((l) => ctx.measureText(l).width))) + 16;
  const h = lines.length * lh + 10;
  const bx = x - w / 2;
  const by = y - h;
  ctx.fillStyle = 'rgba(255,250,240,0.96)';
  ctx.strokeStyle = 'rgba(60,30,20,0.6)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(bx, by, w, h, 9);
  ctx.moveTo(x - 5, by + h); ctx.lineTo(x, by + h + 7); ctx.lineTo(x + 5, by + h);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#2a1a12';
  ctx.textAlign = 'center';
  lines.forEach((l, i) => ctx.fillText(l, x, by + 17 + i * lh));
}

function wrap(ctx, text, maxW) {
  const out = [];
  let line = '';
  for (const ch of [...text]) {
    const next = line + ch;
    if (ctx.measureText(next).width > maxW && line) {
      out.push(line);
      line = ch;
    } else {
      line = next;
    }
  }
  if (line) out.push(line);
  return out;
}
