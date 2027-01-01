/**
 * Christmas in the village, built as small solids in metres like the boats and the cars: a tall fir with lights, wooden
 * market stalls, standing tables, and stars of light for the street lamps.
 */

import { blitGlow } from '../living/draw.js?v=33.11';
import { RISE, block, blit, makeStage } from './solid.js?v=33.11';

const FIR = 9.2;                                                       // height in metres
const TIERS = 7;
const warm = ['#ffe9a8', '#ffd98a', '#fff3cf'];
const sprites = new Map();

const kept = (key, make) => { let s = sprites.get(key); if (!s) { s = make(); sprites.set(key, s); } return s; };
const tier = (i) => { const r = 2.45 * (1 - i / TIERS) ** 0.92 + 0.26; const z = 0.85 + i * 1.08; return { r, z, top: z + 1.95 - i * 0.05 }; };

function fir(mode, snow) {
  return kept(`fir ${mode} ${snow}`, () => {
    const st = makeStage({ reach: 4.2, height: FIR + 0.6 }, 0, mode);
    const night = mode === 'night' ? 1.7 : 1;                          // lit by its own lamps
    const ring = Array.from({ length: 16 }, (_, j) => [2.4 * Math.cos(j * 0.3927), 2.4 * Math.sin(j * 0.3927), 1]);
    st.shade([ring, [[0, 0, FIR]]], ring.map(([x, y]) => [x * 0.8, y * 0.8]), !snow);
    block(st, -0.17, 0.17, -0.17, 0.17, 0, 1.2, [92, 66, 46]);
    const n = 13;
    for (let i = 0; i < TIERS; i++) {
      const { r, z, top } = tier(i);
      const lobes = Array.from({ length: n }, (_, j) => ((j + (i % 2) * 0.5) / n) * Math.PI * 2).sort((a, b) => Math.sin(a) - Math.sin(b));
      for (const a of lobes) {
        const h = Math.PI / n;
        const p = (q, k, up) => [Math.cos(q) * r * k, Math.sin(q) * r * k, up];
        const nm = [Math.cos(a), Math.sin(a), 0.62];
        const tint = 1 + 0.07 * Math.sin(a * 5 + i * 2.1);
        const green = [44 * tint, 96 * tint, 66 * tint];
        st.face([[0, 0, top], p(a - h, 0.90, z + 0.24), p(a - h * 0.45, 1.0, z + 0.02), p(a, 1.06, z - 0.14), p(a + h * 0.45, 1.0, z + 0.02), p(a + h, 0.90, z + 0.24)], nm, green, night);
        st.face([p(a - h * 0.8, 0.86, z + 0.22), p(a, 1.05, z - 0.13), p(a + h * 0.8, 0.86, z + 0.22), p(a, 0.90, z + 0.16)], nm, green, 0.74 * night);
        if (snow) {
          const mid = (k, q) => { const t = 1 - k; return [Math.cos(q) * r * k, Math.sin(q) * r * k, z + (top - z) * t + 0.05]; };
          st.face([mid(0.42, a - h * 0.6), mid(0.84, a - h * 0.72), mid(0.96, a), mid(0.84, a + h * 0.72), mid(0.42, a + h * 0.6)], nm, [226, 233, 244], night);
        }
      }
    }
    return st.done();
  });
}

/** Lamps and balls of the tree that can be seen: along, towards the viewer, up, kind. */
const LAMPS = [];
for (let i = 0; i < TIERS; i++) {
  const { r, z, top } = tier(i);
  const n = Math.max(3, Math.round(r * 4.4));
  for (let j = 0; j < n; j++) {
    const a = ((j + 0.5) / n) * Math.PI * 1.1 - Math.PI * 0.05 + (i % 2) * 0.11;
    for (const k of [0.93, 0.60]) {
      if (k < 0.9 && j % 2) continue;
      LAMPS.push([Math.cos(a) * r * k, Math.sin(a) * r * k, z + (top - z) * (1 - k) * 0.95 + 0.04, (i * 5 + j * 3 + (k < 0.9 ? 1 : 0)) % 9]);
    }
  }
}

