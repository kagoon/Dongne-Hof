// 로컬 통합 테스트:  (터미널 1) npm run dev -- --var MASTER_SECRET:local-test-secret-123
//                    (터미널 2) npm test
// 주의: 홀을 30명으로 채우므로 반드시 로컬(wrangler dev)에서만 돌릴 것.
import WebSocket from 'ws';
import assert from 'node:assert/strict';

const BASE = process.env.BASE ?? 'http://localhost:8787';
const MASTER_SECRET = process.env.MASTER_SECRET ?? 'local-test-secret-123';
const AVATAR = { body: 'female', hair: 'ponytail', hairColor: '#3b2a20', outfit: 'hoodie', outfitColor: '#c0392b', prop: 'beer' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function post(path, body) {
  const res = await fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify(body) });
  return { status: res.status, ...(await res.json()) };
}
const get = async (path) => (await fetch(BASE + path)).json();

/** 입장 시도. 성공하면 {ws, snap, events}, 거절되면 {error} */
function join(token, spaceId, cred = {}, origin = BASE) {
  return new Promise((resolve) => {
    const ws = new WebSocket(BASE.replace('http', 'ws') + '/ws?space=' + spaceId, { origin });
    const events = [];
    let done = false;
    ws.on('open', () => ws.send(JSON.stringify({ op: 'hello', token, ...cred })));
    ws.on('message', (raw) => {
      const ev = JSON.parse(raw.toString());
      events.push(ev);
      if (done) return;
      if (ev.type === 'snapshot') { done = true; resolve({ ws, snap: ev.data, events }); }
      if (ev.type === 'error') { done = true; resolve({ error: ev.data.code }); }
    });
    ws.on('unexpected-response', (_, res) => { done = true; resolve({ error: 'HTTP_' + res.statusCode }); });
    ws.on('error', () => { if (!done) { done = true; resolve({ error: 'SOCKET' }); } });
  });
}
const enter = async (nickname, inviteCode) => {
  for (;;) {
    const r = await post('/api/enter', { nickname, avatar: AVATAR, inviteCode });
    if (r.code !== 'RATE_LIMITED') return r;
    await sleep(600);   // IP당 입장 속도 제한에 걸리면 잠깐 쉰다
  }
};
const waitFor = async (events, type, ms = 2000) => {
  for (let t = 0; t < ms; t += 25) {
    const hit = events.find((e) => e.type === type);
    if (hit) return hit.data;
    await sleep(25);
  }
  throw new Error('timeout waiting for ' + type);
};
const test = async (name, fn) => { await fn(); console.log('PASS', name); };

await test('입력 검증과 출처 확인', async () => {
  assert.equal((await post('/api/enter', { nickname: '   ', avatar: AVATAR })).code, 'INVALID_NICKNAME');
  assert.equal((await post('/api/enter', { nickname: 'a', avatar: { ...AVATAR, hair: 'mohawk' } })).code, 'INVALID_AVATAR');
  assert.equal((await post('/api/enter', { nickname: 'a', avatar: AVATAR, inviteCode: 'NOPE1234' })).code, 'ROOM_NOT_FOUND');
  const e = await enter('출처검사');
  assert.equal((await join(e.token, 'hall', {}, 'https://evil.example')).error, 'HTTP_403');
  assert.equal((await join('forged.token', 'hall')).error, 'UNAUTHORIZED');
  assert.equal((await join(e.token, 'r-doesnotexist1')).error, 'HTTP_404');
});

const open = [];
let owner, room;

