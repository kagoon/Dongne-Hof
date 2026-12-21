// 공간 배경(홀 / 프라이빗 룸). 정적 요소는 오프스크린 캔버스에 한 번만 그려 캐싱한다.
// 추후 배경 PNG 로 교체 시 buildBackground() 에서 이미지를 그리도록 바꾸면 된다.

// 가구 배치(스탠딩 바). 그림과 길 찾기가 같은 값을 쓴다(서버 cloudflare/src/util.js 의 TABLES 와도 같아야 한다).
// 좌표는 테이블 기둥이 바닥에 닿는 점. 상판은 그보다 TABLE_H 만큼 위에 떠 있다.
// 4인 테이블 7개(28석). 정원 30명 가운데 나머지는 카운터 앞이나 테이블 곁에 선다.
const HALL_TABLES = [[235, 440], [480, 455], [725, 440], [970, 455], [355, 650], [600, 665], [845, 650]];
const HALL_SPOTS = [[-50, 2], [50, 2], [-30, 26], [30, 26], [-28, -22], [28, -22]];     // 테이블 둘레에 서는 자리
const ROOM_TABLE = [320, 300];
const ROOM_SPOTS = [[-70, -24], [0, -24], [70, -24], [-70, 30], [0, 30], [70, 30]];
const TABLE_H = 38;
// 앉는 테이블: 낮은 나무 테이블 양옆에 스툴 하나씩. 앉는 그림이 없는 캐릭터는 앞뒤에 서서 낀다.
const SIT_TABLES = new Set([0, 1, 2, 3, 4, 5, 6]);
const SIT_TOP = 58;                                    // 낮은 테이블 상판 높이
// 네모 테이블 양옆에 둘씩 마주 앉는다(안쪽·바깥쪽). 나머지는 앉는 그림이 없는 캐릭터가 서는 자리.
const SIT_SPOTS = [[-60, -9, -1], [60, -9, 1], [-70, 12, -1], [70, 12, 1], [-22, -28], [22, -28], [-22, 32], [22, 32]];   // 셋째 값: 스툴(-1 왼쪽, 1 오른쪽)
// 가구 그림은 캐릭터와 같은 배율(0.5)로, 바닥 기준점을 맞춰 그린다
const FURN_SCALE = 0.5, FURN_AX = 95.3, FURN_AY = 231.3;
const FURN = {};
if (typeof Image !== 'undefined') {
  for (const name of ['table', 'stool-back', 'stool-front']) {
    FURN[name] = new Image();
    FURN[name].src = `assets/furniture/${name}.webp`;
  }
}
function furniture(g, name, x, y, flip = false) {
  const img = FURN[name];
  if (!img?.complete || !img.naturalWidth) return false;
  g.save();
  g.translate(x, y);
  g.scale(flip ? -FURN_SCALE : FURN_SCALE, FURN_SCALE);
  g.drawImage(img, -FURN_AX, -FURN_AY);
  g.restore();
  return true;
}

const WOOD = '#5a3b26';
const WOOD_DARK = '#3d2718';
const WARM = '#ffb35c';

