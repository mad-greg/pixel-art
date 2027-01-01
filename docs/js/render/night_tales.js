/**
 * What the quiet scenes of the night are drawn with (../living/plugins/night_tales.js): a sheet of paper that folds itself into a bird, the ghost of
 * a Polish count with the flag of his country, and the light that falls through a window on the ground.
 */
import { blitGlow } from '../living/draw.js?v=33.12';
import { project, unproject } from '../town/net.js?v=33.12';

const RX = 0.2079, RY = 0.9781, DX = -0.9781, DY = 0.2079, SP = 0.5, CP = 0.866;      // the camera of the picture, as in ../town/net.js
export const smooth = (x) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

/* ------------------------------------------------------------ the paper bird */

// Half a sheet and half a bird, point for point: [forward, to the side] on the sheet, [forward, to the side] of the bird, when it folds (from, to)
const HALF = {
  N: [0.7, 0, 0.62, 0, 0.2, 0.62], K: [0.7, 0.2, 0.3, 0.1, 0.12, 0.58], W: [0.7, 0.36, 0.33, 0.46, 0.34, 0.9], C: [0.7, 0.5, 0.0, 1.0, 0.36, 1],
  E: [0.25, 0.5, -0.09, 0.62, 0.36, 0.96], G: [-0.1, 0.5, -0.15, 0.32, 0.34, 0.9], H: [-0.4, 0.5, -0.22, 0.09, 0.28, 0.8], D: [-0.7, 0.5, -0.74, 0.18, 0.24, 0.78],
  T: [-0.7, 0, -0.62, 0, 0.24, 0.78], R: [-0.25, 0, -0.2, 0, 0.2, 0.7], S: [0.2, 0, 0.26, 0, 0.2, 0.7],
};
const NAMES = Object.keys(HALF), AT = Object.fromEntries(NAMES.map((n, i) => [n, i])), COUNT = NAMES.length;
const FACES = ['NKS', 'KWS', 'WGS', 'WCE', 'WEG', 'SGH', 'SHR', 'RHD', 'RDT'].flatMap((f) => { const q = [...f].map((n) => AT[n]); return [q, q.map((i) => i + COUNT)]; });
const POINTS = NAMES.flatMap((n) => [[HALF[n], 1]]).concat(NAMES.map((n) => [HALF[n], -1]));
const XYZ = new Float64Array(COUNT * 2 * 3), SCR = new Float64Array(COUNT * 2 * 3), order = FACES.map((f) => ({ f, far: 0, lit: 0 }));
const TONES = new Map();
/** Paper in the moonlight (warm 0) or in the light of the lamp (warm 1), from the side in the shade to the lit one. */
function paper(lit, warm) {
  const l = Math.round(lit * 14), w = Math.round(warm * 5), key = l * 8 + w; let c = TONES.get(key);
  if (!c) { const t = l / 14, q = w / 5, ch = (a, b, d, e) => Math.round(mix(mix(a, b, t), mix(d, e, t), q)); c = `rgb(${ch(104, 243, 158, 255)},${ch(120, 247, 108, 238)},${ch(168, 255, 74, 202)})`; TONES.set(key, c); }
  return c;
}

/**
 * The sheet at a point of the canvas, `k` canvas points to the metre, `size` metres (a sheet is as wide as that, a bird spans twice as much).
 * `q`: fold 0 (a written page) to 1 (a bird), yaw (0 east, against the clock), pitch, roll, beat (phase of the wings), power of the beat, warm.
 */
