/**
 * The Churchill Red Arrow: two bright red cars, 46 metres together, a silver roof, and a long round nose with its own lamps at each end.
 *
 * Each car is a solid model in metres (solid.js), painted once per heading and light and kept. All lengths here run towards the nose, for the rear car they are
 * turned round. Lamps, beams and the joint between the cars are drawn live.
 */
import { beam, blit, block, frameOf, indexOf, loft, makeStage, onGround, plan } from './solid.js?v=29.1';

const HEADINGS = 256, HALF = 11.5, W = 1.45, N = 5, DESK = 8.9;          // DESK: where the nose ends and the cab begins
const RED = [232, 40, 28], SILVER = [190, 196, 203], STRIPE = [206, 210, 216], DARK = [44, 46, 54], PLOUGH = [226, 228, 230];
const PANE = { day: [54, 66, 82], sunset: [186, 134, 88], night: [255, 214, 132] }, SCREEN = { day: [58, 74, 92], sunset: [96, 76, 84], night: [56, 66, 92] };
const WINDOWS = [[5.5, 6.9], [3.7, 5.1], [0, 1.4], [-1.75, -0.35], [-3.5, -2.1], [-5.25, -3.85], [-7, -5.6]], SMALL = [[-8.7, -7.8], [-10.3, -9.6]], DOOR = [2, 3.1];
// height, tip, half the width at the tip and at the cab
const NOSE = [[0.48, 11.2, 1.26, 1.38], [0.8, 11.45, 1.36, 1.45], [1.4, 11.5, 1.36, 1.45], [1.74, 11.34, 1.28, 1.44], [1.97, 10.98, 1.14, 1.38], [2.12, 10.4, 0.96, 1.26], [2.2, 9.7, 0.78, 1.06]];

