/**
 * Animals on the ground and on the water.
 *
 * Each is a handful of chains of balls, in metres: [ahead, to the side, up, radius]. A chain is one rounded shape in one
 * colour with one lit side; the animal can face any way and its near leg always covers its far one.
 */

import { facing, place } from './stamps.js?v=33.12';

const UP = 0.866;                                                     // a metre upwards on the screen; one towards the viewer is 0.5
const TINT = { day: [1, 1, 1], sunset: [1, 0.85, 0.74], night: [0.40, 0.46, 0.64] };

function css(c, mode, m) {
  const t = TINT[mode] || TINT.day;
  return `rgb(${Math.min(255, c[0] * t[0] * m) | 0},${Math.min(255, c[1] * t[1] * m) | 0},${Math.min(255, c[2] * t[2] * m) | 0})`;
}

/** The outline round a chain of discs [x, y, r]; `f` shrinks it, (ox, oy) shifts it by parts of the radius. */
function chain(g, pts, f, ox, oy) {
  g.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const r = pts[i][2] * f; const x = pts[i][0] + ox * pts[i][2]; const y = pts[i][1] + oy * pts[i][2];
    g.moveTo(x + r, y);
    g.arc(x, y, r, 0, 6.2832);
    if (!i) continue;
    const q = pts[i - 1]; const r0 = q[2] * f; const x0 = q[0] + ox * q[2]; const y0 = q[1] + oy * q[2];
    const l = Math.hypot(x - x0, y - y0);
    if (l < 0.01) continue;
    const nx = -(y - y0) / l; const ny = (x - x0) / l;
    g.moveTo(x0 - nx * r0, y0 - ny * r0);
    g.lineTo(x - nx * r, y - ny * r);
    g.lineTo(x + nx * r, y + ny * r);
    g.lineTo(x0 + nx * r0, y0 + ny * r0);
    g.closePath();
  }
  g.fill();
}

/** Draws an animal standing (or floating) at (x, y), looking along (dx, dy) on the canvas; k canvas points are a metre. */
export function drawParts(g, parts, x, y, dx, dy, k, mode = 'day', shadow = null) {
  const a = Math.atan2(dy * 2, dx); const c = Math.cos(a); const n = Math.sin(a);
  if (shadow) {
    g.fillStyle = mode === 'night' ? 'rgba(6,10,20,0.34)' : 'rgba(16,24,44,0.30)';
    const [len, wide] = shadow; const e = Math.hypot(c * len, n * len * 0.5) + wide * 0.4;
    g.beginPath();
    g.ellipse(x + (mode === 'day' ? 0.35 * wide * k : 0), y, e * k, wide * 0.62 * k, Math.atan2(n * 0.5, c) * 0.8, 0, 6.2832);
    g.fill();
  }
  const order = [];
  for (const part of parts) {
    if (!part) continue;
    let near = 0;
    const pts = part[1].map(([f, w, z, r]) => {
      const d = f * n + w * c; near += d + z * 0.2;
      return [x + (f * c - w * n) * k, y + (d * 0.5 - z * UP) * k, Math.max(r * k, 0.32)];
    });
    order.push([near / pts.length + (part[2] || 0), part[0], pts]);
  }
  order.sort((p, q) => p[0] - q[0]);
  for (const [, colour, pts] of order) {
    const big = pts.some((p) => p[2] > 1.1);
    g.fillStyle = css(colour, mode, big ? 0.80 : 0.95);
    chain(g, pts, 1, 0, 0);
    if (!big) continue;
    g.fillStyle = css(colour, mode, 1.04);
    chain(g, pts, 0.76, -0.13, -0.2);
  }
}

/** How far these parts reach from the foot, in canvas points: left, up, right, down. */
function reach(parts, a, k, shadow) {
  const c = Math.cos(a); const n = Math.sin(a);
  const s = shadow ? (shadow[0] + shadow[1] * 1.4) * k : 0; const b = [s, s * 0.6, s, s * 0.6];
  for (const part of parts) if (part) for (const [f, w, z, r0] of part[1]) {
    const r = Math.max(r0 * k, 0.32); const x = (f * c - w * n) * k; const y = ((f * n + w * c) * 0.5 - z * UP) * k;
    b[0] = Math.max(b[0], r - x); b[1] = Math.max(b[1], r - y); b[2] = Math.max(b[2], r + x); b[3] = Math.max(b[3], r + y);
  }
  return b;
}

const waysAt = (k) => (k < 8 ? 24 : 48);                              // directions told apart; fewer when it is only a few pixels long

/** Like drawParts, but each pose is painted only once: `key` names it, `make` gives its parts. */
export function drawPose(g, key, make, x, y, dx, dy, k, mode = 'day', shadow = null) {
  const a = Math.atan2(dy * 2, dx); const ways = waysAt(k); const way = facing(a, ways); const to = (way / ways) * 6.283185307;
  if (!place(g, `${key}|${way}/${ways}|${mode}`, x, y, k, (kk) => reach(make(), to, kk, shadow), (q, kk) => drawParts(q, make(), 0, 0, Math.cos(to), Math.sin(to) * 0.5, kk, mode, shadow))) {
    drawParts(g, make(), x, y, dx, dy, k, mode, shadow);
  }
}

const both = (colour, pts, bias) => [[colour, pts, bias], [colour, pts.map(([f, w, z, r]) => [f, -w, z, r]), bias]];
const grow = (parts, m) => parts.map((p) => p && [p[0], p[1].map((q) => q.map((v) => v * m)), p[2]]);

// ── On the water ────────────────────────────────────────────────────────────

