/**
 * What the quiet scenes of the night are drawn with (../living/plugins/night_tales.js): a sheet of paper that folds itself into a bird, a king of
 * moonlight with a crown of paper, and the light that falls through a window on the ground.
 */
import { blitGlow } from '../living/draw.js?v=23.4';
import { project, unproject } from '../town/net.js?v=23.4';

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

/* ------------------------------------------------------------ the king who never was */

const K = { cape: '#35467c', lining: '#6a5f9e', coat: '#8fa3d6', shade: '#647ab4', light: '#dbe6ff', leg: '#3c4a78', boot: '#28335a', skin: '#bcc5de', cheek: '#8f9bc0', hair: '#f6f9ff', sash: '#b0566e', gold: '#ffd873', dim: '#c98f36' };
let sheet = null, dark = null;
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

/** A crown cut out of gilded paper, its lower rim at (0, 0), `r` half its width. */
function crownShape(g, r, thin) {
  g.fillStyle = K.dim; g.beginPath(); g.ellipse(0, -r * 0.12, r * 0.98, r * 0.3, 0, 0, 6.2832); g.fill();
  g.fillStyle = K.gold; g.beginPath(); g.moveTo(-r, -r * 0.1);
  for (const [u, v] of [[-1.12, -1.25], [-0.62, -0.62], [-0.42, -1.45], [-0.08, -0.62], [0.12, -1.55], [0.38, -0.6], [0.66, -1.4], [0.72, -0.55], [1.14, -1.15], [1, -0.1]]) g.lineTo(u * r, v * r);
  g.quadraticCurveTo(0, r * 0.42, -r, -r * 0.1); g.fill();
  if (thin) return;
  g.strokeStyle = '#fff3c8'; g.lineWidth = r * 0.12; g.beginPath(); g.moveTo(-r * 0.94, -r * 0.18); g.quadraticCurveTo(0, r * 0.3, r * 0.94, -r * 0.18); g.stroke();
  g.strokeStyle = 'rgba(150,96,30,0.55)'; g.lineWidth = r * 0.07; g.beginPath(); g.moveTo(-r * 0.4, -r * 0.05); g.lineTo(-r * 0.46, -r * 0.95); g.moveTo(r * 0.5, -r * 0.08); g.lineTo(r * 0.42, -r * 0.85); g.stroke();      // creases
}

/**
 * The king with his feet at (0, 0), `p` canvas points to the unit (a quarter of a metre). `m`: side (-1 left to 1 right, 0 straight on), back (0 he
 * faces us, 1 one sees his back), step (phase), gait (0 stands, 1 walks, 1.8 hurries), bow, wave, fix (both hands at the crown), reach (one hand to
 * the ground), crown (is it on his head), slip (how far it sits askew), sway (time, for the cape and the hands).
 */
