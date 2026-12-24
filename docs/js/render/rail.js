/**
 * The trains on the lake line: S-Bahn double-deckers and Intercity trains with their red locomotive.
 *
 * Each vehicle is a solid model in metres (solid.js), painted once per heading and light and kept. Gangways, open doors,
 * lamps and their beams are drawn live.
 */

import { LIGHT, across, block, blit, frameOf, indexOf, level, loft, makeStage, onGround, part, plan } from './solid.js?v=20.0';

const HEADINGS = 256;
const HALF = 9.05;                                                     // a vehicle is 18.1 m long
const W = 1.42;
const RED = [220, 32, 36];
const WHITE = [240, 243, 246];
const STEEL = [196, 203, 212];
const DARK = [46, 50, 60];
const BAND = [32, 37, 47];
const PANES = { day: [62, 84, 108], sunset: [168, 124, 96], night: [255, 216, 134] };
const SCREEN = { day: [36, 46, 62], sunset: [78, 60, 70], night: [52, 66, 94] };

/** Outline at a height; `cab` 1 or -1 slants that end. */
function outline(z, inset, cab, H) {
  const lean = z < 1.7 ? 0.06 * (z < 0.8 ? 1 : 0) : Math.min(1.9, (z - 1.7) * (1.5 / (H - 1.9)));
  const l1 = HALF - (cab === 1 ? lean : 0); const l0 = -HALF + (cab === -1 ? lean : 0);
  const f = plan(l0, l1, W - inset, cab === 1 ? 0.46 : 0.05); const b = plan(l0, l1, W - inset, cab === -1 ? 0.46 : 0.05);
  return level([...f.slice(0, 8), ...b.slice(8)], z);
}

const cabSide = (cab, side) => (cab === 1 && ['front', 'fr', 'fl'].includes(side)) || (cab === -1 && ['rear', 'rr', 'rl'].includes(side));
const endSide = (side) => side === 'front' || side === 'rear';

/** Windows in a row on both sides between l0 and l1, leaving out the doors. */
function windowRow(st, l0, l1, z0, z1, pitch, doors, lit) {
  const count = Math.max(1, Math.round((l1 - l0) / pitch)); const step = (l1 - l0) / count;
  for (const y of [-1, 1]) {
    for (let i = 0; i < count; i++) {
      const a = l0 + i * step + 0.10; const b = a + step - 0.20;
      if (doors.some((d) => a < d + 0.95 && b > d - 0.95)) continue;
      st.glass([[a, y * (W + 0.01), z0], [b, y * (W + 0.01), z0], [b, y * (W + 0.01), z1], [a, y * (W + 0.01), z1]], [0, y, 0], lit);
    }
  }
}

function doorLeaves(st, doors, z0, z1, lit) {
  for (const y of [-1, 1]) for (const d of doors) {
    const q = [[d - 0.72, y * (W + 0.02), z0], [d + 0.72, y * (W + 0.02), z0], [d + 0.72, y * (W + 0.02), z1], [d - 0.72, y * (W + 0.02), z1]];
    st.face(q, [0, y, 0], RED);
    for (const [a, b] of [[0.10, 0.44], [0.56, 0.90]]) st.glass(part(q, a, b, 0.46, 0.90), [0, y, 0], lit);
    if (st.near([0, y, 0]) > 0) st.line([[d, y * (W + 0.03), z0], [d, y * (W + 0.03), z1]], [150, 22, 26], 0.035);
  }
}

/** Current collector: two arms and the bow. */
function pantograph(st, l, H) {
  const steel = [92, 100, 114];
  block(st, l - 0.7, l + 0.7, -0.5, 0.5, H, H + 0.10, [120, 128, 142]);
  for (const y of [-0.32, 0.32]) st.line([[l - 0.6, y, H + 0.1], [l + 0.65, y * 0.6, H + 0.62]], steel, 0.08);
  for (const y of [-0.18, 0.18]) st.line([[l + 0.65, y, H + 0.62], [l - 0.35, y * 2.4, H + 1.16]], steel, 0.06);
  st.line([[l - 0.35, -0.85, H + 1.08], [l - 0.35, -0.6, H + 1.18], [l - 0.35, 0.6, H + 1.18], [l - 0.35, 0.85, H + 1.08]], [58, 64, 76], 0.09);
}