function duck(body, breast, flank, head, bill, o = {}) {
  const nod = o.nod || 0; const l = o.long || 1;
  return grow([
    [body, [[-0.27 * l, 0, 0.10, 0.03], [-0.16 * l, 0, 0.07, 0.085], [0.0, 0, 0.08, 0.11]]],
    [breast, [[0.05, 0, 0.07, 0.108], [0.16 * l, 0, 0.08, 0.085]], 0.01],
    ...both(flank, [[-0.12, 0.07, 0.09, 0.05], [0.06, 0.075, 0.09, 0.05]], 0.02),
    o.collar && [o.collar, [[0.18 * l, 0, 0.15, 0.052]], 0.02],
    o.sleep ? [head, [[0.1 * l, 0, 0.18, 0.05], [0.03, 0, 0.2, 0.056]], 0.03] : [head, [[0.18 * l + nod, 0, 0.19, 0.045], [0.215 * l + nod, 0, 0.235, 0.062]], 0.03],
    o.tuft && [head, [[0.17, 0, 0.25, 0.03], [0.1, 0, 0.22, 0.015]], 0.02],
    !o.sleep && [bill, [[0.27 * l + nod, 0, 0.225, 0.026], [0.335 * l + nod, 0, 0.205, 0.02]], 0.04],
  ], o.size || 1.3);
}

const YOUNG = (body, cap) => grow([
  [body, [[-0.09, 0, 0.04, 0.03], [0.0, 0, 0.05, 0.062], [0.05, 0, 0.05, 0.05]]],
  [body, [[0.08, 0, 0.12, 0.045]], 0.02],
  [cap, [[0.06, 0, 0.15, 0.026]], 0.03],
  [[70, 62, 58], [[0.13, 0, 0.115, 0.015]], 0.04],
], 1.35);

const WHITE = [250, 250, 248];

function swan(o) {
  const SH = [226, 232, 240];
  const neck = o.sleep ? [[0.36, 0, 0.2, 0.13], [0.46, 0, 0.44, 0.075], [0.28, 0, 0.52, 0.065], [0.06, 0, 0.47, 0.07]] : o.dip
    ? [[0.40, 0, 0.18, 0.12], [0.60, 0, 0.32, 0.08], [0.74, 0, 0.16, 0.07], [0.77, 0, 0.0, 0.06]]
    : [[0.38, 0, 0.19, 0.135], [0.56, 0, 0.40, 0.084], [0.49, 0, 0.64, 0.064], [0.48, 0, 0.85, 0.062], [0.58, 0, 0.96, 0.068], [0.64, 0, 0.94, 0.072]];
  return [
    [WHITE, [[-0.78, 0, 0.28, 0.04], [-0.48, 0, 0.18, 0.18], [0, 0, 0.16, 0.27], [0.34, 0, 0.16, 0.21]]],
    ...both(SH, [[-0.64, 0.08, 0.40, 0.06], [-0.24, 0.17, 0.44, 0.14], [0.16, 0.17, 0.34, 0.13]], 0.04),
    ...both(WHITE, [[-0.58, 0.10, 0.44, 0.05], [-0.22, 0.19, 0.46, 0.12]], 0.06),
    [WHITE, neck, 0.12],
    !o.dip && !o.sleep && [[240, 118, 30], [[0.70, 0, 0.93, 0.042], [0.85, 0, 0.87, 0.028]], 0.2],
    !o.dip && !o.sleep && [[26, 24, 30], [[0.69, 0, 0.975, 0.042]], 0.24],
  ];
}

/** Waterfowl by kind. `o`: dip (head under water), nod (metres the head goes forward), ruff, spread. */
const FOWL = {
  swan,
  cygnet: () => grow(YOUNG([178, 172, 164], [150, 146, 142]), 1.9),
  drake: (o) => [
    ...duck([88, 78, 72], [116, 62, 36], [204, 200, 194], [18, 118, 70], [238, 202, 52], { ...o, collar: WHITE }),
    ...grow([
      [[34, 36, 44], [[-0.30, 0, 0.16, 0.03]], 0.02],
      ...both([36, 92, 196], [[-0.08, 0.115, 0.10, 0.028], [0.0, 0.115, 0.10, 0.028]], 0.04),
      ...both([250, 250, 248], [[-0.09, 0.118, 0.115, 0.015], [0.01, 0.118, 0.115, 0.015]], 0.05),
    ], o.size || 1.3),
  ],
  hen: (o) => duck([124, 90, 60], [136, 100, 68], [150, 114, 78], [112, 82, 56], [204, 130, 62], o),
  duckling: () => YOUNG([246, 208, 74], [122, 88, 40]),
  tuftedDrake: (o) => duck([28, 28, 34], [22, 22, 28], [246, 246, 244], [34, 28, 48], [140, 156, 176], { ...o, tuft: true, size: 1.15 }),
  tuftedHen: (o) => duck([78, 56, 42], [92, 66, 48], [132, 104, 80], [70, 48, 36], [120, 132, 148], { ...o, size: 1.15 }),
  coot: (o) => duck([44, 46, 54], [36, 38, 46], [52, 54, 62], [24, 24, 30], [250, 250, 248], { ...o, size: 1.2 }),
  grebe: (o) => grow([
    [[108, 86, 70], [[-0.28, 0, 0.08, 0.052], [-0.1, 0, 0.09, 0.095], [0.12, 0, 0.08, 0.084]]],
    ...both([222, 184, 152], [[-0.15, 0.065, 0.06, 0.052], [0.08, 0.07, 0.06, 0.052]], 0.02),
    [WHITE, [[0.17, 0, 0.11, 0.058], [0.20, 0, 0.25, 0.038], [0.19, 0, 0.37, 0.038]], 0.03],
    o.ruff && [[188, 78, 28], [[0.18, 0, 0.38, 0.066]], 0.05],
    [WHITE, [[0.22, 0, 0.405, 0.048]], 0.06],
    [[34, 24, 22], [[0.20, 0, 0.455, 0.038], [0.12, 0, 0.495, 0.024]], 0.07],
    [[232, 134, 122], [[0.28, 0, 0.40, 0.02], [0.39, 0, 0.385, 0.013]], 0.07],
  ], 1.34),
};

