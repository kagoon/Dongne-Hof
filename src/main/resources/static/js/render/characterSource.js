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

export class CharacterSource {
  constructor(baseUrl = '/assets/characters/') {
    this.baseUrl = baseUrl;
    this.meta = null;
    this.image = null;
    this.flipped = null;     // 좌우 반전본(미리 만들어 둔다)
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
