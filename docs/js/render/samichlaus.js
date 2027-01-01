/**
 * Samichlaus, Schmutzli, their donkey and the people they meet, as small models in metres: [ahead, to the right, up].
 *
 * A figure is a list of rounded shapes (a ball that grows or shrinks along a line) and boxes. Each is painted point by point once for a pose, a heading, a size
 * and the side from which the lantern shines, lit by the evening and by the lantern, and kept on a sheet; pictures only take it from there. So a fold of the
 * robe, the fur and the gold catch the warm light on the side where the lantern is, whichever way they walk.
 */
import { SUN } from './solid.js?v=33.14';

const TALL = 1.16, UP = 0.8660254, TOWARDS = 0.5;                        // the camera of the pictures looks down 30 degrees and stretches heights
export const WAYS = 24, STEPS = 12;                                      // headings, and pictures of a double step
const LIGHT = {
  day: { amb: [0.62, 0.66, 0.74], sun: [0.50, 0.46, 0.36] },
  sunset: { amb: [0.52, 0.47, 0.55], sun: [0.50, 0.36, 0.22] },
  night: { amb: [0.36, 0.40, 0.54], sun: [0.13, 0.15, 0.22] },
};
const WARM = [1.18, 0.80, 0.43];                                         // light of the lantern

const GOLD = [232, 184, 74], FUR = [244, 240, 230], RED = [186, 30, 34], DEEP = [150, 20, 28], SKIN = [236, 188, 152], WHITE = [250, 249, 244], BROWN = [92, 65, 44], DARK = [58, 40, 28];
GOLD.shine = 1;
const mix = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
const times = (a, f) => { const c = [a[0] * f, a[1] * f, a[2] * f]; if (a.shine) c.shine = a.shine; return c; };
export const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

// ---- shapes: from `a` to `b`, radius `ra` to `rb`; `c` a colour or a function of the point (ahead, right, up) ----------------------------------------------
const rod = (c, a, b, ra, rb = ra, more = null) => ({ c, a, b, ra, rb, ...more });
const ball = (c, a, r, more = null) => ({ c, a, b: [a[0], a[1], a[2] + 0.001], ra: r, rb: r, ...more });
const thin = { thin: true };
/** A box around `m`: half its length along each of three directions (`x`, `y`, `z`, unit vectors). */
const box = (c, m, half, x = [1, 0, 0], y = [0, 1, 0], z = [0, 0, 1], more = null) => ({ c, m, half, axes: [x, y, z], ...more });
const both = (make) => [make(1), make(-1)];