/** Upright on a post or buoy; with `spread` it dries its wings. */
export function cormorant(spread, beat) {
  const B = [36, 36, 42];
  return grow([
    [B, [[-0.05, 0, 0.1, 0.07], [-0.24, 0, 0.0, 0.04]], -0.1],
    [B, [[0, 0, 0.12, 0.1], [0, 0, 0.32, 0.145], [0.05, 0, 0.5, 0.09], [0.07, 0, 0.64, 0.05], [0.1, 0, 0.78, 0.05]]],
    [[238, 228, 204], [[0.125, 0, 0.765, 0.036]], 0.05],
    [[214, 164, 76], [[0.16, 0, 0.785, 0.022], [0.30, 0, 0.77, 0.014]], 0.06],
    ...(spread ? both([52, 50, 56], [[0.0, 0.1, 0.5, 0.06], [-0.02, 0.36, 0.55 + beat, 0.085], [-0.06, 0.62, 0.42 + beat, 0.07], [-0.08, 0.7, 0.3 + beat, 0.04]], -0.05) : both([58, 54, 56], [[-0.02, 0.1, 0.44, 0.06], [-0.1, 0.1, 0.18, 0.05]], 0.02)),
  ], 1.15);
}

export function heron(strike) {
  const G = [150, 162, 178];
  const neck = strike
    ? [[0.2, 0, 0.82, 0.07], [0.42, 0, 0.74, 0.046], [0.6, 0, 0.5, 0.045], [0.7, 0, 0.28, 0.05]]
    : [[0.18, 0, 0.86, 0.07], [0.31, 0, 1.02, 0.048], [0.22, 0, 1.18, 0.044], [0.24, 0, 1.34, 0.046]];
  const [hf, , hz] = neck[3];
  const beak = strike ? [[hf + 0.04, 0, hz - 0.06, 0.026], [hf + 0.12, 0, 0.0, 0.014]] : [[hf + 0.09, 0, hz + 0.02, 0.028], [hf + 0.36, 0, hz - 0.02, 0.014]];
  return [
    ...both([112, 104, 84], [[0.0, 0.06, 0.62, 0.022], [0.02, 0.06, 0.0, 0.02]], -0.05),
    [G, [[-0.42, 0, 0.62, 0.04], [-0.2, 0, 0.72, 0.11], [0.04, 0, 0.8, 0.14], [0.18, 0, 0.84, 0.09]]],
    [[62, 70, 86], [[-0.4, 0, 0.6, 0.035], [-0.2, 0, 0.64, 0.05]], 0.02],
    [[232, 234, 236], neck, 0.05],
    [[232, 234, 236], [[hf + 0.02, 0, hz + 0.02, 0.058]], 0.06],
    [[34, 36, 48], [[hf + 0.02, 0, hz + 0.065, 0.022], [hf - 0.2, 0, hz + 0.02, 0.012]], 0.08],
    [[226, 176, 62], beak, 0.08],
  ];
}

/** Draws a waterbird with the water it pushes aside. */
export function drawFowl(g, kind, x, y, dx, dy, k, mode, o = {}) {
  k = Math.max(k, 3.4);
  const ways = waysAt(k); const way = facing(Math.atan2(dy * 2, dx), ways); const to = (way / ways) * 6.283185307;
  const q = { ...o, wake: Math.round((o.wake === undefined ? 1 : o.wake) * 4) / 4, nod: Math.round((o.nod || 0) * 100) / 100 };
  const key = `${kind}|${way}/${ways}|${mode}|${q.wake}|${q.nod}|${q.dip ? 1 : 0}${q.sleep ? 1 : 0}${q.ruff ? 1 : 0}`;
  const box = (kk) => {
    const b = reach(FOWL[kind](q), to, kk, null); const size = fowlSize(kind) * kk; const grow = (x, y) => { b[0] = Math.max(b[0], -x); b[1] = Math.max(b[1], -y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); };
    grow(size, size * 0.5); grow(-size, -size * 0.3);                  // its shade on the water
    const l = Math.hypot(Math.cos(to), Math.sin(to) * 0.5); const ux = Math.cos(to) / l; const uy = (Math.sin(to) * 0.5) / l;
    if (q.wake > 0.05) for (const e of [-1, 1]) grow((-ux * 2.1 - uy * e * 1.53) * size, (-uy * 2.1 + ux * e * 0.77) * size);
    return b;
  };
  if (!place(g, key, x, y, k, box, (s, kk) => paintFowl(s, kind, 0, 0, Math.cos(to), Math.sin(to) * 0.5, kk, mode, q))) paintFowl(g, kind, x, y, dx, dy, k, mode, o);
}

const fowlSize = (kind) => (kind === 'swan' ? 0.75 : (kind === 'duckling' ? 0.12 : (kind === 'cygnet' ? 0.24 : 0.34)));

function paintFowl(g, kind, x, y, dx, dy, k, mode, o) {
  const wake = o.wake === undefined ? 1 : o.wake;                    // how strongly it swims
  const v = Math.hypot(dx, dy) || 1; const ux = dx / v; const uy = dy / v;
  const size = fowlSize(kind);
  const rgb = mode === 'night' ? '140,178,216' : (mode === 'sunset' ? '255,232,206' : '236,250,255');
  g.lineCap = 'round';
  if (wake > 0.05) for (const side of [-1, 1]) {                                        // two arms of a wake, spreading behind the breast
    g.strokeStyle = `rgba(${rgb},${(0.24 * wake).toFixed(3)})`;
    g.lineWidth = Math.max(0.5, 0.05 * k * (0.6 + size));
    const w = side * size * 0.45; const b = size * 2.1;
    g.beginPath();
    g.moveTo(x + (ux * size * 0.5 - uy * w * 0.6) * k, y + (uy * size * 0.5 + ux * w * 0.3) * k);
    g.quadraticCurveTo(x + (-ux * b * 0.4 - uy * w * 1.6) * k, y + (-uy * b * 0.4 + ux * w * 0.8) * k, x + (-ux * b - uy * w * 3.4) * k, y + (-uy * b + ux * w * 1.7) * k);
    g.stroke();
  }
  g.fillStyle = kind === 'swan' ? `rgba(${rgb},0.22)` : 'rgba(10,30,44,0.26)';
  g.beginPath();
  g.ellipse(x, y + 0.12 * size * k, size * (0.55 + 0.45 * Math.abs(ux)) * k, size * 0.36 * k, 0, 0, 6.2832);
  g.fill();
  drawParts(g, FOWL[kind](o), x, y, dx, dy, k, mode);
}