function figure(g, p, m) {
  const dir = m.side < 0 ? -1 : 1, w = m.side, front = 1 - m.back, sw = Math.sin(m.step) * Math.min(1.3, m.gait), up = Math.abs(sw) * 0.16, hip = -3.7 - up, bend = (m.bow * 0.92 + m.reach * 1.25) * dir, squat = m.reach * 0.75 + m.bow * 0.08;
  const X = (v) => v * p, cb = Math.cos(bend), sb = Math.sin(bend), breeze = 0.16 * Math.sin(m.sway * 0.9) + 0.07 * Math.sin(m.sway * 2.3);
  const R = (x, y) => { const h = hip + squat, t = Math.max(0, Math.min(1, (h + 0.5 - y) / 1)), yy = y + squat - h, a = [x * cb - yy * sb, x * sb + yy * cb + h]; return [X(x + (a[0] - x) * t), X(y + squat + (a[1] - y - squat) * t)]; };      // above the hips everything bends with him
  const shape = (col, pts) => { g.fillStyle = col; g.beginPath(); pts.forEach((q, i) => { if (!i) g.moveTo(...q); else if (q.length === 2) g.lineTo(...q); else g.quadraticCurveTo(...q); }); g.closePath(); g.fill(); };
  const line = (col, wide, ...pts) => { g.strokeStyle = col; g.lineWidth = wide * p; g.beginPath(); pts.forEach((q, i) => { if (!i) g.moveTo(...q); else if (q.length === 2) g.lineTo(...q); else g.quadraticCurveTo(...q); }); g.stroke(); };
  const ball = (col, [x, y], r, flat = 1) => { g.fillStyle = col; g.beginPath(); g.ellipse(x, y, r * p, r * flat * p, 0, 0, 6.2832); g.fill(); };
  g.lineCap = g.lineJoin = 'round';
  const drag = -w * m.gait * 0.55 - dir * m.bow * 0.35 + breeze, wide = 1 - 0.22 * Math.abs(w);
  // legs under the coat
  const leg = (s, far) => { const q = s * sw * (0.35 + 0.65 * Math.abs(w)), x = s * 0.36 * wide + q * w * 0.9, lift = Math.max(0, -Math.cos(m.step) * s) * 0.2 * Math.min(1, m.gait), y = -0.16 - lift; line(far ? K.boot : K.leg, 0.66, [X(s * 0.36 * wide), X(-1.9 + squat * 0.7)], [X(x), X(y)]); line(K.boot, 0.42, [X(x - 0.06 * dir), X(y)], [X(x + dir * (0.16 + 0.32 * Math.abs(w))), X(y + 0.04)]); };
  leg(-dir, true); leg(dir, false);
  const cape = (col) => shape(col, [R(-0.72 * wide, -5.95), [...R(-1.35 * wide + drag * 0.4, -4.4), X(-1.62 * wide + drag * 1.1), X(-1.28)], [X(drag * 0.9), X(-0.86), X(1.55 * wide + drag * 1.1), X(-1.3)], [...R(1.3 * wide + drag * 0.4, -4.4), ...R(0.72 * wide, -5.95)]]);
  const coat = () => {
    const hem = -1.36, open = 0.12 * sw * w;
    shape(K.shade, [R(-0.8 * wide, -5.78), [...R(-0.9 * wide, -4.4), ...R(-0.66 * wide, -3.7)], [X(-0.8 * wide), X(-2.6 + squat * 0.6), X(-1.06 * wide - Math.max(0, -sw * w) * 0.3 + drag * 0.35), X(hem)], [X(drag * 0.2), X(hem + 0.24), X(1.06 * wide + Math.max(0, sw * w) * 0.3 + drag * 0.35), X(hem)], [X(0.8 * wide), X(-2.6 + squat * 0.6), ...R(0.66 * wide, -3.7)], [...R(0.9 * wide, -4.4), ...R(0.8 * wide, -5.78)]]);
    shape(K.coat, [R(-0.8 * wide, -5.78), [...R(-0.9 * wide, -4.4), ...R(-0.66 * wide, -3.7)], [X(-0.8 * wide), X(-2.6 + squat * 0.6), X(-1.06 * wide - Math.max(0, -sw * w) * 0.3 + drag * 0.35), X(hem)], [X(-0.3 + drag * 0.2), X(hem + 0.18), X(0.1 + open + drag * 0.2), X(hem + 0.1)], [X(0.12), X(-2.6 + squat * 0.6), ...R(0.2, -3.7)], R(0.3, -5.78)]);      // the side towards the moon
    if (front > 0.5) {
      line(K.sash, 0.34, R(-0.55 * wide, -5.6), R(0.5 * wide, -3.95));
      line(K.shade, 0.16, R(w * 0.3, -5.6), R(w * 0.34 + 0.08, -3.7), [X(0.12 + open + drag * 0.2), X(hem + 0.05)]);
      if (p > 2.4) { for (const y of [-5.0, -4.5, -4.0]) ball(K.gold, R(w * 0.32 + 0.3, y), 0.09); ball(K.gold, R(-0.42 * wide + w * 0.3, -4.75), 0.17); }
    }
  };
  // arms: at his side, waving, sweeping across the chest in a bow, up at the crown, down to the ground
  const hand = (s) => {
    const near = s === dir, rest = [s * 1.0 * wide - s * sw * 0.55 * Math.abs(w), -3.55], wv = m.wave * (near ? 1 : 0), fx = m.fix, bw = m.bow, rc = m.reach * (near ? 1 : 0);
    let x = rest[0], y = rest[1], ex = s * 1.12 * wide, ey = -4.7;
    const to = (a, b, c, d, t) => { x = mix(x, a, t); y = mix(y, b, t); ex = mix(ex, c, t); ey = mix(ey, d, t); };
    if (near) to(-s * 0.25, -4.6, s * 1.05, -4.55, smooth(bw)); else to(s * 1.75, -4.0, s * 1.3, -4.9, smooth(bw));
    to(s * (1.75 + 0.34 * Math.sin(m.sway * 2.1)), -7.0 + 0.12 * Math.cos(m.sway * 2.1), s * 1.62, -5.5, smooth(wv));
    to(s * 0.72, -7.75, s * 1.55, -6.6, smooth(fx));
    to(s * 0.5, -7.6, s * 0.8, -6.6, smooth(rc) * 0.9);
    const A = R(s * 0.78 * wide, -5.5), E = R(ex, ey), H = R(x, y);
    line(near ? K.coat : K.shade, 0.6, A, [...E, ...H]); ball(K.hair, [mix(E[0], H[0], 0.86), mix(E[1], H[1], 0.86)], 0.25); ball(K.skin, H, 0.25);
  };
  const head = () => {
    const c = R(w * 0.1, -6.86), a = bend * 0.72 + m.slip * 0.06; g.save(); g.translate(...c); g.rotate(a);
    ball(K.hair, [X(-w * 0.16), X(0.1)], 0.83, 0.98);                    // white hair, longer at the neck
    if (front > 0.5) {
      const fx = w * 0.26; ball(K.skin, [X(fx), X(0.08)], 0.68, 1.04); ball(K.hair, [X(-w * 0.22), X(-0.42)], 0.74, 0.46);
      if (p > 1.5) {
        g.fillStyle = K.hair; for (const s of [-1, 1]) { const l = 0.62 * (1 + s * w * 0.18); g.beginPath(); g.moveTo(X(fx + w * 0.12), X(0.22)); g.quadraticCurveTo(X(fx + s * l * 0.6), X(0.14), X(fx + s * l), X(0.62)); g.quadraticCurveTo(X(fx + s * l * 0.5), X(0.62), X(fx + w * 0.12), X(0.44)); g.fill(); }
        g.strokeStyle = K.cheek; g.lineWidth = 0.13 * p; g.beginPath(); for (const s of [-1, 1]) { const ex = fx + s * 0.27 + w * 0.14; g.moveTo(X(ex - 0.13), X(-0.24 + 0.05 * (s < 0 ? 1 : 0))); g.lineTo(X(ex + 0.13), X(-0.24 + 0.05 * (s > 0 ? 1 : 0))); } g.moveTo(X(fx + w * 0.3), X(-0.05)); g.lineTo(X(fx + w * 0.36), X(0.14)); g.stroke();
        if (p > 3) { g.fillStyle = '#4a5684'; for (const s of [-1, 1]) g.fillRect(X(fx + s * 0.27 + w * 0.14 - 0.06), X(-0.1), 0.13 * p, 0.13 * p); }
      }
    }
    if (m.crown) { g.translate(X(-w * 0.04 + m.slip * 0.5 * dir), X(-0.52 + m.slip * 0.12)); g.rotate(0.07 * dir + m.slip * 0.62 * dir); crownShape(g, 0.74 * p, p < 2.2); }
    g.restore();
  };
  if (front > 0.5) { cape(K.cape); hand(-dir); coat(); line(K.lining, 0.2, R(-0.72 * wide, -5.85), [X(-1.4 * wide + drag), X(-1.5)]); line(K.lining, 0.2, R(0.72 * wide, -5.85), [X(1.34 * wide + drag), X(-1.5)]); hand(dir); line(K.light, 0.36, R(-0.62 * wide, -5.86), R(0.62 * wide, -5.86)); head(); } else {
    hand(-dir); hand(dir); coat(); cape(K.cape); line('#4a5c98', 0.22, R(-0.1, -5.6), [X(-0.35 + drag * 0.8), X(-1.5)]); line('#4a5c98', 0.2, R(0.42, -5.5), [X(0.75 + drag * 0.9), X(-1.6)]); line(K.light, 0.36, R(-0.62 * wide, -5.86), R(0.62 * wide, -5.86)); head();
  }
}

