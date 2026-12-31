// 앱 진입점: 입장 화면 → REST 입장 → STOMP 연결 → 게임 HUD.
import { DRINK_MENU, MENU, randomAvatar, randomNickname } from './catalog.js';
import { AvatarRenderer } from './render/avatarRenderer.js';
import { PlaceholderSource } from './render/placeholderSource.js';
import { SpriteSheetSource } from './render/spriteSheetSource.js';
import { PixelComposer } from './render/pixelComposer.js';
import { CharacterSource } from './render/characterSource.js';
import { Game } from './game.js';
import { api, createNet } from './net.js';
import { unlockAudio } from './sound.js';
import { bgmWanted, setBgm, startBgm, stopBgm } from './bgm.js';

const $ = (sel) => document.querySelector(sel);
const params = new URLSearchParams(location.search);
const inviteCode = params.get('invite');
const masterMode = params.has('master');

// 렌더러: 캐릭터 그림(avatar.sprite) → 스프라이트 시트 → 도트 합성기 → 벡터 플레이스홀더 순
const sprites = new SpriteSheetSource();
const characters = new CharacterSource();
const renderer = new AvatarRenderer([sprites, new PlaceholderSource()], new PixelComposer(), characters);
sprites.load();
const charactersReady = characters.load();

// ================================================================ 입장 화면: 캐릭터 고르기
let avatar = loadSaved()?.avatar ?? null;
$('#nickname').value = loadSaved()?.nickname || randomNickname();

function pickCharacter(id) {
  avatar = id ? { sprite: id } : null;
  document.querySelectorAll('#charGrid button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.id === id)));
}

// 이미 가게에 들어와 있는 캐릭터는 고를 수 없다(한 캐릭터는 한 명만)
let takenSprites = new Set();
let entering = false;
function applyTaken(list) {
  if (masterMode || !Array.isArray(list)) return;
  takenSprites = new Set(list);
  const buttons = [...document.querySelectorAll('#charGrid button')];
  if (!buttons.length) return;
  for (const b of buttons) {
    const taken = takenSprites.has(b.dataset.id);
    b.disabled = taken;
    b.title = taken ? '다른 손님이 쓰고 있어요' : '';
  }
  const free = buttons.filter((b) => !b.disabled).map((b) => b.dataset.id);
  if (!avatar?.sprite || takenSprites.has(avatar.sprite)) pickCharacter(free[Math.floor(Math.random() * free.length)] ?? null);
  $('#randomBtn').hidden = free.length < 2;
  if (!entering) $('#enterBtn').disabled = free.length === 0;
  $('#pickNote').hidden = takenSprites.size === 0;
  $('#pickNote').textContent = free.length === 0
    ? '지금은 모든 캐릭터가 가게 안에 있어요. 누가 나가면 바로 고를 수 있어요.'
    : '흐리게 보이는 캐릭터는 다른 손님이 쓰고 있어요.';
}

async function buildPicker() {
  await charactersReady;
  const grid = $('#charGrid');
  if (!characters.ready()) {
    // 그림을 못 불러오면 도트 캐릭터로 입장할 수 있게 둔다
    grid.textContent = '캐릭터 그림을 불러오지 못했어요. 임의의 도트 캐릭터로 입장합니다.';
    avatar = randomAvatar();
    return;
  }
  const ids = masterMode ? characters.masters : characters.guests;
  $('#randomBtn').hidden = ids.length < 2;
  grid.replaceChildren(...ids.map((id, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.id = id;
    b.setAttribute('aria-label', `${masterMode ? '마스터' : '손님'} ${i + 1}번 캐릭터`);
    b.append(characters.thumb(id, 72));
    b.addEventListener('click', () => pickCharacter(id));
    return b;
  }));
  const saved = avatar?.sprite;
  pickCharacter(ids.includes(saved) ? saved : ids[Math.floor(Math.random() * ids.length)]);
  applyTaken([...takenSprites]);
}

// 미리보기: 좌우를 번갈아 보며 걷다가 건배
const pv = $('#preview');
const pctx = pv.getContext('2d');
let pvT = 0;
let pvLast = performance.now();
function previewLoop(now) {
  if ($('#entry').hidden) return;
  pvT += (now - pvLast) / 1000;
  pvLast = now;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (pv.width !== 200 * dpr) { pv.width = 200 * dpr; pv.height = 220 * dpr; }
  pctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  pctx.clearRect(0, 0, 200, 220);
  if (avatar) {
    const phase = pvT % 6.6;
    const anim = phase < 2.2 ? 'idle' : phase < 5.2 ? 'walk' : 'cheers';
    const flip = phase >= 3.7 && phase < 5.2;
    renderer.draw(pctx, avatar, 100, 204,
      { dir: flip ? 'left' : 'right', anim, t: anim === 'cheers' ? phase - 5.2 : pvT, flip }, avatar.sprite ? 1.75 : 2);
  }
  requestAnimationFrame(previewLoop);
}

$('#randomBtn').addEventListener('click', () => {
  const ids = (masterMode ? characters.masters : characters.guests).filter((id) => !takenSprites.has(id));
  if (ids.length) pickCharacter(ids[Math.floor(Math.random() * ids.length)]);
});

async function refreshStatus() {
  try {
    const s = await api.status();
    loadedVersion ??= s.version ?? null;
    $('#hallStatus').textContent = `홀 ${s.hall.count}/${s.hall.capacity}명 · 별실 ${s.rooms}개 · ${s.counter.mode === 'MASTER' ? `${s.counter.name}·알바` : s.counter.name} 근무중`;
    applyTaken(s.taken);
  } catch {
    $('#hallStatus').textContent = '가게 문 여는 중…';
  }
}

if (inviteCode) {
  api.invite(inviteCode)
    .then((r) => { showInvite(`📩 초대받은 별실 「${r.name}」 (${r.count}/${r.capacity}) 로 바로 입장해요`); })
    .catch(() => showInvite('초대 링크가 만료됐어요. 홀로 입장합니다.'));
}
function showInvite(text) {
  const n = $('#inviteNotice');
  n.textContent = text;
  n.hidden = false;
}
if (masterMode) {
  $('#masterField').hidden = false;
  $('#pickLabel').textContent = '마스터 캐릭터';
  $('#enterBtn').textContent = '🍶 마스터로 출근';
}

$('#entryForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  unlockAudio();
  const btn = $('#enterBtn');
  btn.disabled = true;
  entering = true;
  $('#entryError').textContent = '';
  const nickname = $('#nickname').value.trim();
  await charactersReady;
  if (!avatar && characters.ready() && !masterMode) { btn.disabled = false; entering = false; return; }   // 고를 캐릭터가 없음
  avatar ??= randomAvatar();
  try {
    let res;
    if (masterMode) {
      res = await api.masterLogin($('#masterSecret').value, nickname, avatar);
    } else {
      res = await api.enter(nickname, avatar, inviteCode).catch(async (err) => {
        if (inviteCode && err.code === 'ROOM_NOT_FOUND') return api.enter(nickname, avatar, null);
        throw err;
      });
    }
    $('#masterSecret').value = '';
    save({ nickname, avatar });
    startGame(res, inviteCode);
  } catch (err) {
    $('#entryError').textContent = err.message;
    btn.disabled = false;
    entering = false;
    await refreshStatus();
  }
});