export function drawPaperBird(g, x, y, k, size, q) {
  const f = q.fold, cu = Math.cos(q.pitch), su = Math.sin(q.pitch), cy = Math.cos(q.yaw), sy = Math.sin(q.yaw), cr = Math.cos(q.roll), sr = Math.sin(q.roll);
  const fx = cy * cu, fy = sy * cu, fz = su, ax = sy, ay = -cy, bx = -cy * su, by = -sy * su, bz = cu;      // forward, right, up without roll
  const rx = ax * cr - bx * sr, ry = ay * cr - by * sr, rz = -bz * sr, ux = bx * cr + ax * sr, uy = by * cr + ay * sr, uz = bz * cr;
  const crease = 1.18 * Math.sin(Math.PI * Math.min(1, f * 1.15)) * (f < 0.87 ? 1 : 0), cc = Math.cos(crease), cs = Math.sin(crease);      // first it folds along its middle
  const beat = q.power * smooth((f - 0.55) / 0.4), a1 = 0.16 + beat * (0.12 + 0.62 * Math.sin(q.beat)), a2 = a1 - 0.14 + beat * 0.62 * Math.sin(q.beat - 1.05), wrist = 0.44;
  for (let i = 0; i < POINTS.length; i++) {
    const [p, side] = POINTS[i], t = smooth((f - p[4]) / (p[5] - p[4])), w = p[3];
    const by2 = w <= wrist ? w * Math.cos(a1) : wrist * Math.cos(a1) + (w - wrist) * Math.cos(a2), bz2 = w <= wrist ? w * Math.sin(a1) : wrist * Math.sin(a1) + (w - wrist) * Math.sin(a2);
    const curl = (1 - t) * 0.06 * Math.sin(p[0] * 4 + q.beat * 0.4);      // paper is never quite flat
    const px = mix(p[0], p[2], t) * size, py = mix(p[1] * cc, by2, t) * side * size, pz = (mix(p[1] * cs + curl, bz2, t) + (w === 0 && p[2] < 0.5 && p[2] > -0.5 ? 0.07 * t : 0)) * size;
    const X = fx * px + rx * py + ux * pz, Y = fy * px + ry * py + uy * pz, Z = fz * px + rz * py + uz * pz, d = X * DX + Y * DY, j = i * 3;
    XYZ[j] = X; XYZ[j + 1] = Y; XYZ[j + 2] = Z; SCR[j] = x + k * (X * RX + Y * RY); SCR[j + 1] = y - k * (SP * d + CP * Z); SCR[j + 2] = CP * d - SP * Z;
  }
  for (const o of order) {
    const [a, b, c] = o.f, A = a * 3, B = b * 3, C = c * 3, e0 = XYZ[B] - XYZ[A], e1 = XYZ[B + 1] - XYZ[A + 1], e2 = XYZ[B + 2] - XYZ[A + 2], h0 = XYZ[C] - XYZ[A], h1 = XYZ[C + 1] - XYZ[A + 1], h2 = XYZ[C + 2] - XYZ[A + 2];
    let nx = e1 * h2 - e2 * h1, ny = e2 * h0 - e0 * h2, nz = e0 * h1 - e1 * h0; const l = Math.hypot(nx, ny, nz) || 1, s = nx * 0.847 - ny * 0.18 + nz * 0.5 < 0 ? -1 / l : 1 / l; nx *= s; ny *= s; nz *= s;
    o.lit = 0.2 + 0.8 * Math.max(0, nx * 0.22 - ny * 0.5 + nz * 0.84); o.far = SCR[A + 2] + SCR[B + 2] + SCR[C + 2];
  }
  order.sort((a, b) => b.far - a.far);
  const join = g.lineJoin; g.lineJoin = 'round'; g.lineWidth = Math.max(0.5, 0.012 * size * k);
  for (const o of order) {
    const [a, b, c] = o.f; g.fillStyle = g.strokeStyle = paper(o.lit, q.warm);
    g.beginPath(); g.moveTo(SCR[a * 3], SCR[a * 3 + 1]); g.lineTo(SCR[b * 3], SCR[b * 3 + 1]); g.lineTo(SCR[c * 3], SCR[c * 3 + 1]); g.closePath(); g.fill(); g.stroke();
  }
  g.lineJoin = join;
  if (f > 0.34 || size * k < 9) return;
  const at = (u, v) => { const px = u * size, py = v * cc * size, pz = Math.abs(v) * cs * size, X = fx * px + rx * py + ux * pz, Y = fy * px + ry * py + uy * pz, Z = fz * px + rz * py + uz * pz; return [x + k * (X * RX + Y * RY), y - k * (SP * (X * DX + Y * DY) + CP * Z)]; };
  const was = g.globalAlpha; g.globalAlpha = was * (1 - smooth(f / 0.34)) * 0.62; g.strokeStyle = '#4c5078'; g.lineWidth = Math.max(0.6, 0.026 * size * k);
  g.beginPath();                                                       // what is written on it: a title and two verses
  for (const [u, v0, v1] of [[0.52, -0.2, 0.2], [0.36, -0.36, 0.3], [0.23, -0.36, 0.2], [0.1, -0.36, 0.33], [-0.03, -0.36, 0.12], [-0.23, -0.36, 0.28], [-0.36, -0.36, 0.34], [-0.49, -0.36, 0.06]]) { g.moveTo(...at(u, v0)); if (v0 * v1 < 0) g.lineTo(...at(u, 0)); g.lineTo(...at(u, v1)); }
  g.stroke(); g.globalAlpha = was;
}