// ---- painting ------------------------------------------------------------------------------------------------------------------------------------------------
let Z = new Float32Array(0), WHO = new Int16Array(0), NX = Z, NY = Z, ND = Z;
/** Paints the shapes for a heading `a`; `lamp`: direction to the light on the ground and its strength, or null. Gives { data, w, h, x, y }: a picture with the feet at (x, y). */
export function paint(shapes, a, k, mode, lamp = null) {
  const ss = k < 7 ? 3 : 2, q = k * ss, cs = Math.cos(a), sn = Math.sin(a), min = 0.42 / k;
  const cam = (p) => { const X = cs * p[0] - sn * p[1], Y = sn * p[0] + cs * p[1], h = p[2] * TALL; return [X, h * UP - Y * TOWARDS, Y * UP + h * TOWARDS]; };
  const list = []; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const s of shapes) {
    if (!s) continue;
    if (s.m) {
      const m = cam(s.m), axes = s.axes.map(([f, w, z]) => { const X = cs * f - sn * w, Y = sn * f + cs * w; return [X, z * UP - Y * TOWARDS, Y * UP + z * TOWARDS]; }), half = s.half, ex = Math.abs(axes[0][0]) * half[0] + Math.abs(axes[1][0]) * half[1] + Math.abs(axes[2][0]) * half[2], ey = Math.abs(axes[0][1]) * half[0] + Math.abs(axes[1][1]) * half[1] + Math.abs(axes[2][1]) * half[2];
      list.push({ s, m, axes, half, l: m[0] - ex, r: m[0] + ex, d: m[1] - ey, u: m[1] + ey });
    } else {
      const p = cam(s.a), e = cam(s.b), ra = s.thin ? Math.max(s.ra, min) : s.ra, rb = s.thin ? Math.max(s.rb, min) : s.rb;
      list.push({ s, p, e, ra, rb, l: Math.min(p[0] - ra, e[0] - rb), r: Math.max(p[0] + ra, e[0] + rb), d: Math.min(p[1] - ra, e[1] - rb), u: Math.max(p[1] + ra, e[1] + rb) });
    }
    const t = list[list.length - 1]; x0 = Math.min(x0, t.l); x1 = Math.max(x1, t.r); y0 = Math.min(y0, t.d); y1 = Math.max(y1, t.u);
  }
  const L = Math.ceil(-x0 * k) + 1, U = Math.ceil(y1 * k) + 1, w = L + Math.ceil(x1 * k) + 1, h = U + Math.ceil(-y0 * k) + 1, W = w * ss, H = h * ss, n = W * H;
  if (Z.length < n) { const m = Math.ceil(n * 1.3); Z = new Float32Array(m); NX = new Float32Array(m); NY = new Float32Array(m); ND = new Float32Array(m); WHO = new Int16Array(m); }
  Z.fill(-1e9, 0, n); WHO.fill(-1, 0, n);
  const back = (x, y, d) => { const Y = d * UP - y * TOWARDS, h2 = y * UP + d * TOWARDS; return [cs * x + sn * Y, cs * Y - sn * x, h2 / TALL]; };
  const put = (i, d, id, nx, ny, nd, t, x, y) => { if (d <= Z[i]) return; if (t.s.cut) { const o = back(x, y, d); if (t.s.cut(o[0], o[1], o[2])) return; } Z[i] = d; WHO[i] = id; NX[i] = nx; NY[i] = ny; ND[i] = nd; };
  list.forEach((t, id) => {
    const i0 = Math.max(0, Math.floor((t.l * k + L) * ss)), i1 = Math.min(W - 1, Math.ceil((t.r * k + L) * ss)), j0 = Math.max(0, Math.floor((U - t.u * k) * ss)), j1 = Math.min(H - 1, Math.ceil((U - t.d * k) * ss));
    if (t.m) {
      const { m, axes, half } = t;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = (i + 0.5) / q - L / k, y = U / k - (j + 0.5) / q; let near = -1e9, far = 1e9, side = 0, sign = 1, miss = false;
        for (let c = 0; c < 3; c++) {
          const e = axes[c], o = (x - m[0]) * e[0] + (y - m[1]) * e[1], v = -e[2];                    // the look goes away from the eye
          if (Math.abs(v) < 1e-5) { if (Math.abs(o) > half[c]) miss = true; continue; }
          let t0 = (-half[c] - o) / v, t1 = (half[c] - o) / v, g = v > 0 ? -1 : 1; if (t0 > t1) { const z = t0; t0 = t1; t1 = z; }
          if (t0 > near) { near = t0; side = c; sign = g; } if (t1 < far) far = t1;
        }
        if (miss || near > far) continue;
        const e = axes[side]; put(j * W + i, m[2] - near, id, e[0] * sign, e[1] * sign, e[2] * sign, t, x, y);
      }
      return;
    }
    const { p, e, ra, rb } = t, bx = e[0] - p[0], by = e[1] - p[1], bd = e[2] - p[2], rr = ra - rb, m0 = bx * bx + by * by + bd * bd, d2 = m0 - rr * rr, k2 = d2 - bd * bd, body = d2 > 1e-5 && k2 > 1e-5;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = (i + 0.5) / q - L / k, y = U / k - (j + 0.5) / q, dx = x - p[0], dy = y - p[1], m5 = dx * dx + dy * dy, m1 = bx * dx + by * dy, at = j * W + i;
      if (body) {
        const k1 = bd * (m1 - rr * ra), k0 = d2 * m5 - m1 * m1 + 2 * m1 * rr * ra - m0 * ra * ra, hh = k1 * k1 - k0 * k2;
        if (hh >= 0) {
          const r = (-Math.sqrt(hh) - k1) / k2, yy = m1 - ra * rr - r * bd;
          if (yy > 0 && yy < d2) { const ax = d2 * dx - bx * yy, ay = d2 * dy - by * yy, ad = -d2 * r - bd * yy, l = 1 / Math.hypot(ax, ay, ad); put(at, p[2] - r, id, ax * l, ay * l, ad * l, t, x, y); continue; }
        }
      }
      const h1 = ra * ra - m5; if (h1 > 0) { const r = Math.sqrt(h1); put(at, p[2] + r, id, dx / ra, dy / ra, r / ra, t, x, y); }
      const ex = x - e[0], ey = y - e[1], h2 = rb * rb - ex * ex - ey * ey; if (h2 > 0) { const r = Math.sqrt(h2); put(at, e[2] + r, id, ex / rb, ey / rb, r / rb, t, x, y); }
      if (!body && d2 > 1e-5) for (let c = 1; c < 4; c++) { const f = c / 4, gx = dx - bx * f, gy = dy - by * f, g = ra - rr * f, h3 = g * g - gx * gx - gy * gy; if (h3 > 0) { const r = Math.sqrt(h3); put(at, p[2] + bd * f + r, id, gx / g, gy / g, r / g, t, x, y); } }
    }
  });
  const { amb, sun } = LIGHT[mode] || LIGHT.day, data = new ImageData(w, h), D = data.data, inv = 1 / (ss * ss);
  const lx = lamp ? lamp[0] * 0.86 : 0, ly = lamp ? lamp[1] * 0.86 : 0, lz = 0.5, li = lamp ? lamp[2] : 0;
  for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) {
    let r = 0, gg = 0, b = 0, c = 0;
    for (let j = 0; j < ss; j++) for (let i = 0; i < ss; i++) {
      const at = (v * ss + j) * W + u * ss + i, id = WHO[at]; if (id < 0) continue; c++;
      const s = list[id].s; let col = s.c;
      const nx = NX[at], nd = ND[at], ny = NY[at], Y = nd * UP - ny * TOWARDS, up = ny * UP + nd * TOWARDS;
      if (typeof col === 'function') { const x = (u * ss + i + 0.5) / q - L / k, y = U / k - (v * ss + j + 0.5) / q, o = back(x, y, Z[at]); col = col(o[0], o[1], o[2]); }
      if (s.glows) { r += col[0]; gg += col[1]; b += col[2]; continue; }
      const day = Math.max(0, nx * SUN[0] + Y * SUN[1] + up * SUN[2]) * 1.1, edge = 0.74 + 0.26 * Math.min(1, nd * 1.6), sky = 0.86 + 0.14 * up;
      let warm = li ? Math.max(0, (nx * lx + Y * ly + up * lz + 0.3) / 1.3) * li : 0; if (col.shine) warm = warm * 0.8 + warm ** 4 * 1.6;
      r += Math.min(255, col[0] * ((amb[0] * sky + sun[0] * day) * edge + WARM[0] * warm)); gg += Math.min(255, col[1] * ((amb[1] * sky + sun[1] * day) * edge + WARM[1] * warm)); b += Math.min(255, col[2] * ((amb[2] * sky + sun[2] * day) * edge + WARM[2] * warm));
    }
    if (!c) continue;
    const o = (v * w + u) * 4; D[o] = r / c; D[o + 1] = gg / c; D[o + 2] = b / c; D[o + 3] = 255 * c * inv;
  }
  return { data, w, h, x: L, y: U };
}

// ---- the sheets -----------------------------------------------------------------------------------------------------------------------------------------------
const SHEET = 256, MOST = 40;                                            // small ones: each change of a sheet costs its whole size; 10 MB at most
let sheets = [], book = new Map(), open = null, turn = 0, spare = 0;
export const stats = { painted: 0, ms: 0 };
function room(w, h) {
  if (open) { if (open.x + w > SHEET) { open.x = 0; open.y += open.row; open.row = 0; } if (open.y + h > SHEET) open = null; }
  if (!open) {
    if (sheets.length >= MOST) { const old = sheets.reduce((a, b) => (b.used < a.used ? b : a)); for (const key of old.keys) book.delete(key); sheets.splice(sheets.indexOf(old), 1); open = old; old.g.clearRect(0, 0, SHEET, SHEET); Object.assign(old, { x: 0, y: 0, row: 0, keys: [] }); } else { const c = document.createElement('canvas'); c.width = c.height = SHEET; open = { c, g: c.getContext('2d'), x: 0, y: 0, row: 0, used: turn, keys: [] }; }
    sheets.push(open);
  }
  const at = [open.x, open.y]; open.x += w; open.row = Math.max(open.row, h); return at;
}
/** At the start of each picture: so many milliseconds may go into figures that are seen for the first time in this pose; the others keep their last one for a moment. */
export function startPicture(ms) { turn++; spare = ms; }
export function forget() { sheets = []; book = new Map(); open = null; }
const wayOf = (a) => ((Math.round((a / 6.283185307) * WAYS) % WAYS) + WAYS) % WAYS;

/**
 * Puts a figure on the canvas: feet at (x, y), `k` canvas points to the metre, looking along the angle `a` (0: to the right, a quarter turn: towards the viewer).
 * `name` tells what it looks like, `make` gives its shapes; `lamp`: angle to the light and its strength from 0 to 1; `who` remembers what was shown last;
 * `part`: only this strip of the canvas (x, y, w, h).
 */
