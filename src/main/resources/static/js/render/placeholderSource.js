// 캔버스 도형으로 그리는 임시 파츠(라그나로크풍 3등신 SD 실루엣).
// SpriteSheetSource 에 해당 파츠가 등록되면 이 코드는 그 파츠에 대해 더 이상 호출되지 않는다.
// 좌표: 발밑(0,0), 머리 중심(0,-58) r≈17, 몸통 -44~-20, 다리 -22~0.

const SKIN = '#f7d7bd';
const SKIN_SHADE = '#ecbfa0';
const INK = '#3a2a22';
const HEAD = { x: 0, y: -58, r: 17 };

export class PlaceholderSource {
  ready() { return true; }

  draw(ctx, ref, partId, avatar, pose) {
    const painter = PAINTERS[ref.slot]?.[ref.layer];
    if (!painter) return false;
    ctx.save();
    painter(ctx, partId, avatar, pose);
    ctx.restore();
    return true;
  }
}

// ------------------------------------------------------------------ 공용 계산

const isPlush = (av) => av.body === 'plush';
const side = (pose) => (pose.dir === 'left' ? -1 : pose.dir === 'right' ? 1 : 0);
const swing = (pose) => (pose.anim === 'walk' ? Math.sin(pose.t * 16) : 0);

/** 손 위치(외곽 손 = 소품 드는 손). 옷 팔 레이어와 소품 레이어가 같은 값을 쓴다. */
export function hands(pose) {
  const s = side(pose);
  const w = swing(pose) * 4;
  const cheers = pose.anim === 'cheers';
  const lift = cheers ? Math.sin(Math.min(1, pose.t * 4) * Math.PI / 2) : 0;
  if (s !== 0) {
    const shoulder = { x: s * 1, y: -40 };
    const idle = { x: s * 3 + w * 1.5, y: -25 };
    const up = { x: s * 13, y: -64 };
    return { shoulders: [shoulder], hands: [lerpPt(idle, up, lift)], main: 0 };
  }
  const L = { x: -15, y: -25 + w };
  const R = lerpPt({ x: 15, y: -25 - w }, { x: 16, y: -66 }, lift);
  return { shoulders: [{ x: -11, y: -40 }, { x: 11, y: -40 }], hands: [L, R], main: 1 };
}

function lerpPt(a, b, t) {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

export function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const f = (c) => Math.round(amt < 0 ? c * (1 + amt) : c + (255 - c) * amt);
  r = f(r); g = f(g); b = f(b);
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
}

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function fillStroke(ctx, fill, stroke = INK, lw = 1.2) {
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = lw;
  ctx.strokeStyle = stroke;
  ctx.stroke();
}

function pantsColor(av) {
  switch (av.outfit) {
    case 'dress': return null;
    case 'suit': return shade(av.outfitColor, -0.35);
    case 'tracksuit': return shade(av.outfitColor, -0.15);
    case 'leather_jacket': return '#25272d';
    case 'apron': return '#4a3a30';
    default: return '#3d4f6e';
  }
}

// ------------------------------------------------------------------ 몸

function bodyBase(ctx, id, av, pose) {
  const w = swing(pose);
  const s = side(pose);
  if (isPlush(av)) {
    const fur = av.hairColor;
    for (const dx of [-6, 6]) {
      ctx.beginPath();
      ctx.ellipse(dx + (s ? w * 3 * Math.sign(dx) : 0), -5 - Math.max(0, w * Math.sign(dx)) * 2, 6, 5, 0, 0, Math.PI * 2);
      fillStroke(ctx, shade(fur, 0.15));
    }
    return;
  }
  const pants = pantsColor(av);
  const legs = s !== 0 ? [-2 + w * 4, 2 - w * 4] : [-5, 5];
  legs.forEach((lx, i) => {
    const lift = s === 0 ? Math.max(0, (i ? -w : w)) * 3 : 0;
    rr(ctx, lx - 3.5, -22, 7, 20 - lift, 2);
    fillStroke(ctx, pants || SKIN);
    ctx.beginPath();
    ctx.ellipse(lx + s * 1.5, -2 - lift, 4.5, 2.6, 0, 0, Math.PI * 2);
    fillStroke(ctx, '#2b2220');
  });
}

