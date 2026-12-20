// REST + 실시간 연결 래퍼. 백엔드가 둘이라 전송 방식도 둘이다(화면 코드는 차이를 모른다).
//   - 'stomp': Spring Boot (STOMP, 연결 하나로 공간을 옮겨 다님)   → StompNet
//   - 'ws'   : Cloudflare Durable Objects (공간마다 소켓을 새로 연결) → WsNet
// 어느 쪽인지는 /api/enter 응답의 transport 로 정해진다(없으면 stomp).

async function request(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || `요청 실패 (${res.status})`);
    err.code = data.code;
    err.status = res.status;
    throw err;
  }
  return data;
}

export const api = {
  status: () => request('GET', '/api/status'),
  rooms: () => request('GET', '/api/rooms'),
  invite: (code) => request('GET', `/api/invite?code=${encodeURIComponent(code)}`),
  enter: (nickname, avatar, inviteCode) => request('POST', '/api/enter', { nickname, avatar, inviteCode }),
  masterLogin: (secret, nickname, avatar) => request('POST', '/api/master/login', { secret, nickname, avatar }),
};

class StompNet {
  /**
   * @param {string} token  /api/enter 로 받은 1회성 세션 토큰
   * @param {(ev:{type:string,data:any,ts:number})=>void} onEvent
   * @param {(state:'open'|'closed'|'error', info?:string)=>void} onState
   */
  constructor(token, onEvent, onState) {
    this.token = token;
    this.onEvent = onEvent;
    this.onState = onState;
    this.client = null;
  }

  connect() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    this.client = new window.StompJs.Client({
      brokerURL: `${proto}://${location.host}/ws`,
      connectHeaders: { token: this.token },
      reconnectDelay: 0,            // 세션은 1회성: 끊기면 다시 입장
      heartbeatIncoming: 0,
      heartbeatOutgoing: 0,
      onConnect: () => {
        this.client.subscribe('/user/queue/events', (msg) => {
          try { this.onEvent(JSON.parse(msg.body)); } catch (e) { console.error(e); }
        });
        this.send('/app/hello', {});
        this.onState('open');
      },
      onStompError: (frame) => this.onState('error', frame.headers?.message),
      onWebSocketClose: () => this.onState('closed'),
    });
    this.client.activate();
  }

  send(destination, body) {
    if (!this.client?.connected) return;
    this.client.publish({ destination, body: JSON.stringify(body ?? {}) });
  }

  move(x, y) { this.send('/app/move', { x, y }); }
  chat(text) { this.send('/app/chat', { text }); }
  cheers() { this.send('/app/cheers', {}); }
  order(dish) { this.send('/app/order', { dish }); }
  createRoom(name, capacity, password) { this.send('/app/room.create', { name, capacity, password }); }
  joinRoom(roomId, password) { this.send('/app/room.join', { roomId, password }); }
  joinInvite(inviteCode) { this.send('/app/room.join', { inviteCode }); }
  leaveRoom() { this.send('/app/room.leave', {}); }
  serve(orderId, comment) { this.send('/app/master.serve', { orderId, comment }); }
  // Spring 판에는 아직 없는 기능(우클릭 상호작용, 소품 바꾸기)
  act() {}
  setProp() {}
  leave() { this.onState = () => {}; this.client?.deactivate(); }
}

/**
 * Cloudflare Durable Objects 용. 공간(홀/별실)마다 객체가 따로라서, 방을 옮길 때 소켓을 새로 연다.
 * 새 공간 입장이 확정(snapshot)된 뒤에야 이전 소켓을 닫는다 → 만석·비번 오류로 실패해도 원래 자리에 남는다.
 * 연결이 끊기면(배포, 네트워크 순단) 같은 자리로 조용히 다시 붙는다.
 */
const RETRY_DELAYS = [800, 1500, 3000, 5000, 8000, 12000];
const CLOSE_REPLACED = 4001;      // 같은 사람이 다른 탭에서 접속
const CLOSE_ROOM_GONE = 4004;     // 별실이 폐쇄됨

class WsNet {
  constructor(entry, inviteCode, onEvent, onState, getResume) {
    this.token = entry.token;
    this.spaceId = entry.spaceId;     // 현재(또는 처음 들어갈) 공간
    this.invite = inviteCode;         // 현재 공간의 초대 코드(재접속용)
    this.firstResume = entry.resume ?? null;
    this.getResume = getResume ?? (() => null);
    this.onEvent = onEvent;
    this.onState = onState;
    this.sock = null;
    this.switching = false;
    this.pinger = null;
    this.retry = 0;
    this.retryTimer = null;
    this.left = false;
  }

  connect() {
    const cred = this.invite ? { invite: this.invite } : {};
    if (this.firstResume) cred.resume = this.firstResume;
    this.#open(this.spaceId, cred, 'initial');
    this.pinger = setInterval(() => {
      if (this.sock?.readyState === WebSocket.OPEN) this.sock.send('ping');
    }, 30000);
  }

