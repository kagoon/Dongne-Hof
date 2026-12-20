// 도트(픽셀 아트) 캐릭터 합성기 — 4등신 축소판.
//
// 낮은 해상도 격자에 "재질" 단위로 칠한 뒤, 가장자리 명암(빛은 왼쪽 위)과 외곽선을 자동으로 입힌다.
// 명암·외곽선은 캐릭터 전체를 봐야 계산되므로, 파츠를 따로 그리지 않고 한 프레임을 통째로 합성해 캐시한다.
// PNG 스프라이트 시트(manifest.json)가 등록되면 AvatarRenderer 가 이 합성기 대신 시트를 쓴다.
//
// 격자 32×46, 1칸 = 월드 2단위. 발바닥은 FEET_Y 행, 중심은 CX 열.

export const PIXEL = { w: 32, h: 46, cx: 16, feetY: 43, scale: 2 };

const OUTLINE = '#2b1b22';
const SKIN = '#f6cfae';
const HEAD = { cy: 9, rx: 6, ry: 6 };
const T = 16;        // 몸통 윗줄
const TH = 10;       // 몸통 높이
const LEG_H = 14;
const SHOE_H = 3;
const LEG_TOP = T + TH;
const SHOE_Y = LEG_TOP + LEG_H;

const mix = (hex, amt) => {
  const n = parseInt(hex.slice(1), 16);
  const f = (c) => Math.round(amt < 0 ? c * (1 + amt) : c + (255 - c) * amt);
  return '#' + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => f(c).toString(16).padStart(2, '0')).join('');
};
/** 재질. 같은 색이라도 객체가 다르면 경계에 명암이 생겨 팔·몸통이 구분된다. flat 은 명암 없음. */
const mat = (base, flat = false) => ({ base, flat });

class Grid {
  constructor(w, h) { this.w = w; this.h = h; this.c = new Array(w * h).fill(null); }
  get(x, y) { return x < 0 || y < 0 || x >= this.w || y >= this.h ? null : this.c[y * this.w + x]; }
  set(x, y, m) {
    x = Math.round(x); y = Math.round(y);
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.c[y * this.w + x] = m;
  }
  rect(x, y, w, h, m) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, m); }
  ell(cx, cy, rx, ry, m, lim = {}) {
    const { x0 = -1e9, x1 = 1e9, y0 = -1e9, y1 = 1e9 } = lim;
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
      if (y < y0 || y > y1) continue;
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        if (x < x0 || x > x1) continue;
        if (((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 <= 1) this.set(x, y, m);
      }
    }
  }
  mirrored() {
    const g = new Grid(this.w, this.h);
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) g.c[y * this.w + (this.w - 1 - x)] = this.c[y * this.w + x];
    return g;
  }
  paint() {
    const cv = document.createElement('canvas');
    cv.width = this.w; cv.height = this.h;
    const g = cv.getContext('2d');
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const m = this.get(x, y);
        if (!m) {
          if (this.get(x - 1, y) || this.get(x + 1, y) || this.get(x, y - 1) || this.get(x, y + 1)) {
            g.fillStyle = OUTLINE; g.fillRect(x, y, 1, 1);
          }
          continue;
        }
        let col = m.base;
        if (!m.flat) {
          const dark = this.get(x + 1, y) !== m || this.get(x, y + 1) !== m;
          const light = this.get(x - 1, y) !== m || this.get(x, y - 1) !== m;
          if (dark) col = mix(m.base, -0.22); else if (light) col = mix(m.base, 0.2);
        }
        g.fillStyle = col; g.fillRect(x, y, 1, 1);
      }
    }
    return cv;
  }
}