export function place(g, who, name, make, x, y, a, k, mode, lampAt, lampI, ...part) {
  const step = Math.max(2, Math.min(11, Math.ceil(Math.log2(k) * 2 - 0.12))), way = wayOf(a), side = lampI > 0.08 ? ((Math.round((lampAt / 6.283185307) * 8) % 8) + 8) % 8 : 0, power = lampI > 0.08 ? Math.max(1, Math.min(4, Math.round(lampI * 4))) : 0;
  const key = `${name}|${way}|${step}|${side}${power}${mode[0]}${mode[1]}`; let s = book.get(key);
  if (!s) {
    if (spare > 0 || !who.last || !book.has(who.last)) {
      const t = performance.now(), kk = 2 ** (step / 2), b = (side / 8) * 6.283185307, p = paint(make(), (way / WAYS) * 6.283185307, kk, mode, power ? [Math.cos(b), Math.sin(b), power / 4] : null), [cx, cy] = room(p.w + 1, p.h + 1);
      open.g.putImageData(p.data, cx, cy); open.keys.push(key); s = { sheet: open, cx, cy, w: p.w, h: p.h, x: p.x, y: p.y, kk }; book.set(key, s);
      const ms = performance.now() - t; spare -= ms; stats.painted++; stats.ms += ms;
    } else s = book.get(who.last);
  }
  if (s.kk && book.has(key)) who.last = key;
  s.sheet.used = turn;
  const f = k / s.kk; let sx = s.cx, sy = s.cy, sw = s.w, sh = s.h, px = x - s.x * f, py = y - s.y * f, pw = s.w * f, ph = s.h * f;
  if (part.length) {
    const [qx, qy, qw, qh] = part, l = Math.max(px, qx), t = Math.max(py, qy), r = Math.min(px + pw, qx + qw), d = Math.min(py + ph, qy + qh); if (r - l < 0.2 || d - t < 0.2) return;
    sx += (l - px) / f; sy += (t - py) / f; sw = (r - l) / f; sh = (d - t) / f; px = l; py = t; pw = r - l; ph = d - t;
  }
  if (!g.imageSmoothingEnabled) g.imageSmoothingEnabled = true;
  g.drawImage(s.sheet.c, sx, sy, sw, sh, px, py, pw, ph);
}

// ---- Samichlaus -----------------------------------------------------------------------------------------------------------------------------------------------
const fold = (f, w, z, deep = 0.1) => 1 - deep * (0.5 + 0.5 * Math.sin(Math.atan2(w, f) * 9)) * Math.max(0, Math.min(1, (1.15 - z) * 1.6));
/** A long robe that ends on the ground; `sway` moves its hem with the step. */
const robe = (paintIt, sway, wide = 0.37, top = 0.19) => rod(paintIt, [sway * 0.05, sway * 0.02, 0.1], [0, 0, 1.24], wide, top, { cut: (f, w, z) => z < 0.015 });
const lean = (p, a, at = 0.9) => (a && p[2] > at ? [p[0] + (p[2] - at) * Math.sin(a), p[1], at + (p[2] - at) * Math.cos(a)] : p);
const leaning = (shapes, a) => (a ? shapes.map((s) => s && (s.m ? { ...s, m: lean(s.m, a) } : { ...s, a: lean(s.a, a), b: lean(s.b, a) })) : shapes);

/** The tall golden crook, upright at (f, w); its scroll is turned so that one always sees it. */
function crosier(f, w, tilt, show) {
  const top = 2.16, at = (u, z) => [f + tilt * (z - 1.1) + u * show[0], w + u * show[1], z], out = [rod((q, r, z) => (z > 1.86 && z < 1.93 ? WHITE : GOLD), at(0, 0.02), at(0, top), 0.024, 0.024, thin), ball(GOLD, at(0, 1.89), 0.05), ball(GOLD, at(0, top), 0.045)];
  let last = null;
  for (let i = 0; i <= 13; i++) { const t = i / 13, a = Math.PI - t * 7.6, r = 0.155 * (1 - 0.66 * t), p = at(0.155 + Math.cos(a) * r, top + 0.03 + Math.sin(a) * r * 1.05); if (last) out.push(rod(GOLD, last, p, 0.03 - 0.008 * t, 0.029 - 0.008 * t, thin)); last = p; }
  return out;
}
const mitre = (h) => {
  const p = (f, w, z) => [h[0] + f, h[1] + w, h[2] + z], col = (f, w, z) => { const v = z - h[2], u = Math.abs(w - h[1]); return v < 0.155 ? GOLD : (u < 0.021 && v > 0.17) || (Math.abs(v - 0.32) < 0.021 && u < 0.085) ? GOLD : u > 0.135 - (v - 0.2) * 0.12 && v < 0.4 ? GOLD : times(RED, 1.06); };
  const cut = (f, w, z) => z < h[2] + 0.085;
  return [rod(col, p(0, 0, 0.17), p(0, 0, 0.57), 0.125, 0.012, { cut }), ...both((s) => rod(col, p(0, s * 0.055, 0.17), p(0, s * 0.02, 0.5), 0.125, 0.016, { cut })), ...both((s) => rod((f, w, z) => (z < h[2] - 0.22 ? GOLD : DEEP), p(-0.13, s * 0.06, 0.1), p(-0.2, s * 0.075, -0.27), 0.03, 0.034))];
};
/** Head with the big white beard; `nod` forward, `open`: he laughs. */
function whiteBeard(h, nod = 0, laugh = 0) {
  const p = (f, w, z) => [h[0] + f * Math.cos(nod) + z * Math.sin(nod), h[1] + w, h[2] + z * Math.cos(nod) - f * Math.sin(nod)], face = (f, w, z) => { const v = z - h[2] + nod * 0.14, u = Math.abs(w - h[1]); return Math.abs(v - 0.035) < 0.02 && Math.abs(u - 0.06) < 0.02 ? (laugh ? [150, 96, 78] : [52, 40, 38]) : Math.abs(v - 0.085) < 0.016 && Math.abs(u - 0.062) < 0.036 ? WHITE : v < 0 && u > 0.05 ? [226, 142, 120] : SKIN; };
  return [
    ball(face, p(0.02, 0, 0), 0.165), ball(WHITE, p(-0.045, 0, -0.03), 0.168), ball([226, 150, 122], p(0.185, 0, -0.005), 0.03),
    ...both((s) => rod(WHITE, p(0.05, s * 0.125, -0.03), p(0.12, s * 0.07, -0.2), 0.062, 0.085)), rod((f, w, z) => times(WHITE, 0.94 + 0.06 * Math.sin(w * 70 + z * 16)), p(0.105, 0, -0.13), p(0.17, 0, -0.44 + 0.02 * laugh), 0.118, 0.045),
    ...both((s) => rod(WHITE, p(0.175, s * 0.015, -0.055), p(0.15, s * 0.095, -0.085 - 0.012 * (1 - laugh)), 0.03, 0.02)),
  ];
}
const closedBook = (m, x, z) => { const y = [x[1] * z[2] - x[2] * z[1], x[2] * z[0] - x[0] * z[2], x[0] * z[1] - x[1] * z[0]]; return [box([116, 44, 30], m, [0.155, 0.05, 0.2], x, y, z), box([238, 224, 186], [m[0] + x[0] * 0.012, m[1] + x[1] * 0.012, m[2] + x[2] * 0.012], [0.155, 0.036, 0.186], x, y, z), box(GOLD, [m[0] + x[0] * 0.15, m[1], m[2]], [0.014, 0.056, 0.03], x, y, z)]; };