  /** @param {'initial'|'switch'|'reconnect'} mode */
  #open(spaceId, credentials, mode) {
    if (this.switching || this.left) return;
    this.switching = true;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws?space=${encodeURIComponent(spaceId)}`);
    let joined = false;

    const failed = (ev) => {
      this.switching = false;
      ws.onclose = null;
      ws.onmessage = null;
      try { ws.close(); } catch { /* noop */ }
      if (mode === 'reconnect') return this.#retryLater(ev?.data?.code);
      if (ev) this.onEvent(ev);
      else if (mode === 'switch') this.onEvent({ type: 'error', data: { code: 'ROOM_NOT_FOUND', message: '방에 들어갈 수 없어요.' } });
      if (mode === 'initial') this.onState(ev ? 'error' : 'closed', ev?.data?.message);
    };

    ws.onopen = () => ws.send(JSON.stringify({ op: 'hello', token: this.token, ...credentials }));
    ws.onmessage = (e) => {
      if (e.data === 'pong') return;
      let ev;
      try { ev = JSON.parse(e.data); } catch { return; }
      if (!joined) {
        if (ev.type === 'error') return failed(ev);   // 입장 거절: 이전 공간에 그대로 남는다
        if (ev.type !== 'snapshot') return;
        joined = true;
        this.switching = false;
        const old = this.sock;
        this.sock = ws;
        this.spaceId = ev.data.space.id;
        this.invite = ev.data.space.inviteCode ?? null;
        if (old) { old.onmessage = null; old.onclose = null; old.close(1000); }
        const wasRetrying = this.retry > 0;
        this.retry = 0;
        if (mode === 'initial') this.onState('open');
        else if (wasRetrying) this.onState('reconnected');
      }
      this.onEvent(ev);
    };
    ws.onclose = (e) => {
      if (!joined) return failed(null);
      if (ws !== this.sock || this.left) return;
      this.sock = null;
      if (e.code === CLOSE_REPLACED) return this.onState('closed', 'replaced');
      if (e.code === CLOSE_ROOM_GONE) { this.spaceId = 'hall'; this.invite = null; }
      this.onState('reconnecting');
      this.#retryLater();
    };
  }

  #retryLater(lastError) {
    // 토큰 만료·만석처럼 다시 해도 안 될 이유면 바로 포기한다
    const hopeless = ['UNAUTHORIZED', 'HALL_FULL', 'ROOM_FULL', 'CHARACTER_TAKEN', 'CHARACTER_RETIRED'].includes(lastError);
    if (this.left) return;
    if (hopeless || this.retry >= RETRY_DELAYS.length) {
      this.retry = 0;
      return this.onState('closed', lastError);
    }
    if (lastError === 'ROOM_NOT_FOUND' || lastError === 'WRONG_PASSWORD') { this.spaceId = 'hall'; this.invite = null; }
    const delay = RETRY_DELAYS[this.retry++] + Math.random() * 400;
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      const cred = this.invite ? { invite: this.invite } : {};
      const resume = this.getResume();
      if (resume && this.spaceId === resume.spaceId) cred.resume = resume;
      this.#open(this.spaceId, cred, 'reconnect');
    }, delay);
  }

  #send(msg) {
    if (this.sock?.readyState === WebSocket.OPEN) this.sock.send(JSON.stringify(msg));
  }

  move(x, y) { this.#send({ op: 'move', x, y }); }
  chat(text) { this.#send({ op: 'chat', text }); }
  cheers() { this.#send({ op: 'cheers' }); }
  order(dish) { this.#send({ op: 'order', dish }); }
  serve(orderId, comment) { this.#send({ op: 'master.serve', orderId, comment }); }
  act(kind, targetId) { this.#send({ op: 'act', kind, targetId }); }
  whisper(targetId, text) { this.#send({ op: 'whisper', targetId, text }); }
  alba(kind) { this.#send({ op: 'alba', kind }); }
  setProp(prop) { this.#send({ op: 'prop', prop }); }

  async createRoom(name, capacity, password) {
    try {
      const r = await request('POST', '/api/rooms', { token: this.token, name, capacity, password });
      this.onEvent({ type: 'room.created', data: r });
      this.#open(r.roomId, { invite: r.inviteCode }, 'switch');
    } catch (err) {
      this.onEvent({ type: 'error', data: { code: err.code, message: err.message } });
    }
  }

  joinRoom(roomId, password) { this.#open(roomId, { password }, 'switch'); }
  leaveRoom() { this.#open('hall', {}, 'switch'); }

  /** 스스로 나가기: 끊김 안내도 재접속도 없이 연결을 닫는다 */
  leave() {
    this.left = true;
    clearInterval(this.pinger);
    clearTimeout(this.retryTimer);
    const ws = this.sock;
    this.sock = null;
    if (ws) { ws.onclose = null; ws.onmessage = null; ws.close(1000); }
  }
}

/**
 * @param {{token:string, spaceId:string, transport?:string}} entry  /api/enter 응답
 * @param {string|null} inviteCode 초대 링크로 들어온 경우
 * @param {(ev:{type:string,data:any,ts:number})=>void} onEvent
 * @param {(state:'open'|'reconnecting'|'reconnected'|'closed'|'error', info?:string)=>void} onState
 * @param {()=>({spaceId:string,x:number,y:number,prop:string}|null)} [getResume] 재접속 때 돌아갈 자리
 */
export function createNet(entry, inviteCode, onEvent, onState, getResume) {
  return entry.transport === 'ws'
    ? new WsNet(entry, inviteCode, onEvent, onState, getResume)
    : new StompNet(entry.token, onEvent, onState);
}