/** 아바타 → 재질 묶음 */
function palette(av) {
  const plush = av.body === 'plush';
  const master = av.outfit === 'master';
  const fur = mix(av.hairColor, 0.1);
  let oc = av.outfitColor;
  if (av.outfit === 'leather_jacket') oc = mix(av.outfitColor, -0.6);
  if (av.outfit === 'apron') oc = '#7a5a44';
  if (master) oc = '#24324f';
  let pants = '#3d5273';
  if (av.outfit === 'suit') pants = mix(oc, -0.25);
  if (av.outfit === 'tracksuit') pants = mix(oc, -0.12);
  if (av.outfit === 'leather_jacket') pants = '#2a2c33';
  if (av.outfit === 'apron') pants = '#4a3a30';
  if (master) pants = '#2c2a30';
  const skinBase = plush ? fur : SKIN;
  return {
    plush, master, oc, pants, skinBase,
    skin: mat(skinBase), hair: mat(av.hairColor),
    torso: mat(oc), armL: mat(oc), armR: mat(oc), accent: mat(mix(oc, -0.3)),
    white: mat('#f7f2e6', true), ink: mat('#3a2430', true),
    shoe: plush ? mix(fur, -0.15) : '#3a2a26',
    legSkin: plush ? fur : av.outfit === 'dress' ? SKIN : null,
    dress: av.outfit === 'dress' && !plush,
    long: !plush && (av.hair === 'long_straight' || av.hair === 'wave'),
  };
}

function drawProp(g, prop, x, y) {
  // (x, y) = 손 왼쪽 윗칸. 잔은 손 위에 얹힌다.
  switch (prop) {
    case 'beer':
      g.rect(x + 1, y - 6, 5, 7, mat('#f0b033'));
      g.rect(x + 1, y - 8, 5, 2, mat('#fffaf0'));
      g.rect(x + 6, y - 5, 1, 4, mat('#d8d2c4', true));
      g.set(x + 2, y - 4, mat('#ffe08a', true));
      break;
    case 'soju': g.rect(x + 1, y - 2, 3, 3, mat('#cfe8f5')); break;
    case 'highball':
      g.rect(x + 1, y - 7, 3, 8, mat('#f0dc8c'));
      g.rect(x + 2, y - 9, 2, 2, mat('#f4d03f', true));
      break;
    case 'plate':
      g.rect(x, y - 1, 8, 2, mat('#f8f4ec'));
      g.rect(x + 2, y - 3, 4, 2, mat('#d1793b'));
      break;
    default: break;
  }
}

// ------------------------------------------------------------------ 정면 / 뒷모습