/** Samichlaus; `pose`: 'w0'…'w11' walking, 'pass', 'stand0-2', 'wave0-3', 'read0-3', 'wag0-3', 'laugh0-3'. `show`: direction on the model that lies across the picture. */
export function samichlaus(pose, show) {
  const kind = pose.replace(/\d+$/, ''), n = +(/\d+$/.exec(pose) || [0])[0], walks = kind === 'w', t = walks ? (n / STEPS) * 6.2832 : 0, sw = walks ? Math.sin(t) : 0, bob = walks ? Math.abs(Math.cos(t)) * 0.022 : kind === 'laugh' ? [0, 0.03, 0.005, 0.035][n] : 0, left = !walks, up = (p) => [p[0], p[1], p[2] + bob];
  const seams = (f, w, z) => { const front = f > 0.05, u = Math.abs(w); if (z < 0.13) return FUR; if (z < 0.175) return GOLD; if (front && u < 0.05) return FUR; if (front && u < 0.082) return GOLD; return times(RED, fold(f, w, z, 0.2)); };
  const cape = (f, w, z) => { const v = z - bob; return v < 0.985 ? FUR : v < 1.03 ? GOLD : f > 0.05 && Math.abs(w) < 0.035 ? GOLD : times(DEEP, 1.12 * fold(f, w, z + 0.3, 0.12)); };
  const sleeve = (s, elbow, hand) => [rod(RED, up([0, s * 0.2, 1.36]), up(elbow), 0.1, 0.1), rod((f, w, z) => (Math.hypot(f - hand[0], w - hand[1], z - bob - hand[2]) < 0.115 ? FUR : RED), up(elbow), up(hand), 0.1, 0.105), ball([250, 248, 242], up([hand[0] + (hand[0] - elbow[0]) * 0.45, hand[1] + (hand[1] - elbow[1]) * 0.45, hand[2] + (hand[2] - elbow[2]) * 0.45]), 0.058)];
  const head = [kind === 'laugh' ? -0.01 : 0.05, 0, 1.6 + bob], nod = { read: 0.34, stand: [0, 0.16, 0.28][n] || 0, laugh: -0.2 }[kind] || (walks ? 0.05 : 0.04), over = leaning([...whiteBeard(head, nod, kind === 'laugh' ? 1 : 0), ...mitre([head[0] + nod * 0.16, 0, head[2] - nod * 0.03])], kind === 'stand' ? 0.05 : 0);
  const out = [
    robe(seams, sw), ...both((s) => rod([44, 32, 28], [0.2 + s * sw * 0.14, s * 0.12, 0.045], [0.33 + s * sw * 0.16, s * 0.12, 0.045], 0.06, 0.055)),
    rod(cape, up([0, 0, 1.03]), up([0.01, 0, 1.4]), 0.315, 0.13, { cut: (f, w, z) => z < 0.925 + bob }), ...both((s) => ball(DEEP, up([0, s * 0.16, 1.34]), 0.125)), rod(FUR, up([0.03, -0.07, 1.44]), up([0.03, 0.07, 1.44]), 0.1), ...over,
  ];
  if (walks) {
    out.push(...sleeve(1, [0.12, 0.34, 1.13], [0.3 + sw * 0.03, 0.33, 1.2]), ...crosier(0.41 + sw * 0.03, 0.35, sw * 0.1, show));
    out.push(...sleeve(-1, [0.02, -0.37, 1.1], [0.2, -0.3, 0.98]), ...closedBook(up([0.09, -0.32, 1.14]), [1, 0, 0], [0, 0.16, 0.987]));
    return out;
  }
  if (kind === 'pass') { out.push(...sleeve(1, [0.18, 0.3, 1.14], [0.38, 0.12, 1.2]), ...sleeve(-1, [0.1, -0.35, 1.1], [0.36, -0.12, 1.06]), ...crosier(0.46, 0, 0, show), ...closedBook(up([0.02, -0.33, 1.13]), [1, 0, 0], [0, 0.16, 0.987])); return out; }
  if (left) out.push(...sleeve(-1, [0.1, -0.38, 1.12], [0.3, -0.34, 1.2]), ...crosier(0.4, -0.36, 0, show));
  if (kind === 'read') {                                               // the open book on his right arm
    const h = [0.42, 0.1, 1.18], s = 0.5 + [0, 0.05, 0.02, -0.03][n], leaf = (d) => { const x = [0, d * Math.cos(s), Math.sin(s) * 0.55 + 0.1], l = Math.hypot(...x), X = x.map((v) => v / l), z = [0.87, 0, 0.42], y = [X[1] * z[2] - X[2] * z[1], X[2] * z[0] - X[0] * z[2], X[0] * z[1] - X[1] * z[0]], m = [h[0], h[1] + d * 0.12, h[2] + 0.05]; return [box((f, w, q) => { const v = Math.abs((f - h[0]) * 0.9 + (q - h[2]) * 0.4); return v < 0.12 && Math.abs(w - m[1]) < 0.075 && Math.floor((v + 0.5) * 34) % 2 ? [176, 150, 110] : [246, 234, 200]; }, m, [0.125, 0.022, 0.17], X, y, z), box([116, 44, 30], [m[0], m[1], m[2] - 0.035], [0.14, 0.014, 0.185], X, y, z)]; };
    out.push(...sleeve(1, [0.14, 0.34, 1.08], [0.34, 0.16, 1.08]), ...leaf(1), ...leaf(-1));
    return out;
  }
  out.push(...closedBook(up([0.02, -0.33, 1.1]), [1, 0, 0], [0, 0.16, 0.987]));
  if (kind === 'wave') { const a = [-0.16, 0.02, 0.2, 0.06][n]; out.push(...sleeve(1, [0.12, 0.42, 1.36], [0.18, 0.44 + a, 1.68])); } else if (kind === 'wag') {
    const a = [-0.1, 0.0, 0.1, 0.02][n], hand = [0.34, 0.26 + a * 0.6, 1.42]; out.push(...sleeve(1, [0.16, 0.36, 1.2], hand), rod(WHITE, up([hand[0] + 0.05, hand[1], hand[2] + 0.1]), up([hand[0] + 0.05, hand[1] + a, hand[2] + 0.27]), 0.03, 0.026, thin));
  } else if (kind === 'laugh') out.push(...sleeve(1, [0.16, 0.36, 1.12], [0.32, 0.14, 1.06])); else out.push(...sleeve(1, [0.1, 0.35, 1.1], [0.29, 0.2, 1.02]));
  return out;
}