// ================================================================ 게임
let game = null;
let net = null;
let currentSpace = null;
let isMaster = false;
let selfId = null;
let selfProp = 'none';
let selfSprite = null;
let tipShown = false;
const TOUCH = window.matchMedia('(pointer: coarse)').matches;
if (TOUCH) $('#chatInput').placeholder = '말 걸기…';

// 새로고침해도 자리를 지키기 위한 세션 메모(이 탭에서만 유효). Cloudflare 판(transport 'ws')만 복귀를 지원한다.
const SESSION_KEY = 'donghof.session';
let session = null;
let leaving = false;
function saveSession(patch) {
  if (!session) return;
  Object.assign(session, patch);
  try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(session)); } catch { /* noop */ }
}
function clearSession() {
  session = null;
  try { sessionStorage.removeItem(SESSION_KEY); } catch { /* noop */ }
}
function loadSession() {
  try {
    const v = JSON.parse(sessionStorage.getItem(SESSION_KEY));
    return v && v.transport === 'ws' && typeof v.token === 'string' ? v : null;
  } catch { return null; }
}
/** 가게를 완전히 나가 입장 화면으로 */
function exitToEntry() {
  leaving = true;
  net?.leave();
  clearSession();
  location.href = location.pathname;
}

// ---- 배포 감지: 서버 버전이 이 화면을 불러온 때와 달라졌으면 스스로 다시 불러온다 ----
// 새로고침해도 같은 자리로 복귀하므로 손님에게는 화면이 한 번 깜빡이는 정도다.
let loadedVersion = null;
let reloadPending = false;
async function checkVersion() {
  try {
    const { version } = await api.status();
    if (!version) return;
    if (loadedVersion === null) { loadedVersion = version; return; }
    if (version !== loadedVersion && !reloadPending) {
      reloadPending = true;
      reloadWhenIdle();
    }
  } catch { /* 다음 기회에 */ }
}
function reloadWhenIdle() {
  // 채팅을 치는 중이거나 창이 열려 있으면 끝날 때까지 기다린다
  const busy = $('#chatInput').value.trim() !== '' || document.querySelector('dialog[open]') || !$('#ctxMenu').hidden;
  if (busy) return void setTimeout(reloadWhenIdle, 1500);
  leaving = true;       // 확인 창 없이
  location.reload();
}
setInterval(() => { if (net && !document.hidden) checkVersion(); }, 5 * 60_000);
// 다른 창을 보다가 돌아왔을 때도 확인한다(새로 올린 그림·동작이 바로 보이게). 너무 잦지 않게 30초에 한 번까지만.
let lastVersionCheck = 0;
document.addEventListener('visibilitychange', () => {
  if (!net || document.hidden || Date.now() - lastVersionCheck < 30_000) return;
  lastVersionCheck = Date.now();
  checkVersion();
});