/* ------------------------------------------------------------ the ghost of Count Plater */

// A nobleman in the Polish dress: long coat with a fur collar over a pale robe, a wide golden sash, a sabre, a four-cornered cap. All of it in moonlight; only the flag has its real colours.
const K = { coat: '#8a6a98', shade: '#5f5181', fold: '#4b4270', robe: '#cdd7f3', fur: '#eef2fd', furry: '#b9c4e4', sash: '#ecd08a', sashy: '#b8954e', skin: '#cfd8ee', cheek: '#8f9bc0', hair: '#f6f9ff', cap: '#7d5a8c', capy: '#5a4676', metal: '#dfe7fb', pole: '#c9b993', white: '#fbfcff', red: '#d8213f' };
let sheet = null;
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

/** The flag of Poland, white above red, flying to the right from (x, y), dual-harmonic silk wave and subtle gold fringe. */
function flag(g, p, x, y, t) {
  const L = 5.6, H = 3.5, N = 16, X = [], Y = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N, a = u * 5.6 - t * 2.15;
    X.push((x + L * (u - 0.038 * u * Math.sin(a * 1.1))) * p);
    Y.push((y + 0.72 * u ** 1.55 + 0.36 * u ** 0.8 * (Math.sin(a) + 0.24 * Math.sin(a * 2.0 + 0.7)) + 0.09 * u * Math.sin(a * 2.4 + 1.1)) * p);
  }
  const band = (col, from, to) => { g.fillStyle = col; g.beginPath(); for (let i = 0; i <= N; i++) g.lineTo(X[i], Y[i] + from * H * p); for (let i = N; i >= 0; i--) g.lineTo(X[i], Y[i] + to * H * p); g.closePath(); g.fill(); };
  band(K.red, 0.49, 1); band(K.white, 0, 0.505);
  // Subtle gold trim along bottom & fly edge
  g.strokeStyle = 'rgba(236, 208, 138, 0.58)'; g.lineWidth = Math.max(0.5, 0.11 * p);
  g.beginPath(); for (let i = 0; i <= N; i++) (i ? g.lineTo : g.moveTo).call(g, X[i], Y[i] + H * p); g.lineTo(X[N], Y[N]); g.stroke();
  for (let i = 0; i < N; i++) {                                         // the waves in the cloth: light where it turns to us, dark where it turns away
    const s = (Y[i + 1] - Y[i]) / Math.max(0.1, X[i + 1] - X[i]) - 0.16; g.fillStyle = s > 0 ? `rgba(40,30,80,${Math.min(0.36, s * 0.65)})` : `rgba(255,255,255,${Math.min(0.28, -s * 0.52)})`;
    g.beginPath(); g.moveTo(X[i], Y[i]); g.lineTo(X[i + 1] + 0.4, Y[i + 1]); g.lineTo(X[i + 1] + 0.4, Y[i + 1] + H * p); g.lineTo(X[i], Y[i] + H * p); g.fill();
  }
}

/**
 * The count with his feet at (0, 0), `p` canvas points to the unit (a quarter of a metre). `m`: side (-1 looks left to 1 looks right), to (1 looks at us, -1 away),
 * step (phase), gait (0 stands, 1 walks), lift (the flag held high), nod (his head lowered), sway (time, for the cloth).
 */