/** A star of light with four long and four short rays, `r` its reach on the canvas. */
export function star(g, x, y, r, a = 1, rgb = '255,232,160') {
  if (r < 1.1) { g.fillStyle = `rgba(${rgb},${a.toFixed(2)})`; g.fillRect(x - 0.7, y - 0.7, 1.4, 1.4); return; }
  g.beginPath();
  for (let i = 0; i < 16; i++) {
    const q = (i / 16) * Math.PI * 2 - Math.PI / 2;
    const k = i % 2 ? 0.20 : (i % 4 ? 0.62 : 1);
    g.lineTo(x + Math.cos(q) * r * k, y + Math.sin(q) * r * k);
  }
  g.closePath();
  g.fillStyle = `rgba(${rgb},${a.toFixed(2)})`;
  g.fill();
}

/** The fir at (x, y); `k` canvas points per metre, `on` strength of its lights 0..1. */
export function drawFir(g, x, y, k, mode, snow, tSec, on) {
  if (on > 0) blitGlow(g, x, y, 6.4 * k, '255,206,120', 0.22 * on, 3.2 * k); // light on the ground
  blit(g, fir(mode, snow), { k, ox: x, oy: y });
  const dot = Math.max(1, 0.13 * k);
  for (let i = 0; i < LAMPS.length; i++) {
    const [l, w, z, kind] = LAMPS[i];
    const px = x + l * k; const py = y + (w * 0.5 - z * RISE) * k;
    if (kind === 0 || kind === 5) {                                    // glass balls
      if (k < 3) continue;
      g.fillStyle = kind ? '#d9a441' : '#c4343a';
      g.beginPath(); g.arc(px, py, dot * 0.95, 0, 6.2832); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.7)'; g.fillRect(px - dot * 0.5, py - dot * 0.6, Math.max(0.6, dot * 0.4), Math.max(0.6, dot * 0.4));
      continue;
    }
    if (on <= 0) continue;
    const a = on * (0.80 + 0.20 * Math.sin(tSec * 1.6 + i * 2.4));
    if (k > 3.5) blitGlow(g, px, py, 0.55 * k, '255,204,110', 0.42 * a);
    g.fillStyle = warm[i % 3];
    g.globalAlpha = a;
    g.beginPath(); g.arc(px, py, dot * 0.62, 0, 6.2832); g.fill();
    g.globalAlpha = 1;
  }
  const tip = y - (FIR - 0.35) * RISE * k;
  if (on > 0) { blitGlow(g, x, y - 4.2 * k, 5.2 * k, '255,206,120', 0.26 * on, 6.6 * k); blitGlow(g, x, tip, 1.6 * k, '255,226,150', 0.6 * on); }
  star(g, x, tip, 0.72 * k, 1, on > 0 ? '255,236,170' : '226,180,72');
}

/** Stalls: roof cloth, second colour, goods on the counter. */
const STALLS = [
  { roof: [176, 44, 44], stripe: [236, 230, 218], goods: ['#8c2f24', '#c9832e', '#8c2f24'] },
  { roof: [44, 92, 66], stripe: [232, 226, 210], goods: ['#6e3f1e', '#8a5a2a', '#5a3216'] },
  { roof: [178, 122, 48], stripe: [240, 230, 206], goods: ['#e8dcc0', '#c04a3c', '#4f7f58'] },
  { roof: [58, 82, 124], stripe: [232, 230, 224], goods: ['#e6b04a', '#d9d2c4', '#a8483c'] },
];

