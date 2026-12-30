/**
 * Small solid models in metres: lit by the sun of the pictures and seen by the same camera, painted once per heading and
 * light at the resolution of the pictures. Used by the boats (boats.js), the road (wheels.js) and the railway (rail.js).
 */

export const MPP = 0.11;                  // metres per picture pixel
export const UNIT = 0.25;                 // metres per unit of wScale
export const RISE = 1.16 * 0.8660254;     // height on the screen per metre, relative to the horizontal
export const SUN = [-0.273, 0.678, 0.682];
const VIEW = [0, 0.8660254, 0.5];
export const LIGHT = {
  day: { amb: [0.60, 0.64, 0.73], sun: [0.47, 0.43, 0.34] },
  sunset: { amb: [0.50, 0.44, 0.50], sun: [0.62, 0.42, 0.22] },
  night: { amb: [0.17, 0.23, 0.38], sun: [0.07, 0.09, 0.14] },
};
export const GLASS = { day: [48, 66, 88], sunset: [92, 74, 82], night: [255, 214, 132] };

export const normalize = (n) => { const l = Math.hypot(n[0], n[1], n[2]) || 1; return [n[0] / l, n[1] / l, n[2] / l]; };
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Smallest convex outline around points of the sheet. */
function hull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list) => {
    const out = [];
    for (const q of list) {
      while (out.length > 1) {
        const a = out[out.length - 2]; const b = out[out.length - 1];
        if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(q);
    }
    return out.slice(0, -1);
  };
  return [...half(p), ...half(p.reverse())];
}

let spare = Infinity;
let bar = false;

/** While the loading bar is up nobody needs a smooth picture: long preparations take `BEHIND_BAR` milliseconds of each instead of a few. */
export const BEHIND_BAR = 160;
export function setLoading(on) { bar = !!on; }
export const patience = (ms) => (bar ? BEHIND_BAR : ms);

/** At the start of each picture: how many milliseconds may go into shapes that are needed for the first time. */
export function newPicture(ms) {
  spare = patience(ms);
}

/** Paints a shape if this picture still has time for it, or if it must; otherwise null, and the next picture asks again. */
export function inTime(paint, must = false) {
  if (!must && spare <= 0) return null;
  const t = performance.now();
  const shape = paint();
  spare -= performance.now() - t;
  return shape;
}

/** For large pictures: does steps from `from` up to `to` as long as this picture has time; gives back how far it got. */
export function stepsInTime(from, to, step) {
  let i = from;
  const t = performance.now();
  while (i < to && (spare === Infinity || performance.now() - t < spare)) step(i++);
  spare -= performance.now() - t;
  return i;
}