export class Scene {
  constructor(kind, width, height) {
    this.kind = kind;           // 'HALL' | 'PRIVATE'
    this.width = width;
    this.height = height;
    this.bg = null;
    this.fg = null;
    this.door = kind === 'HALL' ? { x: 1120, y: 330, w: 70, h: 150 } : null;
    // 나가는 문(왼쪽 벽): 홀에서는 가게 밖으로, 별실에서는 홀로. 화면 아래쪽은 채팅 바에 가려서 쓰지 않는다.
    this.exit = kind === 'HALL' ? { x: 10, y: 330, w: 70, h: 150 } : { x: 8, y: 196, w: 46, h: 118 };
    // 걸어서 통과할 수 없는 테이블 밑동(타원)과 그 둘레에 서는 자리
    this.tables = kind === 'HALL'
      ? HALL_TABLES.map(([x, y], i) => (SIT_TABLES.has(i)
        ? { x, y, rx: 44, ry: 15, i, sit: true, top: SIT_TOP, seats: SIT_SPOTS.map(([dx, dy, side]) => ({ x: x + dx, y: y + dy, side: side ?? 0 })) }
        : { x, y, rx: 34, ry: 18, i, seats: HALL_SPOTS.map(([dx, dy]) => ({ x: x + dx, y: y + dy })) }))
      : [{ x: ROOM_TABLE[0], y: ROOM_TABLE[1], rx: 100, ry: 20, i: 0, seats: ROOM_SPOTS.map(([dx, dy]) => ({ x: ROOM_TABLE[0] + dx, y: ROOM_TABLE[1] + dy })) }];
    this.counterZone = kind === 'HALL' ? { x: 250, y: 150, w: 700, h: 130 } : null;
    this.counterSpot = kind === 'HALL' ? { x: 600, y: 236 } : null;
    this.lanterns = kind === 'HALL'
      ? [[150, 70], [282, 60], [918, 60], [1050, 70]]
      : [[320, 60]];
  }

  build(dpr) {
    this.bg = offscreen(this.width, this.height, dpr, (g) =>
      this.kind === 'HALL' ? drawHall(g, this) : drawRoom(g, this));
    this.fg = this.kind === 'HALL'
      ? offscreen(this.width, this.height, dpr, (g) => drawCounterFront(g))
      : null;
  }

  /** 문 클릭 판정 */
  hitDoor(x, y) {
    const d = this.door;
    return !!d && x >= d.x - 20 && x <= d.x + d.w && y >= d.y && y <= d.y + d.h + 60;
  }

  hitExit(x, y) {
    const e = this.exit;
    return x >= e.x && x <= e.x + e.w + 20 && y >= e.y && y <= e.y + e.h + 60;
  }

  /** 나가는 문 앞에 서는 자리 */
  exitSpot() {
    return { x: this.exit.x + this.exit.w + 30, y: this.exit.y + this.exit.h + 20 };
  }

  /** 테이블 상판 그리기. 캐릭터와 함께 y 순서로 정렬해 부른다(t.y 가 정렬 기준). */
  drawTable(ctx, t) {
    if (t.sit) { if (!furniture(ctx, 'table', t.x, t.y)) standingTable(ctx, t.x, t.y, t.i); }
    else if (this.kind === 'HALL') standingTable(ctx, t.x, t.y, t.i);
    else longTable(ctx, t.x, t.y);
  }

  /** 스툴 한 조각(part: 'back' 은 앉은 사람 뒤, 'front' 는 앞). 오른쪽 자리는 좌우를 뒤집는다. */
  drawStool(ctx, seat, part) {
    furniture(ctx, `stool-${part}`, seat.x, seat.y, seat.side > 0);
  }

  /** 이 자리가 스툴이면 그 자리(아니면 null) */
  stoolAt(x, y) {
    for (const t of this.tables) {
      if (!t.sit) continue;
      const s = t.seats.find((q) => q.side && Math.abs(q.x - x) < 3 && Math.abs(q.y - y) < 3);
      if (s) return s;
    }
    return null;
  }

  /** 이 점이 들어 있는 테이블(없으면 null) */
  tableAt(x, y, pad = 0) {
    return this.tables.find((t) => ((x - t.x) / (t.rx + pad)) ** 2 + ((y - t.y) / (t.ry + pad)) ** 2 < 1) ?? null;
  }

  /** 누른 곳이 테이블(밑동이나 떠 있는 상판)이면 그 테이블 */
  tableHit(x, y) {
    return this.tableAt(x, y)
      ?? this.tables.find((t) => ((x - t.x) / (t.rx + 10)) ** 2 + ((y - (t.y - (t.top ?? TABLE_H))) / (t.ry + 6)) ** 2 < 1)
      // 스툴을 눌러도 그 테이블로 친다
      ?? this.tables.find((t) => t.sit && t.seats.some((s) => s.side && Math.abs(x - s.x) < 20 && y > s.y - 36 && y < s.y + 8)) ?? null;
  }

