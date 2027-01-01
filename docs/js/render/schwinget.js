/**
 * What stands on the meadow at the Kilchberger Schwinget: rings of sawdust, wooden stands with their crowd, beer tent, sausage grill, tables with prizes, flags,
 * alphorns, the flag thrower and the bull with its wreath. All of it is built in metres (p to the right, q towards the viewer, z up) and lit like the boats and houses.
 *
 * Whatever keeps its shape is painted once per size and light and then only placed. The crowd is painted row by row: everybody on a bench is taken from a sheet with
 * all looks and postures, and a row is put together anew only when somebody in it moves. So hundreds of people cost some forty pictures.
 */
import { blitGlow } from '../living/draw.js?v=33.11';
import { POSE, joints, newBody, posed, walker } from '../sim/schwingen.js?v=33.11';
import { hashCoords, mulberry32 } from '../sim/rng.js?v=33.11';
import { drawParts } from './animals.js?v=33.11';
import { paintBody, paintShade, tone } from './schwing_body.js?v=33.11';
import { LIGHT, RISE, SUN, dot, normalize } from './solid.js?v=33.11';

const part = (a, b, c) => hashCoords(a, b, c) / 4294967296;             // 0..1, always the same for the same numbers
const TAU = 6.2832, VIEW = [0, 0.8660254, 0.5], WOOD = [186, 148, 102], DARK = [128, 98, 66];

// ---- a pencil in metres ------------------------------------------------------------------------------------------------------------------------------------
/** Draws faces and lines in metres round (x, y), turned by `a`: l along, w across (at a = 0 towards the viewer), z up. */
const LAMP = { amb: [0.72, 0.64, 0.56], sun: [0.24, 0.2, 0.15] };      // at night, under lamps
export function pen(g, x, y, k, mode, a = 0) {
  const c = Math.cos(a), s = Math.sin(a), { amb, sun } = LIGHT[mode] || LAMP;
  const X = (l, w) => x + (c * l - s * w) * k, Y = (l, w, z) => y + ((s * l + c * w) * 0.5 - z * RISE) * k, turn = (n) => [c * n[0] - s * n[1], s * n[0] + c * n[1], n[2]];
  const lit = (rgb, m, f = 1) => { const d = Math.max(0, dot(m, SUN)); return `rgb(${rgb.map((v, i) => Math.max(0, Math.min(255, Math.round(v * (amb[i] + sun[i] * d * 1.12) * f)))).join(',')})`; };
  const path = (pts) => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(X(p[0], p[1]), Y(p[0], p[1], p[2])) : g.moveTo(X(p[0], p[1]), Y(p[0], p[1], p[2])))); };
  const o = {
    g, k, X, Y, mode, lit,
    face(pts, n, rgb, f = 1, edge = true) { const m = turn(normalize(n)); if (dot(m, VIEW) <= 0.001) return false; path(pts); g.closePath(); g.fillStyle = lit(rgb, m, f); g.fill(); if (edge) { g.strokeStyle = g.fillStyle; g.lineWidth = 0.6; g.lineJoin = 'round'; g.stroke(); } return true; },
    cloth(pts, n, rgb, f = 1) { let m = turn(normalize(n)); if (dot(m, VIEW) < 0) m = m.map((v) => -v); path(pts); g.closePath(); g.fillStyle = lit(rgb, m, f); g.fill(); },
    line(pts, rgb, wide, f = 1, cap = 'round') { path(pts); g.strokeStyle = lit(rgb, [0, 0, 1], f); g.lineWidth = Math.max(0.6, wide * k); g.lineCap = cap; g.lineJoin = 'round'; g.stroke(); },
    box(l0, l1, w0, w1, z0, z1, rgb, top = rgb) {
      o.face([[l0, w0, z0], [l1, w0, z0], [l1, w0, z1], [l0, w0, z1]], [0, -1, 0], rgb); o.face([[l0, w1, z0], [l1, w1, z0], [l1, w1, z1], [l0, w1, z1]], [0, 1, 0], rgb);
      o.face([[l0, w0, z0], [l0, w1, z0], [l0, w1, z1], [l0, w0, z1]], [-1, 0, 0], rgb); o.face([[l1, w0, z0], [l1, w1, z0], [l1, w1, z1], [l1, w0, z1]], [1, 0, 0], rgb); o.face([[l0, w0, z1], [l1, w0, z1], [l1, w1, z1], [l0, w1, z1]], [0, 0, 1], top);
    },
    /** A round thing standing upright, wider or narrower at the top. */
    tub(l, w, z0, z1, r0, r1, rgb, top = rgb) { const n = 14; for (let i = 0; i < n; i++) { const u = (i / n) * TAU, v = ((i + 1) / n) * TAU, at = (q, r, z) => [l + Math.cos(q) * r, w + Math.sin(q) * r, z]; o.face([at(u, r0, z0), at(v, r0, z0), at(v, r1, z1), at(u, r1, z1)], [Math.cos((u + v) / 2), Math.sin((u + v) / 2), 0.05], rgb); } o.face(Array.from({ length: n }, (_, i) => [l + Math.cos((i / n) * TAU) * r1, w + Math.sin((i / n) * TAU) * r1, z1]), [0, 0, 1], top); },
    dot(l, w, z, r, rgb, f = 1, flat = 1) { g.fillStyle = tone(rgb, mode, f); g.beginPath(); g.ellipse(X(l, w), Y(l, w, z), r * k, r * flat * k, 0, 0, TAU); g.fill(); },
    /** Shadow on the grass of a thing with these corners, up to height z of each, and the dark right under it. */
    shade(foot, z) {
      if (mode !== 'night' && mode !== 'lamp') { const f = mode === 'sunset' ? 1.2 : 1, pts = []; for (const [l, w] of foot) for (const h of [0, z]) pts.push([X(l, w) + h * 0.4 * f * k, Y(l, w, 0) - h * 0.497 * f * k]); g.fillStyle = mode === 'sunset' ? 'rgba(26,18,46,0.28)' : 'rgba(16,22,46,0.30)'; g.beginPath(); hull(pts).forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); g.closePath(); g.fill(); }
      g.fillStyle = 'rgba(8,11,22,0.26)'; path(foot.map(([l, w]) => [l, w, 0])); g.closePath(); g.fill();
    },
  };
  return o;
}
function hull(pts) {
  const p = pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]), half = (list) => { const out = []; for (const q of list) { while (out.length > 1) { const a = out[out.length - 2], b = out[out.length - 1]; if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0) break; out.pop(); } out.push(q); } return out.slice(0, -1); };
  return [...half(p), ...half([...p].reverse())];
}

// ---- pictures that are kept --------------------------------------------------------------------------------------------------------------------------------
const SIZES = [2.2, 4, 7, 12, 20, 36];                                   // canvas points to the metre for which things are painted
const MOST = 9e6;                                                      // canvas points kept in all of them together
const kept = new Map();
let sum = 0, turn = 0, spare = 0;
export const sizeOf = (k) => { for (const s of SIZES) if (s >= k * 0.86) return s; return SIZES[SIZES.length - 1]; };
/** Milliseconds for shapes that are painted for good, outside of the pictures. */
export function takeTime(ms) { spare = ms; }
/** At the start of each picture: milliseconds for shapes that are needed for the first time. */
export function startPicture(ms) { turn++; spare = ms; if ((turn & 127) === 0 || sum > MOST) tidy(); }
function tidy() { const old = [...kept].sort((a, b) => a[1].used - b[1].used); for (const [id, q] of old) { if (turn - q.used < 3 || (sum < MOST * 0.7 && turn - q.used < 900)) break; sum -= q.c.width * q.c.height; q.c.width = 0; kept.delete(id); } }
export const pictureStats = () => ({ points: sum, pictures: kept.size, people: [...books.values()].reduce((n, b) => n + b.pages.length * PAGE * PAGE, 0) });
export function forget() { for (const q of kept.values()) q.c.width = 0; kept.clear(); books.clear(); sum = 0; }

/** The picture `key` for size k: { c, cx, cy, kk }; box: how far it reaches in metres to the left, up, right, down. Null while there is no time to paint it, then another size of it is taken. */
export function picture(key, k, mode, box, paint, largest = 99) {
  const kk = Math.min(largest, sizeOf(k)), id = `${key}|${mode}|${kk}`; let q = kept.get(id);
  if (!q) {
    if (spare <= 0) { for (const s of SIZES) if ((q = kept.get(`${key}|${mode}|${s}`))) { q.used = turn; return q; } }
    const t = performance.now(), c = document.createElement('canvas'), l = Math.ceil(box[0] * kk) + 1, u = Math.ceil(box[1] * kk) + 1;
    c.width = l + Math.ceil(box[2] * kk) + 1; c.height = u + Math.ceil(box[3] * kk) + 1; q = { c, cx: l, cy: u, kk, used: turn }; paint(c.getContext('2d'), l, u, kk); kept.set(id, q); sum += c.width * c.height; spare -= performance.now() - t;
  }
  q.used = turn; return q;
}
export const lay = (g, q, x, y, k) => { const f = k / q.kk; g.imageSmoothingEnabled = true; g.drawImage(q.c, x - q.cx * f, y - q.cy * f, q.c.width * f, q.c.height * f); };

