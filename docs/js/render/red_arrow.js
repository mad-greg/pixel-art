/**
 * The Churchill Red Arrow (RAe 4/8 1021): two crimson streamlined cars, 46 metres together,
 * silver roof & lower aerodynamic skirt, 3-pane wrap-around chrome-pillar cab glass, warm dining lamps,
 * cast bogie frames, and copper-busbar diamond pantographs.
 */
import { beam, blit, block, frameOf, indexOf, loft, makeStage, onGround, plan } from './solid.js?v=33.13';

const HEADINGS = 256, HALF = 11.5, W = 1.46, N = 6, DESK = 8.7;
const RED = [212, 26, 26], RED_DK = [148, 18, 20], SILVER = [204, 210, 218], SKIRT = [174, 182, 192];
const CHROME = [214, 220, 228], GOLD = [226, 186, 86], DARK = [40, 44, 52], BOGIE = [54, 58, 66];
const PANE = { day: [44, 58, 76], sunset: [186, 134, 88], night: [255, 214, 132] };
const SCREEN = { day: [36, 52, 72], sunset: [96, 76, 84], night: [56, 66, 92] };
const WINDOWS = [[5.5, 6.9], [3.65, 5.05], [0.0, 1.45], [-1.75, -0.35], [-3.5, -2.1], [-5.25, -3.85], [-7.0, -5.6]];
const SMALL = [[-8.7, -7.8], [-10.3, -9.55]], DOOR = [2.0, 3.1];
const NOSE = [
  [0.74, 11.46, 1.38, 1.46], [1.02, 11.56, 1.40, 1.46], [1.42, 11.56, 1.38, 1.46],
  [1.72, 11.38, 1.30, 1.45], [1.96, 11.02, 1.16, 1.38], [2.10, 10.42, 0.98, 1.28], [2.18, 9.52, 0.80, 1.08],
];
const shine = (rgb, k) => rgb.map((v) => Math.min(255, v + (255 - v) * k));