function stall(kind, heading, mode, snow) {
  return kept(`stall ${kind} ${heading} ${mode} ${snow}`, () => {
    const st = makeStage({ reach: 3.0, height: 3.6 }, (heading * Math.PI) / 180, mode);
    const { roof, stripe, goods } = STALLS[kind % STALLS.length];
    const wood = [138, 98, 64]; const dark = [104, 72, 48];
    const k = mode === 'night' ? 1.9 : (mode === 'sunset' ? 1.1 : 1);
    const L = 1.6; const W = 1.05; const H = 2.15;
    const foot = [[-L, -W], [L, -W], [L, W], [-L, W]];
    st.shade([foot.map(([l, w]) => [l, w, H + 0.5])], foot, !snow);
    for (const [q, n] of [[[[L, -W], [L, W]], [1, 0, 0]], [[[-L, W], [-L, -W]], [-1, 0, 0]], [[[L, -W], [-L, -W]], [0, -1, 0]]]) {
      const [a, b] = q;
      st.face([[...a, 0], [...b, 0], [...b, H], [...a, H]], n, wood, k * 0.8);
      for (let i = 1; i < 8; i++) { const z = (H * i) / 8; if (st.face([[...a, z], [...b, z], [...b, z + 0.03], [...a, z + 0.03]], n, dark, k * 0.7) === false) break; }
      if (n[0]) st.face([[...a, H], [...b, H], [a[0], 0, H + 0.88]], n, wood, k * 0.86);
    }
    const F = [0, 1, 0];
    const front = (l0, l1, z0, z1, rgb, kk = 1) => st.face([[l0, W, z0], [l1, W, z0], [l1, W, z1], [l0, W, z1]], F, rgb, kk);
    front(-L, L, 0, H, wood, k);
    st.plain([[-L + 0.14, W, 0.98], [L - 0.14, W, 0.98], [L - 0.14, W, H - 0.10], [-L + 0.14, W, H - 0.10]], F, mode === 'day' ? '#6d4a2c' : '#ffcf7e');
    st.plain([[-L + 0.14, W, 1.62], [L - 0.14, W, 1.62], [L - 0.14, W, 1.67], [-L + 0.14, W, 1.67]], F, mode === 'day' ? '#4a301c' : '#a8682e');
    for (let i = 0; i < 9; i++) {                                      // things on the shelf and on the counter
      const l = -1.25 + i * 0.31;
      st.plain([[l, W, 1.67], [l + 0.17, W, 1.67], [l + 0.17, W, 1.80 + (i % 3) * 0.05], [l, W, 1.80 + (i % 3) * 0.05]], F, goods[i % 3]);
    }
    for (let i = 0; i < 7; i++) front(-L, L, 0.13 * i + 0.10, 0.13 * i + 0.125, dark, k * 0.8);
    st.face([[-L, W, 0.98], [L, W, 0.98], [L, W + 0.42, 0.98], [-L, W + 0.42, 0.98]], [0, 0, 1], [176, 128, 82], k);
    st.face([[-L, W + 0.42, 0.88], [L, W + 0.42, 0.88], [L, W + 0.42, 0.98], [-L, W + 0.42, 0.98]], F, [150, 106, 68], k);
    for (let i = 0; i < 6; i++) {
      const l = -1.2 + i * 0.44;
      st.face([[l, W + 0.24, 0.98], [l + 0.18, W + 0.24, 0.98], [l + 0.18, W + 0.24, 1.14], [l, W + 0.24, 1.14]], F, [[196, 60, 48], [226, 190, 120], [120, 74, 40]][(i + kind) % 3], k);
    }
    const R = L + 0.24; const E = W + 0.52; const z0 = H - 0.02; const z1 = H + 0.98;
    const slopeN = [0, z1 - z0, E];
    const strips = 10;
    for (const side of [-1, 1]) {
      for (let i = 0; i < strips; i++) {
        const a = -R + (2 * R * i) / strips; const b = a + (2 * R) / strips;
        const col = i % 2 ? stripe : roof;
        st.face([[a, E * side, z0], [b, E * side, z0], [b, 0, z1], [a, 0, z1]], [0, slopeN[1] * side, slopeN[2]], col, k * 0.9);
        const m = (a + b) / 2;
        st.face([[a, E * side, z0], [b, E * side, z0], [b, E * side, z0 - 0.16], [m, E * side, z0 - 0.27], [a, E * side, z0 - 0.16]], [0, side, 0], col, k);
      }
      if (snow) {
        const e = (t) => [E * side * (1 - t), z0 + (z1 - z0) * t + 0.05];
        const wave = Array.from({ length: 13 }, (_, i) => { const t = 0.13 + 0.05 * Math.sin(i * 1.9 + kind); const [w, z] = e(t); return [-R + (2 * R * i) / 12, w, z]; });
        st.face([...wave, [R, 0, z1 + 0.06], [-R, 0, z1 + 0.06]], [0, slopeN[1] * side, slopeN[2]], [222, 230, 243], k * 0.95);
      }
    }
    return st.done();
  });
}