await test('별실: 비밀번호, 잠금, 초대, 만석', async () => {
  const o = await enter('방장');
  owner = await join(o.token, 'hall');
  open.push(owner.ws);
  assert.equal(owner.snap.space.type, 'HALL');
  assert.equal(await waitFor(owner.events, 'npc.say').then((d) => d.name), '알바');

  room = await post('/api/rooms', { token: o.token, name: '2차 테이블', capacity: 4, password: '1234' });
  assert.match(room.roomId, /^r-/);
  assert.equal((await post('/api/rooms', { token: o.token, name: 'x', capacity: 9 })).code, 'INVALID_ROOM');
  assert.equal((await post('/api/rooms', { token: o.token, name: 'x', capacity: 4, password: '12' })).code, 'INVALID_PASSWORD_FORMAT');

  const inRoom = await join(o.token, room.roomId, { invite: room.inviteCode });
  owner.ws.close();
  open.push(inRoom.ws);
  assert.equal(inRoom.snap.space.inviteCode, room.inviteCode);
  assert.equal(inRoom.snap.space.locked, true);

  const list = await get('/api/rooms');
  assert.equal(list.find((r) => r.id === room.roomId).count, 1);
  assert.ok(!JSON.stringify(list).includes(room.inviteCode), '목록에 초대 코드가 노출되면 안 됨');

  const guest = await enter('틀리는손님');
  assert.equal((await join(guest.token, room.roomId, { password: '0000' })).error, 'WRONG_PASSWORD');
  assert.equal((await join(guest.token, room.roomId, {})).error, 'WRONG_PASSWORD');
  const ok = await join(guest.token, room.roomId, { password: '1234' });
  open.push(ok.ws);
  assert.equal(ok.snap.players.length, 2);

  const attacker = await enter('공격자');
  for (let i = 0; i < 4; i++) assert.equal((await join(attacker.token, room.roomId, { password: '000' + i })).error, 'WRONG_PASSWORD');
  assert.equal((await join(attacker.token, room.roomId, { password: '0009' })).error, 'TOO_MANY_ATTEMPTS');
  assert.equal((await join(attacker.token, room.roomId, { password: '1234' })).error, 'TOO_MANY_ATTEMPTS');

  const viaLink = await enter('초대손님1', room.inviteCode);
  assert.equal(viaLink.spaceId, room.roomId);
  open.push((await join(viaLink.token, room.roomId, { invite: room.inviteCode })).ws);
  const fourth = await enter('초대손님2', room.inviteCode.toLowerCase());
  open.push((await join(fourth.token, room.roomId, { invite: room.inviteCode })).ws);
  const fifth = await enter('늦은손님');
  assert.equal((await join(fifth.token, room.roomId, { invite: room.inviteCode })).error, 'ROOM_FULL');
  assert.equal((await enter('더늦은손님', room.inviteCode)).code, 'ROOM_FULL');
});

await test('별실 안에서만 채팅·건배가 공유되고, 주문은 알바가 서빙', async () => {
  // 방이 만석이라 한 명을 내보내고 들어간다
  open.pop().close();
  await sleep(200);
  const a = await enter('홀손님');
  const hall = await join(a.token, 'hall');
  open.push(hall.ws);
  const b = await enter('방손님');
  const inRoom = await join(b.token, room.roomId, { invite: room.inviteCode });
  open.push(inRoom.ws);

  inRoom.ws.send(JSON.stringify({ op: 'chat', text: '  우리끼리\u0000 비밀 얘기  ' }));
  inRoom.ws.send(JSON.stringify({ op: 'cheers' }));
  inRoom.ws.send(JSON.stringify({ op: 'order', dish: '명란 감자전' }));
  assert.equal((await waitFor(inRoom.events, 'chat')).text, '우리끼리 비밀 얘기');
  await waitFor(inRoom.events, 'cheers');
  const served = await waitFor(inRoom.events, 'dish.served');
  assert.equal(served.dish.name, '명란 감자전');
  assert.equal(served.by, '알바');
  await sleep(200);
  assert.ok(!hall.events.some((e) => ['chat', 'cheers', 'dish.served'].includes(e.type)), '홀에 별실 대화가 새면 안 됨');

  inRoom.ws.send(JSON.stringify({ op: 'cheers' }));
  await sleep(200);
  assert.ok(inRoom.events.some((e) => e.type === 'error' && e.data.code === 'RATE_LIMITED'), '건배 쿨다운');

  hall.ws.send(JSON.stringify({ op: 'move', x: -500, y: 99999 }));
  const mv = await waitFor(hall.events, 'player.move');
  assert.deepEqual([mv.x, mv.y], [40, 770]);
  hall.events.length = 0;
  hall.ws.send(JSON.stringify({ op: 'move', x: 430, y: 481 }));   // 테이블 한가운데
  const onTable = await waitFor(hall.events, 'player.move');
  assert.ok(((onTable.x - 430) / 30) ** 2 + ((onTable.y - 480) / 14) ** 2 >= 1, '테이블 위에는 설 수 없음');
  const svg = await fetch(BASE + served.dish.imageUrl);
  assert.equal(svg.headers.get('content-type'), 'image/svg+xml');
  assert.match(served.dish.imageUrl, /^\/api\/dishes\/image\?v=2/, '메뉴판에 없는 안주는 생성 그림');
  hall.ws.send(JSON.stringify({ op: 'order', dish: '계란 말이' }));
  const menuDish = (await waitFor(hall.events, 'dish.served')).dish;
  assert.equal(menuDish.imageUrl, '/assets/dishes/gyeranmari.svg', '메뉴판 안주는 고정 그림');
  assert.equal((await fetch(BASE + menuDish.imageUrl)).status, 200);
});

