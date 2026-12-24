/**
 * Birds in flight, seen from the model's own viewpoint.
 *
 * Every kind is one half outline in metres (nose to tail, x forward, y sideways), mirrored and flown in the ground plane:
 * turning, banking and beating wings come from the geometry, not from a second drawing. Curves are laid out once.
 */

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
    pale: outline(1.15, [[0.12, 0.6], [0.1, 0.74], [-0.13, 0.74], [-0.11, 0.58]]),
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
  const a = Math.atan2(dy * 2, dx); const c = Math.cos(a); const sn = Math.sin(a);
  const wave = b.rate && !o.glide ? Math.sin(t * b.rate + phase) : 0;
  const lift = 0.12 + b.beat * wave;
  const col = b[mode] || b.sunset;
  if (o.shadow) {
    g.fillStyle = 'rgba(16,24,44,0.20)';
    g.beginPath();
    trace(g, b.shape, x - 1.2 * k, y + o.shadow * UP * k, c, sn, k, 0, false); trace(g, b.shape, x - 1.2 * k, y + o.shadow * UP * k, c, sn, k, 0, true);
    g.fill();
  }
  g.fillStyle = o.colour || col[0];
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
