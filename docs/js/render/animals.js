/**
 * Animals on the ground and on the water.
 *
 * Each is a handful of chains of balls, in metres: [ahead, to the side, up, radius]. A chain is one rounded shape in one
 * colour with one lit side; the animal can face any way and its near leg always covers its far one.
 */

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
    [head, [[0.18 * l + nod, 0, 0.19, 0.045], [0.215 * l + nod, 0, 0.235, 0.062]], 0.03],
    o.tuft && [head, [[0.17, 0, 0.25, 0.03], [0.1, 0, 0.22, 0.015]], 0.02],
    [bill, [[0.27 * l + nod, 0, 0.225, 0.026], [0.335 * l + nod, 0, 0.205, 0.02]], 0.04],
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
  const neck = o.dip
    ? [[0.40, 0, 0.18, 0.12], [0.60, 0, 0.32, 0.08], [0.74, 0, 0.16, 0.07], [0.77, 0, 0.0, 0.06]]
    : [[0.38, 0, 0.18, 0.13], [0.55, 0, 0.38, 0.082], [0.49, 0, 0.62, 0.062], [0.47, 0, 0.82, 0.06], [0.56, 0, 0.94, 0.066], [0.62, 0, 0.93, 0.07]];
  return [
    [WHITE, [[-0.74, 0, 0.26, 0.04], [-0.46, 0, 0.17, 0.17], [0, 0, 0.16, 0.26], [0.32, 0, 0.15, 0.20]]],
    ...both(WHITE, [[-0.6, 0.06, 0.36, 0.05], [-0.25, 0.15, 0.38, 0.13], [0.14, 0.15, 0.30, 0.12]], 0.04),
    [WHITE, neck, 0.12],
    !o.dip && [[236, 116, 34], [[0.68, 0, 0.92, 0.04], [0.82, 0, 0.86, 0.026]], 0.2],
    !o.dip && [[34, 32, 38], [[0.675, 0, 0.965, 0.036]], 0.24],
  ];
}