function figure(g, p, m) {
  const w = m.side, dir = w < 0 ? -1 : 1, front = m.to > -0.42, up = 0.12 * Math.sin(m.sway * 0.8) + 0.1 * Math.abs(Math.sin(m.step)) * m.gait, breeze = 0.16 * Math.sin(m.sway * 0.9) + 0.07 * Math.sin(m.sway * 2.3), drag = breeze - w * m.gait * 0.6, wide = 1 - 0.2 * Math.abs(w);
  const X = (v) => v * p, Y = (v) => (v - up) * p;
  const shape = (col, pts) => { g.fillStyle = col; g.beginPath(); pts.forEach((q, i) => { if (!i) g.moveTo(X(q[0]), Y(q[1])); else if (q.length === 2) g.lineTo(X(q[0]), Y(q[1])); else g.quadraticCurveTo(X(q[0]), Y(q[1]), X(q[2]), Y(q[3])); }); g.closePath(); g.fill(); };
  const line = (col, thick, ...pts) => { g.strokeStyle = col; g.lineWidth = thick * p; g.beginPath(); pts.forEach((q, i) => { if (!i) g.moveTo(X(q[0]), Y(q[1])); else if (q.length === 2) g.lineTo(X(q[0]), Y(q[1])); else g.quadraticCurveTo(X(q[0]), Y(q[1]), X(q[2]), Y(q[3])); }); g.stroke(); };
  const ball = (col, x, y, r, flat = 1) => { g.fillStyle = col; g.beginPath(); g.ellipse(X(x), Y(y), r * p, r * flat * p, 0, 0, 6.2832); g.fill(); };
  g.lineCap = g.lineJoin = 'round';
  // the right hand holds the pole: on the left of the picture when he looks at us, on the right when we see his back, before him when he walks past; never in front of his face
  const px = 1.45 * Math.tanh(3 * (w - 0.58 * m.to)), hold = -4.9 - 1.5 * m.lift, foot = -0.9 - 2.9 * m.lift, top = foot - 12.9;
  const pole = () => {
    line(K.pole, 0.2, [px, foot], [px, top]);
    ball(K.sash, px, top - 0.12, 0.25);
    line(K.sashy, 0.09, [px + 0.04, top + 0.28], [px - 0.28 + breeze * 0.5, top + 1.05]);
    ball(K.sash, px - 0.30 + breeze * 0.5, top + 1.15, 0.13);
  };
  const arm = (s, hand) => { const from = [s * 0.82 * wide, -5.55]; line(s === dir ? K.coat : K.shade, 0.68, from, [mix(from[0], hand[0], 0.5) + s * 0.34, mix(from[1], hand[1], 0.5) + 0.55, hand[0], hand[1]]); ball(K.fur, mix(from[0], hand[0], 0.9), mix(from[1] + 0.3, hand[1], 0.9), 0.36); ball(K.skin, hand[0], hand[1], 0.27); };
  const right = px < 0 ? -1 : 1, left = -right;
  const sabre = () => { const x = left * 0.8 * wide; line(K.metal, 0.2, [x, -3.75], [x + left * 0.4 - w * 0.3, -2.6, x + left * 0.85 - w * 0.4 + drag * 0.3, -1.35]); line(K.sash, 0.24, [x - left * 0.12, -4.25], [x + left * 0.08, -3.7]); };
  const coat = () => {
    const l = -1.2 * wide + drag, r = 1.2 * wide + drag, body = [[-0.86 * wide, -5.8], [-0.98 * wide, -4.6, -0.74 * wide, -3.95], [-0.96 * wide + drag * 0.3, -2.4, l, -0.42], [drag, -0.02, r, -0.42], [0.96 * wide + drag * 0.3, -2.4, 0.74 * wide, -3.95], [0.98 * wide, -4.6, 0.86 * wide, -5.8]];
    shape(K.coat, body);
    if (p > 1.6) { line(K.shade, 0.3, [0.62 * wide, -3.7], [0.72 * wide + drag * 0.4, -2, 0.78 * wide + drag, -0.6]); line(K.fold, 0.14, [-0.5 * wide, -3.7], [-0.6 * wide + drag * 0.4, -2, -0.72 * wide + drag, -0.6]); }
    if (front) {                                                        // open in front: the pale robe with its buttons
      const c = w * 0.42; shape(K.robe, [[c - 0.22, -5.7], [c + 0.24, -5.7], [c + 0.3, -4, c + 0.52 + drag * 0.8, -0.32], [c + drag * 0.8, -0.16, c - 0.42 + drag * 0.8, -0.32], [c - 0.26, -4, c - 0.22, -5.7]]);
      if (p > 2.4) for (let y = -5.25; y < -4.2; y += 0.42) ball(K.sashy, c, y, 0.08);
    } else if (p > 1.6) line(K.fold, 0.16, [0, -3.7], [drag * 0.5, -2, drag, -0.4]);
    shape(K.sash, [[-0.8 * wide, -4.2], [0, -3.9, 0.8 * wide, -4.2], [0.78 * wide, -3.5], [0, -3.2, -0.78 * wide, -3.5]]); line(K.sashy, 0.1, [-0.78 * wide, -3.84], [0, -3.54, 0.78 * wide, -3.84]);      // the wide sash
    if (front) { const c = w * 0.42 - 0.36; line(K.sash, 0.32, [c, -3.6], [c - 0.05, -2.8, c - 0.12 + drag * 0.5, -2.25]); }
  };
  const collar = () => { line(K.furry, 0.66, [-0.74 * wide, -5.72], [0, -5.5, 0.74 * wide, -5.72]); line(K.fur, 0.5, [-0.72 * wide, -5.84], [0, -5.62, 0.72 * wide, -5.84]); if (front) { const c = w * 0.42; line(K.fur, 0.34, [c - 0.46, -5.7], [c - 0.32, -4.4]); line(K.fur, 0.34, [c + 0.48, -5.7], [c + 0.34, -4.4]); } };
  const head = () => {
    g.save(); g.translate(X(w * 0.12), Y(-6.92 + 0.16 * m.nod)); g.rotate(m.nod * 0.24 * w);
    const at = (col, x, y, r, flat = 1) => { g.fillStyle = col; g.beginPath(); g.ellipse(x * p, y * p, r * p, r * flat * p, 0, 0, 6.2832); g.fill(); };
    at(K.hair, -w * 0.18, 0.16, 0.76, 0.94);
    if (front) {
      const fx = w * 0.28, fy = 0.14 * m.nod; at(K.skin, fx, 0.1 + fy, 0.66, 1.05);
      if (p > 1.5) {
        g.fillStyle = K.hair; for (const s of [-1, 1]) { const l = 0.66 * (1 + s * w * 0.2), x = fx + w * 0.14; g.beginPath(); g.moveTo(x * p, (0.24 + fy) * p); g.quadraticCurveTo((fx + s * l * 0.6) * p, (0.18 + fy) * p, (fx + s * l) * p, (0.7 + fy) * p); g.quadraticCurveTo((fx + s * l * 0.45) * p, (0.64 + fy) * p, x * p, (0.46 + fy) * p); g.fill(); }      // the moustache
        g.strokeStyle = K.cheek; g.lineWidth = 0.12 * p; g.beginPath(); g.moveTo((fx + w * 0.3) * p, (-0.06 + fy) * p); g.lineTo((fx + w * 0.36) * p, (0.14 + fy) * p); g.stroke();
        if (p > 2.6) { g.fillStyle = '#4a5684'; for (const s of [-1, 1]) g.fillRect((fx + s * 0.27 + w * 0.14 - 0.07) * p, (-0.14 + fy) * p, 0.14 * p, 0.14 * p); }
      }
    }
    // the cap: a band of fur and a crown with four corners, a white feather at the side
    g.fillStyle = K.cap; g.beginPath(); for (const [x, y] of [[-0.74, -0.42], [-0.98, -1.12], [-0.1 + w * 0.2, -1.42], [0.98, -1.12], [0.74, -0.42]]) g.lineTo(x * p, y * p); g.closePath(); g.fill();
    g.fillStyle = K.capy; g.beginPath(); for (const [x, y] of [[-0.98, -1.12], [-0.1 + w * 0.2, -1.42], [0.98, -1.12], [0.06 + w * 0.2, -0.9]]) g.lineTo(x * p, y * p); g.closePath(); g.fill();
    g.strokeStyle = K.furry; g.lineWidth = 0.48 * p; g.beginPath(); g.moveTo(-0.66 * p, -0.36 * p); g.quadraticCurveTo(0, -0.18 * p, 0.66 * p, -0.36 * p); g.stroke(); g.strokeStyle = K.fur; g.lineWidth = 0.34 * p; g.beginPath(); g.moveTo(-0.66 * p, -0.44 * p); g.quadraticCurveTo(0, -0.26 * p, 0.66 * p, -0.44 * p); g.stroke();
    g.strokeStyle = K.white; g.lineWidth = 0.26 * p; g.beginPath(); g.moveTo(-dir * 0.5 * p, -0.55 * p); g.quadraticCurveTo(-dir * 0.62 * p, -1.5 * p, (-dir * 1.05 + breeze * 0.5) * p, -1.86 * p); g.stroke();
    g.restore();
  };
  const step = Math.sin(m.step) * m.gait; for (const s of [-1, 1]) line(K.fold, 0.5, [s * 0.4 + s * step * 0.5 * w, -0.3], [s * 0.4 + s * step * 0.6 * w + dir * 0.3 * Math.abs(w), -0.12]);
  const lh = [left * 1.02 * wide - step * left * 0.3 * w, -3.75];
  if (front) { sabre(); if (left !== dir) arm(left, lh); coat(); collar(); if (left === dir) arm(left, lh); head(); pole(); arm(right, [px, hold]); } else { pole(); arm(right, [px, hold]); arm(left, lh); coat(); sabre(); collar(); head(); }
  // towards the ground he fades away
  g.globalCompositeOperation = 'destination-out'; const f = g.createLinearGradient(0, -2.9 * p, 0, 0.1 * p); f.addColorStop(0, 'rgba(0,0,0,0)'); f.addColorStop(1, 'rgba(0,0,0,0.94)'); g.fillStyle = f; g.fillRect(-9 * p, -2.9 * p, 24 * p, 4 * p); g.globalCompositeOperation = 'source-over';
  flag(g, p, px + 0.08, top + 0.25 - up, m.sway);
}