await test('우클릭 상호작용, 소품 바꾸기, 새로고침 복귀', async () => {
  const a = await enter('짠돌이');
  const b = await enter('짠순이');
  const A = await join(a.token, 'hall');
  const B = await join(b.token, 'hall');
  A.ws.send(JSON.stringify({ op: 'act', kind: 'clink', targetId: B.snap.self.id }));
  const act = await waitFor(B.events, 'act');
  assert.deepEqual([act.kind, act.nickname, act.targetNickname], ['clink', '짠돌이', '짠순이']);
  A.ws.send(JSON.stringify({ op: 'act', kind: '__proto__' }));
  A.ws.send(JSON.stringify({ op: 'act', kind: 'clink', targetId: 'p-nobody' }));
  A.ws.send(JSON.stringify({ op: 'prop', prop: 'sword' }));
  A.ws.send(JSON.stringify({ op: 'prop', prop: 'highball' }));
  assert.equal((await waitFor(B.events, 'player.prop')).prop, 'highball');
  assert.equal(B.events.filter((e) => e.type === 'act').length, 1, '잘못된 요청은 퍼지지 않음');
  A.ws.send(JSON.stringify({ op: 'move', x: 300, y: 500 }));
  await waitFor(B.events, 'player.move');

  // 새로고침: 소켓이 끊기고 같은 토큰으로 기억한 자리·소품과 함께 돌아온다
  A.ws.close();
  await sleep(200);
  const back = await join(a.token, 'hall', { resume: { x: 300, y: 500, prop: 'highball' } });
  assert.deepEqual([back.snap.self.id, back.snap.self.x, back.snap.self.y, back.snap.self.avatar.prop], [A.snap.self.id, 300, 500, 'highball']);
  const wild = await join(b.token, 'hall', { resume: { x: 1e9, y: -1e9, prop: 'sword' } });
  assert.deepEqual([wild.snap.self.x, wild.snap.self.y, wild.snap.self.avatar.prop], [1160, 300, 'beer'], '복귀 좌표는 경계 안으로');
  back.ws.close(); wild.ws.close(); B.ws.close();
  await sleep(200);
});