/** Waterfowl by kind. `o`: dip (head under water), nod (metres the head goes forward), ruff, spread. */
const FOWL = {
  swan,
  cygnet: () => grow(YOUNG([178, 172, 164], [150, 146, 142]), 1.9),
  drake: (o) => duck([92, 82, 76], [104, 58, 38], [196, 192, 186], [22, 104, 66], [226, 196, 60], { ...o, collar: WHITE }),
  hen: (o) => duck([124, 90, 60], [136, 100, 68], [150, 114, 78], [112, 82, 56], [204, 130, 62], o),
  duckling: () => YOUNG([246, 208, 74], [122, 88, 40]),
  tuftedDrake: (o) => duck([28, 28, 34], [22, 22, 28], [246, 246, 244], [34, 28, 48], [140, 156, 176], { ...o, tuft: true, size: 1.15 }),
  tuftedHen: (o) => duck([78, 56, 42], [92, 66, 48], [132, 104, 80], [70, 48, 36], [120, 132, 148], { ...o, size: 1.15 }),
  coot: (o) => duck([44, 46, 54], [36, 38, 46], [52, 54, 62], [24, 24, 30], [250, 250, 248], { ...o, size: 1.2 }),
  grebe: (o) => grow([
    [[104, 84, 70], [[-0.27, 0, 0.08, 0.05], [-0.1, 0, 0.09, 0.09], [0.12, 0, 0.08, 0.08]]],
    ...both([214, 178, 150], [[-0.15, 0.06, 0.06, 0.05], [0.08, 0.065, 0.06, 0.05]], 0.02),
    [WHITE, [[0.17, 0, 0.1, 0.055], [0.2, 0, 0.24, 0.036], [0.19, 0, 0.36, 0.036]], 0.03],
    o.ruff && [[176, 82, 34], [[0.18, 0, 0.375, 0.058]], 0.04],
    [WHITE, [[0.215, 0, 0.40, 0.046]], 0.05],
    [[40, 28, 26], [[0.2, 0, 0.445, 0.034], [0.13, 0, 0.47, 0.02]], 0.06],
    [[226, 142, 132], [[0.27, 0, 0.395, 0.018], [0.37, 0, 0.38, 0.012]], 0.06],
  ], 1.3),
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
  const v = Math.hypot(dx, dy) || 1; const ux = dx / v; const uy = dy / v;
  const size = kind === 'swan' ? 0.75 : (kind === 'duckling' ? 0.12 : (kind === 'cygnet' ? 0.24 : 0.34));
  const rgb = mode === 'night' ? '140,178,216' : (mode === 'sunset' ? '255,232,206' : '236,250,255');
  g.lineCap = 'round';
  for (const side of [-1, 1]) {                                        // two arms of a wake, spreading behind the breast
    g.strokeStyle = `rgba(${rgb},0.24)`;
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

export function cow(o = {}) {
  const c = o.coat || [142, 116, 90]; const dark = c.map((v) => v * 0.62); const g = o.graze || 0;
  const hz = 1.18 - 0.86 * g; const hf = 1.06 + 0.08 * g; const swing = o.tail || 0;
  return [
    ...legs(dark, 0.56, 0.19, 0.72, 0.07, o.phase || 0, o.step || 0, 0.06),
    [c, [[-0.76, 0, 1.04, 0.25], [-0.3, 0, 0.98, 0.35], [0.2, 0, 0.98, 0.35], [0.58, 0, 1.04, 0.27]]],
    [[222, 178, 160], [[-0.42, 0, 0.62, 0.12]], -0.03],
    [dark, [[-0.98, 0, 1.12, 0.035], [-1.04, swing * 0.5, 0.78, 0.03], [-1.03, swing, 0.46, 0.055]], 0.01],
    [c, [[0.66, 0, 1.08, 0.22], [hf - 0.08, 0, hz, 0.16]], 0.05],
    [dark, [[hf, 0, hz + 0.02, 0.15], [hf + 0.2, 0, hz - 0.15, 0.105]], 0.08],
    [[236, 226, 206], [[hf + 0.27, 0, hz - 0.2, 0.09]], 0.12],
    ...both([236, 230, 214], [[hf - 0.06, 0.1, hz + 0.15, 0.035], [hf - 0.02, 0.2, hz + 0.24, 0.025], [hf + 0.04, 0.2, hz + 0.32, 0.016]], 0.1),
    ...both(dark, [[hf - 0.08, 0.14, hz + 0.05, 0.05], [hf - 0.12, 0.27, hz + 0.05, 0.035]], 0.06),
  ];
}

export function donkey(o = {}) {
  const c = [128, 120, 114];
  return [
    ...legs([104, 96, 92], 0.44, 0.15, 0.62, 0.055, o.phase || 0, o.step || 0, 0.04),
    [c, [[-0.55, 0, 0.88, 0.2], [0, 0, 0.84, 0.26], [0.42, 0, 0.9, 0.2]]],
    [[92, 84, 80], [[-0.74, 0, 0.92, 0.03], [-0.8, 0, 0.5, 0.045]]],
    [c, [[0.46, 0, 0.98, 0.17], [0.74, 0, 1.26, 0.12]], 0.05],
    [c, [[0.76, 0, 1.3, 0.12], [1.0, 0, 1.12, 0.085]], 0.07],
    [[226, 220, 210], [[1.03, 0, 1.08, 0.075]], 0.1],
    ...both([104, 96, 92], [[0.72, 0.07, 1.4, 0.045], [0.68, 0.1, 1.66, 0.028]], 0.08),
    ...(o.sacks ? both([176, 138, 86], [[-0.18, 0.28, 0.82, 0.18], [0.12, 0.28, 0.84, 0.18]], 0.1) : []),
    o.sacks && [[164, 44, 40], [[-0.14, 0, 1.1, 0.1], [0.1, 0, 1.1, 0.1]], 0.08],
  ];
}

export function deer(o = {}) {
  const c = o.winter ? [122, 104, 88] : [178, 104, 54]; const dark = c.map((v) => v * 0.72);
  const up = o.graze ? [[0.4, 0, 0.7, 0.1], [0.62, 0, 0.42, 0.07], [0.7, 0, 0.2, 0.065]] : [[0.4, 0, 0.74, 0.11], [0.52, 0, 0.96, 0.075], [0.56, 0, 1.08, 0.075]];
  const [hf, , hz] = up[2]; const nose = o.graze ? [hf + 0.08, 0, hz - 0.12, 0.04] : [hf + 0.17, 0, hz - 0.07, 0.04];
  return [
    ...legs(dark, 0.34, 0.09, 0.52, 0.03, o.phase || 0, o.step || 0, 0.02),
    [c, [[-0.42, 0, 0.7, 0.13], [0, 0, 0.67, 0.165], [0.34, 0, 0.7, 0.14]]],
    [[246, 236, 214], [[-0.52, 0, 0.74, 0.07]], -0.02],
    [c, up, 0.04],
    [c, [[hf, 0, hz, 0.08], nose], 0.06],
    [[44, 36, 34], [[nose[0] + 0.03, 0, nose[2], 0.028]], 0.09],
    ...both(c, [[hf - 0.05, 0.05, hz + 0.08, 0.04], [hf - 0.09, 0.11, hz + 0.2, 0.024]], 0.05),
    ...(o.fawn ? both([250, 236, 206], [[-0.2, 0.13, 0.76, 0.02], [0.1, 0.13, 0.76, 0.02]], 0.06) : []),
  ];
}

export function fox(o = {}) {
  const c = [206, 100, 40]; const w = [248, 240, 226]; const dark = [62, 44, 40];
  return grow([
    ...legs(dark, 0.2, 0.055, 0.26, 0.022, o.phase || 0, o.step || 0.1),
    [c, [[-0.26, 0, 0.35, 0.075], [0, 0, 0.34, 0.095], [0.22, 0, 0.36, 0.09]]],
    [c, [[-0.3, 0, 0.36, 0.045], [-0.5, 0, 0.3, 0.08], [-0.66, 0, 0.27, 0.065]], -0.02],
    [w, [[-0.72, 0, 0.27, 0.05], [-0.8, 0, 0.28, 0.02]], -0.01],
    [w, [[0.27, 0, 0.33, 0.06]], 0.02],
    [c, [[0.26, 0, 0.42, 0.06], [0.35, 0, 0.48, 0.075]], 0.04],
    [w, [[0.42, 0, 0.44, 0.04], [0.51, 0, 0.42, 0.022]], 0.06],
    [dark, [[0.535, 0, 0.425, 0.016]], 0.08],
    ...both(c, [[0.33, 0.045, 0.54, 0.032], [0.32, 0.055, 0.63, 0.01]], 0.05),
  ], 1.25);
}

export function cat(o = {}) {
  const c = o.coat || [206, 140, 78]; const b = o.belly || [246, 236, 222]; const sway = o.tail || 0;
  return grow([
    [c, [[-0.12, 0, 0.1, 0.09], [0.0, 0, 0.18, 0.085], [0.08, 0, 0.28, 0.06]]],
    [b, [[0.1, 0, 0.2, 0.05]], 0.02],
    ...both(c, [[0.1, 0.045, 0.16, 0.028], [0.13, 0.045, 0.02, 0.024]], 0.02),
    [c, [[-0.2, 0, 0.06, 0.03], [-0.3, sway * 0.5, 0.05, 0.026], [-0.34, sway, 0.16, 0.022]], -0.02],
    [c, [[0.11, 0, 0.37, 0.07]], 0.05],
    [b, [[0.17, 0, 0.345, 0.03]], 0.07],
    ...both(c, [[0.1, 0.04, 0.43, 0.024], [0.1, 0.05, 0.475, 0.01]], 0.06),
  ], 1.35);
}

export function hedgehog() {
  return grow([
    [[96, 74, 56], [[-0.08, 0, 0.07, 0.06], [0, 0, 0.09, 0.085], [0.05, 0, 0.08, 0.07]]],
    [[150, 122, 92], [[-0.04, 0, 0.14, 0.03], [0.02, 0, 0.14, 0.03]], 0.04],
    [[206, 176, 140], [[0.1, 0, 0.06, 0.04], [0.17, 0, 0.045, 0.018]], 0.05],
    [[34, 28, 28], [[0.19, 0, 0.045, 0.014]], 0.08],
  ], 1.7);
}

export function squirrel(o = {}) {
  const c = o.grey ? [120, 84, 66] : [178, 84, 40]; const up = o.up ? 0.05 : 0; const wave = o.tail || 0;
  return grow([
    [c, [[-0.03, 0, 0.06, 0.055], [0.02, 0, 0.12 + up, 0.05], [0.04, 0, 0.17 + up, 0.035]]],
    [[250, 240, 224], [[0.05, 0, 0.11 + up, 0.032]], 0.02],
    [c, [[0.07, 0, 0.215 + up, 0.042], [0.115, 0, 0.2 + up, 0.022]], 0.04],
    ...both(c, [[0.05, 0.022, 0.25 + up, 0.014], [0.04, 0.026, 0.285 + up, 0.007]], 0.05),
    [c.map((v) => Math.min(255, v * 1.14)), [[-0.07, 0, 0.05, 0.03], [-0.13, wave, 0.14, 0.045], [-0.11, wave, 0.26, 0.05], [-0.16, wave * 1.4, 0.31, 0.03]], -0.03],
  ], 1.7);
}

export function songbird(kind) {
  const robin = kind === 'robin'; const c = robin ? [122, 98, 70] : [32, 32, 38];
  return grow([
    ...both([120, 84, 60], [[0, 0.02, 0.04, 0.008], [0.01, 0.02, 0, 0.008]], -0.02),
    [c, [[-0.13, 0, 0.09, 0.014], [-0.04, 0, 0.08, 0.04], [0.01, 0, 0.09, 0.048]]],
    robin && [[226, 104, 40], [[0.035, 0, 0.09, 0.038], [0.05, 0, 0.125, 0.03]], 0.02],
    robin && [[238, 232, 222], [[0.01, 0, 0.055, 0.03]], 0.01],
    [c, [[0.035, 0, 0.145, 0.034]], 0.015],
    [robin ? [70, 58, 50] : [240, 172, 40], [[0.075, 0, 0.14, 0.01], [0.105, 0, 0.135, 0.006]], 0.04],
  ], 2.2);
}

/** Four wings that open and close; the body lies along (dx, dy). */
export function drawButterfly(g, x, y, k, a, open, colours, mode) {
  k = Math.max(k * 0.2, 2.1);
  const c = Math.cos(a); const n = Math.sin(a);
  const at = (f, w) => [x + (f * c - w * n * open) * k, y + ((f * n + w * c * open) * 0.7 - Math.abs(w) * (1 - open) * 0.8) * k];
  for (const s of [-1, 1]) {
    for (const [colour, pts] of [[colours[1], [[0.0, 0.05], [-0.25, 0.75], [-0.75, 0.6], [-0.35, 0.05]]], [colours[0], [[0.2, 0.05], [0.75, 0.95], [0.15, 1.05], [-0.1, 0.05]]]]) {
      g.fillStyle = css(colour, mode, 1);
      g.beginPath();
      for (const [f, w] of pts) g.lineTo(...at(f, w * s));
      g.closePath();
      g.fill();
    }
  }
  g.strokeStyle = css([48, 38, 34], mode, 1);
  g.lineWidth = Math.max(0.5, 0.13 * k);
  g.beginPath();
  g.moveTo(...at(-0.4, 0));
  g.lineTo(...at(0.45, 0));
  g.stroke();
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

/** A wooden sledge, with a child on it if `kid` gives the colours: coat, trousers, scarf, hat. */
export function sledge(kid, wave = 0) {
  const wood = [186, 122, 62]; const steel = [96, 104, 118];
  return [
    ...both(steel, [[-0.55, 0.17, 0.03, 0.02], [0.5, 0.17, 0.03, 0.02], [0.68, 0.17, 0.2, 0.022]], -0.1),
    ...both(wood, [[-0.5, 0.13, 0.24, 0.04], [0.5, 0.13, 0.24, 0.04]], 0),
    [wood, [[-0.5, 0, 0.26, 0.05], [0.48, 0, 0.26, 0.05]], 0.02],
    kid && [kid.trousers, [[-0.12, 0.09, 0.38, 0.1], [0.26, 0.11, 0.46, 0.08], [0.56, 0.11, 0.32, 0.07]], 0.1],
    kid && [kid.trousers, [[-0.12, -0.09, 0.38, 0.1], [0.26, -0.11, 0.46, 0.08], [0.56, -0.11, 0.32, 0.07]], 0.05],
    kid && [kid.coat, [[-0.18, 0, 0.46, 0.17], [-0.16, 0, 0.74, 0.15]], 0.12],
    ...(kid ? both(kid.coat, [[-0.12, 0.17, 0.78, 0.06], [0.16, 0.18, 0.58, 0.05]], 0.14) : []),
    kid && [kid.scarf, [[-0.14, 0, 0.88, 0.09], [-0.4, wave * 0.5, 0.92 + wave * 0.2, 0.045], [-0.62, wave, 0.88 - wave * 0.3, 0.04]], 0.13],
    kid && [[236, 194, 156], [[-0.08, 0, 1.05, 0.145]], 0.16],
    kid && [kid.hat, [[-0.13, 0, 1.13, 0.145], [-0.15, 0, 1.2, 0.1]], 0.17],
    kid && [WHITE, [[-0.17, 0, 1.33, 0.06]], 0.2],
  ];
}

export const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
