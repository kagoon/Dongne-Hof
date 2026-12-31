// 캐릭터별 성격: 같은 상황에서도 캐릭터마다 다르게 반응한다.
// 동작 이름은 모션 그림(assets/characters/motions/<id>.json)의 이름과 같다. 목록이면 앞에서부터 "그림이 있는 첫 동작"을 쓴다.
// 아직 그림이 없는 동작(진의 sleeve·hair·sigh·watch, 봄이의 flower 등)도 적어 둔다 → 그림만 추가하면 바로 나온다.

/** 캐릭터 그림 id → 성격 */
const WHO = { c32: 'jin', m1: 'jin', c39: 'ruby', c40: 'haru', c41: 'bomi', c42: 'ian' };

const TRAITS = {
  // 무뚝뚝하고 시크함: 절제된 반응, 자동 동작도 드물게
  jin: {
    auto: [30, 70],
    idle30: ['sleeve', 'look'], idle60: ['watch', 'look'],
    newcomer: ['look'], gift: [], praise: ['hair'], love: [], offwork: ['sigh'], bye: [],
    words: [[/하\.\.\.|에휴|퇴근|야근/, ['sigh']]],
  },
  // 도도하고 자신감 있음: 여유로운 몸짓. 윙크 그림이 따로 없어서 눈 깜빡임(blink)으로 대신한다
  ruby: {
    auto: [20, 40],
    idle30: ['primp'], idle60: ['fold', 'primp'],
    newcomer: ['primp'], gift: ['wink', 'blink'], praise: ['wink', 'blink', 'primp'], love: ['wink', 'blink'], offwork: ['fold'], bye: ['wink', 'blink'],
    words: [[/찡긋|윙크|고마워|😉/, ['wink', 'blink']], [/흥|뭐래|글쎄|삐짐/, ['fold']]],
    approach: ['primp'],          // 누가 가까이 다가오면 가끔 머리를 넘긴다
  },
  // 친근하고 사교적: 적극적인 인사, 풍부한 리액션 (primp = 안경 고쳐 쓰기)
  haru: {
    auto: [15, 30],
    idle30: ['primp'], idle60: ['look'],
    newcomer: ['wave'], gift: ['wave'], praise: ['primp'], love: ['laugh'], offwork: ['laugh'], bye: ['wave'],
    words: [[/음\.\.\.|잠깐|그러니까/, ['primp']], [/안녕|반가워|ㅎㅇ|잘가|ㅂㅂ/, ['wave']]],
    greetBack: ['wave'],          // 근처에서 누가 인사하면 가끔 답례
  },
  // 밝고 사랑스러움: 수줍은 표현, 귀여운 리액션
  bomi: {
    auto: [20, 40],
    idle30: ['look'], idle60: ['flower', 'look'],
    newcomer: ['laugh'], gift: ['heart'], praise: ['flower', 'heart'], love: ['heart'], offwork: ['laugh'], bye: ['heart'],
    words: [[/사랑해|좋아해|하트|♡|❤️|❤/, ['heart']], [/헤헤|히히|부끄|꺄|>_</, ['flower']]],
  },
};

// 세련되고 여유로움: 재킷 깃을 정리하고, 고마울 때는 윙크하며 손하트
TRAITS.ian = {
  auto: [20, 45],
  idle30: ['lapel'], idle60: ['look', 'lapel'],
  newcomer: ['lapel'], gift: ['heart'], praise: ['heart'], love: ['heart'], offwork: ['laugh'], bye: ['heart'],
  words: [[/고마워|땡큐|하트|♡|❤️|❤|찡긋|윙크/, ['heart']]],
};

