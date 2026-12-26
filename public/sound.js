// Station sounds, made on the spot from oscillators, and notices for people in another tab. Both are off until turned on in Setup.
import { useEffect, useRef } from './vendor/standalone.module.js';
import { grouped, pending, remember, useStore, go } from './api.js';

let ctx;
/** One tone that starts at `at` seconds from now and fades out over `len`. */
function tone(freq, at, len, level = 0.12, type = 'sine', rise = 0.01) {
  const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq * (rise > 0.02 ? 0.94 : 1), t); o.frequency.exponentialRampToValueAtTime(freq, t + rise);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(level, t + rise); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + len + 0.05);
}
const chord = (notes, at, len, level) => notes.forEach(f => tone(f, at, len, level, 'triangle', 0.07));
const SOUNDS = {
  leaves: () => { chord([523, 659, 784], 0, 0.28, 0.05); chord([523, 659, 784], 0.34, 0.8, 0.05); }, // a steam whistle: short, long
  arrives: () => { for (const [f, at] of [[784, 0], [659, 0.28], [523, 0.56]]) { tone(f, at, 1.1); tone(f * 2.76, at, 0.4, 0.03); } }, // the chime before an announcement
  asks: () => { for (const at of [0, 0.16, 0.32]) { tone(1320, at, 0.5, 0.1); tone(3643, at, 0.2, 0.025); } }, // a signal bell
  fails: () => { tone(196, 0, 0.45, 0.12, 'triangle'); tone(147, 0.3, 0.7, 0.12, 'triangle'); },
};
export const soundOn = () => remember('sound') === 'on';
export const noticesOn = () => remember('notices') === 'on' && globalThis.Notification?.permission === 'granted';
export function play(name) {
  if (!soundOn()) return;
  ctx ??= new AudioContext();
  // A browser keeps sound back until the page has been clicked.
  ctx.resume().then(() => ctx.state === 'running' && SOUNDS[name](), () => {});
}
function notice(title, body, to) {
  if (!document.hidden || !noticesOn()) return;
  try { const n = new Notification(title, { body, tag: to, icon: 'icon.svg' }); n.onclick = () => { focus(); go(to); n.close(); }; } catch { /* some phones allow these only from a service worker */ }
}

/** Compares every state of the railway with the one before and says what has changed. */
export function useNews() {
  const s = useStore(), was = useRef(null);
  useEffect(() => {
    if (!s.ready) return;
    const runs = grouped().filter(r => !['chat', 'test'].includes(r.trigger)), asks = pending();
    const old = was.current;
    was.current = { runs: new Map(runs.map(r => [r.id, Boolean(r.endedAt)])), asks: new Set(asks.map(a => a.id)) };
    if (!old) return;
    const ask = asks.find(a => !old.asks.has(a.id)), ended = runs.find(r => r.endedAt && old.runs.get(r.id) === false && ['done', 'failed'].includes(r.status));
    if (ask) { play('asks'); notice(ask.title, `${ask.runName} waits for you.`, `run-${ask.runId}`); }
    else if (ended) { play(ended.status === 'done' ? 'arrives' : 'fails'); notice(ended.status === 'done' ? `${ended.name} has arrived` : `${ended.name} failed`, String(ended.input).split('\n')[0], ended.to ?? `run-${ended.id}`); }
    else if (runs.some(r => !r.endedAt && !old.runs.has(r.id))) play('leaves');
  });
}