function bodyHead(ctx, id, av, pose) {
  const s = side(pose);
  const fx = s * 6;
  if (isPlush(av)) {
    const fur = shade(av.hairColor, 0.15);
    for (const ex of [-12, 12]) {
      ctx.beginPath();
      ctx.arc(ex + s * 3, -72, 6, 0, Math.PI * 2);
      fillStroke(ctx, fur);
      ctx.beginPath();
      ctx.arc(ex + s * 3, -72, 3, 0, Math.PI * 2);
      ctx.fillStyle = '#f2a7b5';
      ctx.fill();
    }
    ctx.beginPath();
    ctx.ellipse(0, -58, 18, 16, 0, 0, Math.PI * 2);
    fillStroke(ctx, fur);
    if (pose.dir === 'up') return;
    ctx.beginPath();
    ctx.ellipse(fx, -52, 7, 5, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#fff3e4';
    ctx.fill();
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(fx, -54, 2.2, 1.6, 0, 0, Math.PI * 2);
    ctx.fill();
    drawEyes(ctx, pose, fx, -59);
    return;
  }
  // 목
  rr(ctx, -3, -45, 6, 5, 1);
  ctx.fillStyle = SKIN_SHADE;
  ctx.fill();
  // 머리
  ctx.beginPath();
  ctx.arc(HEAD.x, HEAD.y, HEAD.r, 0, Math.PI * 2);
  fillStroke(ctx, SKIN);
  if (pose.dir === 'up') return;
  // 귀
  const ears = s === 0 ? [-17, 17] : [-s * 4];
  for (const ex of ears) {
    ctx.beginPath();
    ctx.ellipse(ex, -56, 3, 4, 0, 0, Math.PI * 2);
    fillStroke(ctx, SKIN);
  }
  drawEyes(ctx, pose, fx, -56);
  // 볼터치
  ctx.fillStyle = 'rgba(240,120,120,0.35)';
  const cheeks = s === 0 ? [-10, 10] : [fx + s * 2];
  for (const cx of cheeks) {
    ctx.beginPath();
    ctx.ellipse(cx, -50, 3.5, 2, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // 입
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  if (pose.anim === 'cheers') {
    ctx.arc(fx, -48, 3, 0, Math.PI);
    ctx.fillStyle = '#a8443c';
    ctx.fill();
  } else {
    ctx.arc(fx, -49, 2.2, 0.15 * Math.PI, 0.85 * Math.PI);
  }
  ctx.stroke();
  if (av.body === 'female' && s === 0) {
    ctx.beginPath();
    ctx.moveTo(-9, -59); ctx.lineTo(-10.5, -60.5);
    ctx.moveTo(9, -59); ctx.lineTo(10.5, -60.5);
    ctx.stroke();
  }
}

function drawEyes(ctx, pose, fx, y) {
  const s = side(pose);
  const blink = (pose.t % 4) > 3.85;
  const xs = s === 0 ? [fx - 6, fx + 6] : [fx + s * 1];
  ctx.fillStyle = INK;
  for (const ex of xs) {
    ctx.beginPath();
    if (blink || pose.anim === 'cheers') {
      ctx.ellipse(ex, y, 2.4, 0.7, 0, 0, Math.PI * 2);
    } else {
      ctx.ellipse(ex, y, 2, 2.8, 0, 0, Math.PI * 2);
    }
    ctx.fill();
    if (!blink && pose.anim !== 'cheers') {
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(ex + 0.7, y - 1, 0.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = INK;
    }
  }
}

// ------------------------------------------------------------------ 옷

function outfitBase(ctx, id, av, pose) {
  const c = av.outfitColor;
  const dark = shade(c, -0.25);
  const s = side(pose);
  const back = pose.dir === 'up';
  const h = hands(pose);
  let sleeve = c;
  let torso = c;
  if (id === 'apron') { sleeve = '#7a5a44'; torso = '#7a5a44'; }
  if (id === 'leather_jacket') { sleeve = shade(c, -0.55); torso = sleeve; }

  // 뒤쪽 팔(정면에선 양팔, 옆모습은 한 팔)
  const drawArm = (i) => {
    const sh = h.shoulders[i];
    const hd = h.hands[i];
    ctx.lineCap = 'round';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 8.4;
    ctx.beginPath(); ctx.moveTo(sh.x, sh.y); ctx.lineTo(hd.x, hd.y); ctx.stroke();
    ctx.strokeStyle = sleeve;
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(sh.x, sh.y); ctx.lineTo(hd.x, hd.y); ctx.stroke();
    if (id === 'tracksuit') {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.moveTo(sh.x, sh.y); ctx.lineTo(hd.x, hd.y); ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(hd.x, hd.y, 3.6, 0, Math.PI * 2);
    fillStroke(ctx, SKIN);
  };

  // 몸통
  const plush = isPlush(av);
  const tw = s !== 0 ? 18 : plush ? 28 : 24;
  if (plush) {
    ctx.beginPath();
    ctx.ellipse(0, -30, tw / 2, 14, 0, 0, Math.PI * 2);
  } else {
    rr(ctx, -tw / 2, -44, tw, 24, [7, 7, 3, 3]);
  }
  fillStroke(ctx, torso);

  if (id === 'dress' && !plush) {
    ctx.beginPath();
    ctx.moveTo(-tw / 2 + 1, -26);
    ctx.lineTo(-tw / 2 - 5, -9);
    ctx.quadraticCurveTo(0, -5, tw / 2 + 5, -9);
    ctx.lineTo(tw / 2 - 1, -26);
    ctx.closePath();
    fillStroke(ctx, c);
    ctx.strokeStyle = dark;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-tw / 2, -28); ctx.lineTo(tw / 2, -28); ctx.stroke();
  }

  if (!back) {
    drawOutfitDetails(ctx, id, c, dark, s, tw, plush);
  } else if (id === 'hoodie') {
    rr(ctx, -9, -46, 18, 10, 5);
    fillStroke(ctx, dark);
  }

  h.hands.forEach((_, i) => drawArm(i));
}

function drawOutfitDetails(ctx, id, c, dark, s, tw, plush) {
  const top = plush ? -42 : -44;
  ctx.lineWidth = 1;
  switch (id) {
    case 'sweatshirt':
      ctx.fillStyle = dark;
      ctx.fillRect(-tw / 2 + 1, -23, tw - 2, 3);
      ctx.beginPath(); ctx.arc(0, top, 5, 0, Math.PI); ctx.strokeStyle = dark; ctx.stroke();
      break;
    case 'hoodie':
      if (s === 0) {
        ctx.beginPath(); ctx.arc(0, top + 1, 8, 0, Math.PI); fillStroke(ctx, dark);
        ctx.strokeStyle = '#f5f0e6'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(-3, top + 6); ctx.lineTo(-3, top + 13);
        ctx.moveTo(3, top + 6); ctx.lineTo(3, top + 13); ctx.stroke();
        rr(ctx, -7, -29, 14, 6, 2); ctx.strokeStyle = dark; ctx.stroke();
      }
      break;
    case 'shirt':
      ctx.fillStyle = shade(c, 0.5);
      ctx.beginPath(); ctx.moveTo(-6, top); ctx.lineTo(0, top + 6); ctx.lineTo(6, top); ctx.closePath(); ctx.fill();
      ctx.fillStyle = dark;
      for (const y of [-36, -31, -26]) { ctx.beginPath(); ctx.arc(s * 3, y, 0.9, 0, Math.PI * 2); ctx.fill(); }
      break;
    case 'cardigan':
      ctx.fillStyle = '#f4efe6';
      ctx.fillRect(-4 + s * 3, top + 1, 8, 22);
      ctx.fillStyle = dark;
      for (const y of [-37, -31, -25]) { ctx.beginPath(); ctx.arc(5 + s * 3, y, 1, 0, Math.PI * 2); ctx.fill(); }
      break;
    case 'leather_jacket': {
      const lth = shade(c, -0.55);
      ctx.fillStyle = shade(lth, 0.25);
      ctx.beginPath(); ctx.moveTo(-8, top); ctx.lineTo(-2, top + 10); ctx.lineTo(-9, top + 6); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(8, top); ctx.lineTo(2, top + 10); ctx.lineTo(9, top + 6); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#c9c9c9'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(1 + s * 3, top + 8); ctx.lineTo(1 + s * 3, -21); ctx.stroke();
      ctx.fillStyle = c; ctx.fillRect(-3 + s * 3, top + 1, 4, 6);
      break;
    }
    case 'tracksuit':
      ctx.strokeStyle = '#f5f5f5'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(s * 3, top + 2); ctx.lineTo(s * 3, -21); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-5, top); ctx.lineTo(0, top + 3); ctx.lineTo(5, top); ctx.stroke();
      break;
    case 'dress':
      ctx.beginPath(); ctx.arc(0, top, 5, 0, Math.PI); ctx.fillStyle = SKIN; ctx.fill();
      break;
    case 'suit':
      ctx.fillStyle = '#f6f6f2';
      ctx.beginPath(); ctx.moveTo(-6 + s * 3, top); ctx.lineTo(s * 3, top + 14); ctx.lineTo(6 + s * 3, top); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#b23a3a';
      ctx.beginPath(); ctx.moveTo(-1.5 + s * 3, top + 2); ctx.lineTo(1.5 + s * 3, top + 2); ctx.lineTo(2 + s * 3, top + 13);
      ctx.lineTo(s * 3, top + 15); ctx.lineTo(-2 + s * 3, top + 13); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = shade(c, -0.4);
      ctx.beginPath(); ctx.moveTo(-6 + s * 3, top); ctx.lineTo(s * 3, top + 14); ctx.lineTo(6 + s * 3, top); ctx.stroke();
      break;
    case 'apron':
      rr(ctx, -9 + s * 2, top + 6, 18, 22, 3);
      fillStroke(ctx, '#f6f1e7');
      ctx.strokeStyle = '#f6f1e7'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-6, top + 6); ctx.lineTo(-4, top); ctx.moveTo(6, top + 6); ctx.lineTo(4, top); ctx.stroke();
      rr(ctx, -5 + s * 2, -30, 10, 5, 1); ctx.strokeStyle = '#d7c9b0'; ctx.lineWidth = 1; ctx.stroke();
      break;
    default:
      break;
  }
}

// ------------------------------------------------------------------ 머리카락

const LONG_BACK = { long_straight: -30, wave: -32, bob: -46, straight_bang: -45, ponytail: null };

function hairBack(ctx, id, av, pose) {
  const c = av.hairColor;
  const up = pose.dir === 'up';
  if (isPlush(av)) return;
  if (id === 'beanie_cap') {
    if (up) {
      ctx.beginPath(); ctx.arc(0, -58, 18, 0, Math.PI * 2); fillStroke(ctx, '#2b2220');
    }
    return;
  }
  const bottom = LONG_BACK[id];
  if (bottom) {
    ctx.beginPath();
    ctx.moveTo(-19, -60);
    if (id === 'wave') {
      ctx.lineTo(-20, -46);
      ctx.quadraticCurveTo(-24, -40, -19, bottom - 4);
      ctx.quadraticCurveTo(-14, bottom + 2, -8, bottom);
      ctx.quadraticCurveTo(0, bottom + 3, 8, bottom);
      ctx.quadraticCurveTo(14, bottom + 2, 19, bottom - 4);
      ctx.quadraticCurveTo(24, -40, 20, -46);
    } else {
      ctx.lineTo(-19, bottom);
      ctx.quadraticCurveTo(0, bottom + 4, 19, bottom);
    }
    ctx.lineTo(19, -60);
    ctx.arc(0, -60, 19, 0, Math.PI, true);
    ctx.closePath();
    fillStroke(ctx, shade(c, up ? 0 : -0.12));
  }
  if (id === 'ponytail') {
    const sway = Math.sin(pose.t * (pose.anim === 'walk' ? 10 : 2)) * (pose.anim === 'walk' ? 4 : 1.5);
    const s = side(pose);
    const bx = up ? 0 : s === 0 ? 14 : -s * 16;
    ctx.beginPath();
    ctx.moveTo(bx - 4, -70);
    ctx.quadraticCurveTo(bx + 10 + sway, -60, bx + 4 + sway, -40);
    ctx.quadraticCurveTo(bx - 2 + sway, -52, bx - 4, -70);
    fillStroke(ctx, shade(c, -0.08));
  }
  if (up) {
    // 뒷모습: 머리 전체를 덮는다
    ctx.beginPath();
    ctx.arc(0, -59, 18.5, 0, Math.PI * 2);
    fillStroke(ctx, c);
    ctx.strokeStyle = shade(c, -0.25);
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, -77); ctx.quadraticCurveTo(-3, -62, 0, -44); ctx.stroke();
    if (id === 'ponytail') {
      ctx.fillStyle = '#e05a6a';
      ctx.beginPath(); ctx.arc(0, -66, 2.5, 0, Math.PI * 2); ctx.fill();
    }
  }
}

function hairFront(ctx, id, av, pose) {
  const c = av.hairColor;
  const s = side(pose);
  if (id === 'beanie_cap') {
    drawBeanie(ctx, c, pose, isPlush(av));
    return;
  }
  if (isPlush(av) || pose.dir === 'up') return;

  const dark = shade(c, -0.22);
  ctx.beginPath();
  // 기본 정수리 캡
  ctx.arc(0, -60, 18.5, Math.PI * 1.02, Math.PI * 1.98);
  switch (id) {
    case 'dandy':
      ctx.lineTo(18, -60);
      ctx.quadraticCurveTo(8, -70, -4, -63);
      ctx.quadraticCurveTo(-12, -62, -18, -56);
      break;
    case 'parted_perm':
      ctx.lineTo(18, -58);
      for (let x = 14; x >= -14; x -= 7) ctx.quadraticCurveTo(x + 3.5, -60, x, -64);
      ctx.lineTo(-18, -58);
      break;
    case 'straight_bang':
      ctx.lineTo(18, -56);
      ctx.lineTo(15, -62);
      ctx.lineTo(-15, -62);
      ctx.lineTo(-18, -56);
      break;
    case 'bob':
      ctx.lineTo(19, -46);
      ctx.lineTo(14, -46);
      ctx.lineTo(13, -62);
      ctx.quadraticCurveTo(0, -60, -13, -62);
      ctx.lineTo(-14, -46);
      ctx.lineTo(-19, -46);
      break;
    case 'long_straight':
    case 'wave':
      ctx.lineTo(19, -40);
      ctx.lineTo(14, -42);
      ctx.lineTo(12, -64);
      ctx.quadraticCurveTo(4, -70, 0, -74);
      ctx.quadraticCurveTo(-4, -70, -12, -64);
      ctx.lineTo(-14, -42);
      ctx.lineTo(-19, -40);
      break;
    case 'ponytail':
    default:
      ctx.lineTo(18, -58);
      ctx.quadraticCurveTo(6, -62, 2, -70);
      ctx.quadraticCurveTo(-6, -62, -18, -60);
      break;
  }
  ctx.closePath();
  ctx.save();
  if (s !== 0) ctx.translate(s * 1.5, 0);
  fillStroke(ctx, c);
  ctx.restore();

  // 옆모습: 머리 뒤쪽 절반 덮기
  if (s !== 0) {
    ctx.beginPath();
    ctx.arc(0, -59, 18.5, Math.PI / 2 + (s > 0 ? 0 : Math.PI), Math.PI * 1.5 + (s > 0 ? 0 : Math.PI));
    ctx.closePath();
    fillStroke(ctx, c);
  }
  // 하이라이트
  ctx.strokeStyle = shade(c, 0.35);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(-4 + s * 3, -66, 9, Math.PI * 1.15, Math.PI * 1.45);
  ctx.stroke();
  if (id === 'ponytail' && s === 0) {
    ctx.fillStyle = '#e05a6a';
    ctx.beginPath(); ctx.arc(14, -70, 2.5, 0, Math.PI * 2); ctx.fill();
  }
  void dark;
}

function drawBeanie(ctx, c, pose, plush) {
  const y = plush ? -64 : -62;
  if (!plush && pose.dir !== 'up') {
    // 옆머리
    ctx.fillStyle = '#2b2220';
    ctx.fillRect(-18, -62, 4, 10);
    ctx.fillRect(14, -62, 4, 10);
  }
  ctx.beginPath();
  ctx.arc(0, y, 19, Math.PI, Math.PI * 2);
  ctx.closePath();
  fillStroke(ctx, c);
  rr(ctx, -20, y - 3, 40, 7, 3);
  fillStroke(ctx, shade(c, -0.2));
  ctx.strokeStyle = shade(c, -0.3);
  ctx.lineWidth = 1;
  for (let x = -15; x <= 15; x += 5) {
    ctx.beginPath(); ctx.moveTo(x, y - 2); ctx.lineTo(x, y + 3); ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(0, y - 20, 4, 0, Math.PI * 2);
  fillStroke(ctx, '#f4efe6');
}

// ------------------------------------------------------------------ 소품

function propBase(ctx, id, av, pose) {
  const h = hands(pose);
  const p = h.hands[h.main];
  ctx.translate(p.x, p.y);
  switch (id) {
    case 'beer':
      rr(ctx, -3, -14, 11, 15, 2);
      fillStroke(ctx, 'rgba(242,178,51,0.95)');
      rr(ctx, -4, -17, 13, 5, 3);
      fillStroke(ctx, '#fffaf0');
      ctx.beginPath();
      ctx.arc(9, -6, 4, -Math.PI / 2, Math.PI / 2);
      ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(-1, -11); ctx.lineTo(-1, -2); ctx.stroke();
      break;
    case 'soju':
      ctx.beginPath();
      ctx.moveTo(-3, -8); ctx.lineTo(4, -8); ctx.lineTo(3, -1); ctx.lineTo(-2, -1); ctx.closePath();
      fillStroke(ctx, 'rgba(220,240,255,0.9)');
      ctx.fillStyle = 'rgba(200,235,255,1)';
      ctx.fillRect(-2, -5, 5, 3);
      break;
    case 'highball':
      rr(ctx, -3, -18, 8, 19, 1.5);
      fillStroke(ctx, 'rgba(244,222,140,0.9)');
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fillRect(-1.5, -14, 3, 3);
      ctx.fillRect(1, -9, 3, 3);
      ctx.beginPath(); ctx.arc(4, -18, 3, 0, Math.PI * 2);
      fillStroke(ctx, '#f4d03f');
      break;
    case 'plate':
      ctx.beginPath(); ctx.ellipse(2, -2, 10, 3.5, 0, 0, Math.PI * 2);
      fillStroke(ctx, '#f8f4ec');
      ctx.beginPath(); ctx.ellipse(2, -4, 6, 3, 0, 0, Math.PI * 2);
      fillStroke(ctx, '#d1793b');
      break;
    default:
      break;
  }
}

const PAINTERS = {
  body: { base: bodyBase, head: bodyHead },
  outfit: { base: outfitBase },
  hair: { back: hairBack, front: hairFront },
  prop: { base: propBase },
};
