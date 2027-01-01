/**
 * Birds in flight, seen from the model's own viewpoint.
 *
 * Every kind is one half outline in metres (nose to tail, x forward, y sideways), mirrored and flown in the ground plane:
 * turning, banking and beating wings come from the geometry, not from a second drawing. Curves are laid out once.
 */

import { facing, place } from './stamps.js?v=33.10';

const HX = 1; const HY = 0.5; const UP = 0.866;                       // a metre across, towards the viewer and upwards on the screen

/** Points along a half outline; three numbers pairs [cx, cy, x, y] are a curve, [x, y] a straight line. */
function outline(size, parts) {
  const pts = []; let px = 0; let py = 0;
  for (const p of parts) {
    if (p.length === 2) { pts.push([p[0], p[1]]); } else {
      for (let i = 1; i <= 5; i++) { const t = i / 5; const q = 1 - t; pts.push([q * q * px + 2 * q * t * p[0] + t * t * p[2], q * q * py + 2 * q * t * p[1] + t * t * p[3]]); }
    }
    [px, py] = p.slice(-2);
  }
  return pts.map(([x, y]) => [x * size, y * size]);
}

// half span 1, enlarged by the first number; birds are drawn about a third larger than life so that they can be seen
const KINDS = {
  swift: {
    shape: outline(0.36, [[0.46, 0], [0.42, 0.09], [0.24, 0.16], [0.36, 0.58, -0.62, 1.0], [0.0, 0.62, -0.1, 0.15], [-0.34, 0.09], [-0.82, 0.18], [-0.62, 0]]),
    beat: 0.35, rate: 20, day: ['#2b2826'], sunset: ['#33262a'],
  },
  swallow: {
    shape: outline(0.34, [[0.44, 0], [0.4, 0.1], [0.24, 0.17], [0.34, 0.5, -0.42, 1.0], [-0.02, 0.6, -0.16, 0.16], [-0.42, 0.11], [-1.05, 0.3], [-0.55, 0]]),
    beat: 0.5, rate: 14, day: ['#24406a'], sunset: ['#33365c'],
  },
  kite: {
    shape: outline(1.15, [[0.36, 0], [0.32, 0.055], [0.2, 0.09], [0.34, 0.36, 0.22, 0.56], [0.12, 0.84, -0.08, 1.0], [-0.16, 0.96], [-0.17, 0.78], [-0.1, 0.5, -0.19, 0.1], [-0.42, 0.06], [-0.84, 0.22], [-0.68, 0]]),
    beat: 0.16, rate: 0, day: ['#a04a24', '#2a211d', '#f0e2c8'], sunset: ['#b4502a', '#33231f', '#ffdcb4'],
    tips: outline(1.15, [[0.13, 0.76], [0.06, 0.9, -0.08, 1.0], [-0.16, 0.96], [-0.17, 0.78]]),
    pale: outline(1.15, [[0.14, 0.56], [0.12, 0.78], [-0.15, 0.78], [-0.13, 0.54]]),
  },
  buzzard: {
    shape: outline(0.95, [[0.34, 0], [0.3, 0.08], [0.21, 0.12], [0.36, 0.36, 0.26, 0.6], [0.2, 0.92, 0.0, 1.0], [-0.2, 0.98, -0.24, 0.72], [-0.28, 0.32, -0.21, 0.13], [-0.4, 0.11], [-0.66, 0.24], [-0.74, 0.12, -0.74, 0]]),
    beat: 0.14, rate: 0, day: ['#6a4a34', '#32261e', '#dbc6a2'], sunset: ['#80502f', '#3a2a22', '#f2cfa0'],
    tips: outline(0.95, [[0.19, 0.8], [0.12, 0.96, 0.0, 1.0], [-0.2, 0.98, -0.23, 0.8]]),
    pale: outline(0.95, [[0.14, 0.56], [0.12, 0.72], [-0.12, 0.72], [-0.14, 0.52]]),
  },
  gull: {
    shape: outline(0.68, [[0.4, 0], [0.36, 0.08], [0.18, 0.12], [0.36, 0.4, 0.2, 0.55], [0.06, 0.86, -0.24, 1.0], [-0.1, 0.6, -0.16, 0.12], [-0.4, 0.08], [-0.6, 0.15], [-0.62, 0]]),
    beat: 0.42, rate: 7.5, day: ['#e4e9f0', '#39404c'], sunset: ['#ffe0c6', '#6a5054'],
    tips: outline(0.68, [[0.04, 0.8], [-0.06, 0.93, -0.24, 1.0], [-0.13, 0.8]]),
  },
  pigeon: {
    shape: outline(0.42, [[0.5, 0], [0.45, 0.1], [0.28, 0.16], [0.4, 0.5, -0.1, 1.0], [-0.2, 0.5, -0.18, 0.18], [-0.44, 0.14], [-0.74, 0.22], [-0.78, 0]]),
    beat: 0.7, rate: 16, day: ['#8d99ab', '#4d586a'], sunset: ['#a48c93', '#5e4c58'],
    tips: outline(0.42, [[0.12, 0.78], [-0.1, 1.0], [-0.15, 0.74]]),
  },
  crow: {
    shape: outline(0.6, [[0.42, 0], [0.34, 0.08], [0.2, 0.13], [0.36, 0.42, 0.18, 0.72], [0.1, 0.96, -0.12, 1.0], [-0.24, 0.6, -0.18, 0.14], [-0.4, 0.1], [-0.66, 0.2], [-0.72, 0.1, -0.72, 0]]),
    beat: 0.45, rate: 6.2, day: ['#1b1b20'], sunset: ['#241c24'],
  },
  goose: {
    shape: outline(0.95, [[0.78, 0], [0.74, 0.05], [0.4, 0.06], [0.2, 0.13], [0.34, 0.4, 0.12, 0.62], [0.02, 0.9, -0.2, 1.0], [-0.12, 0.5, -0.2, 0.14], [-0.46, 0.08], [-0.6, 0.12], [-0.62, 0]]),
    beat: 0.4, rate: 5.5, day: ['#5a5560'], sunset: ['#3f313f'],
  },
  small: {                                                             // any small bird of garden and wood; its colour comes with it
    shape: outline(0.24, [[0.6, 0], [0.54, 0.13], [0.34, 0.2], [0.5, 0.62, -0.02, 1.0], [-0.2, 0.6, -0.14, 0.2], [-0.5, 0.14], [-1.0, 0.24], [-0.94, 0]]),
    beat: 0.75, rate: 26, day: ['#6b5642'], sunset: ['#6a4c40'],
  },
  starling: {
    shape: outline(0.3, [[0.55, 0], [0.46, 0.1], [0.28, 0.16], [0.3, 0.6, -0.2, 1.0], [-0.12, 0.5, -0.18, 0.16], [-0.4, 0.12], [-0.6, 0.2], [-0.58, 0]]),
    beat: 0.5, rate: 19, day: ['#25232c'], sunset: ['#2b2028'],
  },
  magpie: {
    shape: outline(0.45, [[0.5, 0], [0.42, 0.1], [0.24, 0.16], [0.46, 0.56, 0.1, 1.0], [-0.24, 0.72, -0.18, 0.16], [-0.44, 0.12], [-1.5, 0.12], [-1.62, 0]]),
    beat: 0.6, rate: 12, day: ['#1c2230', '#f6f6f2'], sunset: ['#241e2a', '#ffe6cc'],
    tips: outline(0.45, [[0.24, 0.56], [0.3, 0.74, 0.12, 0.96], [-0.08, 0.86], [-0.06, 0.58]]),
  },
  woodpecker: {
    shape: outline(0.4, [[0.6, 0], [0.4, 0.1], [0.22, 0.16], [0.4, 0.56, 0.0, 1.0], [-0.24, 0.6, -0.16, 0.16], [-0.42, 0.12], [-0.74, 0.1], [-0.78, 0]]),
    beat: 0.7, rate: 13, day: ['#4c5a34', '#e9ecd8'], sunset: ['#54482c', '#ffe6c4'],
    tips: outline(0.4, [[0.1, 0.5], [0.12, 0.72], [-0.08, 0.7], [-0.06, 0.48]]),
  },
  owl: {
    shape: outline(0.72, [[0.32, 0], [0.3, 0.12], [0.16, 0.2], [0.34, 0.46, 0.24, 0.72], [0.16, 0.98, -0.06, 1.0], [-0.28, 0.6, -0.2, 0.18], [-0.44, 0.2], [-0.48, 0]]),
    beat: 0.4, rate: 7, day: ['#8a6a4c'], sunset: ['#80593f'], night: ['#4c4a58'],
  },
  duck: {
    shape: outline(0.5, [[0.95, 0], [0.86, 0.09], [0.6, 0.08], [0.3, 0.17], [0.3, 0.5, -0.12, 1.0], [-0.2, 0.5, -0.16, 0.19], [-0.5, 0.14], [-0.72, 0.1], [-0.7, 0]]),
    beat: 0.7, rate: 21, day: ['#6e5a48', '#4d66b0'], sunset: ['#6e4c40', '#5e5a94'], night: ['#3a3c4c', '#40486c'],
    tips: outline(0.5, [[0.04, 0.42], [-0.04, 0.62], [-0.16, 0.56], [-0.14, 0.38]]),
  },
  swan: {
    shape: outline(1.25, [[0.98, 0], [0.92, 0.055], [0.4, 0.05], [0.22, 0.14], [0.36, 0.44, 0.12, 0.7], [0.02, 0.92, -0.2, 1.0], [-0.14, 0.5, -0.22, 0.16], [-0.5, 0.1], [-0.62, 0]]),
    beat: 0.42, rate: 8, day: ['#fbfbf8'], sunset: ['#ffe9d2'], night: ['#8d98b4'],
  },
  bat: {
    shape: outline(0.26, [[0.4, 0], [0.3, 0.12], [0.16, 0.14], [0.4, 0.5, 0.1, 1.0], [-0.02, 0.74, -0.24, 0.7], [-0.14, 0.44, -0.34, 0.36], [-0.24, 0.16, -0.36, 0]]),
    beat: 0.7, rate: 21, day: ['#241c2b'], sunset: ['#241c2b'], night: ['#3a3044'],
  },
};