/** A sheet of paper for one model at one heading, painted larger and then averaged. Points are [along, to starboard, up] in metres. */
export function makeStage(size, heading, mode, heel = 0, fine = 1) {
  const mpp = MPP / fine; const SS = fine > 2 ? 1 : (fine > 1 ? 2 : 3);  // `fine`: so many times finer than the picture; `up`, `down`: metres above and below the middle
  const w = Math.ceil((size.reach * 2) / mpp) + 4;
  const up = Math.ceil((size.up || size.height * RISE + size.reach * 0.5) / mpp) + 4;
  const h = up + Math.ceil((size.down || size.reach * 0.62) / mpp) + 4;
  const big = document.createElement('canvas');
  big.width = w * SS;
  big.height = h * SS;
  const g = big.getContext('2d');
  g.scale(SS / mpp, SS / mpp);
  g.translate((w / 2) * mpp, up * mpp);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  const c = Math.cos(heading); const s = Math.sin(heading);
  const ch = Math.cos(heel); const sh = Math.sin(heel);
  const lean = (p) => [p[0], p[1] * ch + p[2] * sh, p[2] * ch - p[1] * sh];
  const turn = (p) => [c * p[0] - s * p[1], s * p[0] + c * p[1], p[2]];
  const at = (p) => { const q = turn(lean(p)); return [q[0], q[1] * 0.5 - q[2] * RISE]; };
  const { amb, sun } = LIGHT[mode];
  const lit = (rgb, n, k = 1) => {
    const d = Math.max(0, dot(n, SUN));
    return `rgb(${rgb.map((v, i) => Math.max(0, Math.min(255, Math.round(v * (amb[i] + sun[i] * d * 1.12) * k)))).join(',')})`;
  };
  const path = (pts) => {
    g.beginPath();
    pts.forEach((p, i) => { const q = at(p); if (i) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); });
  };
  const stage = {
    g, mode, at, path, lit,
    /** Flat face; `n` its outward normal on the model. Faces turned away are left out. */
    face(pts, n, rgb, k = 1) {
      const m = turn(lean(normalize(n)));
      if (dot(m, VIEW) <= 0.001) return false;
      path(pts);
      g.closePath();
      g.fillStyle = lit(rgb, m, k);
      g.fill();
      g.strokeStyle = g.fillStyle;                                     // closes the hairline to the next face
      g.lineWidth = 0.035;
      g.stroke();
      return true;
    },
    /** Cloth: lit from either side. */
    cloth(pts, n, rgb) {
      let m = turn(lean(normalize(n)));
      if (dot(m, VIEW) < 0) m = m.map((v) => -v);
      path(pts);
      g.closePath();
      g.fillStyle = lit(rgb, m, 0.94 + 0.16 * Math.max(0, dot(m, SUN)));
      g.fill();
      g.strokeStyle = g.fillStyle;
      g.lineWidth = 0.05;
      g.stroke();
    },
    line(pts, rgb, width, k = 1) {
      path(pts);
      g.strokeStyle = lit(rgb, [0, 0, 1], k);
      g.lineWidth = width;
      g.stroke();
    },
    /** A face that shines by itself or keeps its colour in any light. */
    plain(pts, n, css) {
      if (dot(turn(lean(normalize(n))), VIEW) <= 0.02) return;
      path(pts);
      g.closePath();
      g.fillStyle = css;
      g.fill();
    },
    glass(pts, n, own) {
      const m = turn(lean(normalize(n)));
      if (dot(m, VIEW) <= 0.02) return;
      path(pts);
      g.closePath();
      const c0 = own || GLASS[mode];
      const k = mode === 'night' && !own ? 1 : 0.86 + 0.34 * Math.max(0, dot(m, SUN));
      g.fillStyle = `rgb(${c0.map((v) => Math.min(255, Math.round(v * k))).join(',')})`;
      g.fill();
    },
    /** Glass that mirrors the sky: `low` at its lower edge, `high` at the upper one, and a slanting gleam. Points: two below, two above. */
    mirror(pts, n, low, high, gleam = 0.2) {
      const m = turn(lean(normalize(n)));
      if (dot(m, VIEW) <= 0.02) return;
      const mid = (a, b) => at([0, 1, 2].map((k) => (a[k] + b[k]) / 2));
      const a = mid(pts[0], pts[1]); const b = mid(pts[3], pts[2]);
      const k = 0.94 + 0.14 * Math.max(0, dot(m, SUN));
      const css = (v) => `rgb(${v.map((c) => Math.min(255, Math.round(c * k))).join(',')})`;
      const f = g.createLinearGradient(a[0], a[1], b[0], b[1]);
      f.addColorStop(0, css(low)); f.addColorStop(0.45, css(low.map((v, i) => v * 0.62 + high[i] * 0.38))); f.addColorStop(1, css(high));
      path(pts); g.closePath(); g.fillStyle = f; g.fill();
      if (gleam > 0) { const q = (u, v) => [0, 1, 2].map((i) => (pts[0][i] * (1 - u) + pts[1][i] * u) * (1 - v) + (pts[3][i] * (1 - u) + pts[2][i] * u) * v); path([q(0.50, 0), q(0.68, 0), q(0.90, 1), q(0.72, 1)]); g.closePath(); g.fillStyle = `rgba(255,255,255,${mode === 'night' ? gleam * 0.4 : gleam})`; g.fill(); }
    },
    /** Shadow on the ground of the outlines given (points in metres), and the dark right under the thing. */
    shade(outlines, foot, fair) {
      const flat = [];
      for (const line of outlines) for (const p of line) { const q = turn([p[0], p[1], 0]); flat.push([q[0] + p[2] * 0.40, q[1] * 0.5 - p[2] * 0.497]); }
      const fill = (pts, css) => { g.beginPath(); pts.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); g.closePath(); g.fillStyle = css; g.fill(); };
      if (fair && mode !== 'night') fill(hull(flat), mode === 'sunset' ? 'rgba(26,18,46,0.32)' : 'rgba(16,22,46,0.36)');
      for (const k of [1.05, 0.99]) fill(foot.map((p) => at([p[0] * k, p[1] * k, 0])), 'rgba(8,11,22,0.30)');
    },
    /** Which of two things on the same deck is nearer to the camera: larger is nearer. */
    near: (p) => turn(p)[1],
    done() {
      if (SS === 1) return { canvas: big, cx: w / 2, cy: up, mpp };
      const out = document.createElement('canvas');
      out.width = w;
      out.height = h;
      const o = out.getContext('2d');
      o.imageSmoothingEnabled = true;
      o.imageSmoothingQuality = 'high';
      o.drawImage(big, 0, 0, w, h);
      return { canvas: out, cx: w / 2, cy: up, mpp };
    },
  };
  return stage;
}

