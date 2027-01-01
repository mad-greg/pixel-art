/** Sounds that are made here because no good free recording was found: wind, leaves, a plop, ball, racket and whistle, humming children (hum.js), alphorns (alphorn.js), the music of the Dorffest (fest.js); and the echo of the slope. */

import { alphorns } from './alphorn.js?v=33.10';
import { band, brass, bumps, horn, waltz } from './fest.js?v=33.10';
import { choir } from './hum.js?v=33.10';

const seeded = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const RATE = 24000;

/** Noise between two frequencies that closes into a loop: the filters run round it twice. */
function noise(n, low, high, seed) {
  const r = seeded(seed), x = new Float32Array(n), a = Math.exp((-2 * Math.PI * high) / RATE), b = Math.exp((-2 * Math.PI * low) / RATE);
  for (let i = 0; i < n; i++) x[i] = r() * 2 - 1;
  let l1 = 0, l2 = 0, h = 0;
  const y = new Float32Array(n);
  for (let i = 0; i < 2 * n; i++) { l1 = l1 * a + x[i % n] * (1 - a); l2 = l2 * a + l1 * (1 - a); h = h * b + l2 * (1 - b); y[i % n] = l2 - h; }
  let q = 0; for (const v of y) q += v * v; q = 0.16 / Math.sqrt(q / n || 1);
  for (let i = 0; i < n; i++) y[i] *= q;
  return y;
}
/** Slow swells that also close into a loop. */
function swell(y, parts, deep, seed) {
  const r = seeded(seed), ph = parts.map(() => r() * 6.2832), n = y.length;
  for (let i = 0; i < n; i++) { let s = 0; parts.forEach((k, j) => { s += Math.sin((6.2832 * k * i) / n + ph[j]) / parts.length; }); y[i] *= Math.max(0, 1 + deep * s); }
  return y;
}
const partials = (sec, list, noisy = 0, seed = 5) => {
  const n = Math.floor(sec * RATE), y = new Float32Array(n), r = seeded(seed);
  for (let i = 0; i < n; i++) { const t = i / RATE; let v = noisy * (r() * 2 - 1) * Math.exp(-t * 160); for (const [f, a, d, slide = 0] of list) v += a * Math.sin(6.2832 * (f * t + (slide * t * t) / 2)) * Math.exp(-t * d); y[i] = v * Math.min(1, i / 40) * Math.min(1, (n - i) / 400); }
  return y;
};

/**
 * A Zürich S-Bahn pulls away, seen in the spectrum of a real departure and drawn here from its shapes: the converter slides from 1.25 up to 2 kHz and
 * holds that tone while the train gathers speed; below it the gears hum, first at 120 Hz, and glide up without a step; the rush of the wheels swells.
 */
function motors(sec = 14) {
  const n = RATE * sec, y = new Float32Array(n), air = noise(n, 1100, 5200, 71), roll = noise(n, 180, 950, 72), r = seeded(73), ph = new Float64Array(14);
  const ease = (t, a, b) => { const x = Math.max(0, Math.min(1, (t - a) / (b - a))); return x * x * (3 - 2 * x); };
  let rough = 0, wob = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE, x = Math.min(1, t / 1.5), conv = 1250 + 750 * x ** 1.35, turn = 7.5 * Math.max(0, t - 1.2);      // Hz of the converter; and of the motors
    rough += ((r() * 2 - 1) - rough) * 0.02; wob += ((r() * 2 - 1) - wob) * 0.01;
    const c = ease(t, -0.3, 0.7) * (1 - ease(t, 5, 10.5)), side = ease(t, 1.4, 5) * (1 - ease(t, 7, 11)), g = ease(t, 3, 6) * (1 - ease(t, 10, 13)), g2 = ease(t, 7, 10) * (1 - 0.6 * ease(t, 11, 14));
    const low = 120 + 280 * ease(t, 3, 12) * 0.96, tones = [
      [conv, 0.4 * c * (0.45 + 0.55 * ease(t, 0, 3))], [conv - turn, 0.2 * side], [conv + turn, 0.2 * side], [2 * conv, 0.22 * c], [2 * conv + turn, 0.07 * side], [2 * conv - turn, 0.07 * side],
      [3060 + 1.8 * turn, 0.05 * side], [3060 - 1.8 * turn, 0.05 * side], [2150 + 85 * (t - 1.5), 0.07 * ease(t, 1.6, 3) * (1 - ease(t, 6, 8))],
      [low, 1.0 * g], [low * 1.5, 0.42 * g], [520 + 30 * Math.max(0, t - 7), 0.17 * g2], [2 * low, 0.12 * g], [1480 + 260 * Math.max(0, t - 4.2), 0.05 * ease(t, 4, 4.6) * (1 - ease(t, 5.2, 6))]];
    let v = 0; for (let k = 0; k < 14; k++) { ph[k] += (6.2832 * tones[k][0] * (1 + (k < 9 ? 0.36 : 0.05) * wob)) / RATE; v += tones[k][1] * Math.sin(ph[k]); }
    y[i] = (0.42 * v * (1 + 2.4 * rough) + air[i] * (0.09 + 0.8 * ease(t, 0.5, 6)) * (1 - 0.55 * ease(t, 8, 14)) + roll[i] * 0.85 * ease(t, 4, 11)) * 0.5 * Math.min(1, t * 12) * (1 - ease(t, 11.5, sec));
  }
  return y;
}