/** A market stall at (x, y). `heading` in degrees: 0 opens towards the viewer, positive turns it to the left. */
export function drawStall(g, x, y, k, kind, heading, mode, snow, tSec, on) {
  const a = (heading * Math.PI) / 180; const c = Math.cos(a); const s = Math.sin(a);
  const at = (l, w, z) => [x + (c * l - s * w) * k, y + ((s * l + c * w) * 0.5 - z * RISE) * k];
  if (on > 0) { const [gx, gy] = at(0, 2.3, 0); blitGlow(g, gx, gy, 3.6 * k, '255,200,110', 0.34 * on, 1.9 * k); }
  blit(g, stall(kind, heading, mode, snow), { k, ox: x, oy: y });
  const dot = Math.max(0.7, 0.075 * k);
  for (let i = 0; i < 9; i++) {
    const [px, py] = at(-1.72 + i * 0.43, 1.6, 1.86 - (i % 2) * 0.05);
    if (on > 0 && k > 4) blitGlow(g, px, py, 0.42 * k, '255,206,120', 0.5 * on);
    g.fillStyle = on > 0 ? warm[i % 3] : '#e8dfc8';
    g.globalAlpha = on > 0 ? 0.8 + 0.2 * Math.sin(tSec * 1.9 + i * 1.7 + kind) : 0.9;
    g.beginPath(); g.arc(px, py, dot, 0, 6.2832); g.fill();
  }
  g.globalAlpha = 1;
}

/** A standing table with a cloth and a candle. */
export function drawTable(g, x, y, k, mode, on) {
  blit(g, kept(`table ${mode}`, () => {
    const st = makeStage({ reach: 0.9, height: 1.6 }, 0, mode);
    const lit = mode === 'night' ? 1.9 : 1;
    const ring = Array.from({ length: 14 }, (_, j) => [Math.cos((j / 14) * 6.2832), Math.sin((j / 14) * 6.2832)]);
    st.shade([ring.map(([a, b]) => [a * 0.4, b * 0.4, 1.1])], ring.map(([a, b]) => [a * 0.3, b * 0.3]), false);
    ring.forEach(([a, b], j) => {
      const [c, d] = ring[(j + 1) % 14];
      st.face([[a * 0.26, b * 0.26, 0.05], [c * 0.26, d * 0.26, 0.05], [c * 0.42, d * 0.42, 1.08], [a * 0.42, b * 0.42, 1.08]], [a + c, b + d, 0], [168, 42, 44], lit);
    });
    st.face(ring.map(([a, b]) => [a * 0.43, b * 0.43, 1.1]), [0, 0, 1], [196, 58, 56], lit);
    st.face([[-0.05, 0.06, 1.1], [0.05, 0.06, 1.1], [0.05, 0.06, 1.28], [-0.05, 0.06, 1.28]], [0, 1, 0], [240, 232, 210], lit);
    for (const l of [-0.24, 0.2]) st.face([[l, 0.16, 1.1], [l + 0.1, 0.16, 1.1], [l + 0.1, 0.16, 1.22], [l, 0.16, 1.22]], [0, 1, 0], [226, 214, 190], lit);
    return st.done();
  }), { k, ox: x, oy: y });
  if (on > 0) { blitGlow(g, x, y - 1.32 * RISE * k, 0.9 * k, '255,196,96', 0.5 * on); g.fillStyle = '#fff0b8'; g.fillRect(x - 0.03 * k, y - 1.42 * RISE * k, Math.max(0.8, 0.06 * k), Math.max(1, 0.12 * k)); }
}

/** A hanging string of lamps from (x0, y0) to (x1, y1). */
export function drawString(g, x0, y0, x1, y1, sag, k, tSec, on, seed = 0) {
  const n = Math.max(4, Math.round(Math.hypot(x1 - x0, y1 - y0) / (0.95 * k)));
  const mx = (x0 + x1) / 2; const my = (y0 + y1) / 2 + sag * 2;
  g.strokeStyle = 'rgba(24,28,38,0.55)';
  g.lineWidth = Math.max(0.5, 0.035 * k);
  g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(mx, my, x1, y1); g.stroke();
  const dot = Math.max(0.7, 0.085 * k);
  for (let i = 1; i < n; i++) {
    const t = i / n; const u = 1 - t;
    const px = u * u * x0 + 2 * u * t * mx + t * t * x1; const py = u * u * y0 + 2 * u * t * my + t * t * y1 + dot;
    if (on > 0 && k > 3.5) blitGlow(g, px, py, 0.5 * k, '255,206,120', 0.42 * on);
    g.fillStyle = on > 0 ? warm[(i + seed) % 3] : '#e6dcc4';
    g.globalAlpha = on > 0 ? 0.82 + 0.18 * Math.sin(tSec * 1.7 + i * 1.3 + seed) : 0.85;
    g.beginPath(); g.arc(px, py, dot, 0, 6.2832); g.fill();
  }
  g.globalAlpha = 1;
}