// ---- Schmutzli ------------------------------------------------------------------------------------------------------------------------------------------------
const JUTE = (f, w, z) => (Math.sin(z * 58) + Math.sin((f + w) * 58) > 0.9 ? [150, 118, 78] : [178, 144, 98]);
const mandarin = (p, r = 0.04) => ball([242, 132, 34], p, r), nut = (p) => rod([206, 164, 106], [p[0] - 0.022, p[1], p[2]], [p[0] + 0.022, p[1] + 0.012, p[2]], 0.024, 0.02);
/** The helper in his brown hooded robe: 'w0'…'w11', 'stand0-2', 'open0-3' (the sack stands on the ground), 'pull0-2', 'coax0-3' (with a carrot), 'wave0-3'. */
export function schmutzli(pose) {
  const kind = pose.replace(/\d+$/, ''), n = +(/\d+$/.exec(pose) || [0])[0], walks = kind === 'w', t = walks ? (n / STEPS) * 6.2832 : 0, sw = walks ? Math.sin(t) : 0, bob = walks ? Math.abs(Math.cos(t)) * 0.025 : 0, up = (p) => [p[0], p[1], p[2] + bob], a = { open: 0.62 + 0.08 * (n % 2), pull: -0.3 - 0.04 * n, coax: 0.14, w: 0.06 }[kind] || 0;
  const cloth = (f, w, z) => (z < 0.09 ? times(BROWN, 0.72) : z > 0.93 + bob && z < 0.985 + bob ? [196, 164, 108] : times(BROWN, fold(f, w, z, 0.26))), h = [0.04, 0, 1.56 + bob], face = (f, w, z) => { const v = z - h[2], u = Math.abs(w); return Math.abs(v - 0.02) < 0.018 && Math.abs(u - 0.055) < 0.018 ? [40, 30, 28] : Math.abs(v - 0.062) < 0.014 && Math.abs(u - 0.055) < 0.036 ? DARK : times(SKIN, 0.9); };
  const top = [
    rod(times(BROWN, 0.94), up([0, 0, 1.1]), up([0, 0, 1.36]), 0.24, 0.17), ...both((s) => ball(times(BROWN, 0.94), up([0, s * 0.15, 1.33]), 0.115)),
    ball(face, h, 0.142), ball(times(SKIN, 0.86), [h[0] + 0.145, 0, h[2] - 0.015], 0.027), rod(DARK, [h[0] + 0.07, 0, h[2] - 0.085], [h[0] + 0.12, 0, h[2] - 0.23], 0.095, 0.04), ...both((s) => rod(DARK, [h[0] + 0.05, s * 0.1, h[2] - 0.02], [h[0] + 0.07, s * 0.06, h[2] - 0.13], 0.045, 0.055)), rod(DARK, [h[0] + 0.14, -0.05, h[2] - 0.055], [h[0] + 0.14, 0.05, h[2] - 0.055], 0.02),
    ball((f, w, z) => times(BROWN, f > 0.1 ? 0.66 : 0.98), [h[0] - 0.035, 0, h[2] + 0.02], 0.2, { cut: (f, w, z) => { const v = (z - h[2] + 0.02) / 0.165, u = w / 0.125; return a < 0.3 && f > h[0] + 0.045 && u * u + v * v < 1; } }), rod(BROWN, [h[0] - 0.12, 0, h[2] + 0.08], [h[0] - 0.31, 0, h[2] + 0.0], 0.13, 0.03),
  ];
  const arm = (s, elbow, hand, col = BROWN) => [rod(col, up([0, s * 0.19, 1.33]), up(elbow), 0.088, 0.085), rod(col, up(elbow), up(hand), 0.085, 0.095), ball(times(SKIN, 0.92), up([hand[0] + (hand[0] - elbow[0]) * 0.42, hand[1] + (hand[1] - elbow[1]) * 0.42, hand[2] + (hand[2] - elbow[2]) * 0.42]), 0.052)];
  const twigs = Array.from({ length: 6 }, (_, i) => rod([112 + (i % 3) * 16, 78, 48], [-0.02 + (i % 2) * 0.03, 0.3, 0.92], [-0.12 + i * 0.045, 0.35 + (i % 3) * 0.035, 0.36 + (i % 2) * 0.05], 0.016, 0.01, thin)), out = [robe(cloth, sw, 0.33, 0.19), ...twigs, rod([180, 40, 36], [-0.03, 0.305, 0.83], [0.05, 0.315, 0.83], 0.034), ...both((s) => rod([40, 30, 26], [0.18 + s * sw * 0.15, s * 0.11, 0.045], [0.3 + s * sw * 0.17, s * 0.11, 0.045], 0.06, 0.055))];
  if (kind !== 'open') { top.push(rod(JUTE, up([-0.34, -0.12, 0.98]), up([-0.2, -0.17, 1.4]), 0.26, 0.12), rod([150, 116, 76], up([-0.18, -0.17, 1.45]), up([-0.1, -0.2, 1.52]), 0.06, 0.09), ...both((s) => ball(s > 0 ? [162, 128, 84] : JUTE, up([-0.4 + (s > 0 ? 0.14 : 0), -0.12 + s * 0.12, 0.92]), 0.17)), ...arm(-1, [0.14, -0.3, 1.24], [0.02, -0.22, 1.43])); }
  if (walks) top.push(...arm(1, [-0.02, 0.33, 1.08], [-0.06 + sw * 0.05, 0.36, 0.88]));
  else if (kind === 'open') {                                          // bent over the sack, one hand in it
    top.push(...arm(1, [0.3, 0.26, 1.2 - 0.03 * n], [0.42, 0.1, 1.06 - 0.05 * (n % 3)]), ...arm(-1, [0.26, -0.26, 1.18], [0.36, -0.2, 1.0]));
    out.push(rod(JUTE, [0.66, 0, 0.18], [0.66, 0, 0.42], 0.27, 0.2, { cut: (f, w, z) => z < 0.01 || z > 0.5 }), rod([120, 92, 60], [0.66, 0, 0.42], [0.66, 0, 0.43], 0.19, 0.19, { cut: (f, w, z) => z > 0.49 }));
    for (let i = 0; i < 7; i++) { const b = i * 0.9; out.push(i % 3 ? mandarin([0.66 + Math.cos(b) * 0.1, Math.sin(b) * 0.11, 0.5 + (i % 2) * 0.03], 0.05) : nut([0.66 + Math.cos(b) * 0.1, Math.sin(b) * 0.11, 0.53])); }
  } else if (kind === 'pull') top.push(...arm(1, [0.26, 0.24, 1.16], [0.5, 0.16, 1.12]));
  else if (kind === 'coax') { const f = 0.46 + [0, 0.04, 0.07, 0.03][n], z = 1.06 + [0, 0.02, 0.04, 0.02][n]; top.push(...arm(1, [0.24, 0.28, 1.12], [f, 0.14, z]), rod([240, 122, 36], up([f + 0.1, 0.1, z + 0.02]), up([f + 0.33, 0.06, z + 0.05]), 0.04, 0.012), rod([84, 150, 62], up([f + 0.08, 0.1, z + 0.02]), up([f - 0.04, 0.12, z + 0.08]), 0.02, 0.035)); } else if (kind === 'wave') top.push(...arm(1, [0.1, 0.4, 1.34], [0.14, 0.42 + [-0.14, 0.02, 0.18, 0.05][n], 1.62])); else top.push(...arm(1, [0.06, 0.32, 1.08], [0.14, 0.33, 0.9 + 0.01 * n]));
  return [...out, ...leaning(top, a)];
}