function showBanner(text) {
  const b = $('#banner');
  b.textContent = text;
  b.hidden = false;
}
function hideBanner() {
  $('#banner').hidden = true;
}

// 실수로 새로고침·탭 닫기를 누르면 브라우저가 한 번 물어본다
window.addEventListener('beforeunload', (e) => {
  if (!net || leaving) return;
  e.preventDefault();
  e.returnValue = '';
});

function startGame(res, invite = null, resumed = false) {
  session = { token: res.token, spaceId: res.spaceId, invite, transport: res.transport ?? 'stomp' };
  if (res.resume) Object.assign(session, res.resume);
  saveSession({});
  $('#entry').hidden = true;
  $('#game').hidden = false;
  startBgm();          // 꺼 두지 않았으면 배경음악을 튼다(새로고침으로 돌아온 경우에는 화면을 한 번 누를 때 소리가 난다)
  if (inviteCode) history.replaceState(null, '', location.pathname);

  game ??= new Game($('#stage'), renderer, {
    onMove: (x, y) => { net?.move(x, y); saveSession({ x, y }); },
    onDoor: () => openRooms(),
    onExit: () => askExit(),
    onPrimary: () => closeMenu(),
    onContext: (target, cx, cy) => openMenu(target, cx, cy),
    onSelfProp: (prop) => {
      avatar.prop = prop;
      saveSession({ prop });
      save({ nickname: $('#nickname').value.trim(), avatar });
    },
    onSnapshot: (d) => onSnapshot(d),
    onChatLog: (name, text, kind, extra) => logChat(name, text, kind, extra),
    onCounter: (c) => {
      $('#counterBadge').replaceChildren(...(c.mode === 'MASTER' ? [`🍶 ${c.name}`, wide(' · 🧑‍🍳 알바')] : ['🧑‍🍳 알바', wide(' 부르기')]));
    },
    onDish: (d) => showDish(d),
    onRoster: (count) => renderSpaceName(count),
    onLayout: (box) => layoutHud(box),
    onPresence: (kind, id, nickname) => presence(kind, id, nickname),
    onOther: (ev) => onOtherEvent(ev),
  });
  game.resize();

  let opened = false;
  net = createNet(res, invite, (ev) => game.handle(ev), (state, info) => {
    if (leaving) return;
    if (state === 'open') { opened = true; return; }
    if (state === 'reconnecting') return showBanner('다시 연결하는 중…');
    if (state === 'reconnected') {
      hideBanner();
      checkVersion();   // 배포 때문에 끊긴 거라면 화면도 새 버전으로
      return;
    }
    hideBanner();
    if (info) console.warn('connection', info);
    if (resumed && !opened) {          // 복귀 실패(만료·만석 등): 입장 화면으로
      net = null;
      clearSession();
      $('#game').hidden = true;
      stopBgm();
      $('#entry').hidden = false;
      $('#entryError').textContent = '이전 자리가 정리됐어요. 다시 입장해 주세요.';
      requestAnimationFrame(previewLoop);
      return;
    }
    if (info === 'CHARACTER_TAKEN' || info === 'CHARACTER_RETIRED') clearSession();   // 같은 캐릭터로는 돌아갈 수 없으니 입장 화면에서 다시 고른다
    $('#disconnectText').textContent = info === 'replaced'
      ? '다른 탭에서 같은 자리로 접속했어요.'
      : info === 'CHARACTER_RETIRED'
        ? '쓰시던 캐릭터가 지금은 쉬는 중이에요. 다른 캐릭터로 다시 들어와 주세요.'
      : info === 'CHARACTER_TAKEN'
        ? '자리를 비운 사이 다른 손님이 같은 캐릭터로 들어왔어요. 다른 캐릭터로 다시 들어와 주세요.'
        : '잠깐 자리를 비우셨나 봐요. 다시 들어오시겠어요?';
    if (!$('#disconnectModal').open) $('#disconnectModal').showModal();
  }, () => (Number.isFinite(session?.x)
    ? { spaceId: session.spaceId, x: session.x, y: session.y, prop: session.prop } : null));
  net.connect();
}