// ---- the ground --------------------------------------------------------------------------------------------------------------------------------------------
export const RING = 7;                                                 // radius of a ring in metres
/** A ring of sawdust: pale yellow, a clean edge, trodden in the middle. `no` tells the rings apart. */
export function drawRing(g, x, y, k, mode, no) {
  lay(g, picture(`ring${no % 5}`, k, mode, [7.4, 3.8, 7.4, 3.8], (q, cx, cy, kk) => {
    const r = mulberry32(0x21 + no * 97), el = (rad, dx, dy, colour) => { q.fillStyle = colour; q.beginPath(); q.ellipse(cx + dx * kk, cy + dy * kk, rad * kk, rad * kk * 0.5, 0, 0, TAU); q.fill(); };
    el(RING + 0.2, 0.03, 0.03, mode === 'night' ? 'rgba(8,14,20,0.35)' : 'rgba(38,58,24,0.34)');                    // the grass right at the edge lies in shade
    el(RING + 0.05, 0, 0.02, tone([206, 176, 112], mode)); el(RING - 0.04, 0, -0.05, tone([240, 218, 160], mode)); el(RING - 0.34, 0, 0, tone([234, 210, 148], mode));
    q.save(); q.beginPath(); q.ellipse(cx, cy, (RING - 0.4) * kk, (RING - 0.4) * kk * 0.5, 0, 0, TAU); q.clip();
    for (let i = 0; i < 34; i++) { const a = r() * TAU, d = Math.sqrt(r()) * 5.6, w = 0.5 + 1.5 * r(); q.globalAlpha = 0.16 + 0.2 * r(); q.fillStyle = tone(i % 2 ? [214, 186, 122] : [247, 230, 182], mode); q.beginPath(); q.ellipse(cx + Math.cos(a) * d * kk, cy + Math.sin(a) * d * 0.5 * kk, w * kk, w * 0.3 * kk, (r() - 0.5) * 0.9, 0, TAU); q.fill(); }
    q.globalAlpha = 1;
    if (kk > 8) for (let i = 0; i < 420; i++) { const a = r() * TAU, d = Math.sqrt(r()) * 6.5, z = 0.035 + 0.035 * r(); q.fillStyle = tone(i % 3 ? [250, 236, 194] : [196, 164, 104], mode); q.fillRect(cx + Math.cos(a) * d * kk, cy + Math.sin(a) * d * 0.5 * kk, Math.max(1, z * kk * 1.6), Math.max(0.8, z * kk)); }
    if (kk > 5) for (let i = 0; i < 26; i++) { const a = r() * TAU, d = Math.sqrt(r()) * 4.6; q.strokeStyle = tone([200, 168, 106], mode); q.globalAlpha = 0.5; q.lineWidth = Math.max(0.7, 0.07 * kk); q.lineCap = 'round'; const px = cx + Math.cos(a) * d * kk, py = cy + Math.sin(a) * d * 0.5 * kk, b = r() * TAU, l = (0.16 + 0.5 * r()) * kk; q.beginPath(); q.moveTo(px, py); q.quadraticCurveTo(px + Math.cos(b) * l * 0.6, py + Math.sin(b) * l * 0.2, px + Math.cos(b) * l, py + Math.sin(b) * l * 0.5); q.stroke(); }
    q.restore();
  }), x, y, k);
}
/** Grass trodden down by hundreds of feet: soft pale lines along `lines` ([[p, q], …]), all in one stroke, so that nothing gets darker where two ways meet. */
export function drawTrodden(g, x, y, k, mode, lines) {
  const was = g.globalAlpha; g.save(); g.lineCap = g.lineJoin = 'round'; g.strokeStyle = tone(mode === 'day' ? [186, 178, 104] : [138, 140, 84], mode); g.translate(x, y); g.scale(1, 0.5); g.beginPath();
  for (const pts of lines) pts.forEach(([a, b], i) => (i ? g.lineTo(a * k, b * k) : g.moveTo(a * k, b * k)));
  for (const [wide, a] of [[5.2, 0.07], [3.8, 0.09], [2.2, 0.09]]) { g.globalAlpha = was * a; g.lineWidth = wide * k; g.stroke(); }
  g.restore();
}

// ---- the crowd ---------------------------------------------------------------------------------------------------------------------------------------------
export const P0 = (hips, body, rh, lh, ra = [0.34, 0.12, 0.06], la = [0.32, -0.13, 0.06]) => Float32Array.from([...hips, ...body, ...rh, ...lh, ...ra, ...la]);
const SEAT = [-0.06, 0, 0.5], UPRIGHT = [0.06, 0, 0.7], FEET = [[0.08, 0.12, 0.06], [0.04, -0.12, 0.06]];
/** Postures on a bench. `gets` names them for the plugin. */
const SITS = [
  P0(SEAT, [0, 0.1, 0, 0], [0.24, 0.13, 0.56], [0.22, -0.14, 0.56]), P0(SEAT, [0, 0.14, -0.75, 0], [0.24, 0.13, 0.56], [0.2, -0.14, 0.58]), P0(SEAT, [0, 0.14, 0.75, 0], [0.22, 0.15, 0.58], [0.24, -0.12, 0.56]),
  P0(SEAT, [0, 0.02, -1.35, 0], [0.24, -0.06, 0.66], [0.1, -0.24, 0.6]), P0(SEAT, [0, -0.02, 0, 0.3], [0.17, 0.03, 1.18], [0.22, -0.14, 0.56]),
  P0(SEAT, [0, 0.1, 0, 0], [0.32, 0.16, 1.0], [0.32, -0.16, 1.0]), P0(SEAT, [0, 0.12, 0, 0], [0.32, 0.03, 1.02], [0.32, -0.03, 1.02]),
  P0([-0.02, 0, 0.55], [0, 0.16, 0, 0.1], [0.24, 0.34, 1.28], [0.24, -0.34, 1.24]), P0([-0.04, 0, 0.52], [0, 0, 0, 0.2], [0.08, 0.3, 1.66], [0.06, -0.32, 1.6]),
  P0(UPRIGHT, [0, 0.02, 0, 0.2], [0.1, 0.3, 1.86], [0.08, -0.34, 1.8], ...FEET), P0([0.06, 0, 0.74], [0, -0.05, 0.2, 0.25], [0.02, 0.38, 1.88], [0.16, -0.24, 1.86], ...FEET),
  P0(SEAT, [0, 0.05, 0.1, 0.1], [0.16, 0.42, 1.36], [0.22, -0.14, 0.56]), P0(SEAT, [0, 0.05, -0.1, 0.1], [0.2, 0.06, 1.44], [0.22, -0.14, 0.56]),
  P0(UPRIGHT, [0, 0.05, 0, 0], [0.1, 0.27, 0.72], [0.08, -0.27, 0.72], ...FEET), P0([0.02, 0, 0.74], [0, 0.1, 0.3, 0], [0.24, 0.1, 1.0], [0.1, -0.27, 0.74], ...FEET),
];
export const SIT = { ahead: 0, left: 1, right: 2, chat: 3, drink: 4, clapA: 5, clapB: 6, half: 7, up: 8, stoodA: 9, stoodB: 10, flagA: 11, flagB: 12, stand: 13, talk: 14 };
const HAIR = [[74, 54, 38], [44, 36, 32], [142, 104, 62], [206, 178, 120], [168, 164, 158], [108, 70, 44], [222, 218, 210]], SKIN = [[236, 194, 156], [226, 180, 142], [240, 204, 170], [196, 146, 108]];
const SHIRTS = [[112, 152, 206], [246, 246, 242], [196, 62, 54], [82, 120, 176], [238, 224, 190], [92, 140, 96], [112, 152, 206], [226, 160, 62], [70, 84, 116], [240, 240, 244], [170, 72, 92], [132, 170, 214], [110, 96, 84], [226, 200, 92], [96, 158, 164], [196, 208, 224]];
const LEGS = [[52, 58, 78], [70, 62, 54], [44, 46, 54], [104, 96, 84], [62, 80, 112]], HATS = [null, null, [226, 204, 150], null, [94, 82, 62], null, null, [214, 52, 48], null, null, [226, 204, 150], null, [64, 66, 74], null, null, [236, 236, 236]];
export const LOOKS = [
  ...SHIRTS.map((shirt, i) => ({ shirt, trousers: LEGS[i % 5], hair: HAIR[(i * 3) % 7], skin: SKIN[(i * 5) % 4], hat: HATS[i] })),
  ...[[232, 196, 60], [70, 120, 186], [206, 70, 62], [96, 156, 104], [214, 220, 228]].map((c, i) => ({ shirt: c, trousers: c.map((v) => v * 0.9), hood: c, bare: false, skin: SKIN[i % 4] })),
  ...Array.from({ length: 8 }, (_, i) => (i % 2 ? { shirt: [246, 246, 242], trousers: [232, 232, 228], jute: [206, 172, 118], hair: HAIR[[2, 5, 0, 3][i >> 1]], skin: SKIN[i >> 1 & 1], shoe: [70, 60, 54] } : { shirt: [112, 152, 206], trousers: [44, 42, 52], jute: [206, 172, 118], hair: HAIR[[0, 1, 5, 2][i >> 1]], skin: SKIN[i >> 2] })),
  { shirt: [244, 244, 240], trousers: [56, 58, 70], hair: HAIR[4], hat: [226, 204, 150] },
];
export const DRY = SHIRTS.length, WET = DRY + 5, WRESTLER = WET, JUDGE = WET + 8;      // looks 0..DRY-1: in the sun; DRY..WET-1: in the rain; then eight wrestlers (even: Sennen, odd: gymnasts) and a judge