/** Tail up: what is left of a dabbling duck. */
export function drawDabbler(g, kind, x, y, k, mode) {
  k = Math.max(k, 3.4);
  const c = kind === 'drake' ? [206, 202, 196] : [140, 104, 70];
  drawParts(g, [[c, [[0, 0, 0.02, 0.13], [-0.02, 0, 0.2, 0.09], [-0.05, 0, 0.34, 0.035]]], ...both([226, 128, 50], [[0.06, 0.07, 0.08, 0.02], [0.1, 0.07, 0.2, 0.026]], 0.05)], x, y, 1, 0, k, mode);
}

/** A fish in the air: `turn` is the slope of its path. */
export function drawFish(g, x, y, k, turn, mode) {
  k = Math.max(k, 3.4);
  const c = Math.cos(turn); const n = Math.sin(turn);
  const at = (a, b) => [x + (a * c - b * n) * k, y + (a * n + b * c) * k];
  const shape = (colour, pts) => { g.fillStyle = css(colour, mode, 1); g.beginPath(); for (const p of pts) g.lineTo(...at(...p)); g.closePath(); g.fill(); };
  shape([112, 128, 136], [[-0.2, 0], [-0.34, -0.11], [-0.3, 0], [-0.34, 0.11]]);
  shape([126, 146, 150], [[-0.22, 0], [-0.05, -0.085], [0.14, -0.07], [0.25, 0], [0.14, 0.07], [-0.05, 0.08]]);
  shape([232, 238, 240], [[-0.2, 0.005], [-0.05, 0.0], [0.14, 0.0], [0.24, 0.01], [0.14, 0.066], [-0.05, 0.074]]);
}

// ── On land ─────────────────────────────────────────────────────────────────

/** Four legs from the belly to the ground: half length, half width, height, thickness, stride phase, stride. */
function legs(colour, l, w, h, r, phase, step, back = 0) {
  const out = [];
  for (let i = 0; i < 4; i++) {
    const f = i < 2 ? l : -l - back; const s = i % 2 ? w : -w;
    const a = phase + (i === 0 || i === 3 ? 0 : Math.PI);
    out.push([colour, [[f, s, h, r * 1.25], [f + Math.sin(a) * step * 0.4, s, h * 0.5, r], [f + Math.sin(a) * step, s, Math.max(0, Math.cos(a)) * step * 0.35 + r * 0.6, r * 0.95]], -0.02]);
  }
  return out;
}

/** Brown Swiss (Braunvieh) cow with mealy pale muzzle, dark hooves, leather strap & brass Treichel bell. */
export function cow(o = {}) {
  const c = o.coat || [142, 116, 90]; const dark = c.map((v) => v * 0.62); const light = c.map((v) => Math.min(255, v * 1.10));
  const hoof = [52, 44, 38]; const g = o.graze || 0;
  const hz = 1.18 - 0.86 * g; const hf = 1.06 + 0.08 * g; const swing = o.tail || 0;
  const nf = hf * 0.55 + 0.3; const nz = (1.08 + hz) / 2; const ring = o.ring || 0;
  return [
    ...legs(dark, 0.56, 0.19, 0.72, 0.072, o.phase || 0, o.step || 0, 0.06),
    ...legs(hoof, 0.56, 0.19, 0.13, 0.068, o.phase || 0, o.step || 0, 0.06),
    [c, [[-0.76, 0, 1.04, 0.26], [-0.3, 0, 0.98, 0.36], [0.2, 0, 0.98, 0.36], [0.58, 0, 1.04, 0.28]]],
    [light, [[-0.50, 0, 1.12, 0.20], [0.0, 0, 1.14, 0.22], [0.42, 0, 1.12, 0.19]], 0.02],
    [[232, 178, 162], [[-0.42, 0, 0.60, 0.13]], -0.02],
    [dark, [[-0.98, 0, 1.12, 0.036], [-1.06, swing * 0.5, 0.76, 0.03], [-1.04, swing, 0.44, 0.064]], 0.02],
    [c, [[0.66, 0, 1.08, 0.22], [hf - 0.08, 0, hz, 0.165]], 0.05],
    ...both([152, 42, 34], [[nf, 0.18, nz + 0.08, 0.044], [nf + 0.03, 0.11, nz - 0.18, 0.044]], 0.10),
    [[234, 186, 62], [[nf + 0.04 + ring * 0.05, ring * 0.06, nz - 0.24, 0.082], [nf + 0.05 + ring * 0.1, ring * 0.12, nz - 0.39, 0.13]], 0.15],
    [dark, [[hf, 0, hz + 0.02, 0.155], [hf + 0.20, 0, hz - 0.15, 0.11]], 0.08],
    [[240, 230, 212], [[hf + 0.26, 0, hz - 0.19, 0.10]], 0.12],
    [[54, 46, 46], [[hf + 0.32, 0, hz - 0.21, 0.056]], 0.14],
    ...both([242, 236, 218], [[hf - 0.06, 0.10, hz + 0.15, 0.036], [hf - 0.02, 0.21, hz + 0.25, 0.026], [hf + 0.05, 0.21, hz + 0.35, 0.017]], 0.11),
    ...both(dark, [[hf - 0.08, 0.15, hz + 0.05, 0.052], [hf - 0.12, 0.29, hz + 0.05, 0.036]], 0.06),
    ...both([240, 230, 212], [[hf - 0.10, 0.22, hz + 0.05, 0.026]], 0.08),
  ];
}