const MADE = {
  humming0: () => [choir(RATE, seeded, 0)], humming1: () => [choir(RATE, seeded, 1)], humming2: () => [choir(RATE, seeded, 2)], humming3: () => [choir(RATE, seeded, 3)],
  alphorn: () => [alphorns(RATE, seeded)],
  fest_band: () => [band(RATE, seeded)], fest_brass: () => [brass(RATE, seeded)], fest_waltz: () => [waltz(RATE, seeded)], fest_bump: () => [bumps(RATE, seeded)], fest_horn: () => [[horn(RATE)]],
  leaves: () => [[swell(noise(RATE * 8, 1400, 7000, 11), [1, 2, 3, 5, 7, 11], 1.15, 3)], 1],
  // the town from high above: many streets, far away, none of them to be told apart
  hum: () => { const low = noise(RATE * 16, 70, 330, 51), mid = swell(noise(RATE * 16, 260, 1100, 52), [1, 2, 3, 5, 8], 0.5, 53); for (let i = 0; i < low.length; i++) low[i] = low[i] * 0.8 + mid[i] * 0.34; return [[swell(low, [1, 2, 3], 0.18, 54)], 1]; },
  // the motors of a modern railcar: a soft whine that climbs with the speed (the mixer turns it up and down)
  emu: () => { const n = RATE * 4, y = noise(n, 500, 1500, 61); for (let i = 0; i < n; i++) { const t = i / RATE, w = 1 + 0.12 * Math.sin(6.2832 * 0.5 * t); let v = 0; for (const [f, a] of [[400, 0.34], [402.25, 0.2], [600, 0.2], [760, 0.24], [762.5, 0.12], [2000, 0.05]]) v += a * Math.sin(6.2832 * f * t); y[i] = y[i] * 0.32 + 0.16 * v * w; } return [[y], 1]; },
  // pulling away; and the same backwards, as long as the braking takes, when it comes in
  depart: () => { const up = motors(), n = RATE * 10, down = new Float32Array(n); for (let i = 0; i < n; i++) down[i] = up[n - 1 - i] * Math.min(1, i / RATE); return [[up, down]]; },
  // the doors are about to shut
  door_beep: () => { const n = Math.floor(RATE * 2.1), y = new Float32Array(n); for (let k = 0; k < 8; k++) { const a = Math.floor(k * 0.25 * RATE), m = Math.floor(0.12 * RATE); for (let i = 0; i < m; i++) { const t = i / RATE, w = Math.min(1, i / 120, (m - i) / 240); y[a + i] = w * (0.3 * Math.sin(6.2832 * 1960 * t) + 0.08 * Math.sin(6.2832 * 3920 * t)); } } return [[y]]; },
  wind: () => [[swell(noise(RATE * 12, 90, 520, 23), [1, 2, 3, 5], 0.9, 8)], 1],
  plop: () => [[partials(0.22, [[420, 0.5, 26, 2600]], 0.2), partials(0.2, [[520, 0.45, 30, 3300]], 0.2, 9)]],
  ball: () => [[partials(0.22, [[118, 0.7, 26, -160], [240, 0.25, 48]], 0.5), partials(0.2, [[136, 0.6, 30, -160], [300, 0.2, 55]], 0.5, 7)]],
  racket: () => [[partials(0.16, [[520, 0.5, 42], [1180, 0.22, 60], [260, 0.3, 40]], 0.55), partials(0.16, [[470, 0.5, 40], [1050, 0.25, 62]], 0.5, 12)]],
  whistle: () => [[partials(0.55, [[2850, 0.22, 3.2], [2920, 0.22, 3.2], [2790, 0.16, 3.4]], 0.05)]],
  whoosh: () => { const y = noise(RATE * 1.1, 900, 5200, 31), n = y.length; for (let i = 0; i < n; i++) { const t = i / n; y[i] *= 1.6 * Math.min(1, t * 9) * (1 - t) ** 1.5; } return [[y]]; },
  bang: () => [[0, 1].map((k) => { const n = Math.floor(RATE * 1.9), y = new Float32Array(n), r = seeded(41 + k); let l = 0, c = 0; for (let i = 0; i < n; i++) { const t = i / RATE; l = l * 0.985 + (r() * 2 - 1) * 0.015; if (t > 0.25 && r() < 0.0035 * Math.exp(-(t - 0.25) * 2.4)) c = 0.35 * r(); c *= 0.93; y[i] = Math.max(-1, Math.min(1, l * 9 * Math.exp(-t * 4.2) + c * (r() * 2 - 1))) * Math.min(1, i / 30); } return y; })],
  // a sheet of paper that turns in the air and is folded: a few soft crackles in a breath of air
  paper: () => [[0, 1, 2].map((k) => { const n = Math.floor(RATE * 0.75), y = noise(n, 1500, 6500, 81 + k), r = seeded(91 + k); let c = 0; for (let i = 0; i < n; i++) { const t = i / n; if (r() < 0.004) c = 0.35 + 0.65 * r(); c *= 0.985; y[i] *= (0.2 + 1.1 * c) * Math.sin(Math.PI * t) ** 1.5; } return y; }), 0],
  // the small unshod hooves of a donkey that walks on asphalt: four soft, dull knocks to a step, never quite even
  hoofs: () => { const n = RATE * 8, y = new Float32Array(n), r = seeded(91); for (let k = 0; k < 32; k++) { const a = Math.floor((k + 0.12 * (r() - 0.5) + (k & 1 ? 0.06 : 0)) * 0.25 * RATE), f = 330 + 90 * (k & 1) + 40 * r(), v = 0.55 + 0.45 * r(), p = partials(0.09, [[f, 0.5 * v, 62], [f * 2.3, 0.2 * v, 95], [f * 4.1, 0.06 * v, 140]], 0.22 * v, 100 + k); for (let i = 0; i < p.length; i++) y[(a + i + n) % n] += p[i]; } return [[y], 1]; },
  // paddle wheels, two slow turns in 6.4 seconds: twelve floats a turn slap the water one after the other, and below it the engine pushes twice a turn
  paddle_beat: () => { const n = Math.floor(RATE * 6.4), wash = noise(n, 260, 1500, 81), deep = noise(n, 70, 260, 82), air = noise(n, 1500, 4200, 83), r = seeded(84), y = new Float32Array(n), hits = Array.from({ length: 24 }, (_, i) => [(i + 0.12 * (r() - 0.5)) / 24, 0.7 + 0.5 * r()]); for (let i = 0; i < n; i++) { const x = i / n; let h = 0; for (const [at, a] of hits) { const d = ((x - at + 1) % 1) * 6.4; h += a * Math.min(1, d * 34) * Math.exp(-d * 9.5); } const p = (x * 4) % 1, push = Math.min(1, p * 7) * Math.exp(-p * 4.2); y[i] = wash[i] * (0.16 + 0.75 * h) + air[i] * 0.2 * h + deep[i] * (0.18 + 0.85 * push); } return [[y], 1]; },
  // steam at low pressure: a soft breath, four times in three seconds, and a faint hiss from the valve
  ship_steam: () => { const n = RATE * 6, a = noise(n, 180, 900, 85), b = noise(n, 1600, 5200, 86), y = new Float32Array(n); for (let i = 0; i < n; i++) { const p = ((i / n) * 8) % 1, w = Math.sin(Math.PI * Math.min(1, p * 1.7)) ** 2; y[i] = a[i] * (0.2 + 0.7 * w) + b[i] * (0.12 + 0.12 * w); } return [[y], 1]; },
  // the bell on the foredeck: bright, small, rings on for two seconds
  ship_bell: () => [[partials(2.6, [[1046, 0.3, 1.7], [1052, 0.14, 1.9], [2093, 0.24, 2.8], [2516, 0.2, 3.4], [3140, 0.13, 5], [4190, 0.08, 8], [5570, 0.05, 12]], 0.12, 87)]],
  // two oars go in with a gulp, draw through, drip on the way back; the pins creak a little
  oar: () => [[91, 92, 93].map((seed) => { const n = Math.floor(RATE * 1.5), a = noise(n, 300, 1700, seed), y = partials(1.5, [[340 + seed, 0.16, 20, 1500], [210, 0.12, 14]], 0.05, seed), r = seeded(seed), drip = Array.from({ length: 5 }, () => [0.85 + 0.55 * r(), 1300 + 1500 * r(), 0.03 + 0.04 * r()]); for (let i = 0; i < n; i++) { const t = i / RATE; let v = a[i] * (0.8 * Math.min(1, t * 22) * Math.exp(-t * 6) + 0.26 * Math.sin(Math.PI * Math.min(1, t / 0.9)) ** 2); for (const [at, f, l] of drip) if (t > at) v += l * Math.sin(6.2832 * f * (t - at) * (1 + 2 * (t - at))) * Math.exp(-(t - at) * 60); v += 0.05 * Math.sin(6.2832 * (420 + 90 * t) * t) * Math.max(0, Math.sin(6.2832 * 31 * t)) * Math.exp(-(((t - 0.45) / 0.12) ** 2)); y[i] = (y[i] + v) * Math.min(1, (n - i) / 900); } return y; })],
};
export const canMake = (name) => name in MADE;