const PAGE = 512, PAGES = 22, WIDE = 1.34, UP = 2.16, DOWN = 0.36, WAYS = 24, STEPS = 8, GAIT = 16, books = new Map(), body = newBody();
/** The sheets with people for size k: pages that fill up as postures are needed; when there are too many, the one not used for longest is wiped. */
function bookOf(kk, mode) {
  const id = `${kk}|${mode}`; let b = books.get(id);
  if (!b) { if (books.size > 2) { const old = [...books].sort((p, q) => p[1].used - q[1].used)[0]; for (const q of old[1].pages) q.g.canvas.width = 0; books.delete(old[0]); } const w = Math.ceil(WIDE * kk) + 2, h = Math.ceil((UP + DOWN) * kk) + 2; b = { kk, mode, w, h, cols: Math.floor(PAGE / w), rows: Math.floor(PAGE / h), pages: [], at: new Map(), used: turn }; books.set(id, b); }
  b.used = turn; return b;
}
function cellOf(b, id) {
  const each = b.cols * b.rows; let q = b.pages[b.pages.length - 1]; if (b.open) q = b.open;
  if (!q || q.n >= each) {
    if (b.pages.length < PAGES) { const c = document.createElement('canvas'); c.width = PAGE; c.height = PAGE; q = { g: c.getContext('2d'), n: 0, ids: [], used: turn }; b.pages.push(q); } else { q = b.pages.reduce((m, p) => (p.used < m.used ? p : m)); for (const i of q.ids) b.at.delete(i); q.ids.length = 0; q.n = 0; q.g.clearRect(0, 0, PAGE, PAGE); }
    b.open = q;
  }
  const i = q.n++, cell = { q, x: (i % b.cols) * b.w, y: Math.floor(i / b.cols) * b.h }; q.ids.push(id); b.at.set(id, cell); return cell;
}
/** Somebody of the crowd, feet at (x, y): `look`, posture `sit` (from GAIT on: a step of somebody walking), facing `way` (0..WAYS). */
function place(g, b, look, sit, way, x, y, f) {
  const id = (look * 32 + sit) * WAYS + way; let n = b.at.get(id);
  if (!n) {
    n = cellOf(b, id); const q = n.q.g, cx = n.x + b.w / 2, cy = n.y + 1 + UP * b.kk, a = (way / WAYS) * TAU;
    q.save(); q.beginPath(); q.rect(n.x, n.y, b.w, b.h); q.clip(); if (sit >= GAIT) walker(0, 0, a, ((sit - GAIT) / STEPS) * 1.84, 1.1, 1, body); else joints(SITS[sit], 0, 0, a, 1, body); paintBody(q, body, cx, cy, b.kk, LOOKS[look], b.mode, 1);
    if (sit === SIT.flagA || sit === SIT.flagB) {
      const hx = cx + body[15] * b.kk, hy = cy + (body[16] * 0.5 - body[17] * RISE) * b.kk, d = sit === SIT.flagA ? 1 : -1, z = 0.36 * b.kk;
      const tilt = d * 0.09 * b.kk, tx = hx + tilt, ty = hy - 1.55 * z, wave = d * 0.18 * z;
      q.strokeStyle = tone([226, 214, 190], b.mode); q.lineWidth = Math.max(0.6, 0.03 * b.kk); q.beginPath(); q.moveTo(hx, hy); q.lineTo(tx, ty); q.stroke();
      const x0 = tx, x1 = tx + d * z * 0.52, x2 = tx + d * z * 1.04, y0 = ty, y1 = ty - wave * 0.45, y2 = ty + wave * 0.25;
      q.fillStyle = tone([216, 38, 34], b.mode); q.beginPath(); q.moveTo(x0, y0); q.lineTo(x1, y1); q.lineTo(x1, y1 + z * 0.92); q.lineTo(x0, y0 + z * 0.92); q.closePath(); q.fill();
      q.fillStyle = tone([192, 32, 30], b.mode); q.beginPath(); q.moveTo(x1, y1); q.lineTo(x2, y2); q.lineTo(x2, y2 + z * 0.92); q.lineTo(x1, y1 + z * 0.92); q.closePath(); q.fill();
      q.fillStyle = tone([250, 250, 248], b.mode);
      q.save(); q.translate(x1, y1 + z * 0.46); q.rotate(d * -0.10);
      q.fillRect(-z * 0.28, -z * 0.09, z * 0.56, z * 0.18); q.fillRect(-z * 0.09, -z * 0.28, z * 0.18, z * 0.56);
      q.restore();
    }
    if (sit === SIT.drink) { q.fillStyle = tone([232, 184, 70], b.mode); const hx = cx + body[15] * b.kk, hy = cy + (body[16] * 0.5 - body[17] * RISE) * b.kk; q.fillRect(hx - 0.05 * b.kk, hy - 0.12 * b.kk, 0.1 * b.kk, 0.15 * b.kk); q.fillStyle = tone([255, 252, 240], b.mode); q.fillRect(hx - 0.05 * b.kk, hy - 0.15 * b.kk, 0.1 * b.kk, 0.05 * b.kk); }
    q.restore();
  }
  n.q.used = turn; g.drawImage(n.q.g.canvas, n.x, n.y, b.w, b.h, x - (b.w / 2) * f, y - (1 + UP * b.kk) * f, b.w * f, b.h * f);
}
/** One of the crowd somewhere on the ground, looking along `a`. */
/** `size`: the k to take the painted figure from, when this one is smaller than the others (a child). */
export function drawGuest(g, x, y, k, mode, look, sit, a, size = k) { const b = bookOf(sizeOf(size), mode); under(g, x, y, k, mode); place(g, b, look, sit, wayOf(a), x, y, k / b.kk); }
/** The same walking: `way` metres walked so far. */
export function drawGoing(g, x, y, k, mode, look, a, way, size = k) { const b = bookOf(sizeOf(size), mode), n = Math.floor((((way / 1.84) % 1) + 1) * STEPS) % STEPS; under(g, x, y, k, mode); place(g, b, look, GAIT + n, (wayOf(a) >> 1) * 2, x, y, k / b.kk); }
/** The shadow of one person, the same for everybody. */
function under(g, x, y, k, mode) { lay(g, picture('shade', k, mode, [0.7, 1.6, 1.7, 0.4], (q, cx, cy, kk) => { joints(SITS[SIT.stand], 0, 0, 1.57, 1, body); solo[0].o = body; solo[0].x = cx; solo[0].y = cy; paintShade(q, solo, kk, mode, 1); }), x, y, k); }
export const wayOf = (a) => ((Math.round((a / TAU) * WAYS) % WAYS) + WAYS) % WAYS;

export const PITCH = 0.8;                                              // metres from one row to the next
/**
 * A row of a stand: { id, x, y (its middle), a (where they look), w (length), i (0 = in front), rows, rise, seats: [l along the row, …] }. Drawn as wood with people on
 * it. `sits(n)`: posture of seat n or -1, `looks(n)`; called only when the row is painted anew. The row keeps its picture in `row.pic`.
 */
function wood(q, row, x, y, kk, mode) {
  const s = pen(q, x, y, kk, mode, row.a - TAU / 4), z = tread(row, row.i), low = row.i ? tread(row, row.i - 1) : 0, L = row.w / 2, f = 0.42, b = f - PITCH;
  if (row.i === row.rows - 1) s.face([[-L, b, 0], [L, b, 0], [L, b, z], [-L, b, z]], [0, -1, 0], DARK, 0.9);
  for (const e of [-1, 1]) s.face([[L * e, f, 0], [L * e, b, 0], [L * e, b, z], [L * e, f, z]], [e, 0, 0], DARK, 0.8);
  s.face([[-L, f, low], [L, f, low], [L, f, z], [-L, f, z]], [0, 1, 0], DARK, 0.92); s.face([[-L, b, z], [L, b, z], [L, f, z], [-L, f, z]], [0, 0, 1], [160, 128, 90]);
  if (kk > 10) { s.line([[-L, (f + b) / 2 + 0.1, z], [L, (f + b) / 2 + 0.1, z]], DARK, 0.02, 1, 'butt'); for (let l = -L + 1.5; l < L; l += 1.5) s.line([[l, f, low], [l, f, z]], [96, 72, 48], 0.03, 1, 'butt'); }
  for (let l = -L + 0.3; l <= L; l += (row.w - 0.6) / Math.max(1, Math.round(row.w / 2.4))) s.box(l - 0.04, l + 0.04, -0.12, 0.08, z, z + 0.4, DARK);
  s.box(-L + 0.1, L - 0.1, -0.2, 0.14, z + 0.4, z + 0.46, WOOD, [208, 172, 122]);
}
function rail(q, row, x, y, kk, mode) { const s = pen(q, x, y, kk, mode, row.a - TAU / 4), z = tread(row, row.i), L = row.w / 2, b = 0.42 - PITCH; for (let l = -L; l <= L + 0.01; l += row.w / Math.round(row.w / 2)) s.line([[l, b, z], [l, b, z + 0.95]], DARK, 0.06, 1.05); for (const h of [0.5, 0.95]) s.line([[-L, b, z + h], [L, b, z + h]], WOOD, 0.07, 1.05); }
export const tread = (row, i) => 0.14 + i * row.rise;
export function paintRow(row, k, mode, sits, looks) {
  const kk = sizeOf(k); let p = row.pic;
  if (!p || p.kk !== kk || p.mode !== mode) {
    const c = Math.abs(Math.sin(row.a)) * row.w * 0.5, s = Math.abs(Math.cos(row.a)) * row.w * 0.25, l = Math.ceil((c + 0.9) * kk), u = Math.ceil((s + tread(row, row.i) + 2.3) * kk), base = document.createElement('canvas');
    base.width = 2 * l; base.height = u + Math.ceil((s + 0.6) * kk);
    const c2 = p ? p.c : document.createElement('canvas'); c2.width = base.width; c2.height = base.height;
    const g = base.getContext('2d'), last = row.i === row.rows - 1, back = Math.sin(row.a) < -0.3; wood(g, row, l, u, kk, mode); if (last && !back) rail(g, row, l, u, kk, mode);
    p = row.pic = { c: c2, g: c2.getContext('2d'), base, l, u, kk, mode, over: last && back };
  }
  const { g, base, l, u } = p, b = bookOf(kk, mode), z = tread(row, row.i) * RISE * kk, ca = Math.sin(row.a), sa = -Math.cos(row.a), n = row.seats.length, back = sa < 0;
  g.clearRect(0, 0, base.width, base.height); g.drawImage(base, 0, 0);
  for (let j = 0; j < n; j++) { const i = back ? n - 1 - j : j, sit = sits(i); if (sit < 0) continue; const d = row.seats[i]; place(g, b, looks(i), sit, row.way, l + ca * d * kk, u + sa * d * 0.5 * kk - z, 1); }
  if (p.over) rail(g, row, l, u, kk, mode);
  return p;
}
export function drawStand(g, st, x, y, k) { const p = st.pic; if (!p) return; const f = k / p.kk; g.imageSmoothingEnabled = f !== 1; g.drawImage(p.c, x - p.l * f, y - p.u * f, p.c.width * f, p.c.height * f); }
/** Shadow of a whole stand on the grass: two shapes, worked out once. */
export function drawStandShade(g, x, y, k, mode, row) {
  if (!row.dark || row.dark.mode !== mode) {
    const list = []; let pts = []; const f = { beginPath() { pts = []; }, moveTo(a, b) { pts.push([a, b]); }, lineTo(a, b) { pts.push([a, b]); }, closePath() {}, fill() { list.push([this.fillStyle, pts]); } }, s = pen(f, 0, 0, 1, mode, row.a - TAU / 4), L = row.w / 2, b = -PITCH * (row.rows - 0.5);
    s.shade([[-L, 0.42], [L, 0.42], [L, b], [-L, b]], row.rise * row.rows + 0.8); row.dark = { mode, list };
  }
  for (const [c, pts] of row.dark.list) { g.fillStyle = c; g.beginPath(); pts.forEach((q, i) => (i ? g.lineTo(x + q[0] * k, y + q[1] * k) : g.moveTo(x + q[0] * k, y + q[1] * k))); g.closePath(); g.fill(); }
}
/**
 * A whole stand as one picture, put together from its rows whenever one of them has changed. `rows` from the front to the back as far as they stand;
 * dx, dy(row): where the middle of the row lies from the middle of the first one, in metres of the picture.
 */