export function donkey(o = {}) {
  const c = [132, 124, 116]; const d = [72, 66, 62]; const m = [234, 226, 212];
  return [
    ...legs([108, 100, 94], 0.44, 0.15, 0.62, 0.056, o.phase || 0, o.step || 0, 0.04),
    [c, [[-0.55, 0, 0.88, 0.20], [0, 0, 0.84, 0.26], [0.42, 0, 0.90, 0.20]]],
    [m, [[0, 0, 0.68, 0.19], [0.34, 0, 0.72, 0.16]], 0.02],
    [d, [[-0.45, 0, 1.07, 0.04], [0.38, 0, 1.11, 0.04]], 0.06],
    [d, [[-0.74, 0, 0.92, 0.032], [-0.80, 0, 0.48, 0.05]], 0.02],
    [c, [[0.46, 0, 0.98, 0.17], [0.74, 0, 1.26, 0.125]], 0.05],
    [d, [[0.50, 0, 1.12, 0.05], [0.70, 0, 1.38, 0.045]], 0.06],
    [c, [[0.76, 0, 1.30, 0.125], [1.0, 0, 1.12, 0.088]], 0.07],
    [m, [[1.03, 0, 1.08, 0.080]], 0.10],
    [[194, 38, 34], [[0.92, 0, 1.16, 0.065], [0.72, 0, 1.24, 0.07]], 0.11],
    ...both(c, [[0.72, 0.07, 1.42, 0.048], [0.68, 0.11, 1.72, 0.026]], 0.08),
    ...both(d, [[0.69, 0.12, 1.72, 0.028]], 0.10),
    ...(o.sacks ? both([186, 144, 86], [[-0.18, 0.28, 0.82, 0.19], [0.14, 0.28, 0.84, 0.19]], 0.12) : []),
    ...(o.sacks ? both([136, 98, 56], [[-0.02, 0.30, 0.96, 0.045]], 0.15) : []),
    o.sacks && [[176, 42, 38], [[-0.14, 0, 1.11, 0.11], [0.12, 0, 1.11, 0.11]], 0.09],
  ];
}

export function deer(o = {}) {
  const c = o.winter ? [124, 104, 88] : [184, 102, 50]; const dark = c.map((v) => v * 0.68); const w = [248, 242, 226];
  const up = o.graze ? [[0.4, 0, 0.7, 0.1], [0.62, 0, 0.42, 0.07], [0.7, 0, 0.2, 0.065]] : [[0.4, 0, 0.74, 0.11], [0.52, 0, 0.98, 0.075], [0.56, 0, 1.10, 0.078]];
  const [hf, , hz] = up[2]; const nose = o.graze ? [hf + 0.08, 0, hz - 0.12, 0.04] : [hf + 0.18, 0, hz - 0.07, 0.042];
  return [
    ...legs(dark, 0.34, 0.09, 0.54, 0.032, o.phase || 0, o.step || 0, 0.02),
    [c, [[-0.44, 0, 0.70, 0.135], [0, 0, 0.68, 0.17], [0.35, 0, 0.70, 0.145]]],
    [w, [[-0.54, 0, 0.74, 0.08]], -0.01],
    [w, [[0.42, 0, 0.68, 0.095], [0.49, 0, 0.86, 0.06]], 0.05],
    [c, up, 0.04],
    [c, [[hf, 0, hz, 0.082], nose], 0.07],
    [[36, 30, 30], [[nose[0] + 0.035, 0, nose[2], 0.028]], 0.10],
    ...(o.buck && !o.fawn && !o.graze ? [
      ...both([226, 206, 174], [[hf - 0.03, 0.05, hz + 0.08, 0.022], [hf - 0.06, 0.12, hz + 0.26, 0.016], [hf, 0.18, hz + 0.38, 0.012]], 0.10),
      ...both([226, 206, 174], [[hf - 0.04, 0.11, hz + 0.20, 0.014], [hf + 0.08, 0.16, hz + 0.28, 0.011]], 0.11),
    ] : []),
    ...both(c, [[hf - 0.05, 0.06, hz + 0.08, 0.04], [hf - 0.10, 0.13, hz + 0.19, 0.024]], 0.06),
    ...(o.fawn ? both([250, 236, 206], [[-0.2, 0.13, 0.76, 0.02], [0.1, 0.13, 0.76, 0.02]], 0.06) : []),
  ];
}

export function fox(o = {}) {
  const c = [214, 92, 30]; const w = [250, 244, 232]; const dark = [40, 34, 34];
  return grow([
    ...legs(dark, 0.20, 0.055, 0.26, 0.024, o.phase || 0, o.step || 0.1),
    [c, [[-0.27, 0, 0.35, 0.08], [0, 0, 0.34, 0.10], [0.23, 0, 0.36, 0.095]]],
    [c, [[-0.30, 0, 0.37, 0.055], [-0.52, 0, 0.32, 0.105], [-0.70, 0, 0.28, 0.088]], -0.02],
    [w, [[-0.78, 0, 0.28, 0.065], [-0.88, 0, 0.29, 0.028]], -0.01],
    [w, [[0.28, 0, 0.32, 0.072]], 0.03],
    [c, [[0.26, 0, 0.42, 0.064], [0.35, 0, 0.49, 0.08]], 0.04],
    [w, [[0.42, 0, 0.44, 0.044], [0.52, 0, 0.42, 0.024]], 0.06],
    [dark, [[0.545, 0, 0.425, 0.018]], 0.09],
    ...both(c, [[0.33, 0.045, 0.55, 0.034], [0.32, 0.056, 0.65, 0.012]], 0.05),
    ...both(dark, [[0.31, 0.056, 0.63, 0.016]], 0.07),
  ], 1.28);
}

export function cat(o = {}) {
  const c = o.coat || [206, 140, 78]; const dk = c.map((v) => v * 0.72); const b = o.belly || [246, 236, 222]; const sway = o.tail || 0;
  return grow([
    [c, [[-0.12, 0, 0.10, 0.095], [0.0, 0, 0.18, 0.088], [0.08, 0, 0.28, 0.062]]],
    ...both(dk, [[-0.08, 0.06, 0.18, 0.04], [0.02, 0.06, 0.24, 0.036]], 0.03),
    [b, [[0.10, 0, 0.20, 0.055]], 0.03],
    ...both(c, [[0.10, 0.045, 0.16, 0.028], [0.13, 0.045, 0.02, 0.024]], 0.02),
    [dk, [[-0.20, 0, 0.06, 0.03], [-0.32, sway * 0.5, 0.09, 0.028], [-0.36, sway, 0.26, 0.024]], -0.02],
    [c, [[0.11, 0, 0.37, 0.074]], 0.05],
    [b, [[0.18, 0, 0.345, 0.034]], 0.07],
    ...both(c, [[0.10, 0.044, 0.44, 0.026], [0.10, 0.052, 0.49, 0.012]], 0.06),
  ], 1.38);
}