/** Paints the count for this picture; `placeGhost` then puts him there. */
export function paintGhost(k, m, t) {
  const p = Math.max(1, k), left = 3.4, w = Math.ceil(12.4 * p) + 4, h = Math.ceil(18.6 * p) + 4;
  if (!sheet || sheet.width < w || sheet.height < h || sheet.width > w * 2.5) sheet = canvas(Math.ceil(w / 32) * 32, Math.ceil(h / 32) * 32);
  const g = sheet.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, sheet.width, sheet.height);
  g.translate(2 + left * p, h - 2 - 0.6 * p); figure(g, p, m);
  g.globalCompositeOperation = 'source-atop'; g.fillStyle = 'rgba(228,239,255,0.05)';                          // a faint shimmer that climbs through him, like light on water
  for (let i = 0; i < 2; i++) { const f = (t * 0.085 + i / 2) % 1, y = (1.4 - f * 12.4) * p; for (let n = 1; n < 6; n++) { const q = n * 0.36 * p; g.beginPath(); g.moveTo(-3 * p, y + 0.5 * p + q); g.lineTo(3 * p, y - 0.5 * p + q); g.lineTo(3 * p, y - 0.5 * p - q); g.lineTo(-3 * p, y + 0.5 * p - q); g.fill(); } }
  return { w, h, x: 2 + left * p, y: h - 2 - 0.6 * p, p };
}
export function placeGhost(g, o, x, y, a, k) {
  const was = g.globalAlpha, f = k / o.p; blitGlow(g, x, y - 4 * k, 6.8 * k, 'moonlight', 0.26 * a, 8 * k);
  g.globalAlpha = was * a * 0.86; g.drawImage(sheet, 0, 0, o.w, o.h, x - o.x * f, y - o.y * f, o.w * f, o.h * f); g.globalAlpha = was;
}