/** Paints the king for this picture; `placeKing` and `placeKingShadow` then lay him down. */
export function paintKing(k, m, t) {
  const p = Math.max(1, k), w = Math.ceil(9.6 * p) + 4, h = Math.ceil(10.4 * p) + 4;
  if (!sheet || sheet.width < w || sheet.height < h || sheet.width > w * 2.5) { const W = Math.ceil(w / 32) * 32, H = Math.ceil(h / 32) * 32; sheet = canvas(W, H); dark = canvas(W, H); }
  const g = sheet.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.clearRect(0, 0, sheet.width, sheet.height);
  g.translate(w / 2, h - 2 - 0.6 * p); figure(g, p, m);
  const q = dark.getContext('2d'); q.globalCompositeOperation = 'copy'; q.drawImage(sheet, 0, 0); q.globalCompositeOperation = 'source-in'; q.fillStyle = '#070c1c'; q.fillRect(0, 0, dark.width, dark.height);
  g.globalCompositeOperation = 'source-atop';                          // a faint shimmer that climbs through him, like light on water
g.fillStyle = 'rgba(228,239,255,0.05)';
  for (let i = 0; i < 2; i++) { const f = (t * 0.085 + i / 2) % 1, y = (1.4 - f * 12.4) * p; for (let n = 1; n < 6; n++) { const h = n * 0.36 * p; g.beginPath(); g.moveTo(-5 * p, y + 0.8 * p + h); g.lineTo(5 * p, y - 0.8 * p + h); g.lineTo(5 * p, y - 0.8 * p - h); g.lineTo(-5 * p, y + 0.8 * p - h); g.fill(); } }
  return { w, h, x: w / 2, y: h - 2 - 0.6 * p, p };
}
export function placeKing(g, o, x, y, a, k) {
  const was = g.globalAlpha, f = k / o.p; blitGlow(g, x, y - 4 * k, 6.4 * k, 'moonlight', 0.2 * a, 7.4 * k);
  g.globalAlpha = was * a * 0.84; g.drawImage(sheet, 0, 0, o.w, o.h, x - o.x * f, y - o.y * f, o.w * f, o.h * f); g.globalAlpha = was;
}
/** The same shape laid on the ground: `up` is where one unit of his height falls, `across` one of his width (canvas points of the unit 1). */
export function placeKingShadow(g, o, x, y, a, k, up, across) {
  const f = k / o.p, was = g.globalAlpha; g.save(); g.transform(across[0], across[1], -up[0], -up[1], x, y); g.globalAlpha = was * a; g.drawImage(dark, 0, 0, o.w, o.h, -o.x * f, -o.y * f, o.w * f, o.h * f); g.restore();
}
/** The crown on its way over the gravel: `turn` how far it has rolled, `lies` 0 upright on its rim to 1 at rest. (x, y): where it touches the ground. */
export function drawRollingCrown(g, x, y, p, turn, lies, a) {
  const r = 0.74 * p, was = g.globalAlpha; g.globalAlpha = was * a * 0.4; g.fillStyle = '#070c1c'; g.beginPath(); g.ellipse(x, y, r * 0.95, r * 0.32, 0, 0, 6.2832); g.fill(); g.globalAlpha = was * a;
  blitGlow(g, x, y - r * 0.6, 3 * r, '255,216,115', 0.22 * a); g.save();
  if (lies < 0.5) {                                                    // on edge, a wheel with points
    const tip = 1 - lies * 1.5; g.translate(x, y - r * (0.3 + 0.75 * tip)); g.scale(1, tip); g.rotate(turn);
    g.fillStyle = K.gold; g.beginPath(); for (let i = 0; i < 14; i++) { const b = (i / 14) * 6.2832, q = r * (i % 2 ? 1.32 : 0.86); g.lineTo(Math.cos(b) * q, Math.sin(b) * q); } g.closePath(); g.moveTo(r * 0.62, 0); g.arc(0, 0, r * 0.62, 0, 6.2832, true); g.fill();
    g.strokeStyle = K.dim; g.lineWidth = r * 0.14; g.beginPath(); g.arc(0, 0, r * 0.7, 0.5, 3.4); g.stroke();
  } else { g.translate(x, y - r * 0.05); g.rotate(0.12 * Math.sin(lies * 22) * (1 - lies) * 4); crownShape(g, r, p < 2.2); }
  g.restore(); g.globalAlpha = was;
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
