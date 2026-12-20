// 파츠 카탈로그 — 서버 AvatarCatalog.java 의 ID 와 반드시 일치시킨다.
// 렌더링 방식(플레이스홀더 vs 스프라이트 시트)은 여기서 신경 쓰지 않는다. ID 와 라벨, 색 팔레트만 정의.

export const SLOTS = ['body', 'hair', 'outfit', 'prop'];

export const PARTS = {
  body: [
    { id: 'female', label: '여자' },
    { id: 'male', label: '남자' },
    { id: 'plush', label: '동물 인형' },
  ],
  hair: [
    { id: 'dandy', label: '댄디컷' },
    { id: 'parted_perm', label: '가르마펌' },
    { id: 'straight_bang', label: '앞머리 스트레이트' },
    { id: 'ponytail', label: '포니테일' },
    { id: 'bob', label: '단발' },
    { id: 'long_straight', label: '긴 생머리' },
    { id: 'wave', label: '웨이브' },
    { id: 'beanie_cap', label: '비니/볼캡' },
    { id: 'master_bandana', label: '마스터 두건', npcOnly: true },
  ],
  outfit: [
    { id: 'sweatshirt', label: '맨투맨' },
    { id: 'hoodie', label: '후드티' },
    { id: 'shirt', label: '셔츠' },
    { id: 'cardigan', label: '가디건' },
    { id: 'leather_jacket', label: '가죽자켓' },
    { id: 'tracksuit', label: '트레이닝복' },
    { id: 'dress', label: '원피스' },
    { id: 'suit', label: '직장인 정장' },
    { id: 'apron', label: '앞치마', npcOnly: true },
    { id: 'master', label: '마스터 작업복', npcOnly: true },
  ],
  prop: [
    { id: 'beer', label: '생맥주 500cc' },
    { id: 'soju', label: '소주잔' },
    { id: 'highball', label: '하이볼' },
    { id: 'plate', label: '안주 접시' },
    { id: 'none', label: '빈손' },
  ],
};

export const PALETTES = {
  hairColor: ['#1f1a17', '#3b2a20', '#6b4426', '#a8743f', '#d9b26f', '#8a8f99', '#b5413b', '#4b5d8a'],
  outfitColor: ['#c0392b', '#e67e22', '#e8c547', '#3f8f5b', '#2f6f8f', '#34495e', '#8e5ea2', '#f2ece1', '#2b2b2b', '#d98aa0'],
};

export const DRINK_MENU = [
  { name: '생맥주', emoji: '🍺' },
  { name: '소주', emoji: '🍶' },
  { name: '하이볼', emoji: '🥃' },
  { name: '와인', emoji: '🍷' },
];

export const MENU = [
  { name: '골뱅이무침', emoji: '🐚' },
  { name: '노가리', emoji: '🐟' },
  { name: '계란말이', emoji: '🍳' },
  { name: '오뎅탕', emoji: '🍢' },
  { name: '치킨', emoji: '🍗' },
  { name: '감자튀김', emoji: '🍟' },
];

/** 마스터 부재 시 카운터를 지키는 알바(서버엔 보내지 않음). 그림: assets/characters 의 a1 */
export const ALBA_AVATAR = { sprite: 'a1' };

/** 마스터 전용 차림: 두건 + 작업복은 고정, 체형·머리색·소품만 고른 대로 */
export const masterLook = (avatar) => ({ ...avatar, hair: 'master_bandana', outfit: 'master' });

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

export function randomAvatar() {
  return {
    body: pick(PARTS.body).id,
    hair: pick(PARTS.hair.filter((p) => !p.npcOnly)).id,
    hairColor: pick(PALETTES.hairColor),
    outfit: pick(PARTS.outfit.filter((p) => !p.npcOnly)).id,
    outfitColor: pick(PALETTES.outfitColor),
    prop: pick(PARTS.prop).id,
  };
}

const NICK_A = ['퇴근한', '배고픈', '수줍은', '신난', '졸린', '단골', '목마른', '행복한'];
const NICK_B = ['고양이', '부장님', '대학생', '너구리', '나그네', '곰돌이', '직장인', '오리'];
export const randomNickname = () => pick(NICK_A) + pick(NICK_B);