await test('마스터: 인증, 주문서, 서빙, 퇴근 유예', async () => {
  assert.equal((await post('/api/master/login', { secret: 'wrong', nickname: '사장', avatar: AVATAR })).code, 'MASTER_AUTH_FAILED');
  const m = await post('/api/master/login', { secret: MASTER_SECRET, nickname: '사장', avatar: AVATAR });
  assert.ok(m.token, JSON.stringify(m));
  const master = await join(m.token, 'hall');
  assert.equal(master.snap.self.role, 'MASTER');
  assert.deepEqual(master.snap.self.avatar, { sprite: 'm1' }, '마스터 전용 캐릭터(기본 m1)');
  for (const sprite of ['m1', 'a1', 'c99', 'c00', '../x', 7]) {
    assert.equal((await post('/api/enter', { nickname: '사칭', avatar: { sprite } })).code, 'INVALID_AVATAR', String(sprite));
  }
  const pic = await enter('그림손님'); // 기본 enter 는 파츠 아바타
  const g2 = await post('/api/enter', { nickname: '그림손님', avatar: { sprite: 'c32', hair: 'ignored' } });
  const G2 = await join(g2.token, 'hall');
  assert.deepEqual(G2.snap.self.avatar, { sprite: 'c32' });
  G2.ws.send(JSON.stringify({ op: 'prop', prop: 'beer' }));
  await sleep(150);
  assert.ok(G2.events.some((e) => e.type === 'error' && e.data.code === 'INVALID_AVATAR'), '그림 캐릭터는 소품 변경 불가');
  G2.ws.close(); void pic;
  assert.equal(master.snap.counter.mode, 'MASTER');
  assert.equal((await post('/api/master/login', { secret: MASTER_SECRET, nickname: '둘째', avatar: AVATAR })).code, 'MASTER_ALREADY_ONLINE');
  assert.equal((await join(m.token, room.roomId, { invite: room.inviteCode })).error, 'MASTER_HALL_ONLY');

  const g = await enter('단골');
  const guest = await join(g.token, 'hall');
  open.push(guest.ws);
  guest.ws.send(JSON.stringify({ op: 'order', dish: '골뱅이무침' }));
  const order = await waitFor(master.events, 'order.new');
  assert.equal(order.dish, '골뱅이무침');
  guest.ws.send(JSON.stringify({ op: 'master.serve', orderId: order.orderId }));
  await sleep(150);
  assert.ok(guest.events.some((e) => e.type === 'error' && e.data.code === 'NOT_MASTER'));
  master.ws.send(JSON.stringify({ op: 'master.serve', orderId: order.orderId, comment: '오늘은 서비스야' }));
  const served = await waitFor(guest.events, 'dish.served');
  assert.equal(served.comment, '오늘은 서비스야');
  assert.equal(served.by, '마스터 사장');

  guest.ws.send(JSON.stringify({ op: 'order', dish: '노가리' }));
  for (let t = 0; master.events.filter((e) => e.type === 'order.new').length < 2; t++) {
    assert.ok(t < 80, '두 번째 주문서가 오지 않음');
    await sleep(25);
  }
  master.ws.close();
  await sleep(500);
  assert.equal((await get('/api/status')).counter.mode, 'MASTER', '유예 중에는 아직 마스터');
  guest.events.length = 0;
  const back = await waitFor(guest.events, 'counter', 20000);
  assert.equal(back.mode, 'ALBA');
  assert.equal((await waitFor(guest.events, 'dish.served', 3000)).dish.name, '노가리', '밀린 주문은 알바가 이어받음');
});

await test('귓속말은 둘에게만, 알바 부르기와 오늘의 추천, 술 주문', async () => {
  const [a, b, c] = await Promise.all([enter('귓A'), enter('귓B'), enter('귓C')]);
  const [A, B, C] = await Promise.all([join(a.token, 'hall'), join(b.token, 'hall'), join(c.token, 'hall')]);
  A.ws.send(JSON.stringify({ op: 'whisper', targetId: B.snap.self.id, text: '둘만의 얘기' }));
  assert.equal((await waitFor(B.events, 'whisper')).text, '둘만의 얘기');
  assert.equal((await waitFor(A.events, 'whisper')).targetNickname, '귓B', '보낸 사람에게도 확인용으로 온다');
  await sleep(200);
  assert.ok(!C.events.some((e) => e.type === 'whisper'), '다른 사람에게는 가지 않는다');
  A.ws.send(JSON.stringify({ op: 'whisper', targetId: 'p-nobody', text: 'x' }));
  await sleep(150);
  assert.ok(A.events.some((e) => e.type === 'error' && e.data.code === 'WHISPER_GONE'));
  A.ws.send(JSON.stringify({ op: 'alba', kind: 'recommend' }));
  await sleep(400);   // 입장 인사(npc.say)와 구분하려고 잠깐 기다린다
  const rec = true;
  const pick = C.events.filter((e) => e.type === 'npc.say').map((e) => e.data).find((d) => d.suggest);
  assert.ok(rec && pick && pick.toId === A.snap.self.id && pick.text.includes(pick.suggest), '추천은 메뉴 이름과 부른 사람을 담는다');
  B.ws.send(JSON.stringify({ op: 'order', dish: '생맥주' }));
  const served = await waitFor(B.events, 'dish.served', 3000);
  assert.equal(served.dish.imageUrl, '/assets/dishes/beer.svg');
  for (const x of [A, B, C]) x.ws.close();
});