function paint(st, cab) {
  const m = (l) => l * cab, turned = (ring) => ring.map((p) => [m(p[0]), p[1], p[2]]), box = (a, b, ...r) => block(st, Math.min(m(a), m(b)), Math.max(m(a), m(b)), ...r);
  // the body: round corners at the cab, square at the joint
  const hull = (z, front, inset, r = 1.05) => { const f = plan(-HALF, front, W - inset, r, N), b = plan(-HALF, front, W - inset, 0.06, N); return turned([...f.slice(0, 2 * N + 2), ...b.slice(2 * N + 2)].map((p) => [p[0], p[1], z])); };
  const foot = [hull(0.62, DESK, 0.08, 0.06), hull(0.8, DESK, 0, 0.06), hull(1.95, DESK, 0, 0.06), hull(2.16, DESK, 0)], rings = [null, null, foot[3], hull(2.92, DESK - 0.28, 0), hull(3.04, DESK - 0.3, 0), hull(3.1, DESK - 0.16, -0.05), hull(3.36, DESK - 0.34, 0.12), hull(3.58, DESK - 0.8, 0.42), hull(3.7, DESK - 1.5, 0.82)];
  st.shade([rings[6], turned(plan(8, HALF, 1.35, 1.1, N).map((p) => [p[0], p[1], 1.9]))], turned(plan(-HALF, HALF, W - 0.06, 0.7, N).map((p) => [p[0], p[1], 0])), true);

  // running gear
  box(-9.4, 7.2, -1.05, 1.05, 0.3, 0.7, DARK);
  for (const s of [-1, 1]) for (const l of [-10.3, -7.9, 7.0, 9.4]) {
    const disc = (r, k) => Array.from({ length: 14 }, (_, i) => { const a = (i / 14) * 6.2832; return [m(l) + Math.cos(a) * r, s * (1.27 + k), 0.46 + Math.sin(a) * r]; });
    st.face(disc(0.46, 0), [0, s, 0], [74, 78, 88]); st.face(disc(0.3, 0.01), [0, s, 0], [168, 172, 180]);
  }

  const body = () => {
    const back = (side) => side === 'rear' || side === 'rr' || side === 'rl', round = (side) => side === 'front' || side === 'fr' || side === 'fl';
    loft(st, foot, (i, side) => (back(side) ? DARK : RED), null, N);
    loft(st, rings.slice(2), (i, side) => (back(side) ? DARK : (i === 0 && round(side) ? SCREEN[st.mode] : (i >= 3 ? SILVER : RED))), [200, 205, 212], N);
    // the windscreen goes round the corners; red posts between the panes, a red frame above and below
    const low = rings[2], high = rings[3], mid = (a, b, t) => [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t);
    for (let j = 0; j <= 2 * N; j++) { const q = [low[j], low[j + 1], high[j + 1], high[j]], n = [m((q[0][0] + q[1][0]) * cab / 2 - 7.2), (q[0][1] + q[1][1]) / 2, 0]; st.face([q[0], q[1], mid(q[1], q[2], 0.12), mid(q[0], q[3], 0.12)], n, RED); st.face([mid(q[0], q[3], 0.9), mid(q[1], q[2], 0.9), q[2], q[3]], n, RED); }
    for (const j of [0, 3, N, N + 1, 2 * N - 2, 2 * N + 1]) { const a = low[j], b = high[j], n = [m(a[0] * cab - 7.2), a[1], 0], d = Math.hypot(n[0], n[1]), t = [(-n[1] / d) * 0.07, (n[0] / d) * 0.07]; st.face([[a[0] - t[0], a[1] - t[1], a[2]], [a[0] + t[0], a[1] + t[1], a[2]], [b[0] + t[0], b[1] + t[1], b[2]], [b[0] - t[0], b[1] - t[1], b[2]]], n, RED); }
    { const n = [m(1), 0, 0], x = m(DESK + 0.01), z = m(DESK - 0.27); st.face([[x, -0.05, 2.16], [x, 0.05, 2.16], [z, 0.05, 2.92], [z, -0.05, 2.92]], n, RED); }

    for (const y of [-1, 1]) {
      const n = [0, y, 0], q = (a, b, z0, z1, k = 0.012) => [[m(a), y * (W + k), z0], [m(b), y * (W + k), z0], [m(b), y * (W + k), z1], [m(a), y * (W + k), z1]], bright = st.mode !== 'day';
      st.face(q(-11.3, 8.2, 1.02, 1.12), n, STRIPE);
      st.glass(q(7.62, 8.5, 2.14, 2.86), n, SCREEN[st.mode]);
      WINDOWS.forEach(([a, b], i) => {
        st.glass(q(a, b, 1.86, 2.84), n, PANE[st.mode]);
        // white head rests, guests, and a small lamp on every table
        for (const [d, k] of [[0.24, 0], [1.16, 1]]) { st.plain(q(a + d - 0.16, a + d + 0.16, 1.9, 2.26, 0.016), n, bright ? 'rgb(255,240,208)' : 'rgb(196,202,208)'); if ((i * 7 + k * 5 + (y > 0 ? 3 : 0)) % 4) st.plain(q(a + d + (k ? -0.3 : 0.06), a + d + (k ? -0.06 : 0.3), 1.94, 2.34, 0.018), n, bright ? 'rgb(112,72,48)' : 'rgb(150,116,96)'); }
        st.plain(q(a + 0.62, a + 0.78, 1.88, 2.1, 0.02), n, bright ? 'rgb(255,252,226)' : 'rgb(246,218,150)');
      });
      for (const [a, b] of SMALL) st.glass(q(a, b, 2.1, 2.8), n, PANE[st.mode]);
      st.face(q(DOOR[0], DOOR[1], 0.74, 2.92), n, [176, 182, 190]); st.glass(q(DOOR[0] + 0.24, DOOR[1] - 0.24, 1.7, 2.76, 0.02), n, PANE[st.mode]);
      for (const k of [0, 1, 2, 3.7, 4.7, 5.7]) st.face(q(6.7 - k * 0.42 - 0.28, 6.7 - k * 0.42, 1.38, 1.72), n, STRIPE);       // SBB CFF
    }
    // along the roof: a red cable on its holders, boxes, and a collector above the cab: folded on the first car, up on the last one
    for (let l = -10.8; l < 3; l += 2.2) st.line([[m(l), 0, 3.7], [m(l), 0, 3.98]], [84, 48, 40], 0.12);
    st.line([[m(-11.4), 0, 4.0], [m(3.4), 0, 4.0]], [196, 44, 36], 0.07);
    box(1.6, 3.2, -0.5, 0.5, 3.7, 3.92, [150, 156, 164], SILVER);
    const steel = [116, 122, 132], up = cab < 0; for (const s of [-0.45, 0.45]) st.line([[m(4.1), s, 3.84], [m(6.9), s, 3.84]], [98, 60, 52], 0.13);
    if (up) { for (const s of [-1, 1]) { st.line([[m(4.5), s * 0.42, 3.9], [m(6.0), s * 0.56, 4.5], [m(5.3), s * 0.5, 5.0]], steel, 0.07); st.line([[m(6.6), s * 0.42, 3.9], [m(4.9), s * 0.56, 4.5], [m(5.6), s * 0.5, 5.0]], steel, 0.07); } } else for (const s of [-0.5, 0.5]) st.line([[m(3.9), s, 4.02], [m(7.1), s, 4.02]], steel, 0.08);
    const h = up ? 5.04 : 4.12; for (const l of [5.3, 5.6]) st.line([[m(l), -0.95, h - 0.1], [m(l), -0.65, h], [m(l), 0.65, h], [m(l), 0.95, h - 0.1]], [70, 76, 88], 0.07);
  };

  const nose = () => {
    loft(st, [[0.14, 11.1, 1.1], [0.5, 11.3, 1.26]].map(([z, f, w]) => turned(plan(9.9, f, w, 0.55, N).map((p) => [p[0], p[1], z]))), () => PLOUGH, null, N);
    const skin = ([z, f, w, back]) => { const l0 = DESK - 0.3, p = plan(l0, f, w, Math.min(1.05, w - 0.05), N), q = plan(l0, f, back, 0.05, N); return turned([...p.slice(0, 2 * N + 2), ...q.slice(2 * N + 2)].map((a) => [a[0], a[1], z])); };
    loft(st, NOSE.map(skin), () => RED, RED, N);
    for (const y of [-1, 1]) {
      const n = [0, y, 0], q = (a, b, z0, z1) => [[m(a), y * (1.46 - (a - DESK) * 0.034), z0], [m(b), y * (1.46 - (b - DESK) * 0.034), z0], [m(b), y * (1.46 - (b - DESK) * 0.034), z1], [m(a), y * (1.46 - (a - DESK) * 0.034), z1]];
      for (let i = 0; i < 4; i++) st.face(q(8.5 + i * 0.5, 8.86 + i * 0.5, 1.3, 1.74), n, [138, 22, 20]);                             // slits for the air
      box(10.75, 11.55, y * 1.02 - 0.2, y * 1.02 + 0.2, 0.94, 1.16, RED); box(11.55, 11.75, y * 1.02 - 0.27, y * 1.02 + 0.27, 0.93, 1.17, [190, 196, 202]);
      box(10.9, 11.42, y * 1.0 - 0.17, y * 1.0 + 0.17, 1.38, 1.7, RED); st.plain([[m(11.43), y - 0.14, 1.4], [m(11.43), y + 0.14, 1.4], [m(11.43), y + 0.14, 1.68], [m(11.43), y - 0.14, 1.68]], [cab, 0, 0], cab > 0 ? 'rgb(255,250,226)' : 'rgb(170,28,28)');
    }
  };
  if (st.near([m(1), 0, 0]) > 0) { body(); nose(); } else { nose(); body(); }
}

const kept = new Map();
export function arrowCar(cab, index, mode) {
  const key = `${cab}:${index}:${mode}`; let s = kept.get(key); if (s) return s;
  const st = makeStage({ reach: HALF + 2.2, height: 6 }, (index / HEADINGS) * Math.PI * 2, mode); paint(st, cab); s = st.done();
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
  if (cab * f.s > 0.04) for (const p of [f.at(cab * 11.45, -1, 1.54), f.at(cab * 11.45, 1, 1.54), ...(last ? [] : [f.at(8.7, 0, 3.3)])]) { if (dusk) spot(g, p, 0.46 * f.k, last ? '255,44,38' : '255,246,212', 0.28); spot(g, p, 0.14 * f.k, last ? '255,60,52' : '255,253,240'); }
}