function bogies(st) {
  for (const s of [-1, 1]) for (const c of [-6.1, 6.1]) {
    for (const l of [c - 1.15, c + 1.15]) st.face(Array.from({ length: 14 }, (_, i) => { const a = (i / 14) * 6.2832; return [l + Math.cos(a) * 0.44, s * (W - 0.16), 0.46 + Math.sin(a) * 0.44]; }), [0, s, 0], [70, 74, 84]);
    st.face([[c - 1.5, s * (W - 0.12), 0.38], [c + 1.5, s * (W - 0.12), 0.38], [c + 1.2, s * (W - 0.12), 0.66], [c - 1.2, s * (W - 0.12), 0.66]], [0, s, 0], [58, 62, 72]);
  }
}

/** Windscreen of a driving cab: the slanted dark glass with its red frame. */
function screenOf(st, cab, z0, z1, H, y = 1.12) {
  const l = (z) => { const o = outline(z, 0, cab, H); return cab === 1 ? Math.max(...o.map((p) => p[0])) : Math.min(...o.map((p) => p[0])); };
  const q = [[l(z0) + 0.01 * cab, -y, z0], [l(z0) + 0.01 * cab, y, z0], [l(z1) + 0.01 * cab, y - 0.12, z1], [l(z1) + 0.01 * cab, -y + 0.12, z1]];
  st.glass(q, across(q, [0, 0, 1]), SCREEN[st.mode]);
}

function paint(st, kind, cab) {
  const double = kind === 'double'; const loco = kind === 'loco';
  const H = double ? 4.42 : (loco ? 3.95 : 3.85);
  const lit = PANES[st.mode];
  const zs = double ? [0.72, 0.92, 1.12, 1.24, 2.02, 2.58, 3.42, 3.80, 3.98, H] : (loco ? [0.72, 0.92, 1.30, 2.0, 3.0, 3.40, H] : [0.72, 0.92, 1.12, 1.62, 2.72, 3.18, 3.36, H]);
  const last = zs.length - 1;
  const rings = zs.map((z, i) => outline(z, i === 0 ? 0.10 : (i === last ? 0.42 : (i === last - 1 ? 0.04 : 0)), cab, H));
  st.shade([outline(H, 0.4, cab, H), outline(3.2, 0, cab, H)], outline(0, 0.1, 0, H), true);
  block(st, -HALF + 1.4, HALF - 1.4, -W + 0.3, W - 0.3, 0.30, 0.74, DARK);
  bogies(st);
  const roof = loco ? [176, 184, 194] : STEEL;
  const layers = double
    ? ['sill', 'blue', 'white', 'band', 'white', 'band', 'white', 'red', 'roof']
    : (loco ? ['sill', 'red', 'red', 'red', 'red', 'roof'] : ['sill', 'white', 'white', 'band', 'white', 'red', 'roof']);
  const tone = { sill: [66, 72, 84], blue: [30, 92, 178], white: WHITE, band: BAND, red: RED, roof };
  loft(st, rings, (i, side) => {
    const name = layers[i];
    if (name === 'roof') return roof;
    if (name === 'sill') return tone.sill;
    if (cab && cabSide(cab, side)) return RED;
    if (endSide(side)) return [58, 64, 76];
    return tone[name];
  }, roof);
  if (cab) {
    screenOf(st, cab, double ? 2.10 : 2.02, double ? 3.36 : 3.12, H);
    const x = cab * (HALF + 0.01);
    for (const y of [-0.94, 0.94]) st.plain([[x, y - 0.17, 1.18], [x, y + 0.17, 1.18], [x, y + 0.17, 1.40], [x, y - 0.17, 1.40]], [cab, 0, 0], cab === 1 ? 'rgb(252,250,236)' : 'rgb(176,30,32)');
    st.plain([[x, -0.62, 0.98], [x, 0.62, 0.98], [x, 0.62, 1.10], [x, -0.62, 1.10]], [cab, 0, 0], st.mode === 'night' ? 'rgb(70,76,92)' : 'rgb(232,236,240)');
  }
  // the parts of the sides that lie behind the slanted nose stay without windows
  const l0 = -HALF + (cab === -1 ? 2.9 : 0.55); const l1 = HALF - (cab === 1 ? 2.9 : 0.55);
  let doors = [];
  if (loco) {
    for (const y of [-1, 1]) {
      const n = [0, y, 0]; const q = (a, b, z0, z1, k = 0.01) => [[a, y * (W + k), z0], [b, y * (W + k), z0], [b, y * (W + k), z1], [a, y * (W + k), z1]];
      for (const s of [-1, 1]) st.glass(q(Math.min(s * 6.3, s * 7.4), Math.max(s * 6.3, s * 7.4), 2.12, 2.92), n, SCREEN[st.mode]);
      st.face(q(-3.0, 3.0, 1.72, 2.12), n, WHITE);
      for (let i = 0; i < 5; i++) st.face(q(-5.0 + i * 2.05, -3.4 + i * 2.05, 2.62, 3.16), n, [124, 24, 28]);
    }
  } else {
    doors = double ? [-4.7, 4.7] : [cab === -1 ? -5.4 : -7.7, cab === 1 ? 5.4 : 7.7];
    if (double) { windowRow(st, l0, l1, 1.30, 1.96, 1.55, doors, lit); windowRow(st, l0, l1, 2.68, 3.34, 1.55, [], lit); doorLeaves(st, doors, 0.92, 2.50, lit); } else { windowRow(st, l0, l1, 1.74, 2.62, 1.75, doors, lit); doorLeaves(st, doors, 0.92, 2.92, lit); }
  }
  for (const [a, b] of (loco ? [[-3.4, -0.6], [0.4, 3.2]] : [[-6.2, -3.4], [3.0, 5.8]])) block(st, a, b, -0.72, 0.72, H, H + 0.20, [170, 178, 190], [206, 213, 221]);
  const collector = loco || (double && cab === 1);
  if (collector) pantograph(st, loco ? -5.6 : -0.9, H);
  return { doors, doorTop: double ? 2.5 : 2.92, roof: H, collector: collector ? [(loco ? -5.6 : -0.9) - 0.35, 0, H + 1.18] : null };
}