// ---- the donkey -------------------------------------------------------------------------------------------------------------------------------------------------
/** With baskets, blanket and a bell at the halter: 'w0'…'w11', 'idle0-7' (ears, tail and head move), 'balk0-2', 'eat0-3'. */
export function donkey(pose) {
  const kind = pose.replace(/\d+$/, ''), n = +(/\d+$/.exec(pose) || [0])[0], walks = kind === 'w', t = walks ? (n / STEPS) * 6.2832 : 0, bob = walks ? Math.cos(2 * t) * 0.012 : 0;
  const GREY = [138, 128, 122], PALE = [222, 214, 202], coat = (f, w, z) => (Math.abs(f - 0.36) < 0.03 && z > 0.85 ? [92, 82, 78] : z < 0.74 ? mix(GREY, PALE, Math.min(1, (0.74 - z) * 6)) : GREY), balk = kind === 'balk' ? 1 : 0;
  const ear = { idle: [[0, 0], [0, 0], [0.9, 0], [0.2, 0], [0, 0], [0, 0.9], [0.3, 0.3], [0, 0]][n], balk: [1.2, 1.2], eat: [-0.25, -0.25] }[kind] || [0.12 + 0.12 * Math.sin(2 * t), 0.12 - 0.12 * Math.sin(2 * t)];
  const drop = { idle: [0, 0.02, 0.03, 0.03, 0.02, 0, -0.01, 0][n], eat: [0.05, 0.02, 0.05, 0.03][n], balk: 0.0 }[kind] || (walks ? 0.03 * Math.sin(2 * t + 1) : 0), reach = balk ? 0.12 : kind === 'eat' ? 0.08 : 0, tail = { idle: [0, 0.1, 0.22, 0.1, -0.08, -0.2, -0.1, 0][n] }[kind] || (walks ? 0.08 * Math.sin(t) : 0);
  const back = balk ? -0.07 : 0, B = (f, w, z) => [f + back, w, z + bob - (balk ? (0.3 - f) * 0.05 : 0)], H = [0.92 + reach + back, 0, 1.27 - drop - (balk ? 0.1 : 0) + bob], nose = [H[0] + 0.25, 0, H[2] - (balk ? 0.07 : 0.17)];
  const leg = (f, s, ph) => {                                          // hip, knee, hoof; each foot is on the ground for a good half of the step
    const a = walks ? Math.sin(t + ph) : 0, lift = walks ? Math.max(0, Math.cos(t + ph)) : 0, x = f + (balk ? (f > 0 ? 0.13 : 0.02) : 0), foot = [x + a * 0.17 + 0.01, s * 0.13, 0.035 + lift * 0.09], knee = [x + a * 0.08 + lift * 0.05, s * 0.13, 0.36 + lift * 0.03], far = s < 0 ? 0.88 : 1;
    return [rod(times(GREY, 0.92 * far), [f + back, s * 0.12, 0.72 + bob], knee, f > 0 ? 0.095 : 0.12, 0.052), rod((q, w, z) => (z < foot[2] + 0.05 ? [52, 44, 42] : mix(PALE, GREY, 0.25)), knee, foot, 0.046, 0.04), ball([48, 40, 38], [foot[0] + 0.015, foot[1], foot[2]], 0.052)];
  };
  const wicker = (f, w, z) => ((Math.floor(z * 26) + Math.floor((f - back) * 22)) % 2 ? [150, 104, 58] : [188, 140, 84]), blanket = (f, w, z) => { const q = Math.abs(f - back); return z < 0.8 + bob || q > 0.27 ? GOLD : Math.abs(q - 0.13) < 0.018 ? [240, 222, 180] : times(RED, 0.95); };
  const goods = []; for (const s of [1, -1]) { const at = (f, w, z) => [back + f, s * w, z + bob]; goods.push(rod(wicker, at(0, 0.42, 0.72), at(0, 0.44, 0.94), 0.17, 0.2, { cut: (f, w, z) => z > 0.985 + bob || z < 0.6 + bob }), rod([206, 160, 100], at(-0.14, 0.44, 0.985), at(0.14, 0.44, 0.985), 0.052)); for (let i = 0; i < 7; i++) { const b = i * 2.4, p = at(Math.cos(b) * 0.11, 0.44 + Math.sin(b) * 0.09, 1.0 + (i % 3) * 0.03); goods.push(s > 0 ? (i % 4 ? mandarin(p, 0.055) : ball([86, 142, 62], p, 0.035)) : i % 3 ? nut(p) : box((f, w, z) => (Math.abs(w + 0.44) < 0.02 ? WHITE : [142, 86, 48]), p, [0.07, 0.05, 0.06])); } }
  return [
    ...leg(0.42, 1, 0), ...leg(0.42, -1, Math.PI), ...leg(-0.5, 1, Math.PI * 1.45), ...leg(-0.5, -1, Math.PI * 0.45),
    rod(coat, B(-0.48, 0, 0.92), B(0.1, 0, 0.88), 0.225, 0.255), rod(coat, B(0.1, 0, 0.88), B(0.42, 0, 0.93), 0.255, 0.2),
    rod(GREY, B(0.44, 0, 1.0), [H[0] - 0.05, 0, H[2] - 0.04], 0.165, 0.115), rod([84, 74, 72], B(0.36, 0, 1.17), [H[0] - 0.13, 0, H[2] + 0.1], 0.045, 0.04),
    rod((f, w, z) => (Math.abs(f - H[0] - 0.05) < 0.03 && Math.abs(Math.abs(w) - 0.09) < 0.03 && z > H[2] - 0.03 ? [34, 26, 26] : Math.abs(f - H[0] - 0.05) < 0.075 && Math.abs(w) > 0.045 && z > H[2] - 0.06 ? mix(GREY, PALE, 0.7) : GREY), H, nose, 0.125, 0.085), ball((f, w) => (f > nose[0] + 0.05 && Math.abs(Math.abs(w) - 0.035) < 0.016 ? [70, 58, 56] : PALE), [nose[0] + 0.02, 0, nose[2] - 0.01], 0.088),
    rod([156, 34, 32], [nose[0] - 0.09, -0.08, nose[2] + 0.075], [nose[0] - 0.09, 0.08, nose[2] + 0.075], 0.035), ...both((s) => rod([156, 34, 32], [nose[0] - 0.09, s * 0.1, nose[2] + 0.04], [H[0] - 0.06, s * 0.125, H[2] + 0.03], 0.02, 0.02, thin)), rod([156, 34, 32], [H[0] - 0.12, -0.08, H[2] - 0.15], [H[0] - 0.12, 0.08, H[2] - 0.15], 0.045), ball(GOLD, [H[0] - 0.06 + (walks ? 0.03 * Math.sin(2 * t) : 0), 0, H[2] - 0.235], 0.062),
    ...both((s) => { const e = ear[s > 0 ? 0 : 1], r = [H[0] - 0.05, s * 0.07, H[2] + 0.09], c = Math.cos(e), q = Math.sin(e), m = [r[0] - 0.13 * q, r[1] + s * 0.03, r[2] + 0.15 * c + 0.02], z = [r[0] - 0.29 * q - 0.02, r[1] + s * (0.05 + 0.05 * Math.abs(q)), r[2] + 0.31 * c + 0.02]; return rod((f, w, v) => (v > z[2] - 0.04 && c > 0.5 ? [70, 60, 58] : GREY), r, m, 0.04, 0.055, { next: z }); }),
    ...both((s) => { const e = ear[s > 0 ? 0 : 1], r = [H[0] - 0.05, s * 0.07, H[2] + 0.09], c = Math.cos(e), q = Math.sin(e); return rod(times(GREY, 0.9), [r[0] - 0.13 * q, r[1] + s * 0.03, r[2] + 0.15 * c + 0.02], [r[0] - 0.29 * q - 0.02, r[1] + s * (0.05 + 0.05 * Math.abs(q)), r[2] + 0.31 * c + 0.02], 0.055, 0.016); }),
    rod(GREY, B(-0.68, 0, 1.0), B(-0.76, tail * 0.6, 0.66), 0.035, 0.026), rod([70, 60, 58], B(-0.76, tail * 0.6, 0.66), B(-0.76, tail, 0.42), 0.036, 0.05),
    rod(blanket, B(-0.24, 0, 0.92), B(0.24, 0, 0.92), 0.285, 0.285, { cut: (f, w, z) => Math.abs(f - back) > 0.32 || z < 0.755 + bob }), rod([124, 84, 48], B(-0.02, -0.4, 1.04), B(-0.02, -0.12, 1.21), 0.028), rod([124, 84, 48], B(-0.02, 0.12, 1.21), B(-0.02, 0.4, 1.04), 0.028), rod(JUTE, B(-0.16, 0, 1.28), B(0.1, 0, 1.28), 0.12, 0.11), rod([172, 40, 36], B(-0.03, -0.1, 1.33), B(-0.03, 0.1, 1.33), 0.075), ...goods,
  ];
}
/** Where the halter is, for the rope: [ahead, up]. */
export const HALTER = { w: [1.08, 1.12], idle: [1.08, 1.1], balk: [1.12, 1.06], eat: [1.16, 1.08] };