/* ------------------------------------------------------------ light through windows */

/**
 * A window as light sees it: `c` middle of its sill, `n` outwards (level), `wide`, `z0`, `z1`, `arch` (part of the height that is a pointed arch),
 * `lamp` behind it, `glass(u, v)` its colour as [r, g, b] 0..1; u -1..1 to the right seen from outside, v 0..1 upwards.
 */
export function lightThrough(w, lx, ly, lz, x, y, z, out) {
  out[0] = out[1] = out[2] = 0;
  const nx = w.n[0], ny = w.n[1], a = (w.c[0] - lx) * nx + (w.c[1] - ly) * ny, dx = x - lx, dy = y - ly, dz = z - lz, b = dx * nx + dy * ny;
  if (b <= a * 1.02) return false;
  const s = a / b, qx = lx + dx * s, qy = ly + dy * s, v = (lz + dz * s - w.z0) / (w.z1 - w.z0); if (v < 0 || v > 1) return false;
  const u = ((qx - w.c[0]) * -ny + (qy - w.c[1]) * nx) / (w.wide / 2), top = v > 1 - w.arch ? 1 - ((v - 1 + w.arch) / w.arch) ** 1.7 : 1; if (Math.abs(u) > top) return false;
  const d = Math.hypot(dx, dy, dz), q = w.glass(u, v), i = w.power * Math.min(1, (-dz / d) * 2.6) / (1 + (d / w.near) ** 2) * (b / d) * (1 - smooth((d - w.near) / (w.near * 1.6)));
  out[0] = q[0] * i; out[1] = q[1] * i; out[2] = q[2] * i;
  return true;
}