function paint(st, cab) {
  const m = (l) => l * cab, turned = (ring) => ring.map((p) => [m(p[0]), p[1], p[2]]);
  const box = (a, b, ...r) => block(st, Math.min(m(a), m(b)), Math.max(m(a), m(b)), ...r);
  const hull = (z, front, inset, r = 1.08) => {
    const f = plan(-HALF, front, W - inset, r, N), b = plan(-HALF, front, W - inset, 0.06, N);
    return turned([...f.slice(0, 2 * N + 2), ...b.slice(2 * N + 2)].map((p) => [p[0], p[1], z]));
  };
  const foot = [hull(0.58, DESK, 0.12, 0.06), hull(0.84, DESK, 0.02, 0.06), hull(1.94, DESK, 0, 0.06), hull(2.14, DESK, 0, 1.06)];
  const rings = [
    foot[3], hull(2.94, DESK - 0.34, 0.02, 1.06), hull(3.06, DESK - 0.38, 0.01, 1.06),
    hull(3.14, DESK - 0.22, -0.04, 1.08), hull(3.38, DESK - 0.42, 0.10, 1.02),
    hull(3.60, DESK - 0.88, 0.40, 0.90), hull(3.74, DESK - 1.56, 0.82, 0.72),
  ];
  st.shade([rings[4], turned(plan(7.6, HALF, 1.38, 1.1, N).map((p) => [p[0], p[1], 1.85]))], turned(plan(-HALF, HALF, W - 0.05, 0.7, N).map((p) => [p[0], p[1], 0])), true);

  // Underframe & cast bogie frames
  box(-9.8, 7.6, -1.06, 1.06, 0.30, 0.68, DARK);
  for (const s of [-1, 1]) {
    if (st.near([0, s, 0]) <= 0.02) continue;
    for (const c of [-9.1, 8.2]) {
      for (const l of [c - 1.25, c + 1.25]) {
        const disc = (r, k) => Array.from({ length: 16 }, (_, i) => { const a = (i / 16) * 6.2832; return [m(l) + Math.cos(a) * r, s * (1.28 + k), 0.46 + Math.sin(a) * r]; });
        st.face(disc(0.46, 0), [0, s, 0], [66, 70, 80]);
        st.face(disc(0.28, 0.012), [0, s, 0], [176, 182, 190]);
        st.face(disc(0.11, 0.02), [0, s, 0], [50, 54, 62]);
      }
      st.face([[m(c - 1.65), s * 1.34, 0.40], [m(c + 1.65), s * 1.34, 0.40], [m(c + 1.35), s * 1.34, 0.66], [m(c - 1.35), s * 1.34, 0.66]], [0, s, 0], BOGIE);
      st.line([[m(c - 1.25), s * 1.37, 0.56], [m(c + 1.25), s * 1.37, 0.56]], [110, 118, 128], 0.08);
    }
  }

  const body = () => {
    const back = (side) => side === 'rear' || side === 'rr' || side === 'rl';
    const round = (side) => side === 'front' || side === 'fr' || side === 'fl';
    loft(st, foot, (i, side) => (back(side) ? DARK : (i === 0 ? SKIRT : RED)), null, N);
    loft(st, rings, (i, side) => (back(side) ? DARK : (i === 0 && round(side) ? SCREEN[st.mode] : (i >= 2 ? SILVER : RED))), [214, 220, 226], N);
    // Wrap-around 3-pane cab windscreen w/ chrome pillars
    const low = rings[0], high = rings[1], mid = (a, b, t) => [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t);
    for (let j = 0; j <= 2 * N; j++) {
      const q = [low[j], low[j + 1], high[j + 1], high[j]];
      const n = [m((q[0][0] + q[1][0]) * cab / 2 - 7.1), (q[0][1] + q[1][1]) / 2, 0];
      st.face([q[0], q[1], mid(q[1], q[2], 0.14), mid(q[0], q[3], 0.14)], n, RED);
      st.face([mid(q[0], q[3], 0.88), mid(q[1], q[2], 0.88), q[2], q[3]], n, RED);
      st.glass([mid(q[0], q[3], 0.15), mid(q[1], q[2], 0.15), mid(q[1], q[2], 0.87), mid(q[0], q[3], 0.87)], n, SCREEN[st.mode]);
    }
    for (const j of [0, 3, N, N + 1, 2 * N - 1, 2 * N + 2]) {
      if (j >= low.length) continue;
      const a = low[j], b = high[j], n = [m(a[0] * cab - 7.1), a[1], 0], d = Math.hypot(n[0], n[1]) || 1;
      const t = [(-n[1] / d) * 0.055, (n[0] / d) * 0.055];
      st.face([[a[0] - t[0], a[1] - t[1], a[2]], [a[0] + t[0], a[1] + t[1], a[2]], [b[0] + t[0], b[1] + t[1], b[2]], [b[0] - t[0], b[1] - t[1], b[2]]], n, CHROME);
    }
    {
      const x0 = m(DESK + 0.02), x1 = m(DESK - 0.32);
      st.face([[x0, -0.04, 2.14], [x0, 0.04, 2.14], [x1, 0.04, 2.94], [x1, -0.04, 2.94]], [m(1), 0, 0], CHROME);
      st.face([[m(DESK - 0.36), -0.14, 3.16], [m(DESK - 0.36), 0.14, 3.16], [m(DESK - 0.42), 0.14, 3.36], [m(DESK - 0.42), -0.14, 3.36]], [m(1), 0, 0.3], [254, 252, 236]);
    }
    const bright = st.mode !== 'day';
    for (const y of [-1, 1]) {
      if (st.near([0, y, 0]) <= 0.01) continue;
      const n = [0, y, 0], q = (a, b, z0, z1, k = 0.012) => [[m(a), y * (W + k), z0], [m(b), y * (W + k), z0], [m(b), y * (W + k), z1], [m(a), y * (W + k), z1]];
      st.face(q(-11.35, 8.6, 0.96, 1.10, 0.014), n, SILVER);
      st.face(q(-11.35, 8.6, 0.62, 0.72, 0.014), n, SKIRT);
      st.line([[m(-11.35), y * (W + 0.016), 1.80], [m(8.5), y * (W + 0.016), 1.80]], SILVER, 0.045);
      st.face(q(7.50, 8.48, 2.10, 2.90, 0.012), n, CHROME);
      st.glass(q(7.56, 8.42, 2.16, 2.84, 0.016), n, SCREEN[st.mode]);
      WINDOWS.forEach(([a, b], i) => {
        st.face(q(a - 0.06, b + 0.06, 1.84, 2.88, 0.012), n, CHROME);
        st.glass(q(a, b, 1.90, 2.82, 0.016), n, PANE[st.mode]);
        for (const d of [0.24, b - a - 0.24]) {
          st.plain(q(a + d - 0.14, a + d + 0.14, 1.94, 2.28, 0.019), n, bright ? 'rgb(255,240,208)' : 'rgb(228,220,204)');
          if ((i * 5 + (y > 0 ? 1 : 0)) % 3) st.plain(q(a + d - 0.08, a + d + 0.08, 1.96, 2.18, 0.021), n, bright ? 'rgb(112,72,48)' : 'rgb(138,94,68)');
        }
        st.plain(q((a + b) / 2 - 0.22, (a + b) / 2 + 0.22, 1.90, 2.02, 0.02), n, 'rgb(142,88,48)');
        st.plain(q((a + b) / 2 - 0.09, (a + b) / 2 + 0.09, 2.02, 2.24, 0.022), n, bright ? 'rgb(255,252,226)' : 'rgb(255,226,144)');
      });
      for (const [a, b] of SMALL) {
        st.face(q(a - 0.05, b + 0.05, 2.08, 2.82, 0.012), n, CHROME);
        st.glass(q(a, b, 2.14, 2.76, 0.016), n, PANE[st.mode]);
      }
      st.face(q(DOOR[0], DOOR[1], 0.70, 2.94, 0.015), n, [186, 192, 200]);
      st.glass(q(DOOR[0] + 0.22, DOOR[1] - 0.22, 1.72, 2.74, 0.02), n, PANE[st.mode]);
      st.line([[m(DOOR[0] - 0.08), y * (W + 0.03), 0.90], [m(DOOR[0] - 0.08), y * (W + 0.03), 2.10]], GOLD, 0.04);
      for (let k = 0; k < 6; k++) st.face(q(6.75 - k * 0.44 - 0.28, 6.75 - k * 0.44, 1.38, 1.66, 0.016), n, GOLD);
      st.face(q(3.75, 4.18, 1.30, 1.74, 0.016), n, [242, 244, 246]);
      st.face(q(3.81, 4.12, 1.36, 1.68, 0.018), n, RED);
      st.plain(q(3.88, 4.05, 1.49, 1.55, 0.021), n, 'rgb(252,252,252)');
      st.plain(q(3.93, 4.00, 1.43, 1.61, 0.021), n, 'rgb(252,252,252)');
    }
    // Roof busbar on ceramic insulators, resistor fairing & diamond pantograph
    for (let l = -10.8; l < 3.2; l += 2.0) st.line([[m(l), 0, 3.74], [m(l), 0, 4.02]], [102, 56, 40], 0.12);
    st.line([[m(-11.4), 0, 4.04], [m(3.4), 0, 4.04]], [214, 114, 46], 0.075);
    box(1.2, 3.1, -0.58, 0.58, 3.72, 3.96, [138, 146, 156], SILVER);
    box(-7.5, -5.8, -0.44, 0.44, 3.72, 3.90, [130, 138, 148], SILVER);
    const steel = [132, 140, 152], copper = [184, 108, 62], up = cab < 0;
    for (const s of [-0.46, 0.46]) st.line([[m(4.0), s, 3.84], [m(6.9), s, 3.84]], [104, 58, 44], 0.14);
    if (up) {
      for (const s of [-1, 1]) {
        st.line([[m(4.45), s * 0.44, 3.9], [m(6.05), s * 0.58, 4.54], [m(5.35), s * 0.48, 5.06]], steel, 0.075);
        st.line([[m(6.65), s * 0.44, 3.9], [m(4.9), s * 0.58, 4.54], [m(5.6), s * 0.48, 5.06]], steel, 0.075);
      }
      st.line([[m(5.48), -0.46, 4.54], [m(5.48), 0.46, 4.54]], copper, 0.06);
    } else for (const s of [-0.48, 0.48]) st.line([[m(3.95), s, 4.02], [m(7.05), s, 4.02]], steel, 0.085);
    const ph = up ? 5.10 : 4.14;
    for (const l of [5.32, 5.62]) st.line([[m(l), -0.96, ph - 0.10], [m(l), -0.66, ph], [m(l), 0.66, ph], [m(l), 0.96, ph - 0.10]], copper, 0.07);
  };

  const nose = () => {
    const SK = [[0.14, 11.15, 1.12], [0.50, 11.42, 1.28], [0.76, 11.46, 1.38]];
    loft(st, SK.map(([z, f, w]) => turned(plan(9.2, f, w, 0.62, N).map((p) => [p[0], p[1], z]))), (i) => (i === 0 ? [208, 214, 222] : SKIRT), null, N);
    const skin = ([z, f, w, back]) => {
      const l0 = DESK - 0.4, p = plan(l0, f, w, Math.min(1.06, w - 0.05), N), q = plan(l0, f, back, 0.05, N);
      return turned([...p.slice(0, 2 * N + 2), ...q.slice(2 * N + 2)].map((a) => [a[0], a[1], z]));
    };
    loft(st, NOSE.map(skin), (i) => (i === 0 ? shine(RED, 0.04) : RED), shine(RED, 0.12), N);
    st.line([[m(11.58), -0.82, 0.98], [m(11.58), 0.82, 0.98]], SILVER, 0.08);
    for (const y of [-1, 1]) {
      if (st.near([0, y, 0]) > 0.02) {
        const n = [0, y, 0], q = (a, b, z0, z1) => [[m(a), y * (1.46 - (a - DESK) * 0.032), z0], [m(b), y * (1.46 - (b - DESK) * 0.032), z0], [m(b), y * (1.46 - (b - DESK) * 0.032), z1], [m(a), y * (1.46 - (a - DESK) * 0.032), z1]];
        for (let i = 0; i < 4; i++) st.face(q(8.55 + i * 0.48, 8.88 + i * 0.48, 1.32, 1.72), n, RED_DK);
      }
      box(10.72, 11.56, y * 1.0 - 0.20, y * 1.0 + 0.20, 0.92, 1.14, SILVER);
      box(11.56, 11.78, y * 1.0 - 0.26, y * 1.0 + 0.26, 0.90, 1.16, CHROME);
      box(10.88, 11.44, y * 0.98 - 0.19, y * 0.98 + 0.19, 1.38, 1.72, CHROME);
      st.plain([[m(11.46), y * 0.98 - 0.14, 1.43], [m(11.46), y * 0.98 + 0.14, 1.43], [m(11.46), y * 0.98 + 0.14, 1.67], [m(11.46), y * 0.98 - 0.14, 1.67]], [cab, 0, 0], cab > 0 ? 'rgb(255,252,232)' : 'rgb(194,32,32)');
    }
    box(11.2, 11.68, -0.22, 0.22, 0.62, 0.92, DARK);
  };
  if (st.near([m(1), 0, 0]) > 0) { body(); nose(); } else { nose(); body(); }
}