  /**
   * from → to 로 가는 길. 테이블을 가로지르면 옆으로 돌아가는 경유점을 넣는다.
   * @returns {Array<{x:number,y:number}>} 차례로 걸어갈 점들(마지막이 목적지)
   */
  route(from, to, depth = 0) {
    if (depth > 6) return [to];
    let hit = null, hitT = Infinity;
    for (const t of this.tables) {
      // 타원을 단위원으로 펴서 선분과 중심 사이의 거리를 잰다
      const ax = (from.x - t.x) / t.rx, ay = (from.y - t.y) / t.ry;
      const bx = (to.x - t.x) / t.rx, by = (to.y - t.y) / t.ry;
      const dx = bx - ax, dy = by - ay;
      const len2 = dx * dx + dy * dy;
      if (len2 < 1e-6) continue;
      const k = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
      const px = ax + dx * k, py = ay + dy * k;
      if (px * px + py * py < 0.96 && k > 0.02 && k < 0.98 && k < hitT) { hit = { t, px, py, dx, dy }; hitT = k; }
    }
    if (!hit) return [to];
    // 선분에서 가장 가까운 점 쪽(더 짧게 도는 쪽)으로 테이블 가장자리 밖에 경유점을 둔다
    let nx = hit.px, ny = hit.py;
    let n = Math.hypot(nx, ny);
    if (n < 0.05) { nx = -hit.dy; ny = hit.dx; n = Math.hypot(nx, ny); }
    const via = { x: hit.t.x + (nx / n) * hit.t.rx * 1.22, y: hit.t.y + (ny / n) * hit.t.ry * 1.3 };
    return [...this.route(from, via, depth + 1), ...this.route(via, to, depth + 1)];
  }

  hitCounter(x, y) {
    const c = this.counterZone;
    return !!c && x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h;
  }

  drawBackground(ctx) {
    ctx.drawImage(this.bg, 0, 0, this.width, this.height);
  }

  drawForeground(ctx) {
    if (this.fg) ctx.drawImage(this.fg, 0, 0, this.width, this.height);
  }

  /** 등불 일렁임 + 비네팅(매 프레임) */
  drawLighting(ctx, t) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const [lx, ly] of this.lanterns) {
      const flick = 0.85 + Math.sin(t * 3 + lx) * 0.05 + Math.sin(t * 7.3 + ly) * 0.03;
      const g = ctx.createRadialGradient(lx, ly + 40, 10, lx, ly + 80, 320 * flick);
      g.addColorStop(0, 'rgba(255,170,80,0.20)');
      g.addColorStop(1, 'rgba(255,140,60,0)');
      ctx.fillStyle = g;
      ctx.fillRect(lx - 340, ly - 200, 680, 700);
    }
    ctx.restore();
    const v = ctx.createRadialGradient(this.width / 2, this.height / 2, this.height * 0.3,
      this.width / 2, this.height / 2, this.width * 0.75);
    v.addColorStop(0, 'rgba(10,5,20,0)');
    v.addColorStop(1, 'rgba(10,5,20,0.55)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, this.width, this.height);
  }
}

function offscreen(w, h, dpr, paint) {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * dpr);
  c.height = Math.ceil(h * dpr);
  const g = c.getContext('2d');
  g.scale(dpr, dpr);
  paint(g);
  return c;
}

function floorBoards(g, x, y, w, h, base) {
  g.fillStyle = base;
  g.fillRect(x, y, w, h);
  for (let yy = y; yy < y + h; yy += 28) {
    g.fillStyle = (yy / 28) % 2 ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.03)';
    g.fillRect(x, yy, w, 28);
    g.strokeStyle = 'rgba(0,0,0,0.18)';
    g.beginPath(); g.moveTo(x, yy); g.lineTo(x + w, yy); g.stroke();
    const off = ((yy / 28) % 3) * 90;
    for (let xx = x + off; xx < x + w; xx += 270) {
      g.beginPath(); g.moveTo(xx, yy); g.lineTo(xx, yy + 28); g.stroke();
    }
  }
}