// ---- people --------------------------------------------------------------------------------------------------------------------------------------------------------
/**
 * Grown-ups and children in winter clothes. `o`: { tall, coat, pants, hat, hair, scarf, long }. Poses: 'w0'…'w11', 'run0-11', 'stand0-3', 'wave0-3', 'say0-3' (a verse, hands behind the
 * back), 'pick0-1', 'hop', 'show' (points at something); `hold`: 'lantern', 'raised' or 'torch' on a pole.
 */
export function person(o, pose, hold = null) {
  const kind = pose.replace(/\d+$/, ''), n = +(/\d+$/.exec(pose) || [0])[0], T = o.tall, moves = kind === 'w' || kind === 'run', t = moves ? (n / STEPS) * 6.2832 : 0, sw = moves ? Math.sin(t) : 0, run = kind === 'run', stride = run ? 0.2 : 0.14;
  const bob = moves ? Math.abs(Math.cos(t)) * (run ? 0.05 : 0.02) * T : kind === 'hop' ? 0.13 : 0, hip = 0.44 * T + bob, neck = 0.775 * T + bob, r = 0.052 * T + 0.077, tilt = kind === 'pick' ? 1.0 : run ? 0.16 : 0, coat = o.coat, dark = times(coat, 0.86), out = [], up = [];
  for (const s of [1, -1]) {
    const f = s * sw * stride * T, lift = moves ? Math.max(0, Math.cos(t) * s) * (run ? 0.12 : 0.05) * T : 0, foot = [f, s * 0.062 * T, 0.045 + lift + (kind === 'hop' ? 0.1 : 0)];
    out.push(rod(o.pants, [0, s * 0.05 * T, hip], [f * 0.55 + 0.03 * T + lift * 0.4, s * 0.06 * T, 0.24 * T + lift * 0.6 + bob * 0.5], 0.068 * T, 0.056 * T), rod(o.pants, [f * 0.55 + 0.03 * T + lift * 0.4, s * 0.06 * T, 0.24 * T + lift * 0.6 + bob * 0.5], foot, 0.056 * T, 0.05 * T), rod(o.boots || [58, 44, 36], [foot[0], foot[1], foot[2] + 0.02], [foot[0] + 0.07 * T, foot[1], foot[2]], 0.045 * T, 0.038 * T));
  }
  const low = o.long ? 0.3 * T + bob : hip - 0.03 * T;
  up.push(rod((f, w, z) => (z < low - 0.03 * T ? times(coat, 0.8) : f > 0 && Math.abs(w) < 0.012 * T ? dark : coat), [0, 0, low], [0, 0, neck - 0.09 * T], (o.long ? 0.125 : 0.105) * T, 0.09 * T), ...both((s) => ball(coat, [0, s * 0.085 * T, neck - 0.075 * T], 0.062 * T)));
  const h = [0.012, 0, neck + r * 0.86], eye = (f, w, z) => { const v = z - h[2], u = Math.abs(w); return f > h[0] && Math.abs(v - 0.012) < 0.021 && Math.abs(u - r * 0.38) < 0.018 ? [48, 36, 34] : f > h[0] && v < -0.02 && u > r * 0.42 ? [232, 148, 124] : SKIN; };
  up.push(ball(eye, h, r), ball(o.hair, [h[0] - r * 0.22, 0, h[2] + r * 0.1], r * 0.99), o.scarf && rod(o.scarf, [0.015, -0.045 * T, neck - 0.012 * T], [0.015, 0.045 * T, neck - 0.012 * T], 0.062 * T), o.scarf && rod(o.scarf, [0.085 * T, 0.03 * T, neck - 0.03 * T], [0.11 * T, 0.045 * T, neck - 0.17 * T], 0.03 * T, 0.028 * T));
  if (o.hat) up.push(ball((f, w, z) => (z < h[2] + r * 0.36 ? times(o.hat, 0.78) : o.hat), [h[0] - 0.012, 0, h[2] + r * 0.12], r * 1.14, { cut: (f, w, z) => z < h[2] + r * 0.12 }), o.bobble !== false && ball(mix(o.hat, WHITE, 0.6), [h[0] - 0.02, 0, h[2] + r * 1.32], r * 0.33)); else if (o.lady) up.push(rod(o.hair, [h[0] - r * 0.5, 0, h[2]], [h[0] - r * 0.7, 0, h[2] - r * 1.1], r * 0.7, r * 0.45));
  const mitten = o.scarf || o.hat || dark, arm = (s, a, wide = 0.02, long = 0.3) => { const e = [Math.sin(a) * long * 0.5 * T + 0.01, s * (0.12 + wide * 0.6) * T, neck - 0.09 * T - Math.cos(a) * long * 0.5 * T], e2 = [Math.sin(a + (a > 0.1 ? 0.35 : 0.1)) * long * 0.5 * T + e[0], s * (0.12 + wide) * T, e[2] - Math.cos(a + (a > 0.1 ? 0.35 : 0.1)) * long * 0.5 * T]; return [rod(dark, [0, s * 0.105 * T, neck - 0.08 * T], e, 0.046 * T, 0.043 * T), rod(dark, e, e2, 0.043 * T, 0.042 * T), ball(mitten, e2, 0.04 * T)]; };
  const swing = moves ? sw * (run ? 1.1 : 0.55) : 0;
  if (hold) {                                                          // the pole in the right hand, the other hand below it
    const g = HOLD[hold], f0 = 0.26, w0 = 0.2;
    up.push(...arm(1, hold === 'raised' ? 1.9 : 1.25, 0.03), ...(hold === 'raised' ? arm(-1, 1.2, -0.05) : arm(-1, moves ? swing : 0.05)));
    const tip = [g[0] + sw * 0.03, g[1], g[2] + bob];
    if (hold === 'torch') out.push(rod([116, 82, 52], [f0 - 0.04, w0, 0.82 + bob], [tip[0], tip[1], tip[2] - 0.1], 0.026, 0.032, thin), rod([72, 54, 42], [tip[0], tip[1], tip[2] - 0.14], tip, 0.045, 0.062), ball([255, 214, 120], [tip[0], tip[1], tip[2] + 0.03], 0.05, { glows: true }));
    else {
      const l = [tip[0] + 0.02 * sw, tip[1], tip[2] - 0.24], pane = (f, w, z) => { const v = Math.abs(z - l[2]); return v > 0.115 || (Math.abs(Math.abs(f - l[0]) - 0.085) < 0.02 && Math.abs(Math.abs(w - l[1]) - 0.085) < 0.02) ? [150, 96, 44] : v < 0.05 && Math.hypot(f - l[0], w - l[1]) < 0.12 ? [255, 246, 206] : [255, 206, 118]; };
      out.push(rod([112, 78, 48], [f0 - 0.3, w0, hold === 'raised' ? 0.9 : 0.62 + bob], [tip[0], tip[1], tip[2] + 0.03], 0.024, 0.022, thin), rod([70, 58, 50], tip, [l[0], l[1], l[2] + 0.16], 0.012, 0.012, thin), box(pane, l, [0.095, 0.095, 0.13], [1, 0, 0], [0, 1, 0], [0, 0, 1], { glows: true }), rod([92, 70, 50], [l[0], l[1], l[2] + 0.13], [l[0], l[1], l[2] + 0.2], 0.125, 0.02, { cut: (f, w, z) => z < l[2] + 0.12 }), box([92, 70, 50], [l[0], l[1], l[2] - 0.145], [0.115, 0.115, 0.02]));
    }
  } else if (moves) up.push(...arm(1, -swing), ...arm(-1, swing));
  else if (kind === 'wave') up.push(...arm(1, 2.5 + [0, 0.16, 0.28, 0.12][n], 0.06 + [-0.04, 0.02, 0.09, 0.03][n]), ...arm(-1, 0.06));
  else if (kind === 'say') up.push(...arm(1, -0.42 + 0.05 * (n % 2), -0.01), ...arm(-1, -0.42 - 0.05 * (n % 2), -0.01));
  else if (kind === 'pick') up.push(...arm(1, 0.35 + 0.2 * n, -0.03, 0.34), ...arm(-1, 0.2, -0.02, 0.34));
  else if (kind === 'hop') up.push(...arm(1, 2.2, 0.08), ...arm(-1, 2.2, 0.08));
  else if (kind === 'show') up.push(...arm(1, 1.5, 0.0, 0.32), ...arm(-1, 0.1));
  else up.push(...arm(1, 0.12 + 0.03 * n), ...arm(-1, 0.08 - 0.03 * (n % 2)));
  return [...out, ...leaning(up, tilt, hip)];
}
/** Where the light hangs or burns: [ahead, right, up]. */
export const HOLD = { lantern: [0.6, 0.22, 2.12], raised: [0.55, 0.2, 2.62], torch: [0.36, 0.22, 1.86] };