export function joinRows(st, rows) {
  const P = rows.map((r) => r.pic).filter(Boolean); if (!P.length) { st.pic = null; return; }
  const kk = P[0].kk, on = rows.filter((r) => r.pic && r.pic.kk === kk && r.pic.mode === P[0].mode), at = (r) => [Math.round((r.p - rows[0].p) * kk), Math.round((r.q - rows[0].q) * 0.5 * kk)];
  let l = 0, u = 0, e = 0, d = 0; for (const r of on) { const [x, y] = at(r), q = r.pic; l = Math.max(l, q.l - x); u = Math.max(u, q.u - y); e = Math.max(e, x + q.c.width - q.l); d = Math.max(d, y + q.c.height - q.u); }
  let p = st.pic; if (!p || p.c.width !== l + e || p.c.height !== u + d) { const c = p ? p.c : document.createElement('canvas'); c.width = l + e; c.height = u + d; p = st.pic = { c, g: c.getContext('2d') }; } else p.g.clearRect(0, 0, l + e, u + d);
  Object.assign(p, { l, u, kk }); for (const r of [...on].sort((a, b) => at(a)[1] - at(b)[1] || a.i - b.i)) { const [x, y] = at(r); p.g.drawImage(r.pic.c, l + x - r.pic.l, u + y - r.pic.u); }
}

// ---- things of wood and cloth ------------------------------------------------------------------------------------------------------------------------------
export const rect = (l, w, L, W) => [[l - L, w - W], [l + L, w - W], [l + L, w + W], [l - L, w + W]];
export function mug(s, l, w, z) { s.box(l - 0.05, l + 0.05, w - 0.05, w + 0.05, z, z + 0.13, [232, 182, 66]); s.box(l - 0.05, l + 0.05, w - 0.05, w + 0.05, z + 0.13, z + 0.17, [255, 252, 240]); }
const plate = (s, l, w, z) => { s.dot(l, w, z, 0.12, [246, 246, 242], 1, 0.5); s.line([[l - 0.07, w, z + 0.03], [l + 0.06, w + 0.02, z + 0.03]], [150, 84, 44], 0.05); };

/** The beer tent: white cloth over 14 by 8 metres, open to the front, with a counter, barrels and lamps. */
export const TENT = { L: 7, W: 4, EAVE: 3.2, TOP: 5.1 };
export function drawTent(g, x, y, k, mode) {
  lay(g, picture('tent', k, mode, [9, 8.4, 10.5, 3.2], (q, cx, cy, kk) => {
    const s = pen(q, cx, cy, kk, mode), { L, W, EAVE: E, TOP: T } = TENT, lit = mode === 'night' ? 2.1 : 1, white = [244, 241, 232], blue = [58, 108, 176];
    s.shade(rect(0, 0, L, W), 3.6);
    s.face([[-L, -W, 0.02], [L, -W, 0.02], [L, W, 0.02], [-L, W, 0.02]], [0, 0, 1], [150, 122, 84], 0.8 * lit);     // boards
    s.face([[-L, -W + 0.05, 0], [L, -W + 0.05, 0], [L, -W + 0.05, E], [-L, -W + 0.05, E]], [0, 1, 0], [206, 196, 172], 0.7 * lit);
    for (const l of [-5.4, -4.5, -3.6, 3.7, 4.6, 5.5]) { s.tub(l, -2.6, 0, 0.92, 0.32, 0.32, [146, 96, 54], [176, 126, 78]); s.tub(l, -2.6, 0.3, 0.36, 0.34, 0.34, [92, 92, 98]); }
    for (let i = 0; i < 4; i++) { const c = [[112, 152, 206], [246, 246, 242], [196, 62, 54], [246, 246, 242]][i]; joints(POSE.stand, -2.6 + i * 1.7 + 0.5, 2.3, 1.57, 1, body); q.save(); paintBody(q, body, s.X(0, 0), s.Y(0, 0, 0), kk, { shirt: c, trousers: [52, 50, 58], hair: HAIR[(i * 2 + 1) % 7], apron: [240, 238, 230] }, mode, 1); q.restore(); }
    s.box(-4.6, 4.6, 2.8, 3.3, 0, 1.02, [150, 108, 66], [196, 152, 98]); for (let i = 0; i < 8; i++) s.line([[-4.3 + i * 1.2, 3.31, 0.1], [-4.3 + i * 1.2, 3.31, 0.95]], [120, 84, 50], 0.04);
    s.box(-0.5, 0.5, 2.9, 3.15, 1.02, 1.42, [196, 164, 72]); for (const l of [-0.3, 0, 0.3]) s.line([[l, 3.18, 1.36], [l, 3.26, 1.24]], [240, 236, 220], 0.05);
    for (let i = 0; i < 12; i++) if (i < 5 || i > 6) mug(s, -4 + i * 0.7, 2.95 + (i % 3) * 0.1, 1.02);
    for (const e of [-1, 1]) { s.cloth([[L * e, W, 0], [L * e, -W, 0], [L * e, -W, E], [L * e, W, E]], [e, 0, 0], white, 0.92 * lit); s.cloth([[L * e, W, E], [L * e, -W, E], [L * e, 0, T]], [e, 0, 0], white, 0.96 * lit); }
    for (const l of [-L, -L / 3, L / 3, L]) s.line([[l, W, 0], [l, W, E]], [236, 232, 220], 0.12, lit);
    const N = 14; for (const e of [-1, 1]) for (let i = 0; i < N; i++) {
      const a = -L - 0.25 + ((2 * L + 0.5) * i) / N, b = -L - 0.25 + ((2 * L + 0.5) * (i + 1)) / N, n = [0, (T - E) * e, W], c = i % 2 ? white : blue, z0 = E - 0.1, w0 = W + 0.3;
      s.face([[a, w0 * e, z0], [b, w0 * e, z0], [b, 0, T], [a, 0, T]], n, c, lit); const m = (a + b) / 2, p = [[a, w0 * e, z0], [b, w0 * e, z0]]; for (let j = 6; j >= 0; j--) { const t = j / 6; p.push([a + (b - a) * t, w0 * e, z0 - 0.22 - 0.16 * Math.sin(t * 3.1416)]); } s.face(p, [0, e, 0], c, lit); void m;
    }
    s.line([[-L - 0.25, 0, T], [L + 0.25, 0, T]], [250, 248, 240], 0.08, lit);
  }), x, y, k);
  if (mode !== 'day') for (let i = 0; i < 5; i++) blitGlow(g, x + (-5 + i * 2.5) * k, y + (3.4 * 0.5 - 2.3 * RISE) * k, 1.5 * k, '255,206,120', mode === 'night' ? 0.6 : 0.25);
}

/** A long table with two benches; `no` changes what stands on it. Lies along the picture, `a` turns it. */
export function drawTable(g, x, y, k, mode, no, a = 0) {
  lay(g, picture(`bench${no % 4}${a}`, k, mode, [2.2, 1.9, 2.4, 1.6], (q, cx, cy, kk) => {
    const s = pen(q, cx, cy, kk, mode, a), r = mulberry32(77 + no); s.shade(rect(0, 0, 1.1, 0.26), 0.7);
    s.box(-1.1, 1.1, -0.72, -0.46, 0.4, 0.45, [206, 150, 72]); for (const l of [-0.8, 0.8]) s.box(l - 0.03, l + 0.03, -0.66, -0.52, 0, 0.4, [70, 104, 76]);
    for (const l of [-0.85, 0.85]) { s.line([[l, -0.2, 0], [l, 0.2, 0.7]], [70, 104, 76], 0.05); s.line([[l, 0.2, 0], [l, -0.2, 0.7]], [70, 104, 76], 0.05); }
    s.box(-1.1, 1.1, -0.27, 0.27, 0.7, 0.75, [220, 166, 84]); for (let i = 0; i < 5; i++) { const l = -0.85 + i * 0.42 + r() * 0.1; if (r() < 0.6) mug(s, l, -0.12 + r() * 0.24, 0.75); else plate(s, l, -0.08 + r() * 0.2, 0.76); }
    for (const l of [-0.8, 0.8]) s.box(l - 0.03, l + 0.03, 0.52, 0.66, 0, 0.4, [70, 104, 76]); s.box(-1.1, 1.1, 0.46, 0.72, 0.4, 0.45, [206, 150, 72]);
  }), x, y, k);
}