export function hedgehog() {
  return grow([
    [[86, 66, 48], [[-0.09, 0, 0.07, 0.065], [0, 0, 0.095, 0.09], [0.05, 0, 0.08, 0.072]]],
    [[168, 138, 102], [[-0.06, 0, 0.145, 0.034], [0.0, 0, 0.16, 0.036], [0.05, 0, 0.135, 0.03]], 0.04],
    [[218, 188, 148], [[0.10, 0, 0.06, 0.042], [0.18, 0, 0.045, 0.02]], 0.05],
    [[28, 24, 24], [[0.20, 0, 0.045, 0.016]], 0.08],
  ], 1.75);
}

export function squirrel(o = {}) {
  const c = o.grey ? [120, 84, 66] : [188, 82, 34]; const up = o.up ? 0.05 : 0; const wave = o.tail || 0;
  return grow([
    [c, [[-0.03, 0, 0.06, 0.058], [0.02, 0, 0.12 + up, 0.052], [0.04, 0, 0.17 + up, 0.038]]],
    [[250, 242, 228], [[0.055, 0, 0.11 + up, 0.035]], 0.03],
    [c, [[0.07, 0, 0.215 + up, 0.044], [0.12, 0, 0.2 + up, 0.024]], 0.04],
    ...both(c, [[0.05, 0.022, 0.25 + up, 0.016], [0.04, 0.026, 0.31 + up, 0.008]], 0.06),
    [c.map((v) => Math.min(255, v * 1.14)), [[-0.07, 0, 0.05, 0.036], [-0.14, wave, 0.15, 0.058], [-0.10, wave, 0.29, 0.066], [-0.18, wave * 1.4, 0.36, 0.042]], -0.02],
  ], 1.75);
}

/**
 * Birds that stand: back, breast, belly, head, wing, tail and bill of each; `tail` is its length, `cap`, `cheek` and `bar` are patches,
 * `bulk` makes the body rounder, `legs` longer.
 */
const PLUMAGE = {
  blackbird: { back: [32, 32, 38], bill: [240, 172, 40] },
  blackbird_hen: { back: [84, 64, 50], breast: [112, 86, 66], bill: [170, 128, 60] },
  robin: { back: [122, 98, 70], breast: [226, 104, 40], belly: [238, 232, 222], bill: [70, 58, 50], tail: 0.8 },
  great_tit: { back: [108, 128, 74], breast: [238, 208, 66], belly: [34, 36, 44], head: [28, 30, 40], cheek: [248, 248, 244], wing: [96, 116, 134], tail: 0.95 },
  blue_tit: { back: [120, 146, 92], breast: [244, 220, 92], head: [246, 248, 250], cap: [70, 130, 200], wing: [74, 124, 188], tail: 0.75 },
  chaffinch: { back: [128, 88, 66], breast: [214, 128, 104], head: [112, 136, 164], wing: [44, 42, 48], bar: [250, 250, 246], tail: 1 },
  wren: { back: [134, 90, 56], breast: [186, 148, 108], tail: 0.4, cock: 0.09 },
  redstart: { back: [68, 70, 80], breast: [36, 36, 42], tailc: [204, 88, 36], tail: 1 },
  goldfinch: { back: [168, 128, 86], breast: [236, 220, 196], head: [206, 40, 42], cap: [30, 28, 32], wing: [30, 30, 34], bar: [250, 208, 50], tail: 0.8 },
  sparrow: { back: [142, 96, 62], breast: [190, 178, 164], head: [128, 84, 58], cap: [128, 126, 124], wing: [118, 78, 50], tail: 0.9 },
  sparrow_hen: { back: [158, 128, 94], breast: [204, 188, 166], wing: [128, 98, 70], tail: 0.9 },
  crow: { back: [26, 26, 32], bill: [36, 36, 42], tail: 0.9 },
  jackdaw: { back: [36, 36, 44], cheek: [138, 142, 154], bill: [40, 40, 46], tail: 0.85 },
  magpie: { back: [24, 26, 34], belly: [250, 250, 248], bar: [250, 250, 248], wing: [32, 58, 104], tailc: [26, 82, 84], tail: 2.1, bill: [36, 36, 42] },
  pigeon: { back: [142, 152, 172], breast: [112, 108, 142], head: [84, 94, 116], wing: [158, 168, 186], bar: [52, 56, 68], bill: [90, 88, 92], tail: 0.85, bulk: 1.15 },
  wood_pigeon: { back: [128, 138, 156], breast: [196, 154, 160], head: [130, 142, 162], cheek: [248, 248, 246], bill: [232, 164, 70], tail: 1.05, bulk: 1.2 },
  dove: { back: [186, 170, 154], breast: [216, 198, 188], cheek: [60, 56, 60], bill: [60, 56, 58], tail: 1.15 },
  woodpecker: { back: [30, 30, 36], breast: [226, 214, 196], belly: [212, 48, 48], bar: [250, 250, 246], cheek: [248, 246, 240], bill: [66, 66, 72], tail: 0.8, up: 0.09 },
  green_woodpecker: { back: [104, 142, 60], breast: [196, 208, 160], cap: [206, 44, 44], bill: [84, 84, 86], tail: 0.85 },
  fieldfare: { back: [132, 92, 70], breast: [226, 176, 110], belly: [244, 240, 232], head: [134, 146, 166], bill: [222, 166, 64], tail: 1.05 },
  owl: { back: [142, 108, 78], breast: [198, 168, 132], head: [152, 118, 88], cheek: [216, 192, 160], bill: [214, 190, 110], tail: 0.6, bulk: 1.5, up: 0.07 },
};