await test('캐릭터는 가게 전체에서 한 명만: 선점, 별실 이동, 나가면 풀림', async () => {
  const pick = (sprite, nickname = '픽') => post('/api/enter', { nickname, avatar: { sprite } });
  await sleep(9000);   // 앞 시험에서 쓴 캐릭터가 풀리기를 기다린다
  // 여럿이 동시에 같은 캐릭터를 골라도 한 명만 받는다
  const rush = await Promise.all(Array.from({ length: 12 }, (_, i) => pick('c32', 'r' + i)));
  assert.equal(rush.filter((r) => r.token).length, 1, '동시에 골라도 한 명만');
  const a = rush.find((r) => r.token);
  assert.equal((await pick('c32', '나중')).code, 'CHARACTER_TAKEN', '입장 전이라도 먼저 고른 사람이 잡는다');
  assert.ok((await get('/api/status')).taken.includes('c32'));
  const A = await join(a.token, 'hall');
  assert.ok(A.snap);
  // 별실로 옮겨도(새 연결 → 이전 연결 닫기) 계속 잡고 있다
  const room = await post('/api/rooms', { token: a.token, name: '캐릭방', capacity: 4 });
  const R = await join(a.token, room.roomId, { invite: room.inviteCode });
  A.ws.close();
  await sleep(400);
  assert.equal((await pick('c32')).code, 'CHARACTER_TAKEN', '별실에 있는 동안에도 홀에서 못 고른다');
  // 새로고침처럼 잠깐 끊겼다 돌아오는 동안에는 남이 못 가져간다
  R.ws.close();
  await sleep(1500);
  assert.equal((await pick('c32')).code, 'CHARACTER_TAKEN', '나간 직후에는 유예');
  const back = await join(a.token, room.roomId, { invite: room.inviteCode });
  assert.ok(back.snap, '본인은 같은 캐릭터로 돌아올 수 있다');
  back.ws.close();
  await sleep(9000);
  assert.ok(!(await get('/api/status')).taken.includes('c32'), '완전히 나가면 풀린다');
  const b = await pick('c32', '다음');
  assert.ok(b.token, '풀린 캐릭터는 다음 사람이 고른다');
});

await test('홀 정원 30명: 60명이 동시에 들어와도 정확히 30명', async () => {
  for (const ws of open.splice(0)) ws.close();
  await sleep(500);
  assert.equal((await get('/api/status')).hall.count, 0);
  const tokens = [];
  for (let i = 0; i < 60; i++) {
    const e = await enter('손님' + i);
    assert.ok(e.token, JSON.stringify(e));
    tokens.push(e.token);
  }
  const results = await Promise.all(tokens.map((t) => join(t, 'hall')));
  const ok = results.filter((r) => r.snap);
  assert.equal(ok.length, 30);
  assert.equal(results.filter((r) => r.error === 'HALL_FULL').length, 30);
  assert.equal((await get('/api/status')).hall.count, 30);
  assert.equal((await enter('만석손님')).code, 'HALL_FULL');
  // 같은 토큰으로 새 탭: 자리 수는 그대로, 이전 연결이 끊긴다
  const dup = await join(tokens[results.indexOf(ok[0])], 'hall');
  assert.ok(dup.snap);
  await sleep(300);
  assert.equal((await get('/api/status')).hall.count, 30);
  dup.ws.close();
  for (const r of ok) r.ws.close();
  await sleep(500);
  assert.equal((await get('/api/status')).hall.count, 0);
});

console.log('ALL PASS');
process.exit(0);