/** The grill: half a barrel full of embers under a grate, sausages on it, and a table with bread. */
export function drawGrill(g, x, y, k, mode, t) {
  lay(g, picture('grill', k, mode, [3.4, 2, 3.6, 1.6], (q, cx, cy, kk) => {
    const s = pen(q, cx, cy, kk, mode); s.shade(rect(-1.1, 0, 1.4, 0.45), 0.8); s.shade(rect(1.9, 0, 0.9, 0.4), 0.8);
    for (const l of [-2.3, 0.1]) for (const w of [-0.32, 0.32]) s.line([[l, w, 0], [l, w, 0.7]], [50, 52, 58], 0.06);
    s.box(-2.5, 0.3, -0.45, 0.45, 0.55, 0.86, [58, 60, 68], [206, 92, 44]); for (let i = 0; i < 14; i++) s.line([[-2.42 + i * 0.2, -0.42, 0.9], [-2.42 + i * 0.2, 0.42, 0.9]], [96, 98, 104], 0.03);
    for (let i = 0; i < 18; i++) { const l = -2.3 + (i % 9) * 0.29, w = i < 9 ? -0.18 : 0.18; s.line([[l - 0.02, w - 0.13, 0.95], [l + 0.03, w + 0.12, 0.95]], i % 4 ? [168, 92, 48] : [214, 168, 120], 0.085); }
    s.box(1, 2.8, -0.4, 0.4, 0.72, 0.8, [226, 222, 210]); for (const l of [1.1, 2.7]) s.box(l - 0.03, l + 0.03, 0.3, 0.36, 0, 0.72, DARK); for (let i = 0; i < 9; i++) s.dot(1.25 + (i % 5) * 0.2, i < 5 ? -0.12 : 0.04, 0.86, 0.1, [206, 150, 84], 1, 0.7); s.tub(2.5, 0.05, 0.8, 1.0, 0.09, 0.07, [226, 186, 50]);
  }), x, y, k);
  const on = 0.5 + 0.2 * Math.sin(t * 3.1) + 0.1 * Math.sin(t * 7.7); blitGlow(g, x - 1.1 * k, y - 0.9 * k, 1.7 * k, '255,120,50', (mode === 'night' ? 0.7 : 0.2) * on, 0.7 * k);
}

/** The table of the judges at the edge of a ring: sheets of paper, a bell to end a bout. */
export function drawJudges(g, x, y, k, mode) {
  lay(g, picture('judges', k, mode, [1.4, 1.6, 1.6, 0.8], (q, cx, cy, kk) => {
    const s = pen(q, cx, cy, kk, mode), b = bookOf(kk, mode); s.shade(rect(0, 0.1, 0.8, 0.3), 0.7);
    for (const [l, look] of [[-0.42, JUDGE], [0.42, JUDGE]]) { s.box(l - 0.2, l + 0.2, -0.62, -0.3, 0.38, 0.43, WOOD); place(q, b, look, l < 0 ? SIT.ahead : SIT.right, wayOf(1.57), s.X(l, 0), s.Y(l, -0.42, 0.02), 1); }
    s.box(-0.85, 0.85, -0.05, 0.5, 0.66, 0.72, [214, 176, 122]); for (const l of [-0.75, 0.75]) s.box(l - 0.04, l + 0.04, 0.38, 0.46, 0, 0.66, DARK); s.face([[-0.85, 0.5, 0.2], [0.85, 0.5, 0.2], [0.85, 0.5, 0.72], [-0.85, 0.5, 0.72]], [0, 1, 0], [196, 44, 44]);
    q.fillStyle = tone([250, 250, 250], mode); const X = s.X(0, 0), Y = s.Y(0, 0.5, 0.45); q.fillRect(X - 0.13 * kk, Y - 0.045 * kk, 0.26 * kk, 0.09 * kk); q.fillRect(X - 0.045 * kk, Y - 0.13 * kk, 0.09 * kk, 0.26 * kk);
    for (const l of [-0.5, 0.35]) s.face([[l, 0.08, 0.73], [l + 0.26, 0.05, 0.73], [l + 0.28, 0.36, 0.73], [l + 0.02, 0.38, 0.73]], [0, 0, 1], [252, 252, 250]);
  }), x, y, k);
}
/** The bench where the next ones wait, `n` wrestlers on it. */
export function drawWaiting(g, x, y, k, mode, a, n, no) {
  lay(g, picture(`waiting${no % 5}${n}${wayOf(a)}`, k, mode, [2.6, 2.4, 2.8, 1.7], (q, cx, cy, kk) => {
    const s = pen(q, cx, cy, kk, mode, a - TAU / 4), b = bookOf(kk, mode), sa = -Math.cos(a), order = Array.from({ length: n }, (_, i) => (sa < 0 ? n - 1 - i : i)); s.shade(rect(0, 0, n * 0.32, 0.2), 0.5);
    s.box(-n * 0.33, n * 0.33, -0.2, 0.14, 0.4, 0.46, WOOD, [208, 172, 122]); for (const l of [-n * 0.28, n * 0.28]) s.box(l - 0.04, l + 0.04, -0.12, 0.08, 0, 0.4, DARK);
    for (const i of order) { const l = (i - (n - 1) / 2) * 0.64; place(q, b, WRESTLER + ((i * 3 + no) % 8), [SIT.ahead, SIT.left, SIT.right, SIT.ahead, SIT.chat][(i * 2 + no) % 5], wayOf(a), s.X(l, 0), s.Y(l, 0, 0), 1); }
  }), x, y, k);
}

/** The table with prizes: cowbells on broad straps, a carved chest, a churn, cheese, a clock. */
export function drawPrizes(g, x, y, k, mode) {
  lay(g, picture('prizes', k, mode, [4, 4.4, 4.4, 1.8], (q, cx, cy, kk) => {
    const s = pen(q, cx, cy, kk, mode); s.shade(rect(0, 0, 3.2, 0.8), 2.4);
    for (const l of [-3.2, 3.2]) s.line([[l, -0.8, 0], [l, -0.8, 2.9]], WOOD, 0.1); s.line([[-3.2, -0.8, 2.3], [3.2, -0.8, 2.3]], WOOD, 0.1);
    for (let i = 0; i < 6; i++) { const l = -2.6 + i * 1.04, big = 0.22 + 0.05 * ((i * 3) % 4); s.line([[l - big * 0.7, -0.8, 1.55], [l - big * 0.75, -0.8, 2.25]], i % 2 ? [150, 44, 38] : [40, 38, 44], 0.12); s.line([[l + big * 0.7, -0.8, 1.55], [l + big * 0.75, -0.8, 2.25]], i % 2 ? [150, 44, 38] : [40, 38, 44], 0.12); s.tub(l, -0.8, 1.05, 1.55, big, big * 0.72, [206, 162, 78], [226, 190, 106]); s.dot(l, -0.78, 1.0, 0.06, [92, 80, 70]); }
    s.face([[-3.3, 0.62, 0.05], [3.3, 0.62, 0.05], [3.3, 0.62, 0.82], [-3.3, 0.62, 0.82]], [0, 1, 0], [246, 244, 238]); for (let i = 0; i < 9; i++) s.face([[-3.3 + i * 0.75, 0.62, 0.05], [-2.93 + i * 0.75, 0.62, 0.05], [-2.93 + i * 0.75, 0.62, 0.82], [-3.3 + i * 0.75, 0.62, 0.82]].map((p) => [Math.min(3.3, p[0]), p[1], p[2]]), [0, 1, 0], [58, 108, 176]);
    s.face([[-3.3, -0.4, 0.82], [3.3, -0.4, 0.82], [3.3, 0.62, 0.82], [-3.3, 0.62, 0.82]], [0, 0, 1], [250, 248, 242]);
    s.box(-2.9, -1.7, -0.3, 0.3, 0.82, 1.4, [162, 92, 48], [184, 116, 66]); for (const l of [-2.6, -2.0]) s.dot(l, 0.31, 1.1, 0.13, [226, 190, 96]);
    s.tub(-1.1, 0.05, 0.82, 1.42, 0.2, 0.15, [198, 156, 104]); s.line([[-1.1, 0.05, 1.42], [-1.1, 0.05, 1.8]], WOOD, 0.06);
    for (const [l, z] of [[-0.25, 0.82], [-0.25, 1.0], [0.4, 0.82]]) s.tub(l, 0.1, z, z + 0.17, 0.3, 0.3, [222, 168, 72], [238, 200, 118]);
    s.box(1.05, 1.45, -0.05, 0.2, 0.82, 1.6, [120, 72, 42]); s.dot(1.25, 0.22, 1.36, 0.15, [250, 246, 232]); s.line([[1.25, 0.22, 1.36], [1.25, 0.22, 1.47]], [40, 36, 36], 0.025); s.line([[1.25, 0.22, 1.36], [1.33, 0.22, 1.36]], [40, 36, 36], 0.025);
    for (let i = 0; i < 9; i++) s.dot(2.1 + (i % 3) * 0.2, 0.1 + 0.05 * (i % 2), 1.0 + Math.floor(i / 3) * 0.13, 0.12, [[214, 52, 58], [250, 214, 80], [244, 244, 250], [96, 148, 78]][i % 4]); s.tub(2.3, 0.1, 0.82, 1.0, 0.13, 0.18, [96, 120, 170]);
  }), x, y, k);
}