function buildFront(av, frame, cheers, back) {
  const g = new Grid(PIXEL.w, PIXEL.h);
  const cx = PIXEL.cx;
  const p = palette(av);
  const { cy: hy, rx: hrx, ry: hry } = HEAD;
  const liftL = frame === 1 ? 2 : 0;
  const liftR = frame === 3 ? 2 : 0;
  const swing = frame === 1 ? 1 : frame === 3 ? -1 : 0;

  // 1. 머리 뒤로 가는 것(정면에서만 몸 뒤에 깔린다)
  if (!back && !p.plush) {
    if (p.long) {
      const len = hry + 6;
      for (let j = 0; j < len; j++) {
        const wob = av.hair === 'wave' ? ((j >> 1) % 2) : 0;
        g.rect(cx - hrx - 1 - wob, hy + j, 2 * hrx + 2 + wob * 2, 1, p.hair);
      }
    }
    if (av.hair === 'bob') g.rect(cx - hrx - 1, hy - 2, 2 * hrx + 2, hry + 3, p.hair);
    if (av.hair === 'ponytail') g.ell(cx + hrx + 2, hy + 3, 2.4, 5.5, p.hair);
    if (av.hair === 'master_bandana') { g.rect(cx + hrx, hy - 1, 3, 2, mat('#b33a2e')); g.rect(cx + hrx + 1, hy + 1, 2, 3, mat('#b33a2e')); }
  }
  if (!back && av.outfit === 'hoodie') g.ell(cx, T + 0.5, 6, 3, p.accent);

  // 2. 다리·신발
  const legL = mat(p.legSkin ?? p.pants), legR = mat(p.legSkin ?? p.pants);
  g.rect(cx - 4, LEG_TOP, 3, LEG_H - liftL, legL);
  g.rect(cx + 1, LEG_TOP, 3, LEG_H - liftR, legR);
  g.rect(cx - 5, SHOE_Y - liftL, 4, SHOE_H, mat(p.shoe));
  g.rect(cx + 1, SHOE_Y - liftR, 4, SHOE_H, mat(p.shoe));
  if (av.outfit === 'tracksuit' && !p.plush) {
    g.rect(cx - 4, LEG_TOP, 1, LEG_H - liftL, p.white);
    g.rect(cx + 3, LEG_TOP, 1, LEG_H - liftR, p.white);
  }

  // 3. 몸통·팔
  g.rect(cx - 5, T, 10, TH, p.torso);
  g.set(cx - 5, T, null); g.set(cx + 4, T, null);
  const armLen = TH - 1;
  g.rect(cx - 8, T + 1 + swing, 3, armLen, p.armL);
  g.rect(cx - 8, T + armLen + 1 + swing, 3, 2, p.skin);
  const handR = cheers ? { x: cx + 6, y: T - 7 } : { x: cx + 5, y: T + armLen + 1 - swing };
  if (cheers) g.rect(cx + 5, T - 5, 3, 7, p.armR);
  else g.rect(cx + 5, T + 1 - swing, 3, armLen, p.armR);
  if (p.master) {   // 걷어 올린 소매
    g.rect(cx - 8, T + 5 + swing, 3, armLen - 4, p.skin);
    if (!cheers) g.rect(cx + 5, T + 5 - swing, 3, armLen - 4, p.skin);
  }
  if (!back) g.rect(cx - 1, T - 1, 2, 2, p.skin);
  if (p.dress) {
    const skirt = mat(p.oc);
    for (let j = 0; j < 7; j++) { const e = Math.min(3, (j >> 1) + 1); g.rect(cx - 5 - e, LEG_TOP - 1 + j, 10 + e * 2, 1, skirt); }
    g.rect(cx - 5, LEG_TOP - 2, 10, 1, p.accent);
    if (!back) g.rect(cx - 2, T, 4, 1, p.skin);
  }
  const mid = T + (TH >> 1);
  if (back) {
    if (av.outfit === 'hoodie') g.ell(cx, T + 2, 5, 3.2, p.accent);
    if (av.outfit === 'sweatshirt') g.rect(cx - 5, T + TH - 2, 10, 2, p.accent);
    if (av.outfit === 'tracksuit') { g.rect(cx - 8, T + 1 + swing, 1, armLen, p.white); g.rect(cx + 7, T + 1 - swing, 1, armLen, p.white); }
    if (av.outfit === 'apron' || p.master) {
      const strap = mat(p.master ? '#d9a441' : '#f6f1e7', true);
      for (let j = 0; j < 5; j++) { g.set(cx - 3 + j, T + 1 + j, strap); g.set(cx + 2 - j, T + 1 + j, strap); }
      g.rect(cx - 5, T + TH - 3, 10, 1, strap);
    }
  } else {
    switch (av.outfit) {
      case 'sweatshirt':
        g.rect(cx - 5, T + TH - 2, 10, 2, p.accent); g.rect(cx - 2, T, 4, 1, p.accent);
        break;
      case 'hoodie':
        g.rect(cx - 3, mid + 1, 6, 3, p.accent);
        g.rect(cx - 2, T + 1, 1, 2, p.white); g.rect(cx + 1, T + 1, 1, 2, p.white);
        break;
      case 'shirt':
        g.set(cx - 2, T, p.white); g.set(cx + 1, T, p.white); g.rect(cx - 1, T + 1, 2, 1, p.white);
        for (let y = T + 3; y < T + TH - 1; y += 3) g.set(cx, y, p.accent);
        break;
      case 'cardigan':
        g.rect(cx - 1, T, 2, TH, p.white); g.rect(cx - 2, T, 1, TH, p.accent); g.rect(cx + 1, T, 1, TH, p.accent);
        break;
      case 'leather_jacket':
        g.rect(cx - 1, T, 2, TH - 1, mat(av.outfitColor, true));
        g.set(cx - 2, T, mat('#9a9aa2', true)); g.set(cx + 1, T, mat('#9a9aa2', true));
        g.rect(cx - 5, T + TH - 1, 10, 1, mat('#1c1d22'));
        break;
      case 'tracksuit':
        g.rect(cx - 8, T + 1 + swing, 1, armLen, p.white);
        if (!cheers) g.rect(cx + 7, T + 1 - swing, 1, armLen, p.white);
        g.rect(cx, T, 1, TH, p.white);
        break;
      case 'suit': {
        const tie = mat('#b23a3a', true);
        g.rect(cx - 2, T, 4, 3, p.white); g.rect(cx - 1, T + 3, 2, 1, p.white);
        g.rect(cx - 1, T + 1, 1, 5, tie); g.set(cx, T + 1, tie);
        break;
      }
      case 'apron': {
        const ap = mat('#f6f1e7');
        g.rect(cx - 4, T + 3, 8, TH - 2, ap);
        g.rect(cx - 3, T + 1, 1, 2, ap); g.rect(cx + 2, T + 1, 1, 2, ap);
        g.rect(cx - 2, mid + 2, 4, 2, mat('#e2d8c4', true));
        break;
      }
      case 'master': {   // 남색 작업복 + 겨자색 긴 앞치마 + 어깨 수건
        const ap = mat('#d9a441');
        g.rect(cx - 4, T + 3, 8, TH + 3, ap);
        g.rect(cx - 3, T + 1, 1, 2, ap); g.rect(cx + 2, T + 1, 1, 2, ap);
        g.rect(cx - 2, mid + 3, 4, 3, mat('#b98428', true));
        g.rect(cx - 1, T, 2, 1, p.white);
        g.rect(cx - 6, T, 2, 5, mat('#f7f2e6'));
        break;
      }
      default: break;
    }
  }

  // 4. 머리
  if (p.plush) {
    const ear = mat(p.skinBase);
    g.ell(cx - hrx + 1, hy - hry + 1.5, 2.6, 2.6, ear); g.ell(cx + hrx - 1, hy - hry + 1.5, 2.6, 2.6, ear);
    if (!back) { g.set(cx - hrx + 1, hy - hry + 1, mat('#f2a7b5', true)); g.set(cx + hrx - 2, hy - hry + 1, mat('#f2a7b5', true)); }
  }
  g.ell(cx, hy, hrx, hry, p.skin);
  const ey = hy + (p.plush ? -1 : 1);
  if (!back) {
    if (p.plush) {
      g.ell(cx, hy + 3, 3, 2, mat('#fff3e4', true));
      g.rect(cx - 1, hy + 2, 2, 1, p.ink);
    }
    for (const sx of [cx - 4, cx + 2]) {
      if (cheers) { g.rect(sx, ey + 1, 2, 1, p.ink); } else { g.rect(sx, ey, 2, 3, p.ink); g.set(sx, ey, p.white); }
    }
    if (!p.plush) {
      const blush = mat('#f0a092', true);
      g.rect(cx - 5, ey + 3, 2, 1, blush); g.rect(cx + 3, ey + 3, 2, 1, blush);
      if (cheers) g.rect(cx - 1, ey + 3, 2, 2, mat('#a8443c', true));
      else g.rect(cx - 1, ey + 4, 2, 1, mat('#c97f6a', true));
      if (p.master && av.body !== 'female') g.rect(cx - 2, ey + 3, 4, 1, mat(mix(av.hairColor, -0.1), true));
    }
  }

  // 5. 머리카락·모자
  const F = hy - 3;
  const L = cx - hrx - 1, R = cx + hrx;
  const inHead = (x) => ((x + 0.5 - cx) / (hrx + 1)) ** 2 <= 1;
  const row = (y, x0, x1) => { for (let x = x0; x <= x1; x++) if (inHead(x)) g.set(x, y, p.hair); };
  const hatted = av.hair === 'beanie_cap' || av.hair === 'master_bandana';
  if (!p.plush && !hatted) {
    if (back) {
      g.ell(cx, hy - 0.5, hrx + 1, hry + 0.8, p.hair);
      if (p.long) for (let j = 0; j < hry + 6; j++) { const wob = av.hair === 'wave' ? ((j >> 1) % 2) : 0; g.rect(L - wob, hy + j, 2 * hrx + 2 + wob * 2, 1, p.hair); }
      if (av.hair === 'bob') g.rect(L, hy, 2 * hrx + 2, hry + 1, p.hair);
      if (av.hair === 'ponytail') { g.ell(cx, hy + hry + 2, 2, 5, mat(av.hairColor)); g.rect(cx - 1, hy + hry - 2, 2, 2, mat('#e05a6a', true)); }
    } else {
      g.ell(cx, hy - 1, hrx + 1, hry + 0.8, p.hair, { y1: F });
      switch (av.hair) {
        case 'dandy': row(F + 1, L, cx + 2); row(F + 2, L, cx - 2); row(F + 1, R - 1, R); break;
        case 'parted_perm':
          row(F + 1, L, cx - 2); row(F + 1, cx + 2, R); row(F + 2, L, cx - 4); row(F + 2, cx + 4, R);
          for (let x = L; x <= R; x += 3) g.set(x, hy - hry - 2, p.hair);
          break;
        case 'straight_bang': case 'bob': row(F + 1, L, R); row(F + 2, L + 1, R - 1); break;
        case 'ponytail': row(F + 1, L, cx - 1); row(F + 1, cx + 3, R); row(F + 2, L, cx - 4); g.rect(cx + hrx, hy - 3, 2, 2, mat('#e05a6a', true)); break;
        default: row(F + 1, L, cx - 3); row(F + 1, cx + 2, R); row(F + 2, L, cx - 4); row(F + 2, cx + 3, R);
      }
      const side = p.long || av.hair === 'bob' ? hry + 1 : 4;
      g.rect(L, F, 2, side, p.hair); g.rect(R - 1, F, 2, side, p.hair);
    }
  }
  if (av.hair === 'beanie_cap') {
    const hat = mat(p.plush ? av.outfitColor : mix(av.outfitColor, -0.05)), band = mat(mix(hat.base, -0.25));
    if (!p.plush) {
      if (back) g.ell(cx, hy, hrx + 0.5, hry + 0.5, p.hair, { y0: F });
      else { g.rect(cx - hrx, F, 1, 4, p.hair); g.rect(cx + hrx - 1, F, 1, 4, p.hair); }
    }
    g.ell(cx, hy - 1, hrx + 1, hry + 1.5, hat, { y1: F - 1 });
    g.rect(L, F - 1, 2 * hrx + 2, 2, band);
    g.ell(cx, hy - hry - 2, 1.6, 1.6, mat('#f7f2e6'));
  }
  if (av.hair === 'master_bandana') {
    const cloth = mat('#b33a2e'), band = mat('#8f2a22');
    if (back) { g.ell(cx, hy, hrx + 0.5, hry + 0.5, p.hair, { y0: F }); g.rect(cx - 1, F + 1, 3, 2, cloth); g.rect(cx, F + 3, 2, 3, cloth); }
    else { g.rect(cx - hrx, F, 1, 4, p.hair); g.rect(cx + hrx - 1, F, 1, 4, p.hair); }
    g.ell(cx, hy - 1, hrx + 1, hry + 0.8, cloth, { y1: F - 1 });
    g.rect(L, F - 1, 2 * hrx + 2, 2, band);
    if (!back) { g.set(cx - 3, F - 3, p.white); g.set(cx + 2, F - 4, p.white); g.set(cx, F - 2, p.white); }
  }

  // 6. 소품과 오른손(뒷모습에서는 몸에 가려 안 보인다)
  if (!back) {
    drawProp(g, av.prop, handR.x, handR.y);
    g.rect(handR.x, handR.y, 3, 2, p.skin);
  } else {
    g.rect(cx + 5, T + armLen + 1 - swing, 3, 2, p.skin);
  }
  return g;
}