/** A dog that has come along: 'w0'…'w11', 'sit0-3' (the tail wags). */
export function dog(o, pose) {
  const kind = pose.replace(/\d+$/, ''), n = +(/\d+$/.exec(pose) || [0])[0], c = o.coat, sits = kind === 'sit', t = (n / STEPS) * 6.2832, wag = sits ? [0.1, 0.02, -0.1, -0.02][n] : 0.06 * Math.sin(2 * t), front = sits ? 0.45 : 0.4, out = [];
  if (sits) out.push(rod(c, [-0.14, 0, 0.14], [0.1, 0, 0.36], 0.12, 0.1), ...both((s) => rod(c, [0.12, s * 0.06, 0.3], [0.16, s * 0.06, 0.03], 0.045, 0.034)), ...both((s) => ball(c, [-0.12, s * 0.09, 0.09], 0.075)));
  else out.push(rod(c, [-0.22, 0, 0.33], [0.18, 0, 0.35], 0.095, 0.115), ...[[0.17, 1, 0], [0.17, -1, 3.14], [-0.22, 1, 3.6], [-0.22, -1, 0.5]].map(([f, s, p]) => rod(times(c, 0.9), [f, s * 0.06, 0.28], [f + Math.sin(t + p) * 0.1, s * 0.06, 0.03 + Math.max(0, Math.cos(t + p)) * 0.05], 0.045, 0.03)));
  const h = [front - 0.18, 0, sits ? 0.52 : 0.5];
  return [...out, rod(c, [front - 0.28, 0, 0.4], h, 0.08, 0.09), rod(c, h, [h[0] + 0.13, 0, h[2] - 0.03], 0.085, 0.045), ball([40, 32, 32], [h[0] + 0.165, 0, h[2] - 0.02], 0.022), ...both((s) => rod(times(c, 0.72), [h[0] - 0.03, s * 0.07, h[2] + 0.05], [h[0] - 0.02, s * 0.1, h[2] - 0.05], 0.035, 0.028)), ...both((s) => ball([36, 28, 28], [h[0] + 0.065, s * 0.045, h[2] + 0.03], 0.016)), rod([186, 44, 40], [front - 0.26, -0.04, 0.43], [front - 0.26, 0.04, 0.43], 0.07), rod(c, [sits ? -0.24 : -0.3, 0, sits ? 0.07 : 0.38], [sits ? -0.4 : -0.46, wag * 1.4, sits ? 0.14 : 0.5], 0.03, 0.018)];
}
