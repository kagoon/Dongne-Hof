// 통짜 캐릭터 그림(아틀라스) 렌더러.
//
// 캐릭터마다 그림 한 장뿐이라, 방향은 좌우 반전으로, 움직임은 통통 튀기·기울이기로 표현한다.
// 그림이 원래 보는 방향(faces, 프레임별 face)을 알아야 가는 쪽을 보게 뒤집을 수 있다.
// 아틀라스: /assets/characters/characters.webp + characters.json
//   { scale, faces:'left', guests:[id], masters:[id], staff:[id], frames:{ id:{x,y,w,h,ax,face?} } }
//   ax = 발 중심의 x(프레임 안), faces/face = 그림이 원래 보는 방향
//   걷기 그림이 있는 캐릭터: frames[id].walk = [프레임 4개 또는 8개], walkFace = 걷기 그림이 보는 방향.
//   걷기 프레임의 s = 저해상도 그림을 서 있는 그림 크기에 맞추는 추가 배율(없으면 1).
//   없으면 서 있는 그림을 통통 튀겨서 걷는다.
// 캐릭터를 추가하려면 그림을 잘라 아틀라스에 넣고 json 에 등록하면 된다(서버 화이트리스트도 함께).

const WALK_FPS = 7;   // 걷기 그림 넘기는 속도

// 모션 그림(캐릭터별 파일 motions/<id>.webp + .json)이 있는 캐릭터는 동작마다 그려 둔 컷을 재생한다.
//   { scale, face, motions:{ breathe|blink|look|primp|fold|wave|walk|cheers|laugh|drink|sip|wine|eat|doze|stagger: { dur(초), frames:[{x,y,w,h,ax}] } } }
// 가게에 들어온 캐릭터 것만, 처음 그릴 때 불러온다. 받는 동안에는 위의 기본 그림으로 보인다.
const CHEERS_ORDER = [0, 1, 2, 3, 3, 3, 3, 3, 2, 1];   // 잔을 들고 → 잠깐 멈췄다 → 내린다
const IDLE_PERIOD = 17;                                 // 대기: 숨쉬다가 가끔 눈을 깜빡이고 두리번거린다

export class CharacterSource {
  constructor(baseUrl = '/assets/characters/') {
    this.baseUrl = baseUrl;
    this.meta = null;
    this.image = null;
    this.flipped = null;     // 좌우 반전본(미리 만들어 둔다)
    this.sets = new Map();   // 캐릭터별 모션 그림: id → { ready, meta, image, flipped }
  }