// ------------------------------------------------------------------ 옆모습(오른쪽을 본다. 왼쪽은 격자를 뒤집는다)

function buildSide(av, frame, cheers) {
  const g = new Grid(PIXEL.w, PIXEL.h);
  const cx = PIXEL.cx;
  const p = palette(av);
  const { cy: hy, rx: hrx, ry: hry } = HEAD;
  const stride = frame === 1 ? 2 : frame === 3 ? -2 : 0;
  const armDx = frame === 1 ? -1 : frame === 3 ? 1 : 0;
  const F = hy - 3;

  // 1. 머리 뒤로 가는 것
  if (!p.plush) {
    if (p.long) for (let j = 0; j < hry + 6; j++) { const wob = av.hair === 'wave' ? ((j >> 1) % 2) : 0; g.rect(cx - hrx - 1 - wob, hy + j, hrx + 2, 1, p.hair); }
    if (av.hair === 'bob') g.rect(cx - hrx - 1, hy - 2, hrx + 2, hry + 3, p.hair);
    if (av.hair === 'ponytail') { g.ell(cx - hrx - 1, hy + 4, 1.8, 4.5, p.hair); g.rect(cx - hrx - 1, hy - 1, 2, 2, mat('#e05a6a', true)); }
    if (av.hair === 'master_bandana') { g.rect(cx - hrx - 3, hy - 1, 3, 2, mat('#b33a2e')); g.rect(cx - hrx - 3, hy + 1, 2, 3, mat('#b33a2e')); }
  }
  if (av.outfit === 'hoodie') g.ell(cx - 4, T + 1.5, 3, 3, p.accent);

  // 2. 다리(뒤쪽 다리는 조금 어둡게)
  const base = p.legSkin ?? p.pants;
  const backLeg = mat(mix(base, -0.14)), frontLeg = mat(base);
  const bx = cx - 2 - stride, fx = cx - 1 + stride;
  g.rect(bx, LEG_TOP, 3, LEG_H, backLeg); g.rect(bx, SHOE_Y, 4, SHOE_H, mat(mix(p.shoe, -0.1)));
  g.rect(fx, LEG_TOP, 3, LEG_H, frontLeg); g.rect(fx, SHOE_Y, 4, SHOE_H, mat(p.shoe));
  if (av.outfit === 'tracksuit' && !p.plush) g.rect(fx + 1, LEG_TOP, 1, LEG_H, p.white);

  // 3. 몸통
  g.rect(cx - 3, T, 7, TH, p.torso);
  g.set(cx - 3, T, null); g.set(cx + 3, T, null);
  g.rect(cx, T - 1, 2, 2, p.skin);
  const mid = T + (TH >> 1);
  if (p.dress) {
    const skirt = mat(p.oc);
    for (let j = 0; j < 7; j++) { const e = Math.min(3, (j >> 1) + 1); g.rect(cx - 3 - e, LEG_TOP - 1 + j, 7 + e * 2, 1, skirt); }
    g.rect(cx - 3, LEG_TOP - 2, 7, 1, p.accent);
  }
  switch (av.outfit) {
    case 'sweatshirt': g.rect(cx - 3, T + TH - 2, 7, 2, p.accent); break;
    case 'hoodie': g.rect(cx + 1, mid + 1, 3, 3, p.accent); break;
    case 'shirt': g.rect(cx + 2, T, 2, 1, p.white); break;
    case 'cardigan': g.rect(cx + 3, T + 1, 1, TH - 1, p.white); g.rect(cx + 2, T + 1, 1, TH - 1, p.accent); break;
    case 'leather_jacket': g.rect(cx + 3, T + 1, 1, TH - 2, mat(av.outfitColor, true)); g.rect(cx - 3, T + TH - 1, 7, 1, mat('#1c1d22')); break;
    case 'suit': g.rect(cx + 2, T, 2, 2, p.white); g.rect(cx + 3, T + 2, 1, 3, mat('#b23a3a', true)); break;
    case 'apron': g.rect(cx + 1, T + 3, 3, TH - 2, mat('#f6f1e7')); g.rect(cx - 3, T + TH - 3, 4, 1, mat('#f6f1e7', true)); break;
    case 'master': g.rect(cx + 1, T + 3, 3, TH + 3, mat('#d9a441')); g.rect(cx - 3, T + TH - 3, 4, 1, mat('#d9a441', true)); g.rect(cx - 3, T, 3, 4, mat('#f7f2e6')); break;
    default: break;
  }

  // 4. 앞쪽 팔
  let hand;
  if (cheers) {
    g.rect(cx + 1, T - 5, 3, 7, p.armR);
    hand = { x: cx + 2, y: T - 7 };
  } else {
    g.rect(cx - 1 + armDx, T + 1, 3, TH - 1, p.armR);
    if (av.outfit === 'tracksuit') g.rect(cx + armDx, T + 1, 1, TH - 1, p.white);
    if (p.master) g.rect(cx - 1 + armDx, T + 5, 3, TH - 5, p.skin);
    hand = { x: cx + armDx, y: T + TH };
  }

  // 5. 머리
  if (p.plush) g.ell(cx - 1, hy - hry + 1.5, 2.6, 2.6, mat(p.skinBase));
  g.ell(cx, hy, hrx, hry, p.skin);
  const ey = hy + (p.plush ? -1 : 1);
  if (p.plush) {
    g.ell(cx + hrx - 0.5, hy + 3, 2.6, 2, mat('#fff3e4', true));
    g.set(cx + hrx + 1, hy + 2, p.ink);
  } else {
    g.set(cx + hrx, ey + 2, p.skin);   // 코
  }
  if (cheers) g.rect(cx + 2, ey + 1, 2, 1, p.ink);
  else { g.rect(cx + 2, ey, 2, 3, p.ink); g.set(cx + 2, ey, p.white); }
  if (!p.plush) {
    g.rect(cx + 3, ey + 3, 2, 1, mat('#f0a092', true));
    g.set(cx + 4, ey + 4, mat(cheers ? '#a8443c' : '#c97f6a', true));
    if (p.master && av.body !== 'female') g.rect(cx + 3, ey + 3, 3, 1, mat(mix(av.hairColor, -0.1), true));
  }

  // 6. 머리카락·모자
  const hatted = av.hair === 'beanie_cap' || av.hair === 'master_bandana';
  if (!p.plush) {
    const backBottom = hatted ? hy + hry - 2 : p.long || av.hair === 'bob' ? hy + hry : hy + hry - 2;
    g.ell(cx - 0.5, hy, hrx + 1, hry + 0.8, p.hair, { x1: cx - 2, y0: hatted ? F : -1e9, y1: backBottom });   // 뒤통수
    if (!hatted) {
      g.ell(cx, hy - 1, hrx + 1, hry + 0.8, p.hair, { y1: F });
      const front = av.hair === 'straight_bang' || av.hair === 'bob' ? 2 : 1;
      for (let j = 1; j <= front; j++) g.rect(cx - 1, F + j, hrx - j + 1, 1, p.hair);
      if (av.hair === 'parted_perm') for (let x = cx - hrx; x <= cx + hrx; x += 3) g.set(x, hy - hry - 2, p.hair);
      g.rect(cx - 2, F, 2, 4, p.hair);   // 귀 옆머리
    }
  }
  if (av.hair === 'beanie_cap') {
    const hat = mat(p.plush ? av.outfitColor : mix(av.outfitColor, -0.05)), band = mat(mix(hat.base, -0.25));
    g.ell(cx, hy - 1, hrx + 1, hry + 1.5, hat, { y1: F - 1 });
    g.rect(cx - hrx - 1, F - 1, 2 * hrx + 2, 2, band);
    g.ell(cx - 1, hy - hry - 2, 1.6, 1.6, mat('#f7f2e6'));
  }
  if (av.hair === 'master_bandana') {
    g.ell(cx, hy - 1, hrx + 1, hry + 0.8, mat('#b33a2e'), { y1: F - 1 });
    g.rect(cx - hrx - 1, F - 1, 2 * hrx + 2, 2, mat('#8f2a22'));
    g.set(cx + 2, F - 3, p.white); g.set(cx - 2, F - 4, p.white);
  }

  // 7. 소품과 손
  drawProp(g, av.prop, hand.x + 1, hand.y);
  g.rect(hand.x - 1, hand.y, 3, 2, p.skin);
  return g;
}