/** A trough of a hollowed trunk with fresh water, where they wash off the sawdust. */
export function drawTrough(g, x, y, k, mode, t) {
  lay(g, picture('trough', k, mode, [2, 2.4, 2.4, 1], (q, cx, cy, kk) => { const s = pen(q, cx, cy, kk, mode); s.shade(rect(0, 0, 1.5, 0.35), 0.8); s.box(-1.5, 1.5, -0.36, 0.36, 0.1, 0.7, [140, 104, 70], [168, 130, 90]); s.face([[-1.38, -0.26, 0.7], [1.38, -0.26, 0.7], [1.38, 0.26, 0.7], [-1.38, 0.26, 0.7]], [0, 0, 1], [92, 158, 190]); s.box(-1.75, -1.55, -0.1, 0.1, 0, 1.5, [122, 90, 60]); s.line([[-1.6, 0, 1.25], [-1.1, 0, 1.2]], [96, 98, 104], 0.07); }), x, y, k);
  if (k > 6) { g.strokeStyle = mode === 'night' ? 'rgba(150,180,210,0.7)' : 'rgba(226,244,252,0.9)'; g.lineWidth = Math.max(0.6, 0.05 * k); g.beginPath(); g.moveTo(x - 1.1 * k, y - 1.2 * k); g.quadraticCurveTo(x - (1.0 - 0.02 * Math.sin(t * 9)) * k, y - 1.1 * k, x - 0.98 * k, y - 0.72 * k); g.stroke(); const f = (t * 0.9) % 1, was = g.globalAlpha; g.globalAlpha = was * 0.6 * (1 - f); g.beginPath(); g.ellipse(x - 0.95 * k, y - 0.7 * k, (0.08 + 0.3 * f) * k, (0.03 + 0.1 * f) * k, 0, 0, TAU); g.stroke(); g.globalAlpha = was; }
}

/** Bicycles leaning on a rail, side by side. */
export function drawBikes(g, x, y, k, mode, n) {
  lay(g, picture(`bikes${n}`, k, mode, [n * 0.4 + 1.2, 1.6, n * 0.4 + 1.6, 1.4], (q, cx, cy, kk) => {
    const s = pen(q, cx, cy, kk, mode), r = mulberry32(0xb1c), F = [[196, 52, 48], [50, 92, 160], [40, 42, 50], [230, 230, 226], [62, 128, 92], [226, 158, 48], [120, 160, 200]]; s.line([[-n * 0.4, 0.5, 0.8], [n * 0.4, 0.5, 0.8]], WOOD, 0.08);
    for (let i = 0; i <= 3; i++) { const l = -n * 0.4 + (i / 3) * n * 0.8; s.line([[l, 0.5, 0], [l, 0.5, 0.8]], DARK, 0.09); }
    for (let i = 0; i < n; i++) {
      const l = (i - (n - 1) / 2) * 0.8 + (r() - 0.5) * 0.12, c = F[Math.floor(r() * 7)], lean = 0.08, at = (w, z) => [l + lean * z, w, z], wheel = (w) => { const p = Array.from({ length: 17 }, (_, j) => at(w + Math.cos((j / 16) * TAU) * 0.33, 0.33 + Math.sin((j / 16) * TAU) * 0.33)); s.line(p, [34, 34, 38], 0.05); s.line([[...at(w, 0.05)], [...at(w, 0.62)]], [170, 174, 180], 0.015); };
      s.line([[l + 0.1, -0.5, 0.01], [l + 0.45, -0.6, 0.01], [l + 0.45, 0.4, 0.01]], [60, 92, 44], 0.05, 0.8); wheel(-0.52); wheel(0.5);
      s.line([at(-0.52, 0.33), at(-0.05, 0.3), at(0.4, 0.78), at(-0.2, 0.8), at(-0.05, 0.3)], c, 0.055); s.line([at(-0.52, 0.33), at(-0.2, 0.8)], c, 0.045); s.line([at(0.5, 0.33), at(0.36, 0.98)], c, 0.05); s.line([[l - 0.18, 0.4, 0.98], [l + 0.34, 0.4, 0.98]], [40, 40, 44], 0.05); s.line([at(-0.34, 0.9), at(-0.1, 0.92)], [40, 34, 32], 0.09);
    }
  }), x, y, k);
}

// ---- flags -------------------------------------------------------------------------------------------------------------------------------------------------
const cloths = new Map();
/** The cloth of a flag, square: Switzerland, the canton of Zürich, Kilchberg. */
function clothOf(kind, mode) {
  const id = `${kind}|${mode}`; let c = cloths.get(id); if (c) return c;
  const n = 112; c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'), col = (r) => tone(r, mode);
  if (kind === 'swiss') {
    g.fillStyle = col([218, 36, 34]); g.fillRect(0, 0, n, n);
    g.fillStyle = col([252, 252, 250]); g.fillRect(n * 0.406, n * 0.188, n * 0.188, n * 0.624); g.fillRect(n * 0.188, n * 0.406, n * 0.624, n * 0.188);
    g.strokeStyle = col([174, 24, 24]);
  } else if (kind === 'zurich') {
    g.fillStyle = col([250, 250, 248]); g.fillRect(0, 0, n, n);
    g.fillStyle = col([28, 102, 186]); g.beginPath(); g.moveTo(0, 0); g.lineTo(n, n); g.lineTo(0, n); g.closePath(); g.fill();
    g.strokeStyle = col([196, 206, 218]);
  } else {
    g.fillStyle = col([26, 95, 182]); g.fillRect(0, 0, n, n); const m = n / 2;
    for (let i = 0; i < 4; i++) {
      const a = (i * TAU) / 4, x = m + Math.cos(a) * n * 0.205, y = m + Math.sin(a) * n * 0.205;
      g.fillStyle = col([168, 182, 202]); g.beginPath(); g.arc(x + n * 0.008, y + n * 0.012, n * 0.168, 0, TAU); g.fill();
      g.fillStyle = col([248, 250, 252]); g.beginPath(); g.arc(x - n * 0.004, y - n * 0.006, n * 0.152, 0, TAU); g.fill();
    }
    g.strokeStyle = col([168, 182, 202]); g.lineWidth = n * 0.016;
    for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { g.beginPath(); g.moveTo(m + sx * n * 0.095, m + sy * n * 0.095); g.lineTo(m + sx * n * 0.155, m + sy * n * 0.155); g.stroke(); }
    g.fillStyle = col([176, 114, 18]); g.beginPath(); g.arc(m, m, n * 0.116, 0, TAU); g.fill();
    g.fillStyle = col([246, 202, 52]); g.beginPath(); g.arc(m - n * 0.006, m - n * 0.006, n * 0.096, 0, TAU); g.fill();
    g.fillStyle = col([255, 244, 174]); g.beginPath(); g.arc(m - n * 0.032, m - n * 0.032, n * 0.032, 0, TAU); g.fill();
    g.strokeStyle = col([18, 66, 134]);
  }
  // Subtle stitched hem border & canvas hoist sleeve
  g.lineWidth = n * 0.025; g.strokeRect(n * 0.012, n * 0.012, n * 0.976, n * 0.976);
  g.fillStyle = col([236, 232, 222]); g.fillRect(0, 0, n * 0.032, n);
  cloths.set(id, c); return c;
}
/** Cloth waving from (x, y), its upper corner at the pole: strips of the picture with dual-harmonic ripple and fold shading. */
export function drawCloth(g, x, y, size, kind, mode, t, wind = 1, dir = 1) {
  const c = clothOf(kind, mode), n = size > 60 ? 20 : size > 22 ? 15 : 8, w = size / n, sw = c.width / n; g.imageSmoothingEnabled = true;
  let px = x, py = y;
  for (let i = 0; i < n; i++) {
    const f = (i + 1) / n, ph = t * 4.6 * (0.8 + 0.2 * wind) - f * 6.4;
    const a = (Math.sin(ph) + 0.22 * Math.sin(ph * 1.9 + 0.8)) * f;
    const up = a * size * 0.072 * wind + f * f * size * 0.13 * (1.35 - wind), wide = w * (0.95 - 0.1 * Math.abs(Math.cos(ph)));
    g.drawImage(c, i * sw, 0, sw, c.height, dir > 0 ? px : px - wide - 0.4, y + up, wide + 0.4, size);
    const l = Math.cos(ph) * f;
    if (Math.abs(l) > 0.09) { g.fillStyle = l > 0 ? `rgba(255,255,255,${(0.20 * l).toFixed(2)})` : `rgba(10,14,40,${(-0.24 * l).toFixed(2)})`; g.fillRect(dir > 0 ? px : px - wide, y + up, wide + 0.3, size); }
    px += dir * wide; py = y + up;
  }
  return py;
}
export function drawFlagpole(g, x, y, k, kind, mode, t, wind, high = 9, size = 2.3) {
  const top = y - high * RISE * k; g.lineCap = 'round';
  if (mode !== 'night') { g.strokeStyle = 'rgba(18,24,46,0.24)'; g.lineWidth = Math.max(0.7, 0.12 * k); g.beginPath(); g.moveTo(x, y); g.lineTo(x + 0.4 * high * k, y - 0.497 * high * k); g.stroke(); }
  // Ground collar base
  g.fillStyle = tone([112, 118, 128], mode); g.beginPath(); g.ellipse(x, y + 0.02 * k, Math.max(1.2, 0.28 * k), Math.max(0.7, 0.14 * k), 0, 0, TAU); g.fill();
  // Tapered aluminium pole + highlight + halyard rope
  g.strokeStyle = tone([166, 174, 186], mode); g.lineWidth = Math.max(0.9, 0.14 * k); g.beginPath(); g.moveTo(x, y); g.lineTo(x, top); g.stroke();
  g.strokeStyle = tone([246, 248, 252], mode); g.lineWidth = Math.max(0.5, 0.055 * k); g.beginPath(); g.moveTo(x - 0.025 * k, y); g.lineTo(x - 0.02 * k, top); g.stroke();
  if (k > 2.2) { g.strokeStyle = tone([228, 224, 212], mode); g.lineWidth = Math.max(0.45, 0.025 * k); g.beginPath(); g.moveTo(x + 0.07 * k, top + 0.2 * k); g.lineTo(x + 0.09 * k, y - high * 0.22 * RISE * k); g.stroke(); }
  // Highlighted 3D brass finial sphere
  const fr = Math.max(0.9, 0.15 * k);
  g.fillStyle = tone([196, 144, 38], mode); g.beginPath(); g.arc(x, top - 0.10 * k, fr, 0, TAU); g.fill();
  g.fillStyle = tone([255, 240, 168], mode); g.beginPath(); g.arc(x - fr * 0.3, top - 0.10 * k - fr * 0.28, fr * 0.44, 0, TAU); g.fill();
  drawCloth(g, x + 0.06 * k, top + 0.15 * k, size * k, kind, mode, t, wind);
}