const kept = new Map();
export function carriage(kind, cab, index, mode) {
  const key = `${kind}:${cab}:${index}:${mode}`;
  let s = kept.get(key);
  if (s) return s;
  const st = makeStage({ reach: HALF + 2, height: 6.2 }, (index / HEADINGS) * Math.PI * 2, mode);
  const info = paint(st, kind, cab);
  s = Object.assign(st.done(), info);
  if (kept.size > 420) kept.delete(kept.keys().next().value);
  kept.set(key, s);
  return s;
}

function spot(g, p, r, rgb, a = 1) {
  g.fillStyle = `rgba(${rgb},${a})`;
  g.beginPath();
  g.arc(p[0], p[1], Math.max(0.6, r), 0, 6.2832);
  g.fill();
}

const fill = (g, pts, css) => { g.fillStyle = css; g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.closePath(); g.fill(); };
const colour = (rgb, mode, d) => `rgb(${rgb.map((v, i) => Math.min(255, Math.round(v * (LIGHT[mode].amb[i] + LIGHT[mode].sun[i] * d)))).join(',')})`;

function place(cam, rear, front, wScale) {
  const [gx, gy] = onGround(front.wx - rear.wx, front.wy - rear.wy);
  const index = indexOf(gx, gy, HEADINGS);
  return { index, f: frameOf(cam, (rear.wx + front.wx) / 2, (rear.wy + front.wy) / 2, index, wScale, 1, HEADINGS) };
}

/**
 * One vehicle of a train between two points of the track. `variant`: 0 first, 1 middle, 2 last. The gangway to a
 * neighbour further back (`nextRear`, `nextFront`) is drawn first.
 */
