// 슬롯형 아바타 렌더러.
//
// 아바타 = 슬롯(body / hair / outfit / prop) × 레이어(base / head / back / front) 의 조합.
// 렌더러는 "어떤 순서로 어떤 레이어를 그릴지"만 알고, 실제 픽셀은 PartSource 들이 그린다.
//   - SpriteSheetSource : sprites/manifest.json 에 등록된 PNG 시트가 있으면 그것으로
//   - PlaceholderSource : 없으면 캔버스 도형으로(현재 MVP)
// → PNG 시트를 manifest 에 추가하는 순간 해당 파츠만 자동 교체된다. 게임 코드 수정 불필요.
//
// 좌표계: 프레임 64×96, 앵커(발밑 중앙) 기준. y 는 위로 갈수록 음수.

export const FRAME = { w: 64, h: 96, anchorX: 32, anchorY: 92 };
export const DIRECTIONS = ['down', 'left', 'right', 'up'];

/**
 * @typedef {{body:string, hair:string, hairColor:string, outfit:string, outfitColor:string, prop:string}} Avatar
 * @typedef {{dir:'down'|'left'|'right'|'up', anim:'idle'|'walk'|'cheers', t:number}} Pose
 * @typedef {{slot:string, layer:string}} LayerRef
 *
 * PartSource 인터페이스:
 *   ready(): boolean
 *   draw(ctx, ref: LayerRef, partId: string, avatar: Avatar, pose: Pose): boolean  // 그렸으면 true
 */

// 방향별 레이어 순서(뒤 → 앞). 뒷모습(up)에서는 소품이 몸 뒤로, 뒷머리가 머리 위로 온다.
const ORDER = {
  down: ['hair:back', 'body:base', 'outfit:base', 'body:head', 'hair:front', 'prop:base'],
  left: ['prop:base', 'hair:back', 'body:base', 'outfit:base', 'body:head', 'hair:front'],
  right: ['hair:back', 'body:base', 'outfit:base', 'body:head', 'hair:front', 'prop:base'],
  up: ['prop:base', 'body:base', 'outfit:base', 'body:head', 'hair:back', 'hair:front'],
};
const LAYERS = Object.fromEntries(
  Object.entries(ORDER).map(([dir, list]) => [dir, list.map((s) => {
    const [slot, layer] = s.split(':');
    return { slot, layer };
  })]),
);

/** 애니메이션 프레임 인덱스(스프라이트 시트 열 번호와 동일 규칙). */
export function frameIndex(pose) {
  if (pose.anim === 'cheers') return 5;
  if (pose.anim === 'walk') return 1 + (Math.floor(pose.t * 8) % 4);
  return 0;
}

export class AvatarRenderer {
  /**
   * @param {Array} sources 레이어 단위 PartSource. 우선순위 순서(앞이 우선), 마지막은 PlaceholderSource.
   * @param {object} [composer] 프레임을 통째로 합성하는 PixelComposer. 스프라이트 시트가 없을 때의 기본 그림.
   *
   * @param {object} [characters] 통짜 캐릭터 그림 CharacterSource. avatar.sprite 가 있으면 이것으로 그린다.
   *
   * 고르는 순서: 캐릭터 그림(avatar.sprite) → PNG 시트(manifest 등록됨) → 도트 합성기 → 벡터 플레이스홀더
   */
  constructor(sources, composer = null, characters = null) {
    this.sources = sources;
    this.composer = composer;
    this.characters = characters;
  }

  /** 머리 꼭대기까지의 높이(월드 단위). 말풍선·이름표 위치에 쓴다. */
  height(avatar) {
    return (avatar?.sprite && this.characters?.height(avatar.sprite)) || 84;
  }

  /** 이 캐릭터에게 그 동작의 그림이 있는가(모션 그림을 아직 받는 중이면 false) */
  hasMotion(avatar, name, seated = false) {
    if (!avatar?.sprite) return false;
    const set = seated ? this.characters?.seatSet(avatar.sprite) : this.characters?.motionSet(avatar.sprite);
    return !!set?.meta.motions[name];
  }

  /** 앉은 동작 그림을 미리 받아 둔다(캐릭터가 많아져서, 앉을 때가 되어야 받는다) */
  prepareSeat(avatar) {
    if (avatar?.sprite) this.characters?.seatSet(avatar.sprite);
  }

  /** 스툴에 앉을 수 있는 캐릭터인가 */
  canSit(avatar) {
    return !!(avatar?.sprite && this.characters?.canSit(avatar.sprite));
  }

  /**
   * @param {CanvasRenderingContext2D} ctx
   * @param {Avatar} avatar
   * @param {number} x 월드 좌표(발밑)
   * @param {number} y
   * @param {Pose} pose
   * @param {number} [scale=1]
   */
  draw(ctx, avatar, x, y, pose, scale = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    drawShadow(ctx, pose);
    if (avatar.sprite) {
      if (this.characters?.ready()) this.characters.draw(ctx, avatar.sprite, pose);
      ctx.restore();
      return;
    }
    const sheetReady = this.sources.length > 1 && this.sources[0].ready();
    if (this.composer && !sheetReady) {
      const frame = pose.anim === 'cheers' ? 'c' : pose.anim === 'walk' ? 1 + (Math.floor(pose.t * 8) % 4) : 0;
      this.composer.draw(ctx, avatar, DIRECTIONS.includes(pose.dir) ? pose.dir : 'down', frame);
      ctx.restore();
      return;
    }
    const bob = pose.anim === 'idle' ? Math.sin(pose.t * 3) * 0.8 : 0;
    ctx.translate(0, bob);
    for (const ref of LAYERS[pose.dir] || LAYERS.down) {
      const partId = avatar[ref.slot];
      if (!partId || (ref.slot === 'prop' && partId === 'none')) continue;
      for (const src of this.sources) {
        if (src.ready() && src.draw(ctx, ref, partId, avatar, pose)) break;
      }
    }
    ctx.restore();
  }
}

function drawShadow(ctx, pose) {
  const squash = pose.anim === 'walk' ? 1 + Math.sin(pose.t * 16) * 0.06 : 1;
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath();
  ctx.ellipse(0, 0, 13 * squash, 4, 0, 0, Math.PI * 2);
  ctx.fill();
}

/** 이동 벡터 → 4방향 */
export function dirFromDelta(dx, dy, prev = 'down') {
  if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return prev;
  if (Math.abs(dx) > Math.abs(dy)) return dx < 0 ? 'left' : 'right';
  return dy < 0 ? 'up' : 'down';
}