/** The colour of a bird's back, for its flight. */
export const plumageOf = (kind, mode, hen) => css((PLUMAGE[hen && PLUMAGE[`${kind}_hen`] ? `${kind}_hen` : kind] || PLUMAGE.wren).back, mode, 1);

/** A bird standing. `o`: peck (0..1, head to the ground), sing (0..1, bill up), size, hen. */
export function songbird(kind, o = {}) {
  const p = PLUMAGE[o.hen && PLUMAGE[`${kind}_hen`] ? `${kind}_hen` : kind] || PLUMAGE.blackbird;
  const q = o.peck || 0; const u = (p.up || 0) + (o.sing || 0) * 0.02; const b = p.bulk || 1; const t = 0.13 * (p.tail || 1);
  const hf = 0.035 + 0.05 * q; const hz = 0.145 + u * 0.7 - 0.09 * q;
  const head = p.head || p.back; const breast = p.breast || p.back;
  return grow([
    ...both([120, 84, 60], [[0, 0.02, 0.04, 0.008], [0.01, 0.02, 0, 0.008]], -0.02),
    [p.tailc || p.back, [[-0.05, 0, 0.082 - u * 0.4, 0.022], [-0.05 - t, 0, 0.09 + (p.cock || 0) - u + 0.05 * q, 0.014]], -0.02],
    [p.back, [[-0.05, 0, 0.08 - u * 0.2, 0.036 * b], [0.0, 0, 0.092 + u * 0.2, 0.047 * b]]],
    [breast, [[0.022, 0, 0.088 + u * 0.2 - 0.02 * q, 0.042 * b], [0.032, 0, 0.12 + u * 0.4 - 0.05 * q, 0.03 * b]], 0.01],
    p.belly && [p.belly, [[0.012, 0, 0.062, 0.032 * b]], 0.02],
    ...both(p.wing || p.back.map((v) => v * 0.82), [[-0.065, 0.03 * b, 0.088, 0.02], [0.0, 0.034 * b, 0.1 + u * 0.2, 0.026]], 0.015),
    ...(p.bar ? both(p.bar, [[-0.03, 0.05 * b, 0.1, 0.011], [0.005, 0.05 * b, 0.112, 0.011]], 0.05) : []),
    [head, [[hf, 0, hz, 0.034 * (b > 1.3 ? 1.35 : 1)]], 0.025],
    ...(p.cheek ? both(p.cheek, [[hf + 0.008, 0.02, hz - 0.006, 0.018]], 0.04) : []),
    p.cap && [p.cap, [[hf - 0.004, 0, hz + 0.018, 0.024]], 0.03],
    [p.bill || [58, 52, 50], [[hf + 0.036, 0, hz - 0.004 + (o.sing || 0) * 0.02 - 0.02 * q, 0.01], [hf + 0.068, 0, hz - 0.008 + (o.sing || 0) * 0.034 - 0.045 * q, 0.006]], 0.045],
  ], 2.2 * (o.size || 1));
}

/** A gull resting on the water. */
export function gull(o = {}) {
  const head = o.winter || o.big ? WHITE : [74, 48, 42];
  return grow([
    [[250, 250, 250], [[-0.2, 0, 0.09, 0.05], [0.0, 0, 0.08, 0.1], [0.13, 0, 0.1, 0.07]]],
    ...both([176, 186, 200], [[-0.22, 0.05, 0.13, 0.03], [0.02, 0.06, 0.13, 0.055]], 0.03),
    [[34, 36, 44], [[-0.22, 0, 0.14, 0.022], [-0.33, 0, 0.16, 0.012]], 0.04],
    [WHITE, [[0.14, 0, 0.14, 0.05], [0.17, 0, 0.22, 0.045]], 0.04],
    [head, [[0.18, 0, 0.235, 0.048]], 0.05],
    [o.big ? [240, 190, 50] : [176, 52, 44], [[0.235, 0, 0.225, 0.014], [0.3, 0, 0.21, 0.01]], 0.06],
  ], o.big ? 1.75 : 1.3);
}

export function sheep(o = {}) {
  const w = [242, 236, 222]; const f = o.dark ? [42, 38, 40] : [226, 212, 190]; const g = o.graze || 0; const hz = 0.72 - 0.52 * g; const m = o.lamb ? 0.55 : 1;
  return grow([
    ...legs(f.map((v) => v * 0.8), 0.27, 0.11, 0.34, 0.036, o.phase || 0, o.step || 0, 0.02),
    [w, [[-0.36, 0, 0.56, 0.22], [0, 0, 0.57, 0.27], [0.28, 0, 0.58, 0.22]]],
    ...both(w, [[-0.22, 0.14, 0.65, 0.15], [0.14, 0.14, 0.65, 0.15]], 0.03),
    [w, [[0.34, 0, 0.62, 0.15], [0.45, 0, 0.62 - 0.3 * g, 0.11]], 0.04],
    [f, [[0.50, 0, hz, 0.09], [0.64, 0, hz - 0.08, 0.058]], 0.07],
    o.dark && [w, [[0.48, 0, hz + 0.08, 0.072]], 0.09],
    ...both(f, [[0.46, 0.08, hz + 0.05, 0.032], [0.44, 0.16, hz + 0.02, 0.022]], 0.06),
  ], m);
}

/** Four wings that open and close; the body lies along (dx, dy). */
export function drawButterfly(g, x, y, k, a, open, colours, mode) {
  k = Math.max(k * 0.2, 2.1);
  const way = facing(a, 16); const wide = Math.round(open * 4) / 4;
  if (!place(g, `butterfly|${way}|${wide}|${colours}|${mode}`, x, y, k, (kk) => [1.4 * kk, 1.6 * kk, 1.4 * kk, 1.2 * kk], (q, kk) => paintButterfly(q, 0, 0, kk, (way / 16) * 6.283185307, wide, colours, mode))) paintButterfly(g, x, y, k, a, open, colours, mode);
}