/** How loud it is, roughly as the ear weighs it: what lies below 500 Hz counts less. Calls by their loudest fifth of a second. */
function loud(y, loop) {
  const a = Math.exp((-2 * Math.PI * 480) / RATE), w = Math.floor(RATE / 20), e = []; let l = 0;
  for (let i = 0; i + w <= y.length; i += w) { let q = 0; for (let j = i; j < i + w; j++) { l = l * a + y[j] * (1 - a); q += (y[j] - l) ** 2; } e.push(q / w); }
  const top = loop ? e : e.sort((p, q) => q - p).slice(0, 4);
  return 10 * Math.log10(top.reduce((p, q) => p + q, 0) / Math.max(1, top.length) + 1e-9);
}

/** Computes a sound: { parts, db, loop }. Takes some milliseconds, so it is done in a worker (maker.js). */
export function render(name) { const [parts, loop] = MADE[name](); return { parts, loop: loop || 0, db: parts.map((p) => loud(p, !!loop)) }; }

/** One buffer with all variants behind one another: { buffer, at, db, loop }, like the recordings. */
export function build(ctx, { parts, db, loop }) {
  const gap = loop ? 0 : Math.floor(0.06 * RATE), at = [], b = ctx.createBuffer(1, parts.reduce((n, p) => n + p.length + gap, 0), RATE);
  let n = 0; for (const p of parts) { b.copyToChannel(p, 0, n); at.push([n / RATE, p.length / RATE]); n += p.length + gap; }
  return { buffer: b, at, db, loop };
}

/** The echo of houses and hillside: dense, soft, darker the later it comes. */
export function echo(ctx, sec = 1.7) {
  const n = Math.floor(sec * ctx.sampleRate), b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const r = seeded(77 + c), y = b.getChannelData(c); let l = 0;
    for (let i = 0; i < n; i++) { const t = i / n, a = 0.25 + 0.7 * t; l = l * a + (r() * 2 - 1) * (1 - a); y[i] = t < 0.008 ? 0 : l * Math.exp(-5.2 * t) * 0.9; }
  }
  return b;
}