  /**
   * 좌표(json)와 그림은 반드시 같은 판이어야 한다. 배포가 퍼지는 동안에는 둘이 서로 다른 판으로 받아질 수 있어서
   * (그러면 모든 캐릭터가 엉뚱하게 잘려 보인다) 그림 이름에 해시를 넣고, 크기까지 맞는지 확인한 뒤에만 쓴다.
   * 어긋나면 잠깐 쉬었다가 둘 다 다시 받는다.
   */
  async load() {
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        const res = await fetch(this.baseUrl + 'characters.json', { cache: 'no-store' });
        if (!res.ok) throw new Error('json ' + res.status);
        const meta = await res.json();
        const img = new Image();
        img.src = this.baseUrl + meta.image;
        await img.decode();
        if (meta.w && (img.naturalWidth !== meta.w || img.naturalHeight !== meta.h)) throw new Error('그림과 좌표가 다른 판');
        const flip = document.createElement('canvas');
        flip.width = img.width; flip.height = img.height;
        const g = flip.getContext('2d');
        g.translate(img.width, 0); g.scale(-1, 1); g.drawImage(img, 0, 0);
        this.image = img; this.flipped = flip; this.meta = meta;
        return this;
      } catch (e) {
        console.warn('[characters] 아틀라스를 불러오지 못했어요', e?.message);
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
      }
    }
    return this;
  }

  ready() { return !!this.meta; }

  /** 이 캐릭터의 모션 그림(없거나 아직 받는 중이면 null). 처음 부르면 받기 시작한다. */
  motionSet(id) {
    const seated = id.endsWith('s') && this.canSit(id.slice(0, -1));     // 앉은 동작 세트는 <id>s 파일
    if (!seated && !this.meta?.motions?.includes(id)) return null;
    let set = this.sets.get(id);
    if (!set) {
      set = { ready: false };
      this.sets.set(id, set);
      this.#loadSet(id, set);
      if (!seated) this.seatSet(id);       // 앉는 순간 그림이 늦지 않게 같이 받아 둔다
    }
    return set.ready ? set : null;
  }

  /** 스툴에 앉을 수 있는 캐릭터인가(앉은 동작 그림이 있는가) */
  canSit(id) { return !!this.meta?.seated?.includes(id); }

  /** 앉은 동작 그림(sit·seat·drink·sip·eat·cheers·laugh·doze·sway). 없거나 받는 중이면 null */
  seatSet(id) { return this.canSit(id) ? this.motionSet(id + 's') : null; }

  /** 앉아 있을 때의 컷: 하는 동작이 있으면 그것, 없으면 앉아 숨쉬기 */
  #seatFrame(set, pose) {
    const m = set.meta.motions;
    const mo = pose.motion;
    for (const name of mo ? [mo.name, ...({ sip: ['drink'], drink: ['sip'] }[mo.name] ?? [])] : []) {
      const a = m[name];
      if (!a) continue;
      const k = mo.loop ? (mo.t % a.dur) / a.dur : Math.min(0.999, Math.max(0, mo.t / a.dur));
      return a.frames[Math.floor(k * a.frames.length)];
    }
    const a = m.seat;
    return a ? a.frames[Math.floor(((pose.t % a.dur) / a.dur) * a.frames.length)] : null;
  }

  async #loadSet(id, set) {
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        const res = await fetch(`${this.baseUrl}motions/${id}.json`, { cache: 'no-store' });
        if (!res.ok) throw new Error('json ' + res.status);
        const meta = await res.json();
        const img = new Image();
        img.src = `${this.baseUrl}motions/${meta.image}`;
        await img.decode();
        if (meta.w && (img.naturalWidth !== meta.w || img.naturalHeight !== meta.h)) throw new Error('그림과 좌표가 다른 판');
        const flip = document.createElement('canvas');
        flip.width = img.width; flip.height = img.height;
        const g = flip.getContext('2d');
        g.translate(img.width, 0); g.scale(-1, 1); g.drawImage(img, 0, 0);
        Object.assign(set, { meta, image: img, flipped: flip, ready: true });
        return;
      } catch (e) {
        console.warn('[characters] 모션 그림을 불러오지 못했어요', id, e?.message);
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
      }
    }
  }

  /** 지금 자세에 맞는 모션 컷 고르기. 해당 모션이 없으면 null(기본 그림으로). */
  #motionFrame(set, pose) {
    const m = set.meta.motions;
    const at = (name, t, loop = true) => {
      const mo = m[name];
      if (!mo) return null;
      const k = loop ? (t % mo.dur) / mo.dur : Math.min(0.999, Math.max(0, t / mo.dur));
      return mo.frames[Math.floor(k * mo.frames.length)];
    };
    // 걷는 동안: 비틀거리기(stagger)나 쟁반 들고 걷기(carry)처럼 걸음을 대신하는 동작이 있으면 그것으로
    if (pose.anim === 'walk') return (pose.motion ? at(pose.motion.name, pose.t) : null) ?? at('walk', pose.t);
    if (pose.anim === 'cheers') {
      const mo = m.cheers;
      if (!mo) return null;
      const k = Math.min(0.999, Math.max(0, pose.t / mo.dur));
      // 4컷짜리는 들었다 멈췄다 내리는 순서로, 그보다 긴 것은 그린 순서대로 한 번
      if (mo.frames.length > 4) return mo.frames[Math.floor(k * mo.frames.length)];
      return mo.frames[Math.min(mo.frames.length - 1, CHEERS_ORDER[Math.floor(k * CHEERS_ORDER.length)])];
    }
    if (pose.motion) {
      // 그 동작 그림이 없으면 비슷한 동작으로 대신한다(와인 → 한 모금 → 맥주)
      const tries = [pose.motion.name, ...({ sip: ['drink'], drink: ['sip'], wine: ['sip', 'drink'] }[pose.motion.name] ?? [])];
      for (const name of tries) {
        const f = at(name, pose.motion.t, !!pose.motion.loop);
        if (f) return f;
      }
    }
    // 대기: 멈춘 지 3초까지는 똑바로 선 그림, 그 뒤로 숨쉬기(가끔 눈 깜빡임). 두리번·버릇은 game.js 가 때맞춰 시킨다.
    if (pose.still != null && pose.still < 3) return m.breathe?.frames[0] ?? m.blink?.frames[0] ?? null;
    const u = pose.t % IDLE_PERIOD;
    if ((u >= 4 && u < 4.45) || (u >= 9 && u < 9.45)) return at('blink', (u >= 9 ? u - 9 : u - 4), false) ?? at('breathe', pose.t);
    return at('breathe', pose.t);
  }
  has(id) { return !!this.meta?.frames[id]; }
  get guests() { return this.meta?.guests ?? []; }
  get masters() { return this.meta?.masters ?? []; }
  get staff() { return this.meta?.staff ?? []; }

  /** 월드 단위 키(말풍선·이름표 위치 계산용) */
  height(id) {
    const f = this.meta?.frames[id] ?? this.meta?.frames[this.meta.guests[0]];
    return f ? f.h * this.meta.scale : 0;
  }

  /**
   * 발밑 (0,0) 기준으로 그린다.
   * @param {{anim:'idle'|'walk'|'cheers', t:number, flip?:boolean|null}} pose
   *        flip: true = 왼쪽을 본다, false = 오른쪽을 본다, null/undefined = 그림 그대로
   */
  draw(ctx, id, pose) {
    // 목록에서 빠진 캐릭터(배포 전에 들어온 세션 등)는 첫 손님 그림으로 대신한다
    const base = this.meta.frames[id] ?? this.meta.frames[this.meta.guests[0]];
    if (!base) return false;
    let set = this.motionSet(id);
    let mf = null;
    if (pose.seated) {
      const seat = this.seatSet(id);
      mf = seat ? this.#seatFrame(seat, pose) : null;
      if (mf) set = seat;
    }
    mf ??= set ? this.#motionFrame(set, pose) : null;
    if (mf) {
      const artLeft = set.meta.face === 'left';
      const lookLeft = pose.flip == null ? artLeft : pose.flip;
      const k = set.meta.scale;
      ctx.save();
      ctx.scale(k, k);
      const top = -(mf.ay ?? mf.h) + 3;      // ay: 발 기준선까지의 높이(칸 기준점으로 자른 그림)
      if (lookLeft !== artLeft) ctx.drawImage(set.flipped, set.image.width - mf.x - mf.w, mf.y, mf.w, mf.h, -(mf.w - mf.ax), top, mf.w, mf.h);
      else ctx.drawImage(set.image, mf.x, mf.y, mf.w, mf.h, -mf.ax, top, mf.w, mf.h);
      ctx.restore();
      return true;
    }
    const s = this.meta.scale;
    // 걷기 그림이 있으면 걷는 동안 그 프레임을 차례로 보여 준다
    const steps = pose.anim === 'walk' ? base.walk : null;
    // 컷 수가 많아도 한 걸음에 걸리는 시간은 같게: 8컷이면 두 배 빠르게 넘긴다
    const f = steps ? steps[Math.floor(pose.t * WALK_FPS * (steps.length / 4)) % steps.length] : base;
    const artLeft = ((steps ? base.walkFace : base.face) ?? this.meta.faces ?? 'left') === 'left';
    const lookLeft = pose.flip == null ? artLeft : pose.flip;
    const mirrored = lookLeft !== artLeft;
    const fwd = lookLeft ? -1 : 1;                          // 화면에서 앞쪽(+1 = 오른쪽)
    let lift = 0, tilt = 0, sx = 1, sy = 1;
    if (steps) {
      // 다리가 움직이는 그림이므로 튀기거나 기울이지 않는다
    } else if (pose.anim === 'walk') {
      lift = Math.abs(Math.sin(pose.t * 9)) * 4;            // 통통 튀며 걷기
      tilt = fwd * 0.07 + Math.sin(pose.t * 9) * 0.03;      // 가는 쪽으로 몸을 기울인다
    } else if (pose.anim === 'cheers') {
      const k = Math.min(1, pose.t * 5);
      lift = Math.sin(k * Math.PI) * 9;                     // 폴짝
      tilt = fwd * 0.12 * k;                                // 앞으로 잔을 내밀듯 기울이기
    } else {
      sy = 1 + Math.sin(pose.t * 2.4) * 0.012;              // 숨쉬기
      sx = 1 - Math.sin(pose.t * 2.4) * 0.006;
    }
    ctx.save();
    ctx.translate(0, -lift);
    ctx.rotate(tilt);
    const fs = s * (f.s ?? 1);   // 작게 그려진 걷기 그림은 프레임별 배율(s)로 키운다
    ctx.scale(sx * fs, sy * fs);
    if (mirrored) ctx.drawImage(this.flipped, this.image.width - f.x - f.w, f.y, f.w, f.h, -(f.w - f.ax), -f.h + 3, f.w, f.h);
    else ctx.drawImage(this.image, f.x, f.y, f.w, f.h, -f.ax, -f.h + 3, f.w, f.h);
    ctx.restore();
    return true;
  }

  /** 선택 화면용 썸네일 캔버스 */
  thumb(id, size = 96) {
    const f = this.meta.frames[id];
    const cv = document.createElement('canvas');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = cv.height = size * dpr;
    cv.style.width = cv.style.height = `${size}px`;
    const k = Math.min(cv.width / f.w, cv.height / f.h) * 0.94;
    cv.getContext('2d').drawImage(this.image, f.x, f.y, f.w, f.h,
      (cv.width - f.w * k) / 2, cv.height - f.h * k - cv.height * 0.03, f.w * k, f.h * k);
    return cv;
  }
}