export function drawCarriage(g, cam, rear, front, kind, variant, wScale, mode, nextRear, nextFront, tSec = 0, dwelling = false, progress = 0) {
  const { f, index } = place(cam, rear, front, wScale);
  const reach = 14 * f.k + 20;
  if (f.ox < -reach || f.ox > cam.width + reach || f.oy < -reach || f.oy > cam.height + reach) return;
  const double = kind === 'sbb_dpz' || kind === 'sbb_kiss';
  const cab = variant === 0 ? 1 : (variant === 2 ? -1 : 0);
  const s = carriage(double ? 'double' : (variant === 0 ? 'loco' : 'coach'), cab, index, mode);
  const night = mode === 'night'; const dusk = night || mode === 'sunset';

  if (dusk && variant === 0) for (const e of [1, 0.72, 0.46]) fill(g, [f.at(HALF, -0.9), f.at(HALF, 0.9), f.at(HALF + 15 * e, 0.9 + 3 * e), f.at(HALF + 17 * e, 0), f.at(HALF + 15 * e, -0.9 - 3 * e)], `rgba(255,242,196,${night ? 0.13 : 0.05})`);
  if (dusk && variant === 2) for (const e of [1, 0.6]) fill(g, [f.at(-HALF, -0.9), f.at(-HALF, 0.9), f.at(-HALF - 3.4 * e, 1.5), f.at(-HALF - 3.4 * e, -1.5)], `rgba(255,44,38,${night ? 0.11 : 0.05})`);

  if (nextRear && nextFront) {
    const o = place(cam, nextRear, nextFront, wScale).f;
    const ahead = Math.hypot(rear.wx - nextFront.wx, rear.wy - nextFront.wy) > Math.hypot(front.wx - nextRear.wx, front.wy - nextRear.wy);
    const a = ahead ? HALF - 0.05 : -HALF + 0.05; const y = (f.c >= 0 ? 1 : -1) * 0.98; const top = s.roof - 0.55;
    fill(g, [f.at(a, y, 0.8), o.at(-a, y, 0.8), o.at(-a, y, top), f.at(a, y, top)], colour([52, 57, 68], mode, 0.4));
    fill(g, [f.at(a, -y, top), o.at(-a, -y, top), o.at(-a, y, top), f.at(a, y, top)], colour([96, 104, 118], mode, 0.7));
  }

  blit(g, s, f);

  const side = f.c >= 0 ? 1 : -1;
  if (dwelling && s.doors.length) {
    const open = progress >= 0.12 && progress <= 0.78; const closing = progress > 0.62;
    for (const d of s.doors) {
      if (open) {
        fill(g, [f.at(d - 0.62, side * 1.45, 0.94), f.at(d + 0.62, side * 1.45, 0.94), f.at(d + 0.62, side * 1.45, s.doorTop - 0.06), f.at(d - 0.62, side * 1.45, s.doorTop - 0.06)], mode === 'day' ? 'rgb(236,228,204)' : 'rgb(255,232,168)');
        if (dusk) fill(g, [f.at(d - 0.7, side * 1.5), f.at(d + 0.7, side * 1.5), f.at(d + 1.0, side * 2.9), f.at(d - 1.0, side * 2.9)], `rgba(255,222,140,${night ? 0.28 : 0.14})`);
      }
      if (!closing || Math.floor(tSec * 8) % 2 === 0) { const p = f.at(d, side * 1.46, s.doorTop + 0.16); if (dusk) spot(g, p, 0.34 * f.k, '255,204,60', 0.34); spot(g, p, 0.10 * f.k, '255,206,64'); }
    }
  }
  if (variant === 0 && f.s > 0.04 && dusk) for (const p of [f.at(HALF, -0.94, 1.29), f.at(HALF, 0.94, 1.29), f.at(HALF - 1.4, 0, s.roof - 0.5)]) { spot(g, p, 0.46 * f.k, '255,246,212', 0.26); spot(g, p, 0.16 * f.k, '255,253,240'); }
  if (variant === 2 && f.s < -0.04) for (const y of [-0.94, 0.94]) { const p = f.at(-HALF, y, 1.29); if (dusk) spot(g, p, 0.44 * f.k, '255,44,38', 0.3); spot(g, p, 0.13 * f.k, '255,60,52'); }
  if (s.collector && !dwelling) {                                      // now and then a spark at the wire
    const slot = Math.floor(tSec * 14); const h = Math.sin(slot * 127.1 + index * 31.7) * 43758.5453;
    if (h - Math.floor(h) > (night ? 0.95 : 0.985)) { const p = f.at(...s.collector); spot(g, p, 0.7 * f.k, '130,226,255', 0.35); spot(g, p, 0.16 * f.k, '244,254,255'); }
  }
}
