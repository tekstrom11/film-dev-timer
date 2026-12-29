// Tones are synthesized, so there are no sound files to load or cache.

let ctx = null;

// [frequency Hz, start s, length s]
const SOUNDS = {
  warn: { volume: 0.35, wave: 'sine', notes: [[1320, 0, 0.5]] },
  action: { volume: 0.7, wave: 'triangle', notes: [[660, 0, 0.16], [990, 0.17, 0.4]] },
  stop: { volume: 0.7, wave: 'triangle', notes: [[330, 0, 0.35]] },
  end: { volume: 0.8, wave: 'triangle', notes: [[880, 0, 0.4], [880, 0.5, 0.4], [1175, 1, 0.8]] },
  remind: { volume: 0.3, wave: 'triangle', notes: [[880, 0, 0.25], [1175, 0.3, 0.4]] },
};

/** Must be called from a tap: iOS won't start audio any other way. */
export async function unlockAudio() {
  try {
    // Lets sound through the silent switch on iOS versions that support it.
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
    ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state !== 'running') await ctx.resume();
  } catch { /* audioReady() reports the outcome */ }
}

export const audioReady = () => ctx?.state === 'running';

export function play(name) {
  if (!audioReady()) return;
  const { volume, wave, notes } = SOUNDS[name];
  for (const [freq, at, length] of notes) {
    const start = ctx.currentTime + 0.02 + at;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = wave;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + length + 0.05);
  }
}

// ---------- keep the screen on ----------

let lock = null;
let wanted = false;

async function acquire() {
  if (!wanted || lock || document.visibilityState !== 'visible' || !navigator.wakeLock) return;
  try {
    const got = await navigator.wakeLock.request('screen');
    if (!wanted) { got.release(); return; }
    lock = got;
    lock.addEventListener('release', () => { lock = null; });
  } catch { /* refused, for example in Low Power Mode */ }
}

export async function keepAwake(on) {
  wanted = on;
  if (on) await acquire();
  else { await lock?.release(); lock = null; }
}

export const screenHeld = () => lock !== null;

// The system drops the lock whenever the app is hidden, so take it again on return.
document.addEventListener('visibilitychange', acquire);