function lantern(g, x, y, label) {
  g.strokeStyle = '#222'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(x, 0); g.lineTo(x, y - 30); g.stroke();
  const grad = g.createRadialGradient(x, y, 4, x, y, 30);
  grad.addColorStop(0, '#ffdc9a'); grad.addColorStop(0.5, '#e8553f'); grad.addColorStop(1, '#9e2a22');
  g.fillStyle = grad;
  g.beginPath(); g.ellipse(x, y, 22, 30, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#1d1d1d';
  g.fillRect(x - 14, y - 32, 28, 5); g.fillRect(x - 14, y + 27, 28, 5);
  g.strokeStyle = 'rgba(80,20,10,0.45)'; g.lineWidth = 1;
  for (const dy of [-18, -6, 6, 18]) { g.beginPath(); g.ellipse(x, y + dy, 21, 3, 0, 0, Math.PI); g.stroke(); }
  if (label) {
    g.fillStyle = '#1d1010';
    g.font = 'bold 15px "Noto Serif KR", serif';
    g.textAlign = 'center';
    g.fillText(label, x, y + 6);
  }
}

/** 바닥에 깔리는 부분: 테이블 그림자(배경에 한 번만 그린다) */
function tableShadow(g, x, y, rx, ry = rx * 0.36) {
  g.fillStyle = 'rgba(0,0,0,0.3)';
  g.beginPath(); g.ellipse(x, y + 5, rx, ry, 0, 0, Math.PI * 2); g.fill();
}

function mug(g, x, y) {
  g.fillStyle = '#f0b033'; g.fillRect(x - 4, y - 11, 8, 11);
  g.fillStyle = '#fffaf0'; g.fillRect(x - 5, y - 14, 10, 4);
  g.strokeStyle = '#5a3312'; g.lineWidth = 1; g.strokeRect(x - 4, y - 11, 8, 11);
  g.beginPath(); g.arc(x + 5, y - 6, 3, -Math.PI / 2, Math.PI / 2); g.stroke();
}

function snack(g, x, y) {
  g.fillStyle = '#f6efe0'; g.beginPath(); g.ellipse(x, y, 9, 4, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#b9a686'; g.lineWidth = 1; g.stroke();
  g.fillStyle = '#d98a1e'; g.beginPath(); g.ellipse(x, y - 2, 5, 2.5, 0, 0, Math.PI * 2); g.fill();
}

/**
 * 스탠딩 테이블(높은 원형). 캐릭터와 y 순서를 맞춰 매 프레임 그린다:
 * 뒤에 선 사람은 상판에 허리 아래가 가려지고, 앞에 선 사람은 테이블을 가린다.
 */
function standingTable(g, x, y, i = 0) {
  const top = y - TABLE_H;
  g.fillStyle = '#3a2a22';                                   // 받침
  g.beginPath(); g.ellipse(x, y, 20, 8, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#4a3a30'; g.fillRect(x - 4, top, 8, TABLE_H);   // 기둥
  g.strokeStyle = '#8a6a3a'; g.lineWidth = 2;                // 발걸이 링
  g.beginPath(); g.ellipse(x, y - 10, 13, 5, 0, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#5a3a22';                                   // 상판 옆면
  g.beginPath(); g.ellipse(x, top + 4, 40, 16, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#9a6a3c';                                   // 상판
  g.beginPath(); g.ellipse(x, top, 40, 16, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#6e4826'; g.lineWidth = 2; g.stroke();
  g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = 1.5;
  g.beginPath(); g.ellipse(x, top - 1, 30, 10, 0, Math.PI * 1.1, Math.PI * 1.7); g.stroke();
  // 상판은 비워 둔다: 주문한 술과 안주만 올라간다
}

/** 별실의 긴 스탠딩 테이블 */
function longTable(g, x, y) {
  const top = y - TABLE_H;
  g.fillStyle = '#3a2618';
  for (const dx of [-84, 84]) g.fillRect(x + dx - 4, top, 8, TABLE_H + 2);        // 다리
  g.strokeStyle = '#8a6a3a'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(x - 84, y - 10); g.lineTo(x + 84, y - 10); g.stroke();  // 발걸이
  g.fillStyle = '#5a3a22'; g.beginPath(); g.roundRect(x - 100, top - 10, 200, 26, 8); g.fill();
  g.fillStyle = '#9a6a3c'; g.beginPath(); g.roundRect(x - 100, top - 14, 200, 24, 8); g.fill();
  g.strokeStyle = '#6e4826'; g.lineWidth = 2; g.stroke();
}

/** 미닫이문. sign 색으로 별실(붉은색)과 나가는 문(남색)을 구분한다. */
function slidingDoor(g, d, label, sign) {
  g.fillStyle = '#2a1a10'; g.fillRect(d.x - 6, d.y - 6, d.w + 12, d.h + 6);
  g.fillStyle = '#e9dcc0'; g.fillRect(d.x, d.y, d.w, d.h);
  g.strokeStyle = WOOD_DARK; g.lineWidth = 3;
  for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(d.x, d.y + (d.h / 4) * i); g.lineTo(d.x + d.w, d.y + (d.h / 4) * i); g.stroke(); }
  g.beginPath(); g.moveTo(d.x + d.w / 2, d.y); g.lineTo(d.x + d.w / 2, d.y + d.h); g.stroke();
  g.fillStyle = sign; g.fillRect(d.x - 4, d.y - 2, d.w + 8, Math.min(40, d.h * 0.3));
  g.fillStyle = '#f4ead6';
  g.font = `bold ${d.w < 60 ? 12 : 16}px "Noto Serif KR", serif`;
  g.textAlign = 'center';
  g.fillText(label, d.x + d.w / 2, d.y + Math.min(40, d.h * 0.3) / 2 + 5);
  g.fillStyle = 'rgba(255,200,120,0.15)';
  g.fillRect(d.x - 10, d.y + d.h, d.w + 40, 50);
}

function drawHall(g, s) {
  const { width: W, height: H } = s;
  g.fillStyle = '#1a1020'; g.fillRect(0, 0, W, H);
  // 뒷벽
  g.fillStyle = WOOD_DARK; g.fillRect(0, 0, W, 200);
  for (let x = 0; x < W; x += 40) {
    g.fillStyle = x % 80 ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.12)';
    g.fillRect(x, 0, 40, 200);
  }
  // 메뉴판
  const menu = ['생맥주', '소주', '하이볼', '오뎅탕', '골뱅이', '노가리', '계란말이'];
  menu.forEach((m, i) => {
    const x = 330 + i * 80;
    g.fillStyle = '#efe3c8'; g.fillRect(x, 24, 56, 76);
    g.strokeStyle = '#2a1a10'; g.lineWidth = 2; g.strokeRect(x, 24, 56, 76);
    g.fillStyle = '#2a1a10';
    g.font = 'bold 14px "Noto Serif KR", serif';
    g.textAlign = 'center';
    [...m].forEach((ch, j) => g.fillText(ch, x + 28, 46 + j * 17));
  });
  // 주방 창(카운터 뒤)
  g.fillStyle = '#2b1c14'; g.fillRect(260, 110, 680, 90);
  g.fillStyle = 'rgba(255,190,110,0.18)'; g.fillRect(270, 118, 660, 74);
  // 노렌
  for (let i = 0; i < 6; i++) {
    g.fillStyle = i % 2 ? '#24324f' : '#2b3b5c';
    g.fillRect(280 + i * 110, 110, 104, 30);
  }
  g.fillStyle = '#f2ead8';
  g.font = 'bold 18px "Noto Serif KR", serif';
  g.textAlign = 'center';
  g.fillText('深 夜 食 堂 · 동 네 호 프', 600, 132);
  // 바닥
  floorBoards(g, 0, 200, W, H - 200, WOOD);
  // 카운터 뒤 바닥(마스터/알바 서는 자리)
  g.fillStyle = '#3a2618'; g.fillRect(250, 200, 700, 40);
  // 카운터 앞 발걸이 레일(스탠딩 바)
  g.strokeStyle = '#8a6a3a'; g.lineWidth = 4;
  g.beginPath(); g.moveTo(262, 288); g.lineTo(938, 288); g.stroke();
  g.fillStyle = '#5a4526';
  for (let x = 280; x <= 920; x += 80) g.fillRect(x - 2, 272, 4, 18);
  // 테이블
  HALL_TABLES.forEach(([x, y], i) => tableShadow(g, x, y, SIT_TABLES.has(i) ? 46 : 34));
  // 맥주 박스
  for (let i = 0; i < 3; i++) {
    g.fillStyle = i % 2 ? '#2f6f4f' : '#3a8060';
    g.fillRect(140, 240 + i * 26, 70, 24);
    g.strokeStyle = '#173a28'; g.strokeRect(140, 240 + i * 26, 70, 24);
  }
  slidingDoor(g, s.door, '별 실', '#7a1f1a');
  slidingDoor(g, s.exit, '나가는 문', '#24324f');
  // 등불
  lantern(g, 150, 70, '酒');
  lantern(g, 282, 60, null);
  lantern(g, 918, 60, null);
  lantern(g, 1050, 70, '호');
}

/** 카운터 앞판 — NPC/마스터 하반신을 가리기 위해 전경으로 분리 */
function drawCounterFront(g) {
  const top = 214;
  g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(250, 272, 700, 10);
  g.fillStyle = '#6e4a2f'; g.fillRect(250, top + 8, 700, 272 - top - 8);
  g.fillStyle = '#8a5e3c'; g.fillRect(244, top, 712, 14);
  g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(244, top, 712, 3);
  for (let x = 270; x < 940; x += 60) {
    g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(x, top + 14, 2, 272 - top - 14);
  }
  // 카운터 위 소품
  const bottles = [[300, '#2e7d4f'], [318, '#3c9a62'], [880, '#8a6d2e'], [900, '#2e5d7d']];
  for (const [x, col] of bottles) {
    g.fillStyle = col; g.fillRect(x, top - 24, 10, 26); g.fillRect(x + 3, top - 32, 4, 10);
  }
  g.fillStyle = '#d9d2c4';
  g.beginPath(); g.ellipse(720, top + 2, 26, 6, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#c45a2a';
  g.beginPath(); g.ellipse(720, top - 2, 16, 5, 0, 0, Math.PI * 2); g.fill();
}

function drawRoom(g, s) {
  const { width: W, height: H } = s;
  g.fillStyle = '#20141a'; g.fillRect(0, 0, W, H);
  // 벽 + 창호지
  g.fillStyle = '#4a3122'; g.fillRect(0, 0, W, 150);
  for (let i = 0; i < 3; i++) {
    const x = 90 + i * 170;
    g.fillStyle = '#efe4cc'; g.fillRect(x, 28, 120, 96);
    g.strokeStyle = '#3a2416'; g.lineWidth = 3; g.strokeRect(x, 28, 120, 96);
    g.lineWidth = 1.5;
    for (let k = 1; k < 4; k++) { g.beginPath(); g.moveTo(x + k * 30, 28); g.lineTo(x + k * 30, 124); g.stroke(); }
    for (let k = 1; k < 3; k++) { g.beginPath(); g.moveTo(x, 28 + k * 32); g.lineTo(x + 120, 28 + k * 32); g.stroke(); }
  }
  // 나무 바닥
  floorBoards(g, 0, 150, W, H - 150, '#4f3523');
  tableShadow(g, ROOM_TABLE[0], ROOM_TABLE[1], 106, 14);
  lantern(g, 320, 60, '宴');
  slidingDoor(g, s.exit, '홀로', '#24324f');
  g.fillStyle = 'rgba(255,230,190,0.5)';
  g.font = '13px "Noto Sans KR", sans-serif';
  g.textAlign = 'center';
  g.fillText('별실 · 우리끼리 서서 한 잔', W / 2, H - 12);
  void WARM;
}