function onSnapshot(d) {
  // 홀과 별실의 대화는 따로다: 다른 공간으로 옮기면 이전 공간에서 본 대화를 화면에서 지운다
  if (currentSpace && currentSpace.id !== d.space.id) {
    $('#chatLog').replaceChildren();
    $('#historyList').replaceChildren();
    $('#toast').hidden = true;
    setWhisper(null);
  }
  currentSpace = d.space;
  isMaster = d.self.role === 'MASTER';
  selfId = d.self.id;
  selfProp = d.self.avatar.prop;
  selfSprite = d.self.avatar.sprite ?? null;
  saveSession({ spaceId: d.space.id, invite: d.space.inviteCode ?? null, x: d.self.x, y: d.self.y, prop: selfProp });
  closeMenu();
  creatingRoom(false);
  const inRoom = d.space.type === 'PRIVATE';
  renderSpaceName(d.players.filter((p) => p.role !== 'MASTER').length);
  $('#leaveRoomBtn').hidden = !inRoom;
  $('#copyInviteBtn').hidden = !inRoom || !d.space.inviteCode;
  $('#roomsBtn').hidden = inRoom;
  $('#orderInbox').hidden = !isMaster;
  $('#roomModal').open && $('#roomModal').close();
  for (const t of leaving$.values()) clearTimeout(t);   // 공간을 옮기면 이전 공간의 알림은 버린다
  leaving$.clear();
  logChat('', inRoom ? `「${d.space.name}」에 들어왔어요.` : (TOUCH ? '홀에 들어왔어요. 바닥을 눌러 걸어 보세요!' : '홀에 들어왔어요. WASD 키나 바닥 클릭으로 걸어 보세요!'), 'system');
  // 빈 홀에 혼자 들어왔으면 바로 친구를 부를 수 있게 권한다
  if (!inRoom && !isMaster && d.players.filter((p) => p.role !== 'MASTER').length <= 1) {
    logChat('', '지금은 홀에 혼자예요. 친구를 불러 같이 한잔해요!', 'system', { invite: true });
  }
  if (!tipShown) {
    tipShown = true;
    logChat('', TOUCH ? '사람이나 테이블을 길게 누르면 할 수 있는 일이 나와요.' : '사람이나 테이블을 우클릭하면 할 수 있는 일이 나와요.', 'system');
  }
}

function renderSpaceName(count) {
  if (!currentSpace) return;
  const s = currentSpace;
  // 좁은 화면에서는 .wide 부분이 빠져 "홀 3/30" 처럼 짧아진다
  $('#spaceName').replaceChildren(...(s.type === 'PRIVATE'
    ? [`🏮 ${s.name} `, wide('('), `${count}/${s.capacity}`, wide(')'), s.locked ? ' 🔒' : '']
    : [wide('동네호프 '), '홀 ', wide('('), `${count}/${s.capacity}`, wide(')')]));
}

/** 넓은 화면에서만 보이는 글자 조각(폰에서는 상단 버튼이 한 줄에 들어가게 뺀다) */
function wide(text) {
  const span = document.createElement('span');
  span.className = 'wide';
  span.textContent = text;
  return span;
}

// 홀에 혼자 들어왔을 때 권하는 초대 링크
async function shareHall(btn) {
  const url = `${location.origin}/`;
  try {
    if (TOUCH && navigator.share) { await navigator.share({ title: '동네호프.io', text: '동네호프에서 한잔해요 🍻', url }); return; }
    await navigator.clipboard.writeText(url);
    btn.textContent = '✅ 복사됨';
    toastText('링크를 복사했어요! 친구에게 보내 주세요 📩');
  } catch (e) {
    if (e?.name !== 'AbortError') prompt('친구에게 보낼 링크', url);
  }
}

function onOtherEvent(ev) {
  const d = ev.data;
  switch (ev.type) {
    case 'error':
      if (d.code === 'RATE_LIMITED') return toastText('조금만 천천히요~ 🙏');
      toastText(d.message);
      creatingRoom(false);
      if (d.code === 'WHISPER_GONE') setWhisper(null);
      if (['WRONG_PASSWORD', 'TOO_MANY_ATTEMPTS', 'ROOM_FULL', 'ROOM_NOT_FOUND'].includes(d.code)) loadRooms();
      return;
    case 'order.ack':
      logChat('', `🧾 ${d.dish} 주문 완료 — ${d.message}`, 'system');
      return;
    case 'room.created':
      lastInvite = d.inviteCode;
      return;
    case 'order.new': return addOrder(d);
    case 'order.done': document.querySelector(`[data-order="${CSS.escape(d.orderId)}"]`)?.remove(); return;
    default:
  }
}

