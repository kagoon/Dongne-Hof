// 배경음악: 음원 파일 없이 WebAudio 로 그때그때 연주한다(느린 재즈풍 반주 + 호프집 웅성거림).
// 직접 만든 진행이라 저작권 걱정이 없고, 내려받을 파일도 없다. 나중에 mp3 로 바꾸려면 start()/stop() 만 바꾸면 된다.
import { audioContext } from './sound.js';

const KEY = 'hof.bgm';
const BPM = 82;
const BEAT = 60 / BPM;
const SWING = 0.62;                 // 8분음표 뒷박을 살짝 늦춘다
const AHEAD = 0.35;                 // 이만큼 앞까지 미리 예약한다(초)

// 코드: [베이스 음, 건반이 누르는 음들] — 미디 번호
const CHORDS = {
  Dm9: [38, [53, 57, 60, 64]], G13: [43, [53, 59, 64, 69]], Cmaj9: [36, [52, 55, 59, 62]], A7: [45, [49, 55, 58, 65]],
  Fmaj7: [41, [52, 57, 60, 64]], Em7: [40, [50, 55, 59, 62]], Am9: [45, [52, 55, 59, 60]], D9: [38, [54, 57, 60, 64]],
  Bb13: [46, [56, 62, 67, 72]], Ebmaj7: [39, [55, 58, 62, 65]],
};
const SONG = [
  ['Dm9', 'G13', 'Cmaj9', 'A7'], ['Dm9', 'G13', 'Cmaj9', 'A7'],
  ['Fmaj7', 'Em7', 'Dm9', 'G13'], ['Cmaj9', 'Am9', 'Dm9', 'G13'],
  ['Dm9', 'G13', 'Cmaj9', 'A7'], ['Fmaj7', 'Bb13', 'Em7', 'A7'],
  ['Dm9', 'G13', 'Em7', 'Am9'], ['D9', 'G13', 'Cmaj9', 'Ebmaj7'],
];
const SCALE = [0, 2, 4, 7, 9];      // 가락은 다장조 5음 안에서

const hz = (m) => 440 * 2 ** ((m - 69) / 12);

let a = null;        // AudioContext
let out = null;      // 음악 전체 음량
let timer = null;
let nextBar = 0;     // 다음 마디가 시작할 시각
let bar = 0;
let noise = null;    // 잡음 버퍼(브러시·웅성거림에 같이 쓴다)
let murmur = null;
let lastNote = 67;

export function bgmWanted() {
  try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; }
}

export function bgmPlaying() { return !!timer; }

/** 켜고 끄기. 고른 값은 다음에 들어올 때도 그대로다. */
export function setBgm(on) {
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* 저장이 막힌 브라우저 */ }
  if (on) startBgm(); else stopBgm();
}

export function startBgm() {
  if (timer || !bgmWanted()) return;
  a = audioContext();
  if (!a) return;
  out = a.createGain();
  out.gain.setValueAtTime(0.0001, a.currentTime);
  out.gain.exponentialRampToValueAtTime(0.5, a.currentTime + 2.5);     // 살며시 들어온다
  const comp = a.createDynamicsCompressor();                            // 소리가 겹쳐도 찢어지지 않게
  out.connect(comp).connect(a.destination);
  noise ??= makeNoise();
  startMurmur();
  nextBar = a.currentTime + 0.15;
  bar = 0;
  timer = setInterval(schedule, 100);
  schedule();
}

export function stopBgm() {
  if (!timer) return;
  clearInterval(timer);
  timer = null;
  const g = out, m = murmur;
  g.gain.cancelScheduledValues(a.currentTime);
  g.gain.setTargetAtTime(0.0001, a.currentTime, 0.25);
  setTimeout(() => { try { m?.stop(); } catch { /* 이미 멈춤 */ } g.disconnect(); }, 1500);
  out = null;
  murmur = null;
}

// 탭을 내려 두면 타이머가 느려져 박자가 밀린다: 숨기면 멈추고, 돌아오면 다시 시작한다
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (timer) { stopBgm(); resumeOnShow = true; } }
  else if (resumeOnShow) { resumeOnShow = false; startBgm(); }
});
let resumeOnShow = false;

function schedule() {
  if (!a || a.state !== 'running') { nextBar = Math.max(nextBar, (a?.currentTime ?? 0) + 0.1); return; }
  if (nextBar < a.currentTime - 0.2) nextBar = a.currentTime + 0.05;     // 한참 밀렸으면 지금부터 다시
  while (nextBar < a.currentTime + AHEAD) {
    playBar(nextBar, bar);
    nextBar += BEAT * 4;
    bar++;
  }
}

/** 박(0~4)을 시각으로: 뒷박 8분음표는 스윙만큼 늦다 */
function at(t0, beat) {
  const whole = Math.floor(beat), frac = beat - whole;
  return t0 + (whole + (frac >= 0.5 ? SWING + (frac - 0.5) * 2 * (1 - SWING) : frac * 2 * SWING)) * BEAT;
}