// ------------------------------------------------------------------ 공개 API

export class PixelComposer {
  constructor(maxEntries = 800) {
    this.cache = new Map();
    this.maxEntries = maxEntries;
  }

  /**
   * @param {{body,hair,hairColor,outfit,outfitColor,prop}} av
   * @param {'down'|'left'|'right'|'up'} dir
   * @param {0|1|2|3|4|'c'} frame 0 서 있기, 1~4 걷기, 'c' 건배
   * @returns {HTMLCanvasElement} PIXEL.w × PIXEL.h
   */
  frame(av, dir, frame) {
    const key = `${av.body}|${av.hair}|${av.hairColor}|${av.outfit}|${av.outfitColor}|${av.prop}|${dir}|${frame}`;
    let cv = this.cache.get(key);
    if (cv) return cv;
    const cheers = frame === 'c';
    const f = cheers ? 0 : frame;
    let grid;
    if (dir === 'left' || dir === 'right') {
      grid = buildSide(av, f, cheers);
      if (dir === 'left') grid = grid.mirrored();
    } else {
      grid = buildFront(av, f, cheers, dir === 'up' && !cheers);
    }
    cv = grid.paint();
    if (this.cache.size >= this.maxEntries) this.cache.clear();
    this.cache.set(key, cv);
    return cv;
  }

  /** 발밑 (0,0) 기준으로 그린다. ctx 의 변환(위치·배율)은 호출자가 잡는다. */
  draw(ctx, av, dir, frame) {
    const cv = this.frame(av, dir, frame);
    const s = PIXEL.scale;
    const smooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(cv, -PIXEL.cx * s, -PIXEL.feetY * s, PIXEL.w * s, PIXEL.h * s);
    ctx.imageSmoothingEnabled = smooth;
  }
}
