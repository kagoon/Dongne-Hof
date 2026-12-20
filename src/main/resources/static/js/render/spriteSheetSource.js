// PNG 스프라이트 시트 기반 PartSource.
//
// /assets/sprites/manifest.json 예시:
// {
//   "frame": { "w": 64, "h": 96, "anchorX": 32, "anchorY": 92 },
//   "directions": ["down", "left", "right", "up"],          // 시트의 행 순서
//   "frames": { "idle": [0], "walk": [1,2,3,4], "cheers": [5] }, // 시트의 열 번호
//   "parts": {
//     "hair/ponytail/front": { "src": "hair/ponytail_front.png", "tint": "hairColor" },
//     "hair/ponytail/back":  { "src": "hair/ponytail_back.png",  "tint": "hairColor" },
//     "outfit/hoodie/base":  { "src": "outfit/hoodie.png",       "tint": "outfitColor" },
//     "body/female/base":    { "src": "body/female_base.png" },
//     "body/female/head":    { "src": "body/female_head.png" },
//     "prop/beer/base":      { "src": "prop/beer.png" }
//   }
// }
// 키 규칙: "{slot}/{partId}/{layer}". 등록 안 된 키는 false 를 반환해 다음 소스(플레이스홀더)로 넘어간다.
// tint 가 있으면 회색조로 그린 시트에 해당 색을 multiply 로 입힌다(밝은 회색 = 원색에 가까움).

import { FRAME, frameIndex } from './avatarRenderer.js';

export class SpriteSheetSource {
  constructor(baseUrl = '/assets/sprites/') {
    this.baseUrl = baseUrl;
    this.manifest = null;
    this.images = new Map();   // src -> HTMLImageElement
    this.tinted = new Map();   // src|color -> canvas
  }

  async load() {
    try {
      const res = await fetch(this.baseUrl + 'manifest.json', { cache: 'no-cache' });
      if (!res.ok) return this;
      this.manifest = await res.json();
      const srcs = new Set(Object.values(this.manifest.parts || {}).map((p) => p.src));
      await Promise.all([...srcs].map((src) => this.#loadImage(src)));
    } catch (e) {
      console.info('[sprites] manifest 없음 또는 로드 실패 → 플레이스홀더 사용', e?.message);
      this.manifest = null;
    }
    return this;
  }

  ready() {
    return !!this.manifest;
  }

  draw(ctx, ref, partId, avatar, pose) {
    const def = this.manifest.parts?.[`${ref.slot}/${partId}/${ref.layer}`];
    if (!def) return false;
    const img = def.tint ? this.#tinted(def.src, avatar[def.tint]) : this.images.get(def.src);
    if (!img) return false;

    const frame = { ...FRAME, ...(this.manifest.frame || {}) };
    const dirs = this.manifest.directions || ['down', 'left', 'right', 'up'];
    const row = Math.max(0, dirs.indexOf(pose.dir));
    const col = this.#column(pose);
    ctx.drawImage(img, col * frame.w, row * frame.h, frame.w, frame.h,
      -frame.anchorX, -frame.anchorY, frame.w, frame.h);
    return true;
  }

  #column(pose) {
    const frames = this.manifest.frames;
    if (!frames) return frameIndex(pose);
    const list = frames[pose.anim] || frames.idle || [0];
    if (pose.anim === 'walk') return list[Math.floor(pose.t * 8) % list.length];
    return list[0];
  }

  #loadImage(src) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => { this.images.set(src, img); resolve(); };
      img.onerror = () => { console.warn('[sprites] 이미지 로드 실패', src); resolve(); };
      img.src = this.baseUrl + src;
    });
  }

  #tinted(src, color) {
    const key = `${src}|${color}`;
    if (this.tinted.has(key)) return this.tinted.get(key);
    const img = this.images.get(src);
    if (!img) return null;
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    g.globalCompositeOperation = 'multiply';
    g.fillStyle = color || '#ffffff';
    g.fillRect(0, 0, c.width, c.height);
    g.globalCompositeOperation = 'destination-in'; // 원본 알파 복원
    g.drawImage(img, 0, 0);
    this.tinted.set(key, c);
    return c;
  }
}