// ---------------- 채팅/건배/주문
$('#chatForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const input = $('#chatInput');
  const text = input.value.trim();
  if (!text) { input.blur(); return; }   // 빈 Enter: 채팅창에서 빠져나온다
  if (whisperTo) net.whisper(whisperTo.id, text);
  else net.chat(text);
  input.value = '';
  updateCount();
});

// 글자 수 안내: 80자 제한에 가까워지면 보여 준다
const CHAT_MAX = 80;
function updateCount() {
  const n = $('#chatInput').value.length;
  const c = $('#chatCount');
  c.hidden = n < CHAT_MAX - 20;
  c.textContent = `${n}/${CHAT_MAX}`;
  c.classList.toggle('full', n >= CHAT_MAX);
}
$('#chatInput').addEventListener('input', updateCount);

// 귓속말: 상대를 정해 두면 입력한 말이 그 사람에게만 간다
let whisperTo = null;
function setWhisper(target) {
  whisperTo = target;
  $('#whisperChip').hidden = !target;
  if (target) {
    $('#whisperName').textContent = `🤫 ${target.nickname}님에게만`;
    $('#chatInput').focus();
  }
}
$('#whisperOff').addEventListener('click', () => setWhisper(null));

// 지난 대화: 화면의 몇 줄은 금방 사라지므로, 이 공간에서 본 대화를 모아 둔다
$('#historyBtn').addEventListener('click', () => {
  const p = $('#historyPanel');
  p.hidden = !p.hidden;
  if (!p.hidden) $('#historyList').scrollTop = $('#historyList').scrollHeight;
});
$('#historyClose').addEventListener('click', () => { $('#historyPanel').hidden = true; });

// 배경음악 켜고 끄기(고른 값은 다음에도 그대로)
function paintBgm() {
  const on = bgmWanted();
  $('#bgmBtn').textContent = on ? '🎵' : '🔇';
  $('#bgmBtn').setAttribute('aria-pressed', String(on));
}
paintBgm();
$('#bgmBtn').addEventListener('click', () => { unlockAudio(); setBgm(!bgmWanted()); paintBgm(); });
// 새로고침으로 돌아오면 브라우저가 소리를 막아 둔다: 처음 화면을 누르거나 키를 칠 때 풀어 준다
for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, () => { if (!$('#game').hidden) unlockAudio(); }, { passive: true });

// 알바 부르기(홀·별실 어디서나): 위쪽 '알바' 표시를 누른다
$('#counterBadge').addEventListener('click', (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  openMenu({ kind: 'counter', name: game?.counter.name ?? '알바', mode: game?.counter.mode ?? 'ALBA' }, r.left, r.bottom + 6);
});
$('#askPickBtn').addEventListener('click', () => { $('#orderModal').close(); net.alba('recommend'); });
$('#cheersBtn').addEventListener('click', () => { unlockAudio(); net.cheers(); });

const menuButton = (m) => {
  const b = document.createElement('button');
  b.type = 'button';
  const icon = document.createElement('span');
  icon.textContent = m.emoji;
  b.append(icon, m.name);
  b.addEventListener('click', () => { net.order(m.name); $('#orderModal').close(); });
  return b;
};
$('#drinkGrid').replaceChildren(...DRINK_MENU.map(menuButton));
$('#menuGrid').replaceChildren(...MENU.map(menuButton));
$('#orderBtn').addEventListener('click', () => $('#orderModal').showModal());
$('#customOrderForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = $('#customDish').value.trim();
  if (!v) return;
  net.order(v);
  $('#customDish').value = '';
  $('#orderModal').close();
});

// ---------------- 별실
let lastInvite = null;
$('#roomsBtn').addEventListener('click', () => openRooms());
$('#leaveRoomBtn').addEventListener('click', () => net.leaveRoom());
$('#copyInviteBtn').addEventListener('click', async () => {
  const code = currentSpace?.inviteCode || lastInvite;
  if (!code) return;
  const url = `${location.origin}/?invite=${code}`;
  try {
    await navigator.clipboard.writeText(url);
    toastText('초대 링크를 복사했어요! 친구에게 보내 주세요 📩');
    logChat('', `🔗 복사된 초대 링크: ${url}`, 'system');
    const btn = $('#copyInviteBtn');
    btn.replaceChildren('✅', wide(' 복사됨'));
    setTimeout(() => { btn.replaceChildren('🔗', wide(' 초대링크')); }, 2500);
  } catch {
    prompt('초대 링크', url);
  }
});

function openRooms() {
  if (currentSpace?.type === 'PRIVATE') return;
  loadRooms();
  if (!$('#roomModal').open) $('#roomModal').showModal();
}

