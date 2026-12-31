// 효과음은 에셋 없이 WebAudio 로 합성. 추후 mp3 로 교체하려면 play() 만 바꾸면 된다.
let ctx = null;

function audio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

/** 배경음악과 같이 쓰는 오디오 장치 */
export function audioContext() { return audio(); }

/** 첫 사용자 입력 때 호출(모바일 자동재생 정책) */
export function unlockAudio() { audio(); }

/** 유리잔 "짠" */
export function clink(delay = 0) {
  const a = audio();
  if (!a) return;
  const t0 = a.currentTime + delay;
  [2350, 3120, 4410].forEach((f, i) => {
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(f * (0.98 + Math.random() * 0.04), t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.12 / (i + 1), t0 + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.6 + i * 0.1);
    o.connect(g).connect(a.destination);
    o.start(t0);
    o.stop(t0 + 0.8);
  });
}

/** 말풍선 "톡" */
export function pop() {
  const a = audio();
  if (!a) return;
  const t0 = a.currentTime;
  const o = a.createOscillator();
  const g = a.createGain();
  o.frequency.setValueAtTime(660, t0);
  o.frequency.exponentialRampToValueAtTime(990, t0 + 0.06);
  g.gain.setValueAtTime(0.05, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.12);
  o.connect(g).connect(a.destination);
  o.start(t0);
  o.stop(t0 + 0.15);
}