function trace(g, pts, x, y, c, s, k, lift, mirror) {
  for (let i = 0; i < pts.length; i++) {
    const p = pts[mirror ? pts.length - 1 - i : i]; const f = p[0]; const w = mirror ? -p[1] : p[1];
    const z = lift * Math.abs(p[1]);
    g.lineTo(x + (f * c - w * s) * HX * k, y + ((f * s + w * c) * HY - z * UP) * k);
  }
}

/**
 * One bird at a point of the canvas. `dx`, `dy`: its course on the canvas; `s`: scale of the view (four points of the
 * canvas to a metre at 1); `t`: seconds; `o.glide`: wings held still; `o.least`: smallest wing length in canvas points.
 */
export function drawBird(g, kind, x, y, dx, dy, s, t, phase, mode = 'day', o = {}) {
  const b = KINDS[kind];
  const span = b.shape.reduce((m, p) => Math.max(m, p[1]), 0);
  const k = Math.max(4 * s, (o.least || 2.2) / span);
  const a = Math.atan2(dy * 2, dx);
  const few = k * span < 8; const ways = few ? 24 : 48;               // small birds: fewer directions and beats told apart
  const wave = b.rate && !o.glide ? Math.round(Math.sin(t * b.rate + phase) * (few ? 3 : 5)) / (few ? 3 : 5) : 0;
  const colour = o.colour || ''; const way = facing(a, ways); const to = (way / ways) * 6.283185307;
  const box = (kk) => { if (!b.reach) b.reach = b.shape.reduce((m, p) => Math.max(m, Math.hypot(p[0], p[1])), 0); const r = b.reach * kk; return [r, r * 1.3, r, r * 1.1]; };
  if (o.shadow) {
    const sy = y + o.shadow * UP * k; const sx = x - 1.2 * k;
    if (!place(g, `shade|${kind}|${way}/${ways}`, sx, sy, k, box, (q, kk) => shade(q, b, 0, 0, to, kk))) shade(g, b, sx, sy, a, k);
  }
  if (!place(g, `${kind}|${way}/${ways}|${wave}|${mode}|${colour}`, x, y, k, box, (q, kk) => paint(q, b, 0, 0, to, kk, wave, mode, colour, span))) paint(g, b, x, y, a, k, wave, mode, colour, span);
}

function shade(g, b, x, y, a, k) {
  const c = Math.cos(a); const sn = Math.sin(a);
  g.fillStyle = 'rgba(16,24,44,0.20)';
  g.beginPath();
  trace(g, b.shape, x, y, c, sn, k, 0, false); trace(g, b.shape, x, y, c, sn, k, 0, true);
  g.fill();
}

function paint(g, b, x, y, a, k, wave, mode, colour, span) {
  const c = Math.cos(a); const sn = Math.sin(a);
  const lift = 0.12 + b.beat * wave; const col = b[mode] || b.sunset;
  g.fillStyle = colour || col[0];
  g.beginPath();
  trace(g, b.shape, x, y, c, sn, k, lift, false); trace(g, b.shape, x, y, c, sn, k, lift, true);
  g.fill();
  if (k * span < 5) return;
  for (const [pts, css] of [[b.tips, col[1]], [b.pale, col[2]]]) {
    if (!pts || !css) continue;
    g.fillStyle = css;
    for (const m of [false, true]) { g.beginPath(); trace(g, pts, x, y, c, sn, k, lift, m); g.fill(); }
  }
}