// 새 손님 16명: 걷기·마시기 같은 기본 동작은 같고, 캐릭터마다 전용 동작(special) 하나가 있다.
// 전용 동작이 어떤 몸짓이냐에 따라 나오는 상황을 다섯 갈래로 나눈다.
const KINDS = {
  // 인사하는 몸짓(경례·양손 인사·브이): 누가 들어오거나 인사·작별할 때
  greet: {
    auto: [20, 45], idle30: ['look'], idle60: ['look'],
    newcomer: ['special'], gift: ['special'], praise: ['laugh'], love: ['laugh'], offwork: ['laugh'], bye: ['special'],
    words: [[/안녕|반가워|ㅎㅇ|하이|잘가|ㅂㅂ|바이/, ['special']]], greetBack: ['special'],
  },
  // 응원하는 몸짓(주먹 응원·엄지 척): 칭찬하거나 기운을 북돋울 때
  cheer: {
    auto: [20, 45], idle30: ['look'], idle60: ['look'],
    newcomer: ['look'], gift: ['special'], praise: ['special'], love: ['laugh'], offwork: ['special'], bye: [],
    words: [[/최고|짱|굿|좋아|가자|파이팅|화이팅|대박|나이스/, ['special']]],
  },
  // 혼자 하는 버릇(안경 정리·팔짱·이어폰·비니·볼 콕): 가만히 있을 때, 생각할 때
  habit: {
    auto: [20, 40], idle30: ['special'], idle60: ['look', 'special'],
    newcomer: ['look'], gift: [], praise: ['special'], love: [], offwork: [], bye: [],
    words: [[/음\.\.\.|잠깐|글쎄|그러니까|흠/, ['special']]], approach: ['special'],
  },
  // 애정 표현(손하트·양손 하트·손키스·윙크): 고맙거나 좋을 때
  love: {
    auto: [20, 45], idle30: ['look'], idle60: ['look'],
    newcomer: ['laugh'], gift: ['special'], praise: ['special'], love: ['special'], offwork: ['laugh'], bye: ['special'],
    words: [[/사랑해|좋아해|고마워|땡큐|하트|♡|❤️|❤|찡긋|윙크/, ['special']]],
  },
  // 수줍은 몸짓(꽃받침·입 가리기): 칭찬받거나 부끄러울 때
  shy: {
    auto: [20, 45], idle30: ['look'], idle60: ['look'],
    newcomer: ['look'], gift: ['special'], praise: ['special'], love: ['special'], offwork: ['laugh'], bye: [],
    words: [[/헤헤|히히|부끄|꺄|>_<|예쁘|이쁘|귀엽|귀여/, ['special']]],
  },
};
const KIND_OF = {
  c43: 'greet', c52: 'greet', c55: 'greet',
  c44: 'cheer', c45: 'cheer',
  c46: 'habit', c47: 'habit', c48: 'habit', c50: 'habit', c56: 'habit',
  c49: 'love', c51: 'love', c54: 'love', c57: 'love',
  c53: 'shy', c58: 'shy',
};

const PLAIN = { auto: [15, 40], idle30: ['look'], idle60: ['look'], newcomer: [], gift: [], praise: [], love: [], offwork: [], bye: [], words: [] };

export function traitsOf(avatar) {
  return TRAITS[WHO[avatar?.sprite]] ?? KINDS[KIND_OF[avatar?.sprite]] ?? PLAIN;
}

// 모든 캐릭터에 공통인 채팅 낱말
export const WORDS = {
  toast: /짠|건배|위하여/,
  laugh: /[ㅋㅎ]{3,}|하하하/,
  love: /사랑해/,
  offwork: /퇴근/,
  bye: /잘가|ㅂㅂ|바이/,
  greet: /안녕|반가워|ㅎㅇ|하이/,
  praise: /예쁘|이쁘|귀엽|귀여|멋지|멋있|잘생|최고|짱/,
};

/** 0~1 사이의 고정된 값: 같은 글자를 넣으면 어느 화면에서나 같은 값이 나온다(확률 판정을 모든 화면이 똑같이 하도록) */
export function chance(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 10000) / 10000;
}