// ---- people with a task ------------------------------------------------------------------------------------------------------------------------------------
const HERD = { shirt: [38, 44, 74], sleeve: [246, 246, 242], trousers: [44, 42, 52], hair: HAIR[1], hat: [40, 38, 44], bare: false }, HELPER = { shirt: [196, 62, 54], trousers: [62, 80, 112], hair: HAIR[2], hat: [226, 204, 150] };
export const FOLK = { herd: HERD, helper: HELPER, cook: { shirt: [246, 246, 242], trousers: [70, 74, 86], hair: HAIR[0], hat: [250, 250, 250], apron: [246, 246, 242] }, judge: LOOKS[JUDGE], bearer: { ...HERD, hat: [196, 44, 44] }, handler: { shirt: [112, 152, 206], trousers: [52, 50, 58], hair: HAIR[0], hat: [226, 204, 150] } };
const solo = [{ o: null, x: 0, y: 0 }];
/** One person from joints, with the shadow. */
export function drawPerson(g, o, x, y, k, look, mode, m = 1) { solo[0].o = o; solo[0].x = x; solo[0].y = y; paintShade(g, solo, k, mode, m); paintBody(g, o, x, y, k, look, mode, m); }

const HORN = Float32Array.from([0, 0, 0.69, 0, -0.04, 0, 0.1, 0.42, 0.05, 1.14, 0.3, -0.06, 1.22, 0.1, 0.13, 0.06, -0.06, -0.14, 0.06, 0]);
/** Somebody playing the alphorn towards the viewer: the horn rests on the ground three metres in front. */
export function drawAlphorn(g, x, y, k, mode, a, t, plays, no) {
  const P = HORN; P[4] = -0.04 + (plays ? 0.03 * Math.sin(t * 1.3 + no) : 0); posed(P, 0, 0, a, 1.05, body); const s = pen(g, x, y, k, mode, a), f = (d, z) => [d, 0, z];
  const wood = [f(0.2, 1.38), f(0.8, 1.06), f(1.6, 0.66), f(2.4, 0.3), f(2.9, 0.12), f(3.15, 0.1), f(3.36, 0.2), f(3.48, 0.38)];
  if (mode !== 'night') { g.strokeStyle = 'rgba(18,24,46,0.24)'; g.lineWidth = 0.1 * k; g.lineCap = 'round'; g.beginPath(); for (const [i, p] of wood.entries()) { const px = s.X(p[0], 0) + p[2] * 0.4 * k, py = s.Y(p[0], 0, 0) - p[2] * 0.497 * k; if (i) g.lineTo(px, py); else g.moveTo(px, py); } g.stroke(); }
  drawPerson(g, body, x, y, k, HERD, mode, 1.05);
  const T = [0.055, 0.07, 0.085, 0.1, 0.12, 0.15, 0.19]; for (const [c, q, d] of [[[150, 104, 58], 1, 0], [[214, 170, 110], 0.55, -0.02]]) for (let i = 0; i < 7; i++) s.line([wood[i], wood[i + 1]].map((p) => [p[0], p[1], p[2] - d]), c, T[i] * q);
  const e = wood[7]; s.dot(e[0] + 0.03, 0, e[2] + 0.04, 0.16, [196, 148, 88], 1, 0.8); s.dot(e[0] + 0.05, 0, e[2] + 0.05, 0.11, [70, 44, 28], 1, 0.8);
  for (const i of [1, 2, 3]) s.dot(wood[i][0], 0, wood[i][2], T[i] * 0.72, [96, 62, 36]);
}

/**
 * What the flag thrower does `t` seconds after the beginning: swings the flag round, throws it up, catches it. Gives { up: metres above the hand, turn: how the flag is
 * turned, wide: how much one sees of it from the front, hand: [forward, side, up] }.
 */
export function flagAt(t) {
  const L = 7.2, n = Math.floor(t / L), x = t - n * L, big = 0.55 + 0.45 * part(n, 5, 3), fly = 2 * Math.sqrt((2 * big * 4.6) / 9.81), from = 3.4, d = x - from, o = { up: 0, turn: 0, wide: 1, flies: false, hand: null };
  if (d > 0 && d < fly) { o.flies = true; o.up = (9.81 / 2) * d * (fly - d); o.turn = -0.5 + (d / fly) * TAU * (part(n, 1, 3) < 0.5 ? 1 : 2) * (n % 2 ? 1 : -1); o.wide = 0.35 + 0.65 * Math.abs(Math.cos((d / fly) * TAU * 1.5)); o.hand = [0.18, 0.24, 1.35 + 0.5 * Math.max(0, 1 - d * 2, 1 - (fly - d) * 2.2)]; } else {
    const q = d <= 0 ? x : x - from - fly, e = d <= 0 ? Math.min(1, (from - x) / 0.5) : Math.min(1, q / 0.6), w = q * 3.3; o.turn = -0.5 + 1.15 * Math.sin(w) * e; o.wide = 1 - 0.45 * (0.5 + 0.5 * Math.cos(w * 2)) * e; o.hand = [0.2 + 0.12 * Math.cos(w) * e, 0.24 + 0.3 * Math.sin(w) * e, 1.35 - 0.2 * Math.cos(w * 2) * e + (d <= 0 && d > -0.35 ? -0.35 * Math.sin(((d + 0.35) / 0.35) * 3.14) : 0)];
  }
  return o;
}
const SWING = POSE.stand.slice();
export function drawThrower(g, x, y, k, mode, a, t) {
  const f = flagAt(t), P = SWING; P[0] = 0; P[2] = 0.69; P[4] = f.flies ? -0.1 : 0.05; P[6] = f.flies ? 0.35 : 0; P[7] = f.hand[0]; P[8] = f.hand[1]; P[9] = f.hand[2]; P[10] = 0.02; P[11] = -0.32; P[12] = 0.78; P[13] = 0.06; P[14] = 0.16; P[16] = -0.06; P[17] = -0.16;
  posed(P, 0, 0, a, 1.05, body); const hx = x + body[15] * k, hy = y + (body[16] * 0.5 - body[17] * RISE) * k, z = 1.25 * k, size = z, fy = hy - f.up * RISE * k;
  if (f.flies && mode !== 'night') { g.fillStyle = 'rgba(18,24,46,0.2)'; const h = f.up + 2; g.beginPath(); g.ellipse(x + h * 0.4 * k, y - h * 0.497 * k, 0.5 * k, 0.28 * k, -0.5, 0, TAU); g.fill(); }
  const flag = () => {
    g.save(); g.translate(hx, fy); g.rotate(f.turn); g.strokeStyle = tone([236, 226, 200], mode); g.lineWidth = Math.max(0.7, 0.05 * k); g.lineCap = 'round'; g.beginPath(); g.moveTo(0, 0.12 * k); g.lineTo(0, -size * 1.32); g.stroke();
    g.scale(f.wide, 1); drawCloth(g, 0, -size * 1.32, size, 'swiss', mode, t * 1.4, 1); g.restore();
  };
  const before = body[16] > body[1]; if (!before) flag(); drawPerson(g, body, x, y, k, FOLK.bearer, mode, 1.05); if (before) flag();
  return f;
}

/** The bull: heavy, dark brown, a wreath of flowers round the neck and one on the brow, a rope at the ring in its nose. */
export function bull(phase, step, tail, nod = 0) {
  const c = [112, 74, 50], d = [62, 42, 34], light = [226, 210, 184], P = [], hf = 1.22, hz = 1.12 + nod, nf = 0.86, nz = 1.16, F = [[222, 48, 60], [252, 252, 248], [252, 206, 64], [82, 140, 70], [236, 122, 164], [82, 140, 70], [96, 128, 214]];
  for (let i = 0; i < 4; i++) { const f = i < 2 ? 0.6 : -0.66, s = i % 2 ? 0.22 : -0.22, a = phase + (i === 0 || i === 3 ? 0 : Math.PI); P.push([d, [[f, s, 0.74, 0.125], [f + Math.sin(a) * step * 0.4, s, 0.38, 0.085], [f + Math.sin(a) * step, s, Math.max(0, Math.cos(a)) * step * 0.35 + 0.07, 0.085]], -0.02]); }
  P.push([c, [[-0.84, 0, 1.1, 0.3], [-0.3, 0, 1.04, 0.41], [0.25, 0, 1.08, 0.43], [0.66, 0, 1.2, 0.36]]], [c, [[0.5, 0, 1.44, 0.2], [0.84, 0, 1.36, 0.22]], 0.02], [d, [[-1.12, 0, 1.2, 0.045], [-1.18, tail * 0.5, 0.8, 0.035], [-1.17, tail, 0.42, 0.065]], 0.01]);
  P.push([c, [[0.74, 0, 1.2, 0.33], [hf - 0.1, 0, hz + 0.02, 0.22]], 0.05], [d, [[hf, 0, hz + 0.02, 0.2], [hf + 0.24, 0, hz - 0.17, 0.14]], 0.1], [light, [[hf + 0.33, 0, hz - 0.21, 0.115]], 0.14], [[214, 178, 70], [[hf + 0.44, 0, hz - 0.28, 0.035]], 0.2]);
  for (const e of [-1, 1]) P.push([[240, 234, 218], [[hf - 0.04, 0.14 * e, hz + 0.18, 0.05], [hf + 0.02, 0.3 * e, hz + 0.24, 0.036], [hf + 0.12, 0.34 * e, hz + 0.34, 0.02]], 0.12], [d, [[hf - 0.1, 0.18 * e, hz + 0.08, 0.06], [hf - 0.14, 0.34 * e, hz + 0.02, 0.045]], 0.06]);
  for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU; P.push([F[(i * 3) % 7], [[nf + 0.1 - 0.12 * Math.cos(a), 0.43 * Math.sin(a), nz - 0.04 + 0.45 * Math.cos(a), 0.105]], 0.1 + (Math.cos(a) < -0.2 ? 0.05 : 0)]); }
  for (let i = 0; i < 5; i++) P.push([F[(i * 2) % 7], [[hf - 0.02, (i - 2) * 0.09, hz + 0.27 + 0.03 * (i % 2), 0.075]], 0.16]);
  return P;
}
export function drawBull(g, x, y, k, mode, a, way, v, t) { const q = Math.min(1, v / 0.8), n = Math.sin(t * 0.7) * 0.06 - 0.02; drawParts(g, bull((way / 0.95) * Math.PI, 0.24 * q, 0.22 * Math.sin(t * 1.9), q ? 0.03 * Math.sin((way / 0.475) * Math.PI) : n), x, y, Math.cos(a), Math.sin(a) * 0.5, Math.max(k, 3), mode, [1.05, 0.62]); }

