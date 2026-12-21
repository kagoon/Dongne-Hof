// 요리 생성(자리표시) + 알바 대본.
// 실제 AI 로 바꿀 때: generateDish 에서 이미지 생성 API 호출 → R2 저장 → URL 반환,
// 알바 대사는 LLM 호출로 교체(손님 입력은 데이터로 감싸고, 실패 시 아래 대본으로 폴백).
import { dishKey } from './util.js';

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const DESCRIPTIONS = [
  (n) => `${n}, 갓 나와서 김이 모락모락 나요.`,
  (n) => `${n} 한 접시면 오늘 하루 수고한 보람이 있죠.`,
  (n) => `사장님 손맛 그대로, ${n} 나왔습니다.`,
  (n) => `${n}에 시원한 한 잔이면 딱이에요.`,
  (n) => `${n}, 밤이 깊을수록 더 맛있는 안주예요.`,
];

/** 메뉴판 안주는 그려 둔 그림을 쓴다(static/assets/dishes). 흔한 다른 이름도 같은 그림으로. */
const MENU_ART = {
  계란말이: 'gyeranmari', 달걀말이: 'gyeranmari',
  치킨: 'chicken', 후라이드치킨: 'chicken', 프라이드치킨: 'chicken', 통닭: 'chicken',
  감자튀김: 'fries', 감튀: 'fries',
  오뎅탕: 'odeng', 어묵탕: 'odeng', 오뎅: 'odeng', 어묵: 'odeng',
  골뱅이무침: 'golbaengi', 골뱅이: 'golbaengi', 골뱅이소면: 'golbaengi',
  노가리: 'nogari',
  생맥주: 'beer', 맥주: 'beer', 생맥: 'beer', 오백: 'beer',
  소주: 'soju',
  하이볼: 'highball',
  와인: 'wine', 레드와인: 'wine',
  물: 'water', 생수: 'water', 냉수: 'water',
};
const DRINK_ART = new Set(['beer', 'soju', 'highball', 'wine', 'water']);
const DRINK_DESCRIPTIONS = [
  (n) => `${n}, 시원하게 준비했습니다.`,
  (n) => `${n} 한 잔, 오늘 하루도 고생 많으셨어요.`,
  (n) => `${n} 나왔습니다. 첫 모금이 제일 맛있죠.`,
];

/** @returns {{name:string, imageUrl:string, description:string, generator:string}} */
export function generateDish(name) {
  const key = dishKey(name);
  const h = hash(key);
  const art = Object.hasOwn(MENU_ART, key) ? MENU_ART[key] : null;
  return {
    name,
    imageUrl: art ? `/assets/dishes/${art}.svg` : `/api/dishes/image?v=2&name=${encodeURIComponent(name)}`,
    description: (DRINK_ART.has(art) ? DRINK_DESCRIPTIONS : DESCRIPTIONS)[h % (DRINK_ART.has(art) ? DRINK_DESCRIPTIONS.length : DESCRIPTIONS.length)](name),
    generator: art ? 'menu-art' : 'placeholder',
  };
}

// 메뉴판에 없는 안주: 따뜻한 색만 쓴다(초록·파랑 음식은 맛없어 보인다). [윗색, 아랫색, 건더기색]
const WARM = [
  ['#f0b045', '#b56a1c', '#f9d58a'],   // 노릇한 튀김·전
  ['#e0502f', '#96280f', '#f59a5c'],   // 매콤한 볶음·무침
  ['#c98445', '#7a4519', '#e9b97a'],   // 구이·조림
  ['#f4d993', '#cfa043', '#fff1c4'],   // 치즈·크림
];