function paintButterfly(g, x, y, k, a, open, colours, mode) {
  const c = Math.cos(a); const n = Math.sin(a);
  const at = (f, w) => [x + (f * c - w * n * open) * k, y + ((f * n + w * c * open) * 0.7 - Math.abs(w) * (1 - open) * 0.8) * k];
  for (const s of [-1, 1]) {
    const outer = [[0.2, 0.05], [0.85, 0.95], [0.22, 1.15], [-0.25, 0.85], [-0.82, 0.65], [-0.36, 0.05]];
    const inner = [[0.18, 0.12], [0.68, 0.84], [0.16, 0.95], [-0.14, 0.56], [-0.62, 0.52], [-0.28, 0.12]];
    g.fillStyle = css([34, 28, 28], mode, 1); g.beginPath(); outer.forEach(([f, w], i) => (i ? g.lineTo(...at(f, w * s)) : g.moveTo(...at(f, w * s)))); g.closePath(); g.fill();
    g.fillStyle = css(colours[0], mode, 1); g.beginPath(); inner.forEach(([f, w], i) => (i ? g.lineTo(...at(f, w * s)) : g.moveTo(...at(f, w * s)))); g.closePath(); g.fill();
    g.fillStyle = css([254, 252, 232], mode, 1); g.beginPath(); g.arc(...at(0.62, 0.92 * s), Math.max(0.4, 0.08 * k), 0, 6.2832); g.fill();
  }
  g.strokeStyle = css([38, 30, 28], mode, 1); g.lineWidth = Math.max(0.5, 0.12 * k);
  g.beginPath(); g.moveTo(...at(-0.45, 0)); g.lineTo(...at(0.50, 0)); g.stroke();
  g.lineWidth = Math.max(0.35, 0.045 * k);
  for (const s of [-1, 1]) { g.beginPath(); g.moveTo(...at(0.42, 0)); g.quadraticCurveTo(...at(0.68, 0.18 * s), ...at(0.84, 0.34 * s)); g.stroke(); }
}

/** Two or three balls of snow with a scarf, a carrot and a hat. */
export function snowman(o = {}) {
  const S = [240, 245, 252]; const h = o.size || 1;
  return grow([
    [S, [[0, 0, 0.26, 0.3]]],
    [S, [[0, 0, 0.68, 0.225]], 0.02],
    [S, [[0, 0, 1.03, 0.165]], 0.04],
    [o.scarf || [206, 44, 44], [[0.06, -0.11, 0.87, 0.05], [0.13, 0, 0.85, 0.055], [0.06, 0.11, 0.87, 0.05]], 0.06],
    [o.scarf || [206, 44, 44], [[0.15, 0.07, 0.83, 0.045], [0.21, 0.09, 0.62, 0.04]], 0.08],
    [[238, 128, 38], [[0.16, 0, 1.03, 0.035], [0.34, 0, 1.0, 0.012]], 0.1],
    ...both([30, 30, 36], [[0.14, 0.06, 1.09, 0.022]], 0.1),
    [[30, 30, 36], [[0.225, 0, 0.72, 0.024]], 0.1],
    [[30, 30, 36], [[0.225, 0, 0.6, 0.024]], 0.1],
    ...both([104, 76, 54], [[0, 0.2, 0.74, 0.02], [0.04, 0.5, 0.92, 0.014]], 0),
    ...(o.hat ? [[o.hat, [[0, -0.17, 1.16, 0.03], [0, 0.17, 1.16, 0.03]], 0.07], [o.hat, [[0, 0, 1.2, 0.12], [0, 0, 1.36, 0.115]], 0.08]] : []),
  ], h);
}

/** A Davos wooden sledge, with curled iron horns, wooden struts, pull-cord & bundled winter rider. */
export function sledge(kid, wave = 0) {
  const wood = [208, 148, 82]; const steel = [78, 86, 98];
  return [
    ...both(steel, [[-0.58, 0.18, 0.03, 0.024], [0.50, 0.18, 0.03, 0.024], [0.72, 0.18, 0.24, 0.026], [0.64, 0.18, 0.30, 0.02]], -0.1),
    ...both(wood, [[-0.36, 0.16, 0.08, 0.03], [-0.36, 0.16, 0.24, 0.03]], -0.02),
    ...both(wood, [[0.32, 0.16, 0.08, 0.03], [0.32, 0.16, 0.24, 0.03]], -0.02),
    ...both(wood, [[-0.52, 0.14, 0.25, 0.042], [0.50, 0.14, 0.25, 0.042]], 0),
    [wood, [[-0.52, 0, 0.27, 0.052], [0.48, 0, 0.27, 0.052]], 0.02],
    [[230, 212, 174], [[0.68, -0.18, 0.26, 0.015], [0.84, 0, 0.24, 0.015], [0.68, 0.18, 0.26, 0.015]], 0.05],
    kid && [kid.trousers, [[-0.12, 0.09, 0.39, 0.1], [0.26, 0.11, 0.47, 0.082], [0.56, 0.11, 0.33, 0.072]], 0.1],
    kid && [kid.trousers, [[-0.12, -0.09, 0.39, 0.1], [0.26, -0.11, 0.47, 0.082], [0.56, -0.11, 0.33, 0.072]], 0.05],
    kid && [kid.coat, [[-0.18, 0, 0.47, 0.18], [-0.16, 0, 0.76, 0.16]], 0.12],
    ...(kid ? both(kid.coat, [[-0.12, 0.18, 0.80, 0.062], [0.18, 0.18, 0.60, 0.054]], 0.14) : []),
    ...(kid ? both([244, 244, 248], [[0.22, 0.18, 0.57, 0.048]], 0.16) : []),
    kid && [kid.scarf, [[-0.14, 0, 0.90, 0.095], [-0.42, wave * 0.5, 0.94 + wave * 0.2, 0.05], [-0.66, wave, 0.90 - wave * 0.3, 0.044]], 0.13],
    kid && [[236, 194, 156], [[-0.08, 0, 1.07, 0.148]], 0.16],
    kid && [kid.hat, [[-0.13, 0, 1.16, 0.148], [-0.15, 0, 1.24, 0.105]], 0.17],
    kid && [WHITE, [[-0.17, 0, 1.37, 0.068]], 0.2],
  ];
}

export const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
