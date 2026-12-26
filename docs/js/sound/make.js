/** Sounds that are made here because no good free recording was found: wind, leaves, a cowbell, a plop, ball, racket and whistle; and the echo of the slope. */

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

const MADE = {
  leaves: () => [[swell(noise(RATE * 8, 1400, 7000, 11), [1, 2, 3, 5, 7, 11], 1.15, 3)], 1],
  wind: () => [[swell(noise(RATE * 12, 90, 520, 23), [1, 2, 3, 5], 0.9, 8)], 1],
  plop: () => [[partials(0.22, [[420, 0.5, 26, 2600]], 0.2), partials(0.2, [[520, 0.45, 30, 3300]], 0.2, 9)]],
  ball: () => [[partials(0.22, [[118, 0.7, 26, -160], [240, 0.25, 48]], 0.5), partials(0.2, [[136, 0.6, 30, -160], [300, 0.2, 55]], 0.5, 7)]],
  racket: () => [[partials(0.16, [[520, 0.5, 42], [1180, 0.22, 60], [260, 0.3, 40]], 0.55), partials(0.16, [[470, 0.5, 40], [1050, 0.25, 62]], 0.5, 12)]],
  whistle: () => [[partials(0.55, [[2850, 0.22, 3.2], [2920, 0.22, 3.2], [2790, 0.16, 3.4]], 0.05)]],
  whoosh: () => { const y = noise(RATE * 1.1, 900, 5200, 31), n = y.length; for (let i = 0; i < n; i++) { const t = i / n; y[i] *= 1.6 * Math.min(1, t * 9) * (1 - t) ** 1.5; } return [[y]]; },
  bang: () => [[0, 1].map((k) => { const n = Math.floor(RATE * 1.9), y = new Float32Array(n), r = seeded(41 + k); let l = 0, c = 0; for (let i = 0; i < n; i++) { const t = i / RATE; l = l * 0.985 + (r() * 2 - 1) * 0.015; if (t > 0.25 && r() < 0.0035 * Math.exp(-(t - 0.25) * 2.4)) c = 0.35 * r(); c *= 0.93; y[i] = Math.max(-1, Math.min(1, l * 9 * Math.exp(-t * 4.2) + c * (r() * 2 - 1))) * Math.min(1, i / 30); } return y; })],
  // a hammered bell of sheet metal: low, short, not in tune with itself
  cowbell: () => [[[1, 6], [1.17, 9], [0.86, 14]].map(([k, seed]) => partials(1.1, [[438 * k, 0.4, 5.5], [667 * k, 0.3, 7], [1012 * k, 0.2, 9], [1530 * k, 0.16, 12], [2380 * k, 0.1, 18]], 0.35, seed)), 0],
};
export const canMake = (name) => name in MADE;

/** One buffer with all variants behind one another: { buffer, at, loop }, like the recordings. */
export function make(ctx, name) {
  const [parts, loop] = MADE[name](), gap = 0.06 * RATE, at = [];
  if (loop) { const b = ctx.createBuffer(1, parts[0].length, RATE); b.copyToChannel(parts[0], 0); return { buffer: b, at: [[0, parts[0].length / RATE]], loop: 1 }; }
  let n = 0; for (const p of parts) { at.push([n / RATE, p.length / RATE]); n += p.length + gap; }
  const b = ctx.createBuffer(1, n, RATE); n = 0;
  for (const p of parts) { b.copyToChannel(p, 0, n); n += p.length + gap; }
  return { buffer: b, at, loop: 0 };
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