/** 메뉴명 해시로 결정되는 접시 그림(SVG). 사용자 텍스트는 그림에 넣지 않는다. */
export function dishSvg(name) {
  const h = hash(dishKey(name));
  const [top, bottom, chunk] = WARM[h % WARM.length];
  let bits = '';
  for (let i = 0; i < 9; i++) {
    const a = (((h >>> (i * 3)) & 0xff) / 255) * Math.PI * 2 + i * 0.7;
    const r = 12 + ((h >>> (i + 3)) & 31);
    const cx = (128 + Math.cos(a) * r * 1.5).toFixed(1);
    const cy = (112 + Math.sin(a) * r * 0.55).toFixed(1);
    const rx = 11 + ((i * 7 + h) % 9);
    const ry = 8 + ((i * 5 + h) % 6);
    const rot = ((h >>> i) % 60) - 30;
    bits += `<ellipse cx='${cx}' cy='${cy}' rx='${rx}' ry='${ry}' transform='rotate(${rot} ${cx} ${cy})' fill='${i % 3 ? chunk : top}' stroke='${bottom}' stroke-width='2.5'/>`;
  }
  let garnish = '';
  for (let i = 0; i < 6; i++) {
    const gx = 84 + ((h >>> (i * 4)) % 88);
    const gy = 96 + ((h >>> (i * 3 + 1)) % 30);
    garnish += i % 2
      ? `<rect x='${gx}' y='${gy}' width='9' height='4' rx='2' fill='#6aa84f' transform='rotate(${(i * 37) % 180} ${gx} ${gy})'/>`
      : `<circle cx='${gx}' cy='${gy}' r='2' fill='#fff7df'/>`;
  }
  return `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 256 200' width='256' height='200'>
<defs><radialGradient id='pl' cx='50%' cy='40%' r='65%'><stop offset='0' stop-color='#fffaf0'/><stop offset='1' stop-color='#e2d5bf'/></radialGradient>
<linearGradient id='food' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='${top}'/><stop offset='1' stop-color='${bottom}'/></linearGradient></defs>
<ellipse cx='128' cy='150' rx='112' ry='40' fill='#000' fill-opacity='.19'/>
<ellipse cx='128' cy='138' rx='110' ry='44' fill='url(#pl)' stroke='#b9a686' stroke-width='3'/>
<ellipse cx='128' cy='136' rx='84' ry='31' fill='#f6ecd9' stroke='#e0d2b8' stroke-width='2'/>
<path d='M58 132 q4 -46 70 -48 q66 2 70 48 q-8 26 -70 26 q-62 0 -70 -26 z' fill='url(#food)' stroke='${bottom}' stroke-width='3'/>
${bits}
<path d='M82 100 q46 -22 92 0' stroke='#ffffff66' stroke-width='5' fill='none' stroke-linecap='round'/>
${garnish}
<path d='M92 52 q10 -16 0 -32 M128 46 q10 -16 0 -34 M164 52 q10 -16 0 -32' stroke='#ffffffb0' stroke-width='5' fill='none' stroke-linecap='round'/>
</svg>`;
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];

export const ALBA_NAME = '알바';

const TODAY = [
  ['계란말이', '방금 달걀이 들어와서 폭신하게 말아 드려요.'],
  ['오뎅탕', '국물을 오래 우려서 오늘 유난히 깊어요.'],
  ['골뱅이무침', '매콤새콤해서 생맥주랑 잘 맞습니다.'],
  ['치킨', '기름을 새로 갈아서 바삭함이 다릅니다.'],
  ['노가리', '가볍게 한 잔 하실 때 이만한 게 없죠.'],
  ['감자튀김', '갓 튀겨서 소금만 살짝 뿌렸습니다.'],
  ['하이볼', '레몬을 넉넉히 넣어 시원하게 말아 드려요.'],
];

export const alba = {
  greet: (nick) => pick([
    `어서 오세요, ${nick}님. 편한 자리에 앉으세요.`,
    `${nick}님 오셨네요. 주문은 🍢 버튼으로 하시면 됩니다.`,
    `어서 오세요, ${nick}님. 오늘도 수고 많으셨습니다.`,
  ]),
  takeOrder: (dish) => pick([
    `${dish} 하나, 주문 받았습니다.`,
    `${dish} 바로 준비하겠습니다.`,
    `네, ${dish} 주문 넣었습니다.`,
  ]),
  serve: (dish, desc) => pick([
    `${dish} 나왔습니다. ${desc}`,
    `주문하신 ${dish}입니다. ${desc}`,
  ]),
  /** 손님이 말을 걸었을 때 */
  talk: (nick) => pick([
    `${nick}님, 오늘 하루는 어떠셨어요?`,
    '혼자 오신 날은 천천히 드세요. 자리는 넉넉합니다.',
    '저는 마감하고 먹는 계란말이가 제일 맛있더라고요.',
    '비 오는 날에는 오뎅탕이 유난히 잘 나가요.',
    '심심하시면 별실에 친구를 불러 보세요. 초대링크 하나면 됩니다.',
    `${nick}님, 한 잔 더 필요하시면 불러 주세요.`,
    '여기 단골들은 다 건배 소리가 커요. 🍻',
    '오늘의 추천이 궁금하시면 물어봐 주세요.',
  ]),
  /** 오늘의 추천: 날짜(한국 시간)로 정해져서 하루 동안 같다 */
  recommend: () => {
    const day = Math.floor((Date.now() + 9 * 3600_000) / 86_400_000);
    const [dish, why] = TODAY[day % TODAY.length];
    return { dish, text: `오늘의 추천은 ${dish}입니다. ${why}` };
  },
  reply: () => pick([
    '네, 부르셨어요? 주문은 🍢 버튼으로 하시면 됩니다.',
    '마스터는 잠시 자리를 비웠습니다. 필요한 게 있으면 말씀하세요.',
    '건배 버튼을 누르면 다 같이 잔을 들 수 있습니다. 🍻',
  ]),
};