/** Rectangle with rounded corners seen from above. Corners in the order front right, front left, rear left, rear right. */
export function plan(l0, l1, w, r, n = 3) {
  const pts = [];
  const corner = (l, y, from) => { for (let i = 0; i <= n; i++) { const a = ((from - (i / n) * 90) * Math.PI) / 180; pts.push([l + Math.cos(a) * r, y + Math.sin(a) * r]); } };
  corner(l1 - r, w - r, 90);
  corner(l1 - r, -(w - r), 0);
  corner(l0 + r, -(w - r), -90);
  corner(l0 + r, w - r, -180);
  return pts;
}

/** Names the sides between the points of `plan`. */
export function sideOf(j, n = 3) {
  const k = Math.floor(j / (n + 1));
  return (j % (n + 1)) < n ? ['fr', 'fl', 'rl', 'rr'][k] : ['front', 'left', 'rear', 'right'][k];
}

export const level = (line, z) => line.map(([l, w]) => [l, w, typeof z === 'function' ? z(l) : z]);

/** Skin over outlines stacked on each other. `paint(layer, side)` gives a colour, 'glass' or nothing; `lid` closes the top. */
export function loft(st, rings, paint, lid = null, n = 3) {
  for (let i = 0; i + 1 < rings.length; i++) {
    const low = rings[i]; const high = rings[i + 1];
    const c = [0, 1, 2].map((k) => (low.reduce((s, p) => s + p[k], 0) + high.reduce((s, p) => s + p[k], 0)) / (2 * low.length));
    for (let j = 0; j < low.length; j++) {
      const m = (j + 1) % low.length;
      const colour = paint(i, sideOf(j, n));
      if (!colour) continue;
      const q = [low[j], low[m], high[m], high[j]];
      const nrm = across(q, c);
      if (!nrm) continue;
      if (colour === 'glass') { if (st.face(q, nrm, [40, 48, 60])) st.glass(q, nrm); } else st.face(q, nrm, colour);
    }
  }
  if (lid) st.face(rings[rings.length - 1], [0, 0, 1], lid);
}

/** Normal of a four-cornered face, away from the middle `c` of the solid. */
export function across(q, c) {
  const u = [0, 1, 2].map((k) => q[2][k] - q[0][k]); const v = [0, 1, 2].map((k) => q[3][k] - q[1][k]);
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  if (Math.hypot(...n) < 1e-7) return null;
  const mid = [0, 1, 2].map((k) => (q[0][k] + q[1][k] + q[2][k] + q[3][k]) / 4 - c[k]);
  return dot(n, mid) < 0 ? n.map((x) => -x) : n;
}

/** Part of a four-cornered face: u from the first to the second corner, v from the bottom to the top. */
export function part(q, u0, u1, v0, v1) {
  const at = (u, v) => [0, 1, 2].map((k) => (q[0][k] * (1 - u) + q[1][k] * u) * (1 - v) + (q[3][k] * (1 - u) + q[2][k] * u) * v);
  return [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)];
}

/** Box with straight edges. */
export function block(st, l0, l1, w0, w1, z0, z1, rgb, top = rgb) {
  st.face([[l0, w0, z0], [l1, w0, z0], [l1, w0, z1], [l0, w0, z1]], [0, -1, 0], rgb);
  st.face([[l0, w1, z0], [l1, w1, z0], [l1, w1, z1], [l0, w1, z1]], [0, 1, 0], rgb);
  st.face([[l0, w0, z0], [l0, w1, z0], [l0, w1, z1], [l0, w0, z1]], [-1, 0, 0], rgb);
  st.face([[l1, w0, z0], [l1, w1, z0], [l1, w1, z1], [l1, w0, z1]], [1, 0, 0], rgb);
  st.face([[l0, w0, z1], [l1, w0, z1], [l1, w1, z1], [l0, w1, z1]], [0, 0, 1], top);
}

/** Wheels of one axle on the outside of the body, `w` from the middle. */
export function wheels(st, l, w, r, arch = true) {
  for (const s of [-1, 1]) {
    const disc = (k, y = 0) => Array.from({ length: 16 }, (_, i) => { const a = (i / 16) * Math.PI * 2; return [l + Math.cos(a) * r * k, s * (w + y), r + Math.sin(a) * r * k]; });
    if (arch) st.face(disc(1.22, -0.01).map((p) => [p[0], p[1], Math.max(0.2, p[2])]), [0, s, 0], [26, 28, 36]);
    st.face(disc(1), [0, s, 0], [44, 46, 54]);
    st.face(disc(0.62, 0.01), [0, s, 0], [178, 184, 194]);
    st.face(disc(0.24, 0.02), [0, s, 0], [84, 90, 102]);
  }
}