const kept = new Map();
export function arrowCar(cab, index, mode) {
  const key = `${cab}:${index}:${mode}`; let s = kept.get(key); if (s) return s;
  const st = makeStage({ reach: HALF + 2.4, height: 6.2 }, (index / HEADINGS) * Math.PI * 2, mode); paint(st, cab); s = st.done();
  if (kept.size > 160) kept.delete(kept.keys().next().value);
  kept.set(key, s); return s;
}

const spot = (g, p, r, rgb, a = 1) => { g.fillStyle = `rgba(${rgb},${a})`; g.beginPath(); g.arc(p[0], p[1], Math.max(0.6, r), 0, 6.2832); g.fill(); };
function place(cam, rear, front, wScale) { const [gx, gy] = onGround(front.wx - rear.wx, front.wy - rear.wy), index = indexOf(gx, gy, HEADINGS); return { index, f: frameOf(cam, (rear.wx + front.wx) / 2, (rear.wy + front.wy) / 2, index, wScale, 1, HEADINGS) }; }

/** One car between two points of the track; `last` for the rear one. The joint to the car further back (`nextRear`, `nextFront`) is drawn first. */
export function drawArrow(g, cam, rear, front, last, wScale, mode, nextRear, nextFront) {
  const { f, index } = place(cam, rear, front, wScale), reach = 18 * f.k + 20; if (f.ox < -reach || f.ox > cam.width + reach || f.oy < -reach || f.oy > cam.height + reach) return;
  const night = mode === 'night', dusk = night || mode === 'sunset', cab = last ? -1 : 1;
  if (dusk) beam(g, f, cab * HALF, last ? -3.6 : 14, 1.4, last ? '255,44,38' : '255,242,196', night ? 0.32 : 0.15);
  if (nextRear && nextFront) {
    const o = place(cam, nextRear, nextFront, wScale).f, a = -cab * (HALF - 0.05), y = f.c >= 0 ? 1.3 : -1.3, fill = (pts, css) => { g.fillStyle = css; g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.closePath(); g.fill(); };
    fill([f.at(a, y, 0.7), o.at(-a, y, 0.7), o.at(-a, y, 3.2), f.at(a, y, 3.2)], night ? '#14161d' : '#2b2c33'); fill([f.at(a, -y, 3.2), o.at(-a, -y, 3.2), o.at(-a, y, 3.2), f.at(a, y, 3.2)], night ? '#1c1f28' : '#4a4d56');
  }
  blit(g, arrowCar(cab, index, mode), f);
  if (cab * f.s > 0.04) for (const p of [f.at(cab * 11.46, -0.98, 1.55), f.at(cab * 11.46, 0.98, 1.55), ...(last ? [] : [f.at(8.3, 0, 3.26)])]) { if (dusk) spot(g, p, 0.46 * f.k, last ? '255,44,38' : '255,246,212', 0.28); spot(g, p, 0.14 * f.k, last ? '255,60,52' : '255,253,240'); }
}
