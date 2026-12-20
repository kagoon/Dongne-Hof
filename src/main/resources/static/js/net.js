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
 */
class WsNet {
  constructor(entry, inviteCode, onEvent, onState) {
    this.resume = entry.resume ?? null;   // 새로고침 복귀 시 {x, y, prop}
    this.token = entry.token;
    this.firstSpace = entry.spaceId;
    this.inviteCode = inviteCode;
    this.onEvent = onEvent;
    this.onState = onState;
    this.sock = null;
    this.switching = false;
    this.pinger = null;
  }

  connect() {
    const cred = this.inviteCode ? { invite: this.inviteCode } : {};
    if (this.resume) cred.resume = this.resume;
    this.#open(this.firstSpace, cred, true);
    this.pinger = setInterval(() => {
      if (this.sock?.readyState === WebSocket.OPEN) this.sock.send('ping');
    }, 30000);
  }

  #open(spaceId, credentials, initial = false) {
    if (this.switching) return;
    this.switching = true;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws?space=${encodeURIComponent(spaceId)}`);
    let joined = false;

    ws.onopen = () => ws.send(JSON.stringify({ op: 'hello', token: this.token, ...credentials }));
    ws.onmessage = (e) => {
      if (e.data === 'pong') return;
      let ev;
      try { ev = JSON.parse(e.data); } catch { return; }
      if (!joined) {
        if (ev.type === 'error') {          // 입장 거절: 이전 공간에 그대로 남는다
          this.switching = false;
          ws.onclose = null;
          ws.close();
          this.onEvent(ev);
          if (initial) this.onState('error', ev.data?.message);
          return;
        }
        if (ev.type !== 'snapshot') return;
        joined = true;
        this.switching = false;
        const old = this.sock;
        this.sock = ws;
        if (old) { old.onmessage = null; old.onclose = null; old.close(1000); }
        if (initial) this.onState('open');
      }
      this.onEvent(ev);
    };
    ws.onclose = () => {
      if (ws === this.sock) {
        clearInterval(this.pinger);
        this.onState('closed');
      } else if (!joined) {
        this.switching = false;
        if (initial) this.onState('closed');
        else this.onEvent({ type: 'error', data: { code: 'ROOM_NOT_FOUND', message: '방에 들어갈 수 없어요.' } });
      }
    };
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
  setProp(prop) { this.#send({ op: 'prop', prop }); }

  /** 스스로 나가기: 끊김 안내 없이 연결을 닫는다 */
  leave() {
    clearInterval(this.pinger);
    const ws = this.sock;
    this.sock = null;
    if (ws) { ws.onclose = null; ws.onmessage = null; ws.close(1000); }
  }

  async createRoom(name, capacity, password) {
    try {
      const r = await request('POST', '/api/rooms', { token: this.token, name, capacity, password });
      this.onEvent({ type: 'room.created', data: r });
      this.#open(r.roomId, { invite: r.inviteCode });
    } catch (err) {
      this.onEvent({ type: 'error', data: { code: err.code, message: err.message } });
    }
  }

  joinRoom(roomId, password) { this.#open(roomId, { password }); }
  leaveRoom() { this.#open('hall', {}); }
}

/**
 * @param {{token:string, spaceId:string, transport?:string}} entry  /api/enter 응답
 * @param {string|null} inviteCode 초대 링크로 들어온 경우
 * @param {(ev:{type:string,data:any,ts:number})=>void} onEvent
 * @param {(state:'open'|'closed'|'error', info?:string)=>void} onState
 */
export function createNet(entry, inviteCode, onEvent, onState) {
  return entry.transport === 'ws'
    ? new WsNet(entry, inviteCode, onEvent, onState)
    : new StompNet(entry.token, onEvent, onState);
}
