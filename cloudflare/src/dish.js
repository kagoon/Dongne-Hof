// 요리 생성(자리표시) + 알바 서아 대본.
// 실제 AI 로 바꿀 때: generateDish 에서 이미지 생성 API 호출 → R2 저장 → URL 반환,
// 서아 대사는 LLM 호출로 교체(손님 입력은 데이터로 감싸고, 실패 시 아래 대본으로 폴백).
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

/** @returns {{name:string, imageUrl:string, description:string, generator:string}} */
export function generateDish(name) {
  const h = hash(dishKey(name));
  return {
    name,
    imageUrl: `/api/dishes/image?name=${encodeURIComponent(name)}`,
    description: DESCRIPTIONS[h % DESCRIPTIONS.length](name),
    generator: 'placeholder',
  };
}

/** 메뉴명 해시로 결정되는 SVG 접시. 사용자 텍스트는 SVG 에 넣지 않는다. */
export function dishSvg(name) {
  const h = hash(dishKey(name));
  const hue = h % 360;
  const hue2 = (h >>> 8) % 360;
  let bits = '';
  for (let i = 0; i < 7; i++) {
    const a = (((h >>> (i * 3)) & 0xff) / 255) * Math.PI * 2 + i;
    const r = 18 + ((h >>> i) & 15);
    const cx = (128 + Math.cos(a) * r).toFixed(1);
    const cy = (118 + Math.sin(a) * r * 0.6).toFixed(1);
    const rx = 10 + ((i * 7 + h) % 12);
    const ry = 7 + ((i * 5 + h) % 8);
    bits += `<ellipse cx='${cx}' cy='${cy}' rx='${rx}' ry='${ry}' fill='hsl(${(hue + i * 12) % 360},70%,${38 + i * 4}%)'/>`;
  }
  return `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 256 200' width='256' height='200'>
<defs><radialGradient id='g' cx='50%' cy='45%' r='60%'><stop offset='0' stop-color='#fff8ec'/><stop offset='1' stop-color='#d9cbb4'/></radialGradient></defs>
<ellipse cx='128' cy='132' rx='112' ry='50' fill='#00000033'/>
<ellipse cx='128' cy='122' rx='108' ry='50' fill='url(#g)' stroke='#a8957a' stroke-width='3'/>
<ellipse cx='128' cy='120' rx='80' ry='34' fill='hsl(${hue2},45%,88%)'/>
<ellipse cx='128' cy='116' rx='60' ry='28' fill='hsl(${hue},65%,42%)'/>
${bits}
<path d='M100 60 q8 -18 0 -34 M128 56 q8 -18 0 -36 M156 60 q8 -18 0 -34' stroke='#ffffffaa' stroke-width='4' fill='none' stroke-linecap='round'/>
</svg>`;
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];

export const ALBA_NAME = '알바 서아';

export const alba = {
  greet: (nick) => pick([
    `어서오세요~! ${nick}님, 동네호프 알바 서아예요! 오늘도 한 잔 하러 오셨어요? 🍺`,
    `${nick}님 오셨다~! 빈자리 아무 데나 편하게 앉으세요!`,
    `와 ${nick}님! 오늘 하루도 고생 많으셨어요. 시원한 거 한 잔 어때요?`,
  ]),
  takeOrder: (dish) => pick([
    `${dish} 하나요~! 주방에 바로 넣을게요!`,
    `오, ${dish}! 좋은 선택이에요. 금방 갖다 드릴게요~`,
    `${dish} 주문 들어갑니다~! 잠시만요!`,
  ]),
  serve: (dish, desc) => pick([
    `짜잔~ ${dish} 나왔어요! ${desc}`,
    `${dish} 대령이요~! ${desc}`,
    `기다리셨죠? ${dish}예요! ${desc}`,
  ]),
  reply: (nick) => pick([
    '네~ 부르셨어요? 주문은 🍢 버튼으로 하시면 돼요!',
    '헤헤, 마스터는 오늘 잠깐 자리 비웠어요. 제가 잘 지키고 있을게요!',
    '건배 버튼 누르면 다 같이 짠~ 할 수 있어요! 🍻',
    `${nick}님 오늘 기분 좋아 보이세요~!`,
  ]),
};