async function loadRooms() {
  const list = $('#roomList');
  let rooms = [];
  try { rooms = await api.rooms(); } catch { /* noop */ }
  if (!rooms.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = '아직 열린 테이블이 없어요. 첫 테이블을 잡아 보세요!';
    list.replaceChildren(li);
    return;
  }
  list.replaceChildren(...rooms.map((r) => {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = `${r.locked ? '🔒 ' : ''}${r.name}`;
    const cnt = document.createElement('span');
    cnt.textContent = `${r.count}/${r.capacity}`;
    const btn = document.createElement('button');
    btn.textContent = r.count >= r.capacity ? '만석' : '합석';
    btn.disabled = r.count >= r.capacity;
    btn.addEventListener('click', () => {
      let pw = null;
      if (r.locked) {
        pw = prompt(`「${r.name}」 비밀번호 4자리`);
        if (pw === null) return;
      }
      net.joinRoom(r.id, pw);
    });
    li.append(name, cnt, btn);
    return li;
  }));
}

$('#createRoomForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const pw = $('#roomPw').value.trim();
  if (pw && !/^\d{4}$/.test(pw)) return toastText('비밀번호는 숫자 4자리예요.');
  if (creating) return;
  creatingRoom(true);
  net.createRoom($('#roomName').value.trim(), Number($('#roomCap').value), pw || null);
  $('#roomName').value = '';
  $('#roomPw').value = '';
});
// 방을 만들고 들어갈 때까지 버튼에 진행 중임을 보여 준다
let creating = false;
let creatingTimer = null;
function creatingRoom(on) {
  creating = on;
  const btn = $('#createRoomBtn');
  btn.disabled = on;
  btn.textContent = on ? '⏳ 테이블 잡는 중…' : '테이블 만들기';
  clearTimeout(creatingTimer);
  if (on) creatingTimer = setTimeout(() => { creatingRoom(false); toastText('테이블을 잡지 못했어요. 다시 시도해 주세요.'); }, 12000);
}

// ---------------- 조작 버튼·채팅을 장면 폭에 맞추기
function layoutHud({ left, width, viewport }) {
  const el = $('#game');
  // 장면이 화면을 거의 다 채우거나 너무 좁으면 화면 전체를 쓴다
  const full = width < 480 || viewport - width < 40;
  el.style.setProperty('--hud-left', full ? '0px' : `${left}px`);
  el.style.setProperty('--hud-width', full ? '100%' : `${width}px`);
}

// ---------------- 들어옴/나감 알림(새로고침처럼 바로 돌아오는 경우는 알리지 않는다)
const leaving$ = new Map();
function presence(kind, id, nickname) {
  if (!nickname) return;
  if (kind === 'leave') {
    leaving$.set(id, setTimeout(() => { leaving$.delete(id); logChat('', `${nickname}님이 나갔어요.`, 'system'); }, 4000));
    return;
  }
  if (leaving$.has(id)) { clearTimeout(leaving$.get(id)); leaving$.delete(id); return; }
  document.querySelectorAll('#chatLog li.invite').forEach((el) => el.remove());   // 누가 왔으면 '혼자예요' 권유는 거둔다
  logChat('', `${nickname}님이 들어왔어요.`, 'system');
}

// ---------------- 나가는 문
function askExit() {
  if ($('#exitModal').open) return;
  const inRoom = currentSpace?.type === 'PRIVATE';
  $('#exitTitle').textContent = inRoom ? '홀로 나가시겠어요?' : '가게에서 나가시겠어요?';
  $('#exitText').textContent = inRoom ? '별실에서 나와 홀로 돌아갑니다.' : '오늘도 수고하셨어요. 입장 화면으로 돌아갑니다.';
  $('#exitModal').showModal();
  $('#exitNo').focus();
}
$('#exitNo').addEventListener('click', () => $('#exitModal').close());
$('#exitYes').addEventListener('click', () => {
  $('#exitModal').close();
  if (currentSpace?.type === 'PRIVATE') net.leaveRoom();
  else exitToEntry();
});

// ---------------- 우클릭(모바일: 길게 누르기) 메뉴
const PROP_ICONS = [['beer', '🍺', '생맥주'], ['soju', '🍶', '소주잔'], ['highball', '🥃', '하이볼'], ['plate', '🍽️', '안주 접시'], ['none', '✋', '빈손']];

function closeMenu() {
  $('#ctxMenu').hidden = true;
}