function playBar(t0, n) {
  const line = SONG[Math.floor(n / 4) % SONG.length];
  const [root, tones] = CHORDS[line[n % 4]];
  const nextRoot = CHORDS[SONG[Math.floor((n + 1) / 4) % SONG.length][(n + 1) % 4]][0];

  // 건반: 첫 박에 길게, 둘째 박 뒷박에 짧게 한 번 더
  tones.forEach((m, i) => keys(at(t0, 0) + i * 0.012, m, BEAT * 2.6, 0.055));
  if (n % 2 === 0) tones.slice(1).forEach((m, i) => keys(at(t0, 2.5) + i * 0.01, m, BEAT * 1.1, 0.035));

  // 베이스: 1박 근음, 3박 5도, 4박 뒷박에 다음 코드로 넘어가는 음
  bass(at(t0, 0), root, BEAT * 1.7);
  bass(at(t0, 2), root + 7, BEAT * 1.2);
  if (n % 2 === 1) bass(at(t0, 3.5), nextRoot + (nextRoot > root ? -1 : 1), BEAT * 0.45);

  // 드럼: 브러시로 쓸듯이
  for (let b = 0; b < 4; b++) {
    brush(at(t0, b), b % 2 ? 0.05 : 0.028, 0.09);
    brush(at(t0, b + 0.5), 0.016, 0.05);
  }
  kick(at(t0, 0), 0.16);
  if (n % 4 === 3) kick(at(t0, 2.5), 0.09);

  // 가락: 가끔, 띄엄띄엄(마디마다 0~3음). 앞 음에서 멀리 뛰지 않는다.
  const phrase = n % 8 < 6 && Math.random() < 0.7;
  if (phrase) {
    let beat = [0.5, 1, 1.5][Math.floor(Math.random() * 3)];
    const count = 1 + Math.floor(Math.random() * 3);
    for (let i = 0; i < count && beat < 3.6; i++) {
      lastNote = stepNote(lastNote);
      const len = [0.5, 1, 1.5][Math.floor(Math.random() * 3)];
      vibes(at(t0, beat), lastNote, BEAT * (len + 0.6), 0.05);
      beat += len;
    }
  }
}

function stepNote(from) {
  const pool = [];
  for (let oct = 5; oct <= 6; oct++) for (const s of SCALE) pool.push(12 * oct + s);     // 60~81
  const near = pool.filter((m) => m !== from && Math.abs(m - from) <= 5);
  return near[Math.floor(Math.random() * near.length)] ?? 67;
}

/** 전기 피아노 느낌: 사인파 + 한 옥타브 위 배음, 부드럽게 눌렀다 천천히 사라진다 */
function keys(t, m, len, vol) {
  const g = a.createGain();
  const f = a.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = 1500;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
  g.gain.exponentialRampToValueAtTime(vol * 0.45, t + 0.35);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  for (const [mult, type, k] of [[1, 'sine', 1], [2, 'sine', 0.22], [1.003, 'triangle', 0.3]]) {
    const o = a.createOscillator();
    const og = a.createGain();
    o.type = type;
    o.frequency.value = hz(m) * mult;
    og.gain.value = k;
    o.connect(og).connect(g);
    o.start(t);
    o.stop(t + len + 0.05);
  }
  g.connect(f).connect(out);
}

function bass(t, m, len) {
  const o = a.createOscillator();
  const g = a.createGain();
  const f = a.createBiquadFilter();
  o.type = 'triangle';
  o.frequency.value = hz(m);
  f.type = 'lowpass';
  f.frequency.value = 420;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.2, t + 0.025);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(f).connect(g).connect(out);
  o.start(t);
  o.stop(t + len + 0.05);
}

/** 비브라폰 느낌의 가락 */
function vibes(t, m, len, vol) {
  const o = a.createOscillator();
  const o2 = a.createOscillator();
  const g = a.createGain();
  const g2 = a.createGain();
  o.type = 'sine';
  o.frequency.value = hz(m);
  o2.type = 'sine';
  o2.frequency.value = hz(m) * 4;         // 맑게 울리는 윗소리
  g2.gain.setValueAtTime(0.18, t);
  g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g);
  o2.connect(g2).connect(g);
  g.connect(out);
  o.start(t); o2.start(t);
  o.stop(t + len + 0.05); o2.stop(t + 0.25);
}

function brush(t, vol, len) {
  const s = a.createBufferSource();
  const f = a.createBiquadFilter();
  const g = a.createGain();
  s.buffer = noise;
  f.type = 'highpass';
  f.frequency.value = 5200;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  s.connect(f).connect(g).connect(out);
  s.start(t, Math.random() * 1.5);
  s.stop(t + len + 0.02);
}

function kick(t, vol) {
  const o = a.createOscillator();
  const g = a.createGain();
  o.frequency.setValueAtTime(95, t);
  o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + 0.25);
}

function makeNoise() {
  const buf = a.createBuffer(1, a.sampleRate * 3, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

/** 호프집 웅성거림: 말소리 높이의 잡음을 낮게 깔고, 크기를 천천히 출렁이게 한다 */
function startMurmur() {
  const s = a.createBufferSource();
  s.buffer = noise;
  s.loop = true;
  const band = a.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = 520;
  band.Q.value = 0.7;
  const low = a.createBiquadFilter();
  low.type = 'lowpass';
  low.frequency.value = 1100;
  const g = a.createGain();
  g.gain.value = 0.05;
  const lfo = a.createOscillator();        // 사람들 말소리가 커졌다 잦아드는 느낌
  const depth = a.createGain();
  lfo.frequency.value = 0.13;
  depth.gain.value = 0.02;
  lfo.connect(depth).connect(g.gain);
  s.connect(band).connect(low).connect(g).connect(out);
  s.start();
  lfo.start();
  murmur = s;
  s.onended = () => { try { lfo.stop(); } catch { /* 이미 멈춤 */ } };
}