/** A small cloud of sawdust that flies up and settles: `f` 0..1. */
export function drawDust(g, x, y, k, f, mode, seed, big = 1) {
  if (f <= 0 || f >= 1) return; const was = g.globalAlpha, out = 1 - (1 - f) * (1 - f); g.fillStyle = tone([240, 218, 160], mode);
  for (let i = 0; i < 9; i++) { const a = part(i, seed, 7) * TAU, d = (0.2 + 0.9 * part(i, seed, 8)) * big * out, up = part(i, seed, 9) * 0.55 * big * Math.sin(f * 3.14); g.globalAlpha = was * 0.55 * (1 - f); g.beginPath(); g.ellipse(x + Math.cos(a) * d * k, y + (Math.sin(a) * d * 0.5 - up) * k, (0.07 + 0.17 * out) * big * k, (0.05 + 0.11 * out) * big * k, 0, 0, TAU); g.fill(); }
  g.globalAlpha = was;
}

const two = [{ o: newBody(), x: 0, y: 0 }, { o: newBody(), x: 0, y: 0 }, { o: newBody(), x: 0, y: 0 }], RIDE = P0([0, 0, 1.5], [0, 0.02, 0, 0.1], [0.12, 0.42, 2.72], [0.1, -0.46, 2.68], [0.34, 0.14, 1.16], [0.34, -0.14, 1.16]), HANG = P0([0, 0, 0.665], [0, 0.05, 0, 0.1], [0.1, 0.33, 1.68], [0.1, -0.33, 1.68], [0.04, 0.12, 0.06], [-0.04, -0.12, 0.06]), RIDES = RIDE.slice(), WALKS = HANG.slice();
/** The winner on the shoulders of two others, waving. `up`: 0 on the ground .. 1 all the way up. */
export function drawCarried(g, x, y, k, mode, a, way, v, up, t, looks) {
  const step = (way / 0.92) * Math.PI, q = Math.min(1, v / 0.8), bob = 0.02 * q * Math.cos(2 * step), ca = Math.cos(a), sa = Math.sin(a);
  for (const e of [0, 1]) {
    const s = e ? 0.27 : -0.27, c = Math.sin(step + e * 0.4) * q; WALKS.set(HANG); WALKS[2] += bob; WALKS[13] = 0.25 * c; WALKS[15] = 0.06 + 0.09 * q * Math.max(0, Math.cos(step + e * 0.4)); WALKS[16] = -0.25 * c; WALKS[18] = 0.06 + 0.09 * q * Math.max(0, -Math.cos(step + e * 0.4));
    joints(WALKS, -sa * s, ca * s, a, 1.05, two[e].o); two[e].x = x; two[e].y = y;
  }
  for (let i = 0; i < SITS[0].length; i++) RIDES[i] = POSE.stand[i] * (1 - up) + RIDE[i] * up; RIDES[0] = -0.04 * up; RIDES[1] = 0;
  RIDES[2] = 0.665 + (1.5 - 0.665) * up + bob * up; RIDES[7] = 0.12 + 0.05 * Math.sin(t * 5.2); RIDES[8] = 0.42 + 0.12 * Math.sin(t * 5.2) * up; RIDES[10] = 0.1; RIDES[11] = -0.46 + 0.1 * Math.sin(t * 4.3 + 1) * up; for (const i of [13, 16]) RIDES[i] = (i === 13 ? 0.06 : -0.06) * (1 - up) + 0.34 * up;
  joints(RIDES, 0, 0, a, 1.05, two[2].o); two[2].x = x; two[2].y = y;
  paintShade(g, two, k, mode, 1.05); const near = ca > 0 ? 1 : 0;      // the one on his left goes first when he looks to the left
  paintBody(g, two[1 - near].o, x, y, k, looks[1], mode, 1.05); if (up < 0.5) { paintBody(g, two[near].o, x, y, k, looks[2], mode, 1.05); paintBody(g, two[2].o, x, y, k, looks[0], mode, 1.05); } else { paintBody(g, two[2].o, x, y, k, looks[0], mode, 1.05); paintBody(g, two[near].o, x, y, k, looks[2], mode, 1.05); }
}
/** Somebody walking with a flag on a pole held upright. */
export function drawBearer(g, x, y, k, mode, a, way, v, kind, t) {
  walker(0, 0, a, way, v, 1.05, body, { load: 1 }); const hx = x + (body[15] + body[24]) * 0.5 * k, hy = y + ((body[16] + body[25]) * 0.25 - (body[17] + body[26]) * 0.5 * RISE) * k, flag = () => { g.strokeStyle = tone([206, 176, 126], mode); g.lineWidth = Math.max(0.7, 0.05 * k); g.lineCap = 'round'; g.beginPath(); g.moveTo(hx, hy + 0.35 * k); g.lineTo(hx, hy - 2.1 * k); g.stroke(); const d = Math.cos(a) > 0 ? -1 : 1; drawCloth(g, hx, hy - 2.05 * k, 1.2 * k, kind, mode, t, 0.9, d); };
  if (Math.sin(a) < 0) { flag(); drawPerson(g, body, x, y, k, HERD, mode, 1.05); } else { drawPerson(g, body, x, y, k, HERD, mode, 1.05); flag(); }
}
/** Two helpers with a plank between them, or on the way back without. */
export function drawPlank(g, x, y, k, mode, a, way, v, load) {
  const c = Math.cos(a) * 1.3, s = Math.sin(a) * 1.3, far = s > 0 ? -1 : 1;
  const man = (e) => { walker(0, 0, a, way + e * 0.2, v, 1, body, { load: load ? 1 : 0 }); drawPerson(g, body, x + c * e * k, y + s * e * 0.5 * k, k, e > 0 ? HELPER : FOLK.handler, mode, 1); };
  man(far); if (load) { const p = pen(g, x, y, k, mode, a); p.box(-2, 2, -0.16, 0.16, 0.86, 0.92, WOOD, [208, 172, 122]); } man(-far);
}
/** Planks and posts stacked on the grass, `f` 0..1 of all there are. */
export function drawStack(g, x, y, k, mode, f, a = 0) { const n = Math.min(10, Math.ceil(f * 10)); if (n > 0) lay(g, picture(`stack${n}${a}`, k, mode, [3.4, 3, 4.4, 1.6], (q, cx, cy, kk) => { const s = pen(q, cx, cy, kk, mode, a); s.shade(rect(0, 0, 2.6, 0.9), n * 0.13); for (let i = 0; i < n; i++) { const z = 0.05 + i * 0.13; if (i) for (const l of [-1.8, 1.8]) s.box(l - 0.05, l + 0.05, -0.8, 0.8, z - 0.05, z, DARK); for (let j = 0; j < 5; j++) s.box(-2.5 + ((i * 7 + j * 3) % 5) * 0.05, 2.4 + ((i * 3 + j * 5) % 5) * 0.05, -0.85 + j * 0.34, -0.55 + j * 0.34, z, z + 0.08, WOOD, j % 2 ? [208, 172, 122] : [196, 158, 108]); } }), x, y, k); }
/** Somebody drawing the sawdust smooth again with a broad rake. */
export function drawRaker(g, x, y, k, mode, a, way, v, t) {
  walker(0, 0, a, way, v, 1, body, { load: 1 }); const s = Math.sin(t * 2.2) * 0.35, ca = Math.cos(a), sa = Math.sin(a), hx = x + body[15] * k, hy = y + (body[16] * 0.5 - body[17] * RISE) * k, tip = 1.5 + s, X = (l, w) => x + (ca * l - sa * w) * k, Y = (l, w) => y + (sa * l + ca * w) * 0.5 * k;
  const rake = () => { g.lineCap = 'round'; g.strokeStyle = tone([206, 170, 116], mode); g.lineWidth = Math.max(0.7, 0.045 * k); g.beginPath(); g.moveTo(hx - ca * 0.3 * k, hy - 0.2 * k); g.lineTo(X(tip, 0), Y(tip, 0)); g.stroke(); g.lineWidth = Math.max(0.8, 0.08 * k); g.beginPath(); g.moveTo(X(tip, -0.45), Y(tip, -0.45)); g.lineTo(X(tip, 0.45), Y(tip, 0.45)); g.stroke(); };
  if (sa < 0) rake(); drawPerson(g, body, x, y, k, HELPER, mode, 1); if (sa >= 0) rake();
}
export { paintBody, paintShade, walker, newBody, RISE };