/** Direction on the ground of a direction on the screen. */
export function onGround(tx, ty) {
  const l = Math.hypot(tx, ty * 2) || 1;
  return [tx / l, (ty * 2) / l];
}

/** Number of the nearest painted heading. */
export const indexOf = (gx, gy, count = 64) => ((Math.round((Math.atan2(gy, gx) / (Math.PI * 2)) * count) % count) + count) % count;

/** Places the points of a model on the canvas: metres along, to starboard, up. */
export function frameOf(cam, wx, wy, index, wScale, grow = 1, count = 64) {
  const a = (index / count) * Math.PI * 2;
  const c = Math.cos(a); const s = Math.sin(a);
  const k = ((cam.scale * wScale) / UNIT) * grow;                      // canvas pixels per metre
  const ox = cam.offsetX + wx * cam.scale; const oy = cam.offsetY + wy * cam.scale;
  return { k, ox, oy, c, s, at: (l, w, z = 0) => [ox + (c * l - s * w) * k, oy + ((s * l + c * w) * 0.5 - z * RISE) * k] };
}

/** A painted model made smaller, for views from far away: once per size, a little larger than needed (at most 1.4 times). */
function smaller(sprite, s) {
  const step = Math.ceil(Math.log2(s) * 2); const q = 2 ** (step / 2);
  const all = sprite.small || (sprite.small = new Map());
  let c = all.get(step);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(sprite.canvas.width * q)); c.height = Math.max(1, Math.ceil(sprite.canvas.height * q));
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(sprite.canvas, 0, 0, c.width, c.height);
  all.set(step, c);
  return c;
}

/** Puts a painted model on the canvas. */
export function blit(g, sprite, f, dy = 0) {
  const s = f.k * (sprite.mpp || MPP);
  g.imageSmoothingEnabled = s < 0.96 || Math.abs(s - Math.round(s)) > 0.03;
  g.imageSmoothingQuality = 'low';
  const w = sprite.canvas.width * s; const h = sprite.canvas.height * s;
  const x = f.ox - sprite.cx * s; const y = f.oy - sprite.cy * s + dy;
  const whole = !g.imageSmoothingEnabled;
  g.drawImage(s < 0.6 ? smaller(sprite, s) : sprite.canvas, whole ? Math.round(x) : x, whole ? Math.round(y) : y, w, h);
}

const cones = new Map();

/** A soft cone of light, painted once per colour: bright at the lamp, fading along its length and to both sides. */
function cone(rgb) {
  let c = cones.get(rgb);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = 128;
  c.height = 96;
  const g = c.getContext('2d');
  const img = g.createImageData(c.width, c.height);
  const [r, gg, b] = rgb.split(',').map(Number);
  for (let v = 0; v < c.height; v++) {
    for (let u = 0; u < c.width; u++) {
      const x = (u + 0.5) / c.width; const y = Math.abs(((v + 0.5) / c.height) * 2 - 1);
      const side = Math.max(0, Math.min(1, (1 - y / (0.30 + 0.70 * x)) / 0.34));
      const end = Math.max(0, 1 - Math.hypot(x, y * 0.36));
      const i = (v * c.width + u) * 4;
      img.data[i] = r; img.data[i + 1] = gg; img.data[i + 2] = b;
      img.data[i + 3] = Math.round(255 * side * side * (3 - 2 * side) * end ** 1.25 * Math.min(1, x * 14));
    }
  }
  g.putImageData(img, 0, 0);
  cones.set(rgb, c);
  return c;
}

/** Light thrown on the ground from `l0` over `len` metres (backwards if negative) by lamps `w` metres to each side. */
export function beam(g, f, l0, len, w, rgb, a) {
  const c = cone(rgb);
  const l = (len * 1.22) / c.width; const b = ((w * 0.62 + Math.abs(len) * 0.32) * 2) / c.height;
  const [x, y] = f.at(l0, (-b * c.height) / 2);
  g.save();
  g.globalAlpha *= Math.min(1, a * 1.5);
  g.imageSmoothingEnabled = true;
  g.transform(f.c * f.k * l, f.s * 0.5 * f.k * l, -f.s * f.k * b, f.c * 0.5 * f.k * b, x, y);
  g.drawImage(c, 0, 0);
  g.restore();
}