function openMenu(target, cx, cy) {
  const menu = $('#ctxMenu');
  const items = [];
  const item = (label, run) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    b.textContent = label;
    b.addEventListener('click', () => { closeMenu(); run(); });
    items.push(b);
  };
  const title = (text) => { const h = document.createElement('h4'); h.textContent = text; items.push(h); };
  const line = () => items.push(document.createElement('hr'));
  const emotes = () => {
    item('😂 웃기', () => net.act('laugh'));
    item('👏 박수 치기', () => net.act('clap'));
    item('💃 춤추기', () => net.act('dance'));
    item('💤 졸기', () => net.act('sleep'));
  };
  const props = () => {
    const row = document.createElement('div');
    row.className = 'row';
    for (const [id, icon, label] of PROP_ICONS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = icon;
      b.title = label;
      b.setAttribute('aria-label', `${label} 들기`);
      b.setAttribute('aria-pressed', String(id === selfProp));
      b.addEventListener('click', () => { closeMenu(); selfProp = id; net.setProp(id); });
      row.append(b);
    }
    items.push(row);
  };
  const mention = (name) => {
    const input = $('#chatInput');
    input.value = `${name} `;
    input.focus();
  };

  switch (target.kind) {
    case 'player':
      title(target.nickname);
      item('🍻 짠 하기', () => net.act('clink', target.id));
      item('🍶 한 잔 따라주기', () => net.act('pour', target.id));
      item('🙌 하이파이브', () => net.act('highfive', target.id));
      item('👋 인사하기', () => net.act('wave', target.id));
      line();
      item('🪑 합석하기', () => game.joinNear(target.id));
      line();
      item('💬 말 걸기', () => mention(`${target.nickname}님,`));
      item('🤫 귓속말', () => setWhisper({ id: target.id, nickname: target.nickname }));
      if (target.role === 'MASTER') item('🍢 주문하기', () => $('#orderModal').showModal());
      break;
    case 'self':
      title('나');
      emotes();
      if (!selfSprite) {     // 통짜 그림 캐릭터는 소품이 그림에 포함돼 있다
        line();
        title('손에 들기');
        props();
      }
      break;
    case 'counter':
      title(target.name);
      item('🍢 주문하기', () => $('#orderModal').showModal());
      item('🎲 오늘의 추천', () => net.alba('recommend'));
      item('💬 알바에게 말 걸기', () => net.alba('talk'));
      break;
    case 'door':
      title('별실');
      item('🚪 별실 둘러보기', () => game.goDoor());
      break;
    case 'exit':
      title('나가는 문');
      item(currentSpace?.type === 'PRIVATE' ? '🚪 홀로 나가기' : '🚪 가게에서 나가기', () => game.goExit());
      break;
    default:
      item('👣 여기로 이동', () => game.walk(target.x, target.y));
      line();
      emotes();
  }
  menu.replaceChildren(...items);
  menu.hidden = false;
  // 화면 밖으로 나가지 않게
  const r = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(cx, window.innerWidth - r.width - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(cy, window.innerHeight - r.height - 8))}px`;
}
document.addEventListener('pointerdown', (e) => {
  if (!$('#ctxMenu').hidden && !$('#ctxMenu').contains(e.target) && e.target !== $('#stage')) closeMenu();
});
window.addEventListener('blur', closeMenu);

// ---------------- 키보드: WASD·방향키로 걷기(PC)
const STEER_KEYS = { KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
const held = new Set();
function steer() {
  let x = 0, y = 0;
  for (const code of held) { x += STEER_KEYS[code][0]; y += STEER_KEYS[code][1]; }
  game?.steer(Math.sign(x), Math.sign(y));
}
function releaseKeys() { if (held.size) { held.clear(); steer(); } }
// 글을 쓰는 중이거나 창이 떠 있으면 걷지 않는다. 자판이 한글이어도 되게 글자가 아니라 키 자리(code)로 본다.
function typingNow() {
  const el = document.activeElement;
  return (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable))
    || !!document.querySelector('dialog[open]');
}
document.addEventListener('keydown', (e) => {
  if (!STEER_KEYS[e.code] || $('#game').hidden || e.ctrlKey || e.metaKey || e.altKey) return;
  if (typingNow()) { releaseKeys(); return; }
  e.preventDefault();                       // 방향키로 화면이 밀리지 않게
  if (!held.has(e.code)) { held.add(e.code); closeMenu(); steer(); }
});
document.addEventListener('keyup', (e) => { if (held.delete(e.code)) steer(); });
window.addEventListener('blur', releaseKeys);
document.addEventListener('visibilitychange', () => { if (document.hidden) releaseKeys(); });
document.addEventListener('focusin', () => { if (typingNow()) releaseKeys(); });

// ---------------- 키보드: Enter 로 채팅창, Esc 로 닫기
document.addEventListener('keydown', (e) => {
  if ($('#game').hidden) return;
  if (e.key === 'Escape') {
    closeMenu();
    $('#historyPanel').hidden = true;
    if (document.activeElement === $('#chatInput') && !$('#chatInput').value) setWhisper(null);   // 빈 입력창에서 Esc: 귓속말 끝
    if (document.activeElement === $('#chatInput')) $('#chatInput').blur();
    return;
  }
  if (e.key !== 'Enter' || e.isComposing) return;
  const el = document.activeElement;
  const typing = el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT');
  // 메뉴·모달 안의 버튼은 Enter 로 누를 수 있어야 한다. 그 밖(건배 버튼 등에 포커스가 남은 경우)은 채팅창으로.
  if (typing || el?.closest?.('.ctx-menu') || document.querySelector('dialog[open]')) return;
  e.preventDefault();
  $('#chatInput').focus();
});

// ---------------- 마스터 주문서
function addOrder(o) {
  if (document.querySelector(`[data-order="${CSS.escape(o.orderId)}"]`)) return;
  const li = document.createElement('li');
  li.dataset.order = o.orderId;
  const title = document.createElement('div');
  const strong = document.createElement('b');
  strong.textContent = o.dish;
  title.append(strong, ` — ${o.nickname} (${o.spaceName})`);
  const comment = document.createElement('input');
  comment.maxLength = 60;
  comment.placeholder = '서빙 멘트 (비우면 기본 설명)';
  const btn = document.createElement('button');
  btn.textContent = '🍽 서빙';
  btn.addEventListener('click', () => net.serve(o.orderId, comment.value.trim()));
  li.append(title, comment, btn);
  $('#orderList').append(li);
}

// ---------------- 공용 UI
function logChat(name, text, kind = '', extra = null) {
  const make = () => {
    const li = document.createElement('li');
    if (kind) li.className = kind;
    if (name) {
      const b = document.createElement('b');
      b.textContent = name;
      li.append(b);
    }
    li.append(text);
    if (extra?.suggest) {          // 알바 추천: 바로 주문
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'log-action';
      btn.textContent = `${extra.suggest} 주문`;
      btn.addEventListener('click', () => { net?.order(extra.suggest); btn.disabled = true; });
      li.append(btn);
    }
    if (extra?.invite) {           // 혼자일 때: 친구 부르기
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'log-action';
      btn.textContent = TOUCH && navigator.share ? '🔗 친구 부르기' : '🔗 링크 복사';
      btn.addEventListener('click', () => shareHall(btn));
      li.classList.add('invite');
      li.append(btn);
    }
    return li;
  };
  const li = make();
  const log = $('#chatLog');
  log.append(li);
  while (log.children.length > 6) log.firstElementChild.remove();
  setTimeout(() => li.remove(), extra?.invite ? 60000 : extra?.suggest ? 30000 : 20000);
  // 기록 패널에는 계속 남는다
  const list = $('#historyList');
  const stick = list.scrollHeight - list.scrollTop - list.clientHeight < 30;
  const h = make();
  const time = document.createElement('time');
  time.textContent = new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
  h.prepend(time);
  list.append(h);
  while (list.children.length > 300) list.firstElementChild.remove();
  if (stick) list.scrollTop = list.scrollHeight;
}

let toastTimer = null;
function toastText(text) {
  const t = $('#toast');
  const p = document.createElement('b');
  p.textContent = text;
  t.replaceChildren(p);
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}

function showDish(d) {
  const t = $('#toast');
  const img = document.createElement('img');
  img.src = d.dish.imageUrl;
  img.alt = d.dish.name;
  const box = document.createElement('div');
  const b = document.createElement('b');
  b.textContent = `${d.nickname}님의 ${d.dish.name}`;
  const p = document.createElement('p');
  p.textContent = `${d.by}: ${d.comment}`;
  box.append(b, p);
  t.replaceChildren(img, box);
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 6000);
  logChat(d.by, `${d.nickname}님께 ${d.dish.name} 서빙!`, 'npc');
}

$('#reenterBtn').addEventListener('click', () => { leaving = true; location.reload(); });

function save(v) { try { localStorage.setItem('donghof.profile', JSON.stringify(v)); } catch { /* noop */ } }
function loadSaved() { try { return JSON.parse(localStorage.getItem('donghof.profile')); } catch { return null; } }

buildPicker();
refreshStatus();
// 입장 화면에 머무는 동안 누가 들어오고 나가는지(고를 수 있는 캐릭터) 따라간다
setInterval(() => { if (!$('#entry').hidden && !document.hidden) refreshStatus(); }, 8000);   // 서버 호출을 아끼려고 8초마다(선점 여부는 입장할 때 서버가 다시 확인한다)
const saved = loadSession();
if (saved && !inviteCode && !masterMode) {
  // 새로고침 복귀: 같은 자리, 같은 공간으로
  startGame({ token: saved.token, spaceId: saved.spaceId, transport: 'ws',
    resume: Number.isFinite(saved.x) ? { x: saved.x, y: saved.y, prop: saved.prop } : null }, saved.invite, true);
} else {
  requestAnimationFrame(previewLoop);
}
