// Worker 진입점(무상태): REST 는 여기서 처리하고, /ws 는 해당 공간의 Durable Object 로 넘긴다.
// 그 밖의 경로는 정적 프론트(assets)가 응답한다.
import { HALL_ID, ROOM_ID_RE, errorView, sha256, timingSafeEqual } from './util.js';
import { dishSvg } from './dish.js';

export { Lobby } from './lobby.js';
export { Space } from './space.js';

const STATUS = {
  HALL_FULL: 409, ROOM_FULL: 409, MASTER_ALREADY_ONLINE: 409,
  ROOM_NOT_FOUND: 404,
  RATE_LIMITED: 429, TOO_MANY_ATTEMPTS: 429, TOO_MANY_ROOMS: 429,
  MASTER_AUTH_FAILED: 401, UNAUTHORIZED: 401,
  MASTER_DISABLED: 403, MASTER_HALL_ONLY: 403,
};

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});
const error = (code) => json(errorView(code), STATUS[code] ?? 400);

const lobbyOf = (env) => env.LOBBY.get(env.LOBBY.idFromName('lobby'));
const spaceOf = (env, id) => env.SPACE.get(env.SPACE.idFromName(id));

async function body(request) {
  const text = await request.text();
  if (text.length > 4096) return null;
  try {
    const data = JSON.parse(text);
    return data && typeof data === 'object' ? data : null;
  } catch {
    return null;
  }
}

/** 다른 사이트의 페이지가 방문자 브라우저로 요청을 보내는 것을 막는다 */
function sameOrigin(request, url) {
  const origin = request.headers.get('Origin');
  if (!origin) return request.method === 'GET' && request.headers.get('Upgrade') !== 'websocket';
  try {
    return new URL(origin).host === url.host;
  } catch {
    return false;
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    try {
      if (path === '/ws') return await connect(request, env, url);
      if (path.startsWith('/api/')) return await api(request, env, url, path);
      return env.ASSETS.fetch(request);
    } catch (e) {
      console.error('request failed', path, e);
      return json({ code: 'INTERNAL', message: '잠시 문제가 생겼어요.' }, 500);
    }
  },
};

async function connect(request, env, url) {
  if (request.headers.get('Upgrade') !== 'websocket') return new Response('expected websocket', { status: 426 });
  if (!sameOrigin(request, url)) return new Response('forbidden origin', { status: 403 });
  const id = url.searchParams.get('space') ?? '';
  if (id !== HALL_ID && !ROOM_ID_RE.test(id)) return new Response('bad space', { status: 400 });
  return spaceOf(env, id).fetch(request);
}

async function api(request, env, url, path) {
  const method = request.method;
  const ip = request.headers.get('CF-Connecting-IP') ?? 'local';

  if (method === 'GET' && path === '/api/status') {
    const [hall, rooms, taken] = await Promise.all([
      spaceOf(env, HALL_ID).hallInfo(), lobbyOf(env).roomCount(), lobbyOf(env).takenSprites()]);
    return json({ hall: { count: hall.count, capacity: hall.capacity }, counter: hall.counter, rooms, taken, transport: 'ws',
      version: env.APP_VERSION || env.CF_VERSION_METADATA?.id || 'dev',   // APP_VERSION 은 로컬 테스트용
    });
  }

  if (method === 'GET' && path === '/api/rooms') return json(await lobbyOf(env).listRooms());

  if (method === 'GET' && path === '/api/invite') {
    const room = await lobbyOf(env).findInvite(url.searchParams.get('code'));
    return room ? json({ name: room.name, count: room.count, capacity: room.capacity }) : error('ROOM_NOT_FOUND');
  }

  if (method === 'GET' && path === '/api/dishes/image') {
    const name = (url.searchParams.get('name') ?? '').slice(0, 60);
    return new Response(dishSvg(name), {
      headers: {
        'content-type': 'image/svg+xml',
        'cache-control': 'public, max-age=2592000',
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
      },
    });
  }

  if (method !== 'POST') return json({ code: 'NOT_FOUND', message: 'not found' }, 404);
  if (!sameOrigin(request, url)) return json({ code: 'FORBIDDEN', message: 'forbidden origin' }, 403);
  const req = await body(request);
  if (!req) return error('BAD_REQUEST');

  // 무가입 입장: 토큰을 받고, 이어서 /ws 로 연결한다. 정원의 최종 판정은 공간 객체가 한다.
  if (path === '/api/enter') {
    let spaceId = HALL_ID;
    if (typeof req.inviteCode === 'string' && req.inviteCode.trim()) {
      const room = await lobbyOf(env).findInvite(req.inviteCode);
      if (!room) return error('ROOM_NOT_FOUND');
      if (room.count >= room.capacity) return error('ROOM_FULL');
      spaceId = room.id;
    } else {
      const hall = await spaceOf(env, HALL_ID).hallInfo();
      if (hall.count >= hall.capacity) return error('HALL_FULL');
    }
    const issued = await lobbyOf(env).issueToken(ip, req.nickname, req.avatar, 'GUEST');
    if (issued.error) return error(issued.error);
    return json({ ...issued, spaceId, transport: 'ws' });
  }

  // 마스터 별도 인증: 시크릿(MASTER_SECRET)이 없으면 기능 자체가 꺼진다
  if (path === '/api/master/login') {
    if (!env.MASTER_SECRET) return error('MASTER_DISABLED');
    if (!(await lobbyOf(env).masterAttemptAllowed(ip))) return error('RATE_LIMITED');
    const given = typeof req.secret === 'string' ? req.secret : '';
    // 길이가 달라도 비교 시간이 같도록 해시끼리 비교한다
    if (!timingSafeEqual(await sha256(given), await sha256(env.MASTER_SECRET))) {
      console.warn('master login failed', ip);
      return error('MASTER_AUTH_FAILED');
    }
    const hall = await spaceOf(env, HALL_ID).hallInfo();
    if (hall.masterOnline) return error('MASTER_ALREADY_ONLINE');
    const issued = await lobbyOf(env).issueToken(ip, req.nickname, req.avatar, 'MASTER');
    if (issued.error) return error(issued.error);
    return json({ ...issued, spaceId: HALL_ID, transport: 'ws' });
  }

  if (path === '/api/rooms') {
    const created = await lobbyOf(env).createRoom(req.token, req.name, req.capacity, req.password);
    return created.error ? error(created.error) : json(created);
  }

  return json({ code: 'NOT_FOUND', message: 'not found' }, 404);
}