/**
 * The light of some windows on the ground inside a box of the picture (x0, y0, x1, y1 in points of the full picture), worked out once, ray by ray:
 * where the ground of each point lies, through which piece of glass one sees the lamp from there, and whether something stands in front of it.
 * `work(ms)` goes on with it for so many milliseconds and tells whether it is finished; then `a` and `b` hold the two halves whose balance makes the light breathe, and
 * `spots` some places in the light, for the snow that falls through it.
 */
export function layLight(windows, box, step, depthMgr, W, H, gain) {
  const w = Math.ceil((box[2] - box[0]) / step), h = Math.ceil((box[3] - box[1]) / step), A = new ImageData(w, h), B = new ImageData(w, h), m = depthMgr.getMasks(), P = {}, Q = {}, c = [0, 0, 0], spots = [];
  const rays = Array.from({ length: 18 }, (_, i) => { const up = 1 - (2 * i + 1) / 18, l = Math.sqrt(1 - up * up), r = Math.cbrt((((i * 7) % 18) + 0.5) / 18); return [Math.cos(i * 2.4) * l * r, Math.sin(i * 2.4) * l * r, up * r]; });      // the flame is not a point: soft edges
  let row = 0;
  const L = { box, step, w, h, a: null, b: null, ready: false, spots, of: m.depthU16 };
  L.work = (ms) => {
    if (L.ready) return true;
    for (const end = performance.now() + ms; row < h && performance.now() < end; row++) for (let i = 0; i < w; i++) {
      const px = box[0] + (i + 0.5) * step, py = box[1] + (row + 0.5) * step, z = depthMgr.groundAt(px / W, py / H) - 400; unproject(px / W, py / H, z, P); project(P.x, P.y, z, Q);
      let r = 0, g = 0, b = 0;
      for (const q of windows) {
        const ox = P.x - q.c[0], oy = P.y - q.c[1]; if (ox * q.n[0] + oy * q.n[1] <= 0 || ox * ox + oy * oy > (q.near * 2.7) ** 2) continue;      // behind the wall or too far away
        for (const [ax, ay, az] of rays) if (lightThrough(q, q.lamp[0] + ax * q.soft, q.lamp[1] + ay * q.soft, q.lamp[2] + az * q.soft, P.x, P.y, z, c)) { r += c[0]; g += c[1]; b += c[2]; }
      }
      const top = Math.max(r, g, b) * gain / rays.length; if (top < 0.012) continue;
      let show = 1;
      if (m.occMask) {                                                 // what stands in front hides it, with a soft edge between the coarse cells
        const fx = (px / W) * m.depthW - 0.5, fy = (py / H) * m.depthH - 0.5, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0, hid = (u, v) => { const j = v * m.depthW + u; return m.occMask[j] && m.depthU16[j] < Q.d16 - 4 ? 1 : 0; };
        show = 1 - smooth((((hid(x0, y0) * (1 - tx) + hid(x0 + 1, y0) * tx) * (1 - ty) + (hid(x0, y0 + 1) * (1 - tx) + hid(x0 + 1, y0 + 1) * tx) * ty) - 0.25) / 0.5);
      }
      if (show <= 0) continue;
      const edge = smooth(Math.min(i, w - 1 - i, row, h - 1 - row) / 8), e = Math.min(1, top) * show * edge, n = 0.5 + 0.5 * Math.sin(P.x * 1.7 + 1.3 * Math.sin(P.y * 0.9)) * Math.cos(P.y * 1.3 + 0.8 * Math.sin(P.x * 1.1)), j = (row * w + i) * 4, s = 255 / Math.max(r, g, b);
      for (const [d, part] of [[A.data, n], [B.data, 1 - n]]) { d[j] = r * s; d[j + 1] = g * s; d[j + 2] = b * s; d[j + 3] = Math.round(255 * e * part); }
      if (e > 0.16 && (i * 7 + row * 13) % 11 === 0) spots.push([P.x, P.y, z]);
    }
    if (row < h) return false;
    L.parts = partsOf(A.data, B.data, w, h); L.mix = canvas(w, h); L.mixed = -1;
    for (const [name, data] of [['a', A], ['b', B]]) { const q = canvas(w, h); q.getContext('2d').putImageData(data, 0, 0); L[name] = q; }
    return (L.ready = true);
  };
  return L;
}
/** The boxes in which there is any light, cut apart wherever a row or a column is dark: most of the field is. */
function partsOf(a, b, w, h) {
  const lit = (x, y) => a[(y * w + x) * 4 + 3] > 0 || b[(y * w + x) * 4 + 3] > 0, out = [];
  const go = (x0, y0, x1, y1, deep) => {
    const cols = [], rows = []; for (let x = x0; x < x1; x++) { let n = 0; for (let y = y0; y < y1 && !n; y++) if (lit(x, y)) n = 1; cols.push(n); } for (let y = y0; y < y1; y++) { let n = 0; for (let x = x0; x < x1 && !n; x++) if (lit(x, y)) n = 1; rows.push(n); }
    const c0 = cols.indexOf(1), c1 = cols.lastIndexOf(1), r0 = rows.indexOf(1), r1 = rows.lastIndexOf(1); if (c0 < 0) return;
    const gap = (list, from, to) => { let best = 0, at = -1, run = 0; for (let i = from; i <= to; i++) { run = list[i] ? 0 : run + 1; if (run > best) { best = run; at = i; } } return best > 3 ? at : -1; };
    const c = deep < 5 ? gap(cols, c0, c1) : -1, r = deep < 5 && c < 0 ? gap(rows, r0, r1) : -1;
    if (c >= 0) { go(x0 + c0, y0 + r0, x0 + c, y0 + r1 + 1, deep + 1); go(x0 + c, y0 + r0, x0 + c1 + 1, y0 + r1 + 1, deep + 1); } else if (r >= 0) { go(x0 + c0, y0 + r0, x0 + c1 + 1, y0 + r, deep + 1); go(x0 + c0, y0 + r, x0 + c1 + 1, y0 + r1 + 1, deep + 1); } else out.push([Math.max(0, x0 + c0 - 1), Math.max(0, y0 + r0 - 1), Math.min(w, x0 + c1 + 2), Math.min(h, y0 + r1 + 2)]);
  };
  go(0, 0, w, h, 0); return out;
}
/** Lays it on the picture, added to what is there. The two halves are mixed in their own small size, twelve times a second. */
export function placeLight(g, L, x, y, s, a, t) {
  if (!L.ready || a <= 0.01) return;
  const was = g.globalAlpha, op = g.globalCompositeOperation, now = Math.floor(t * 12), q = s * L.step;
  if (L.mixed !== now) {
    const b = 0.2 * Math.sin((now / 12) * 0.43) + 0.1 * Math.sin((now / 12) * 0.97 + 1), m = L.mix.getContext('2d'); L.mixed = now;
    m.globalCompositeOperation = 'source-over'; m.clearRect(0, 0, L.w, L.h); m.globalCompositeOperation = 'lighter';
    for (const [x0, y0, x1, y1] of L.parts) for (const [img, f] of [[L.a, 0.72 + b], [L.b, 0.72 - b]]) { m.globalAlpha = Math.min(1, f); m.drawImage(img, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0); }
  }
  g.globalCompositeOperation = 'lighter'; g.imageSmoothingEnabled = true; g.globalAlpha = Math.min(1, a);
  for (const [x0, y0, x1, y1] of L.parts) g.drawImage(L.mix, x0, y0, x1 - x0, y1 - y0, x + x0 * q, y + y0 * q, (x1 - x0) * q, (y1 - y0) * q);
  g.globalAlpha = was; g.globalCompositeOperation = op;
}
