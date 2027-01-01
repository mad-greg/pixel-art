/**
 * The boats of the two lake scenes as small solids in metres, like those of boats.js: the paddle steamer of 1835, the flat Weidlinge that are rowed standing, and
 * the work boat of the lake station with its winch. A hull is painted once for each heading, light and size, in layers, so that people stand between the two
 * bulwarks; wheels, oars, foam, smoke, lines and people are drawn live.
 */
import { drawFlag, drawWake, drawBow, hullLine, houseLine, raise, planks, straightTrail, water, waterShade } from './boats.js?v=33.14';
import { LIGHT, MPP, block, blit, inTime, makeStage } from './solid.js?v=33.14';
import { drawFigure } from './lake_figures.js?v=33.14';

const DARK = [44, 42, 48], OCHRE = [220, 186, 112], WOOD = [166, 122, 80], DECKS = [198, 162, 116], CREAM = [238, 230, 210], GREEN = [52, 84, 72];
const SIZES = [1, 2, 4, 6];                                              // times the resolution of the picture
const sizeOf = (k) => SIZES.find((n) => (n / MPP) >= k * 0.76) || 6;
export const css = (rgb, mode, d = 0.8) => { const { amb, sun } = LIGHT[mode]; return `rgb(${rgb.map((v, i) => Math.min(255, Math.round(v * (amb[i] + sun[i] * d)))).join(',')})`; };

const MOST = 26, kept = new Map();                                       // models kept; the one unused for longest goes
/** A model in layers from the store. A size that is new is painted one layer per picture; until then a smaller one serves, at first the coarsest. */
export function model(name, layers, k, paint, still) {
  const want = sizeOf(k), get = (n) => { const key = `${name}|${n}`; let m = kept.get(key); if (m) kept.delete(key); else m = { parts: {}, n: 0 }; kept.set(key, m); return m; };
  const add = (m, n, must) => { while (m.n < layers.length) { const l = layers[m.n], s = inTime(() => paint(l, l === 'mirror' ? 1 : n), must); if (!s) return false; m.parts[l] = s; m.n++; if (!must) return m.n === layers.length; } return true; };
  let m = get(want);
  if (m.n < layers.length) {
    if (still || want === 1) add(m, want, true); else if (!add(m, want, false)) {
      const other = SIZES.slice().reverse().find((n) => n !== want && kept.get(`${name}|${n}`)?.n === layers.length); m = get(other || 1); if (!other) add(m, 1, true);
    }
  }
  while (kept.size > MOST) kept.delete(kept.keys().next().value);
  return m.parts;
}
/** The scene is over: the pictures are given back. */
export const forget = () => kept.clear();

/** The sides of an open boat between two outlines: outer faces that look at us, and the inside of those that do not. */
export function sides(st, low, high, outer, inner, which) {
  const n = low.length, mid = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, nrm = [high[i][1] - high[j][1], high[j][0] - high[i][0], 0], mx = (high[i][0] + high[j][0]) / 2, my = (high[i][1] + high[j][1]) / 2, out = nrm[0] * mx * 0.02 + nrm[1] * my < 0 ? nrm.map((v) => -v) : nrm;
    if (which === 'outer') { out[2] = 0.12 * Math.hypot(out[0], out[1]); for (const [a, b, rgb] of outer) st.face([mid(low[i], high[i], a), mid(low[j], high[j], a), mid(low[j], high[j], b), mid(low[i], high[i], b)], out, rgb); } else st.face([low[i], low[j], high[j], high[i]], out.map((v) => -v), inner);
  }
}
const poly = (g, pts, fill) => { g.fillStyle = fill; g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.fill(); };

// ---------------------------------------------------------------------------------------------------------------- the Minerva

const L = 30, B = 5, BOW = L / 2;
const deck = (l) => 1.35 + 0.5 * Math.max(0, l / BOW) ** 2.2 + 0.28 * Math.max(0, -l / BOW) ** 2, rail = (l) => deck(l) + 0.72;
const LINE = hullLine(L, B, 0.36, 20), WATER = LINE.map(([l, w]) => [l * (l > 0 ? 0.93 : 0.955), w * 0.8]);
const AXLE = { l: 0.1, z: 1.32, r: 1.98, w0: 2.62, w1: 3.86 }, BOX = { r: 2.3, z: 1.32, w0: 2.4, w1: 4.02 };
const FUNNEL = { l: 2.5, z: 11.4, r: 0.36 }, MAST = { l: 8.9, z: 12.4 }, STAFF = { l: -14.9, z: 5.2 };
export const deckHeight = deck;
export const BRIDGE = 3.72;

function paintMinerva(layer, fine, heading, mode, near) {
  const size = { back: { up: 9, down: 6.4 }, mid: { up: 12.8, down: 4.2 }, front: { up: 15.4, down: 6 }, box: { up: 4.6, down: 4.4 }, mirror: { up: 5, down: 15.4 } }[layer], reach = { box: 5, mid: 13 }[layer] || 16.2;      // no larger than needed at her two courses
  const st = makeStage({ reach, height: 12, ...size }, heading, mode, 0, fine), { g } = st;
  const ring = (l, z, r) => Array.from({ length: 14 }, (_, i) => { const a = (i / 14) * 6.2832; return [l + Math.cos(a) * r, Math.sin(a) * r, z]; });
  const tube = (l, z0, z1, r0, r1, rgb) => { const p = ring(l, z0, r0), q = ring(l, z1, r1); for (let i = 0; i < 14; i++) { const a = ((i + 0.5) / 14) * 6.2832; st.face([p[i], p[(i + 1) % 14], q[(i + 1) % 14], q[i]], [Math.cos(a), Math.sin(a), 0], rgb); } };
  const arc = (w, k = 1, n = 16) => Array.from({ length: n + 1 }, (_, i) => { const a = (i / n) * Math.PI; return [AXLE.l + Math.cos(a) * BOX.r * k, w, BOX.z + Math.sin(a) * BOX.r * k]; });

  const outer = [[0, 0.14, [136, 46, 38]], [0.14, 0.58, DARK], [0.58, 0.67, [232, 190, 96]], [0.67, 0.92, [138, 86, 46]], [0.92, 1, [182, 134, 84]]];
  if (layer === 'mirror') {                                              // everything the lake shows upside down
    sides(st, raise(WATER, 0), raise(LINE, (l) => -rail(l)), outer, null, 'outer');
    const w = near * BOX.w1; st.path(arc(w).map(([l, q, z]) => [l, q, -z])); g.closePath(); g.fillStyle = st.lit([172, 166, 150], [0, 0.6, 0.2]); g.fill();
    st.line([[FUNNEL.l, 0, -2.4], [FUNNEL.l, 0, -FUNNEL.z]], [34, 34, 38], 0.72); st.line([[MAST.l, 0, -2], [MAST.l, 0, -MAST.z]], WOOD, 0.2);
    for (let i = 0; i < 12; i++) { const l = -13.3 + i * 0.8; st.path([[l, near * 2.05, -3.6], [l + 0.8, near * 2.05, -3.6], [l + 0.8, 0, -4.45], [l, 0, -4.45]]); g.closePath(); g.fillStyle = st.lit(i % 2 ? [96, 122, 146] : [190, 186, 172], [0, 0.6, 0.2]); g.fill(); }
    return st.done();
  }
  /** Paddle box: half a drum beside the hull on its beams. */
  const box = (side, far) => {
    const a0 = arc(side * BOX.w0), a1 = arc(side * BOX.w1), n = a0.length - 1, plate = (z) => [[AXLE.l - BOX.r - 2.3, side * 2.3, z], [AXLE.l - BOX.r - 0.3, side * (BOX.w1 + 0.08), z], [AXLE.l + BOX.r + 0.3, side * (BOX.w1 + 0.08), z], [AXLE.l + BOX.r + 2.3, side * 2.3, z]], lo = plate(1.12), hi = plate(1.32);
    if (far) st.face(a0, [0, -side, 0], [176, 160, 136]);
    st.face([lo[0], lo[1], hi[1], hi[0]], [-0.6, side, 0], [150, 106, 66]); st.face([lo[2], lo[3], hi[3], hi[2]], [0.6, side, 0], [150, 106, 66]); st.face([hi[0], hi[1], [AXLE.l - BOX.r, side * BOX.w1, 1.32], [AXLE.l - BOX.r, side * 2.3, 1.32]], [0, 0, 1], DECKS); st.face([hi[2], hi[3], [AXLE.l + BOX.r, side * 2.3, 1.32], [AXLE.l + BOX.r, side * BOX.w1, 1.32]], [0, 0, 1], DECKS);
    for (let i = 0; i < n; i++) { const a = ((i + 0.5) / n) * Math.PI; st.face([a0[i], a0[i + 1], a1[i + 1], a1[i]], [Math.cos(a), 0, Math.sin(a)], [72, 92, 84]); }
    if (!st.face(a1, [0, side, 0], CREAM)) return;
    const y = side * (BOX.w1 + 0.02), at = (a, r) => [AXLE.l + Math.cos(a) * r, y, BOX.z + Math.sin(a) * r];
    for (let i = 0; i < 11; i++) {                                       // rays like those of a rising sun
      const a = ((i + 0.5) / 11) * Math.PI, d = 0.075; st.path([at(a - d, 2.0), at(a + d, 2.0), at(a + d * 1.5, 1.12), at(a - d * 1.5, 1.12)]); g.closePath(); g.fillStyle = st.lit(i % 2 ? [186, 74, 56] : GREEN, [0, side * 0.9, 0.3]); g.fill();
    }
    st.line(arc(y, 0.955), OCHRE, 0.12); st.line(arc(y, 1.0), [120, 86, 56], 0.09);
    const band = [[AXLE.l - 1.86, y, 1.36], [AXLE.l + 1.86, y, 1.36], [AXLE.l + 1.86, y, 2.0], [AXLE.l + 1.62, y, 2.1], [AXLE.l - 1.62, y, 2.1], [AXLE.l - 1.86, y, 2.0]];
    st.path(band); g.closePath(); g.fillStyle = st.lit(GREEN, [0, side * 0.9, 0.3]); g.fill(); st.line([...band, band[0]], OCHRE, 0.06);
    // her name, written on the board: from the bow on her port side, from the stern on the other
    const from = st.at([AXLE.l, y, 1.52]), one = st.at([AXLE.l + side, y, 1.52]), up = st.at([AXLE.l, y, 0.52]);
    g.save(); g.transform((one[0] - from[0]) * 0.1, (one[1] - from[1]) * 0.1, (up[0] - from[0]) * 0.1, (up[1] - from[1]) * 0.1, from[0], from[1]);
    g.font = 'bold 5.4px Georgia, "Times New Roman", serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillStyle = st.lit([246, 214, 132], [0, 0.6, 0.8]); g.fillText('MINERVA', 0, 0); g.restore();
  };
  if (layer === 'box') { box(near, false); return st.done(); }

  if (layer === 'back') {
    waterShade(st, LINE, 2.6, mode);
    box(-near, true);
    const inner = LINE.map(([l, w]) => [l * 0.985, w * 0.95]);
    st.face(raise(inner, deck), [0, 0, 1], DECKS); planks(st, inner, deck, 0.3, [120, 86, 56], 0.34);
    sides(st, raise(inner, deck), raise(inner, rail), null, [206, 194, 170], 'inner');
    st.line([...inner.map(([l, w]) => [l, w, rail(l)]), [inner[0][0], inner[0][1], rail(inner[0][0])]], [150, 106, 66], 0.13);
    st.line([[BOW - 0.6, 0, rail(BOW)], [BOW + 2.6, 0, rail(BOW) + 1.0]], [120, 84, 54], 0.2);      // bowsprit
    // hatches, windlass, luggage
    block(st, 5.6, 6.9, -0.65, 0.65, 1.4, 1.95, [150, 104, 64], [176, 126, 80]); for (const l of [5.95, 6.25, 6.55]) st.line([[l, -0.55, 1.97], [l, 0.55, 1.97]], [108, 72, 46], 0.05);
    block(st, 11.6, 12.0, -0.8, 0.8, 1.7, 2.15, [104, 72, 48]); st.line([[11.8, -1, 2.0], [11.8, 1, 2.0]], [70, 60, 56], 0.24);
    block(st, 4.3, 5.0, -near * 1.6, -near * 0.8, 1.4, 1.9, [122, 76, 50], [150, 98, 64]); block(st, 4.45, 4.95, -near * 1.45, -near * 0.95, 1.9, 2.25, [84, 98, 84]);
    return st.done();
  }
  if (layer === 'mid') {
    // engine casing with its skylight, the funnel through the boiler casing, a bridge from box to box
    block(st, -2.6, 0.9, -0.95, 0.95, 1.38, 2.25, [150, 104, 64], [168, 122, 80]);
    for (let i = 0; i < 4; i++) st.glass([[-2.3 + i * 0.78, near * 0.96, 1.62], [-1.75 + i * 0.78, near * 0.96, 1.62], [-1.75 + i * 0.78, near * 0.96, 2.05], [-2.3 + i * 0.78, near * 0.96, 2.05]], [0, near, 0]);
    block(st, 1.5, 3.6, -0.85, 0.85, 1.38, 2.55, [70, 66, 70], [90, 86, 88]);
    block(st, 0.15, 1.35, -0.56, 0.56, 2.45, 3.22, [196, 118, 56], [228, 168, 88]);
    tube(FUNNEL.l, 2.5, 3.0, 0.56, 0.5, [92, 58, 44]); tube(FUNNEL.l, 3.0, FUNNEL.z, 0.42, FUNNEL.r, [58, 56, 62]); tube(FUNNEL.l, 6.7, 6.95, 0.44, 0.44, [232, 190, 96]); tube(FUNNEL.l, 9.2, 9.42, 0.42, 0.42, [232, 190, 96]); tube(FUNNEL.l, FUNNEL.z - 0.55, FUNNEL.z, FUNNEL.r, 0.56, [48, 46, 52]);
    st.face(ring(FUNNEL.l, FUNNEL.z, 0.56), [0, 0, 1], [20, 20, 22]);
    for (const [l, w] of [[-0.6, -2.2], [-0.6, 2.2], [6.6, -2.0], [6.6, 2.0]]) { g.globalAlpha = 0.6; st.line([[FUNNEL.l, 0, 9.2], [l, w, rail(l)]], [70, 68, 74], 0.05); g.globalAlpha = 1; }
    block(st, -0.55, 0.65, -2.5, 2.5, BRIDGE - 0.14, BRIDGE, [140, 98, 62], DECKS);
    for (const l of [-0.55, 0.65]) { const far = st.near([l, 0, 0]) < st.near([0.05, 0, 0]); if (!far) continue; for (const z of [0.45, 0.9]) st.line([[l, -2.5, BRIDGE + z], [l, 2.5, BRIDGE + z]], [232, 226, 212], 0.05); for (let w = -2.5; w < 2.6; w += 1.25) st.line([[l, w, BRIDGE], [l, w, BRIDGE + 0.9]], [232, 226, 212], 0.06); }
    // the wheel of the helmsman, right aft
    st.line([[-12.6, 0, deck(-12.6)], [-12.6, 0, 2.5]], [104, 72, 48], 0.2); const wheel = Array.from({ length: 15 }, (_, i) => { const a = (i / 14) * 6.2832; return [-12.45, Math.cos(a) * 0.5, 2.55 + Math.sin(a) * 0.5]; }); st.line(wheel, [150, 98, 60], 0.09); for (let i = 0; i < 4; i++) st.line([wheel[i], wheel[i + 7]], [150, 98, 60], 0.05);
    return st.done();
  }
  // ---- in front of the people: the side that looks at us, mast and rigging, the awning, a string of pennants
  sides(st, raise(WATER, 0), raise(LINE, rail), outer, null, 'outer');
  for (const [from, to] of [[-12.4, -4.2], [5.2, 10.6]]) for (let l = from; l < to; l += 1.25) {      // the windows of the cabins
    const e = (q) => { const i = LINE.findIndex((p, n) => n <= 20 && p[0] <= q), a = LINE[Math.max(1, i) - 1], b = LINE[Math.max(1, i)], t = (a[0] - q) / (a[0] - b[0] || 1); return near * (a[1] + (b[1] - a[1]) * t); }, w0 = e(l) * 0.985, w1 = e(l + 0.6) * 0.985;
    const q = (d) => [[l - d, w0 + near * 0.02, 1.14 - d], [l + 0.6 + d, w1 + near * 0.02, 1.14 - d], [l + 0.6 + d, w1 + near * 0.03, 1.56 + d], [l - d, w0 + near * 0.03, 1.56 + d]];
    st.plain(q(0.075), [0, near, 0], st.lit(OCHRE, [0, near * 0.9, 0.3])); st.glass(q(0), [0, near, 0]);
  }
  const g2 = near * 1.75, posts = [-12.9, -10.0, -7.1, -4.2], top = 3.95, crown = 4.45;
  for (const l of posts) st.line([[l, g2 * 1.12, rail(l) - 0.1], [l, g2 * 1.12, top]], [226, 218, 200], 0.09);
  const slope = (w0, z0, w1, z1, l0, l1, rgb, n) => st.face([[l0, w0, z0], [l1, w0, z0], [l1, w1, z1], [l0, w1, z1]], n, rgb);
  for (let i = 0; i < 12; i++) {                                        // striped canvas, a little arched
    const l0 = -13.3 + i * 0.8, l1 = l0 + 0.8, rgb = i % 2 ? [120, 150, 176] : [244, 236, 214];
    for (const s of [-near, near]) slope(s * 2.05, top, 0, crown, l0, l1, rgb, [0, s * 0.24, 1]);
    const w = near * 2.05; st.path([[l0, w, top], [l1, w, top], [l1, w, top - 0.2], [(l0 + l1) / 2, w, top - 0.4], [l0, w, top - 0.2]]); g.closePath(); g.fillStyle = st.lit(rgb, [0, near * 0.95, 0.2], 0.94); g.fill();
  }
  const endL = st.near([1, 0, 0]) > 0 ? -3.7 : -13.3; st.face([[endL, -2.05, top], [endL, 2.05, top], [endL, 0, crown]], [endL < -5 ? -1 : 1, 0, 0], [226, 216, 192]);
  // mast with a furled sail, shrouds
  st.line([[MAST.l, 0, deck(MAST.l)], [MAST.l, 0, MAST.z]], [178, 134, 88], 0.24); st.line([[MAST.l, 0, 8.6], [MAST.l, 0, MAST.z]], [226, 206, 160], 0.15);
  st.line([[MAST.l - 0.2, 0, 3.5], [MAST.l - 4.6, 0, 4.1]], [150, 106, 66], 0.14); st.line([[MAST.l - 0.4, 0, 3.75], [MAST.l - 4.3, 0, 4.3]], [236, 226, 200], 0.32); for (let i = 0; i < 5; i++) { const l = MAST.l - 0.9 - i * 0.8; st.line([[l, 0, 3.6 + i * 0.1], [l, 0, 4.0 + i * 0.1]], [120, 92, 60], 0.06); }
  g.globalAlpha = 0.65; for (const w of [-2.1, 2.1]) for (const d of [-0.5, 0.5]) st.line([[MAST.l + d - 0.4, w, rail(MAST.l)], [MAST.l, 0, 9.4]], [74, 66, 60], 0.05); g.globalAlpha = 1;
  // dressed for the day: nautical signal flags & swallowtail pennants from the bowsprit over the mast to the stern
  const rope = (a, b, sag, n) => {
    const pts = Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return [a[0] + (b[0] - a[0]) * t, 0, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t)]; });
    st.line(pts, [90, 80, 74], 0.04);
    const pal = [[34, 96, 178], [248, 246, 238], [214, 42, 40], [238, 190, 62]];
    for (let i = 0; i < n; i++) {
      const p = pts[i], q = pts[i + 1], t = 0.72, fl = 0.07 * Math.sin(i * 1.9);
      const qx = p[0] + (q[0] - p[0]) * t, qz = p[2] + (q[2] - p[2]) * t;
      const mz = (p[2] + qz) * 0.5 - 0.58;
      if (i % 3 === 0) { // rectangular Zürich / Swiss signal flag
        st.path([p, [qx, 0, qz], [qx, fl, qz - 0.54], [p[0], fl, p[2] - 0.54]]); g.closePath();
        g.fillStyle = st.lit(i % 6 === 0 ? pal[0] : pal[2], [0, 0.7, 0.5]); g.fill();
        st.path(i % 6 === 0
          ? [p, [qx, fl, qz - 0.54], [p[0], fl, p[2] - 0.54]]
          : [[p[0] + (qx - p[0]) * 0.25, fl * 0.5, p[2] - 0.20], [p[0] + (qx - p[0]) * 0.75, fl * 0.5, qz - 0.20], [p[0] + (qx - p[0]) * 0.75, fl * 0.5, qz - 0.34], [p[0] + (qx - p[0]) * 0.25, fl * 0.5, p[2] - 0.34]]);
        g.closePath(); g.fillStyle = st.lit(pal[1], [0, 0.7, 0.5]); g.fill();
      } else if (i % 3 === 1) { // swallowtail burgee
        st.path([p, [qx, 0, qz], [(p[0] + qx) * 0.5, fl * 0.7, mz + 0.14], [p[0], fl, mz]]); g.closePath();
        g.fillStyle = st.lit(pal[i % 4], [0, 0.7, 0.5]); g.fill();
      } else { // triangular pennant
        st.path([p, [qx, 0, qz], [(p[0] + qx) * 0.5, fl * 1.1, mz - 0.04]]); g.closePath();
        g.fillStyle = st.lit(pal[(i + 1) % 4], [0, 0.7, 0.5]); g.fill();
      }
    }
  };
  rope([BOW + 2.5, rail(BOW) + 1.05], [MAST.l, 11.9], 0.35, 15); rope([MAST.l, 11.9], [STAFF.l, STAFF.z], 1.1, 30);
  st.line([[STAFF.l + 0.3, 0, rail(STAFF.l)], [STAFF.l, 0, STAFF.z]], [226, 206, 160], 0.1);
  return st.done();
}
const minerva = (index, mode, near, k, still) => model(`minerva|${index}|${mode}`, ['back', 'mid', 'front', 'box', 'mirror'], k, (layer, fine) => paintMinerva(layer, fine, (index / 64) * 6.2832, mode, near), still);

/** The wheel under its box: floats, spokes and rims turn; what is under water is cut off by the lake. */
function drawWheel(g, f, near, turn, mode, r) {
  const { l, z, w0, w1 } = AXLE, R = AXLE.r, at = (a, q, w) => f.at(l + Math.cos(a) * q, near * w, z + Math.sin(a) * q), N = 12, k = f.k;
  g.save(); g.beginPath(); [f.at(l - R - 0.4, near * w0, z + 0.2), f.at(l + R + 0.4, near * w0, z + 0.2), f.at(l + R + 0.4, near * (w1 + 0.2), z), f.at(l + R + 0.4, near * (w1 + 0.05), 0.02), f.at(l - R - 0.4, near * (w1 + 0.05), 0.02), f.at(l - R - 0.4, near * (w1 + 0.2), z)].forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.clip();
  poly(g, [f.at(l - R - 0.2, near * w0, 1.4), f.at(l + R + 0.2, near * w0, 1.4), f.at(l + R - 0.2, near * w0, -0.2), f.at(l - R + 0.2, near * w0, -0.2)], css([24, 24, 28], mode));
  const float = [], a0 = ((turn % 0.5236) + 0.5236) % 0.5236;
  for (let i = 0; i < N; i++) { const a = a0 + (i / N) * 6.2832; if (Math.sin(a) < 0.12) float.push(a); }
  if (k > 3) { g.strokeStyle = css([96, 44, 36], mode); g.lineWidth = Math.max(0.6, 0.07 * k); g.beginPath(); for (const a of float) { const p = at(a, 0.2, w0 + 0.12), q = at(a, R, w0 + 0.12); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); } g.stroke(); }
  for (const a of float) { const p = [at(a, R, w0 + 0.06), at(a, R, w1), at(a, R - 0.52, w1), at(a, R - 0.52, w0 + 0.06)]; poly(g, p, css([176, 92, 62], mode, 0.35 + 0.65 * Math.abs(Math.cos(a)))); }
  g.strokeStyle = css([150, 58, 44], mode); g.lineWidth = Math.max(0.7, 0.085 * k);
  g.beginPath(); for (const a of float) { const p = at(a, 0.2, w1 + 0.02), q = at(a, R, w1 + 0.02); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); } g.stroke();
  for (const q of [R - 0.06, R - 0.56]) { g.beginPath(); for (let i = 0; i <= 12; i++) { const p = at(Math.PI + (i / 12) * Math.PI, q, w1 + 0.03); if (i) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); } g.stroke(); }
  g.restore();
  if (r > 0.04) for (let i = 0; i < 5; i++) {                            // water thrown up where the floats come out
    const b = ((turn * 1.9 + i * 0.37) % 1 + 1) % 1, p = f.at(l - 1.2 - b * 1.7, near * (w1 - 0.1 - 0.25 * (i % 3)), 0.15 + 1.0 * b * (1 - b) * r), s = (0.42 - 0.2 * b) * k;
    g.fillStyle = water(mode, 0.75 * r * (1 - b)); g.beginPath(); g.ellipse(p[0], p[1], s, s * 0.6, 0, 0, 6.2832); g.fill();
  }
}

const soft = new Map();
/** A soft lump, painted once: smoke with a lit and a shaded side, or churned water. */
function lump(kind, mode) {
  const key = kind + mode; let c = soft.get(key); if (c) return c;
  c = document.createElement('canvas'); c.width = 64; c.height = 64; const g = c.getContext('2d');
  const spot = (x, y, r, rgb, a) => { const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, `rgba(${rgb},${a})`); q.addColorStop(0.55, `rgba(${rgb},${a * 0.6})`); q.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = q; g.fillRect(0, 0, 64, 64); };
  if (kind === 'smoke') { const [dim, lit] = mode === 'night' ? ['30,34,48', '58,64,84'] : mode === 'sunset' ? ['92,70,74', '196,156,140'] : ['74,72,78', '150,146,146']; spot(34, 35, 29, dim, 0.8); spot(26, 25, 20, lit, 0.7); } else {
    const rgb = mode === 'night' ? '150,190,232' : mode === 'sunset' ? '255,236,216' : '240,251,255'; for (let i = 0; i < 9; i++) { const a = i * 2.4, r = 5 + i * 2.3; spot(32 + Math.cos(a) * r, 32 + Math.sin(a) * r, 11 - i * 0.4, rgb, 0.62); }
  }
  soft.set(key, c); return c;
}

/** Zurich's flag, white and blue parted by a slanting line, streaming from its staff with dual-harmonic wave. */
function zurichFlag(g, p, h, t, mode) {
  if (h < 1.8) return;
  const N = 12, w = h * 1.32;
  const y = (u) => (Math.sin(u * 5.2 - t * 4.8) + 0.24 * Math.sin(u * 10.4 - t * 7.2)) * h * 0.085 * u + u * u * h * 0.095;
  const xAt = (u) => p[0] + w * (u - 0.03 * u * Math.sin(u * 5.2 - t * 4.8));
  const col = (rgb, u) => css(rgb, mode, 0.74 + 0.34 * Math.cos(u * 5.2 - t * 4.8));
  for (let i = 0; i < N; i++) {
    const a = i / N, b = (i + 1) / N, x0 = xAt(a), x1 = xAt(b) + 0.45, ya = p[1] + y(a), yb = p[1] + y(b);
    poly(g, [[x0, ya], [x1, yb], [x1, yb + h * b], [x0, ya + h * a]], col([248, 248, 244], a));
    poly(g, [[x0, ya + h * a], [x1, yb + h * b], [x1, yb + h], [x0, ya + h]], col([28, 98, 178], a));
  }
  // Hoist heading seam
  g.strokeStyle = col([234, 232, 222], 0);
  g.lineWidth = Math.max(0.6, h * 0.05);
  g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(p[0], p[1] + h); g.stroke();
}

const hash = (n) => { const h = Math.imul(n ^ 0x5bd1e995, 2654435761) >>> 0; return ((h ^ (h >>> 15)) >>> 0) / 4294967296; };
/**
 * The ship. `q`: { s, r, near, x, y, dx, dy }, `f`: its frame on the canvas, `whenAt(s)`: when she was `s` metres along her course, `t` the second of the day,
 * `far(g)` and `close(g)` draw the people on the two sides of the deck. `spot(x, y)` turns metres on the lake into canvas points.
 */
export function drawMinerva(g, f, q, index, t, mode, still, { whenAt, spot, far, close, view }) {
  const m = minerva(index, mode, q.near, f.k, still), k = f.k, sprite = { half: 14.2, beam: 5 }, near = q.near, bob = 0.05 * Math.sin(t * 1.1) * k;
  // the lake shows her upside down, in slices that sway; when she moves the wheels break the picture up
  if (k > 1.6) {
    const c = m.mirror, z = k * c.mpp, n = 22, a0 = g.globalAlpha, base = Math.round(c.cy - 5 / c.mpp), rows = (c.canvas.height - base) / n;
    for (let i = 0; i < n; i++) { const d = i / n, sway = Math.sin(t * 1.5 + d * 25) * (0.05 + 0.3 * d) * k + Math.sin(t * 0.7 + d * 10) * 0.1 * k * d; g.globalAlpha = a0 * (mode === 'night' ? 0.17 : 0.27) * (1 - 0.72 * d) * (1 - 0.5 * q.r); g.drawImage(c.canvas, 0, base + i * rows, c.canvas.width, rows, f.ox - c.cx * z + sway, f.oy + (base + i * rows - c.cy) * z, c.canvas.width * z, rows * z + 0.6); }
    g.globalAlpha = a0;
  }
  if (q.r > 0.03) drawWake(g, straightTrail(f, sprite, q.dx, q.dy, 52), f, sprite, q.r * 0.8, mode, t, 1.3);
  // two streets of foam from the wheels: each lump stays where a float has thrown it, spreads and fades
  if (k > 0.9) {
    const img = lump('foam', mode), a0 = g.globalAlpha, step = k > 5 ? 1.5 : 2.7, last = Math.floor((q.s + AXLE.l - 1.3) / step), long = Math.ceil((k > 5 ? 74 : 90) / step);
    for (let i = 0; i < long; i++) {
      const n = last - i, s = n * step, age = t - whenAt(s + 1.2); if (age < 0 || age > 34) continue;
      const u = age / 34, a = Math.min(1, age * 3) * (1 - u) ** 1.7 * (0.55 + 0.45 * hash(n)); if (a < 0.02) continue;
      const back = s - q.s, r = (0.7 + 1.5 * u ** 0.6 + 0.4 * hash(n + 91)) * step ** 0.35;
      for (const side of [-1, 1]) { const w = side * (3.3 + (hash(n * 3 + side) - 0.5) * 1.1 + 1.6 * u), p = f.at(back + (hash(n + side * 7) - 0.5) * 1.1, w); if (p[0] < -40 || p[0] > view[0] + 40 || p[1] < -40 || p[1] > view[1] + 40) continue; g.globalAlpha = a0 * a * (side === near ? 0.95 : 0.7); g.drawImage(img, p[0] - r * k, p[1] - r * 0.5 * k, 2 * r * k, r * k); }
    }
    g.globalAlpha = a0;
  }
  if (q.r > 0.1) drawBow(g, f, sprite, q.r * 0.8, mode, t, -near);
  blit(g, m.back, f, bob); if (far) far(g, bob);
  blit(g, m.mid, f, bob); if (close) close(g, bob);
  blit(g, m.front, f, bob);
  if (q.r > 0.1) drawBow(g, f, sprite, q.r * 0.8, mode, t, near);
  // rings around her while she lies still
  g.strokeStyle = water(mode, 0.32); g.lineWidth = Math.max(0.5, 0.06 * k); g.beginPath();
  for (let i = 0; i < 9; i++) { const l = -12 + i * 3 + 0.5 * Math.sin(t * 0.8 + i * 2), w = near * (2.35 + 0.25 * Math.sin(t * 1.3 + i * 1.7) + (i > 6 ? -1.0 : 0)), a = f.at(l - 0.9, w, 0), b = f.at(l + 0.9, w, 0); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); } g.stroke();
  const turn = -(q.s * 1.25) / AXLE.r;                                   // the wheels slip a little
  drawWheel(g, f, near, turn, mode, q.r); blit(g, m.box, f, bob);
  if (q.r > 0.04 && k > 2) { const img = lump('foam', mode), a0 = g.globalAlpha; for (let i = 0; i < 6; i++) { const b = ((turn * 1.3 + i * 0.29) % 1 + 1) % 1, p = f.at(AXLE.l + 1.7 - b * 4.4, near * (3.75 + 0.2 * (i % 2)), 0), r = (0.55 + 0.4 * b) * k; g.globalAlpha = a0 * 0.8 * q.r * Math.min(1, 4 * b, 3 * (1 - b)); g.drawImage(img, p[0] - r, p[1] - r * 0.55, 2 * r, 1.1 * r); } g.globalAlpha = a0; }
  // smoke: each puff left the funnel where she was then, and drifts with the wind from the south-west
  if (k > 0.7) {
    const img = lump('smoke', mode), a0 = g.globalAlpha, every = k > 4 ? 0.3 : 0.7, thin = 0.85, last = Math.floor(t / every), top = f.at(FUNNEL.l, 0, FUNNEL.z); g.imageSmoothingEnabled = true;
    for (let i = Math.ceil(19 / every); i >= 0; i--) {
      const n = last - i, age = t - n * every, u = age / 19; if (u >= 1 || age < 0) continue;
      const part = u < 0.18 ? 1 : n % 4 === 0 ? 1.55 : n % 4 === 2 && u < 0.4 ? 1.55 * (0.4 - u) / 0.22 : n % 2 ? Math.max(0, 1 - (u - 0.18) / 0.07) : 0; if (part < 0.02) continue;      // the wide old ones are few
      const lazy = q.r < 0.05 ? 0.55 : 1, h = hash(n), px = q.sAt(n * every) - q.s, gust = 1 + 0.05 * Math.sin(n * every * 0.5);
      const x = top[0] + (f.c * px + 2.1 * gust * age + 0.7 * Math.sin(n * 1.7) * u) * k, y = top[1] + (f.s * px * 0.5 - 0.32 * age - 4.6 * (1 - Math.exp(-age / 2.2)) - (h - 0.5) * 1.4 * u) * k, r = (0.55 + 2.9 * u ** 0.75 + 0.5 * h * u) * k;
      g.globalAlpha = a0 * lazy * thin * 0.66 * part * (1 - u) ** 1.35 * Math.min(1, age * 5) * (0.7 + 0.3 * h); if (x + r < 0 || x - r > view[0] || y + r < 0 || y - r > view[1]) continue; g.drawImage(img, x - r, y - r, 2 * r, 2 * r);
    }
    g.globalAlpha = a0;
    if (q.steam > 0) { g.globalAlpha = a0 * q.steam; for (let i = 0; i < 6; i++) { const b = (t * 0.55 + i / 6) % 1, p = f.at(1.1, near * 0.4, 2.8 + 2.6 * b), r = (0.2 + 0.8 * b) * k; g.globalAlpha = a0 * q.steam * 0.6 * (1 - b); g.drawImage(lump('foam', mode), p[0] + b * 1.2 * k - r, p[1] - r, 2 * r, 2 * r); } g.globalAlpha = a0; }
  }
  if (k > 2) { zurichFlag(g, f.at(STAFF.l, 0, STAFF.z), 1.5 * k, t, mode); drawFlag(g, f.at(MAST.l, 0, MAST.z), 1.5 * k, t, { wx: 1 }, mode, [206, 62, 52]); }
}

// ---------------------------------------------------------------------------------------------------------------- the Weidlinge

const FLAT = (() => { const side = []; for (let i = 0; i <= 14; i++) { const u = i / 14; side.push([4.6 - 9.2 * u, 0.2 + 0.64 * Math.sin(Math.PI * u) ** 0.75]); } return [...side, ...side.slice().reverse().map(([l, w]) => [l, -w])]; })();
const brim = (l) => 0.44 + 0.5 * Math.abs(l / 4.6) ** 2.6;
function paintWeidling(layer, fine, heading, mode, tone) {
  const st = makeStage({ reach: 5.1, height: 1, up: 3.5, down: 3.1 }, heading, mode, 0, fine), low = raise(FLAT.map(([l, w]) => [l * 0.86, w * 0.8]), 0), high = raise(FLAT, brim), inner = FLAT.map(([l, w]) => [l * 0.97, w * 0.92]);
  const outer = [[0, 0.2, tone[2]], [0.2, 0.55, tone[0]], [0.55, 0.62, tone[2]], [0.62, 1, tone[1]]];
  if (layer === 'back') {
    waterShade(st, FLAT, 0.7, mode);
    st.face(raise(FLAT.map(([l, w]) => [l * 0.86, w * 0.78]), 0.06), [0, 0, 1], [158, 118, 78]); planks(st, FLAT.map(([l, w]) => [l * 0.84, w * 0.74]), 0.07, 0.24, [96, 66, 42], 0.5);
    sides(st, raise(FLAT.map(([l, w]) => [l * 0.86, w * 0.78]), 0.06), raise(inner, brim), null, [136, 98, 62], 'inner');
    for (const l of [-3.4, -2.2, -1.1, 0, 1.1, 2.2, 3.4]) { const w = 0.2 + 0.64 * Math.sin(Math.PI * (l / 9.2 + 0.5)) ** 0.75; st.line([[l, -w * 0.9, brim(l) - 0.02], [l * 0.97, -w * 0.74, 0.08], [l * 0.97, w * 0.74, 0.08], [l, w * 0.9, brim(l) - 0.02]], [82, 54, 34], 0.085); }
    for (const l of [2.6, 1.55, 0.3, -0.75]) { const w = 0.62 - 0.02 * l * l; st.face([[l, -w, 0.34], [l + 0.3, -w, 0.34], [l + 0.3, w, 0.34], [l, w, 0.34]], [0, 0, 1], [212, 170, 116]); }
    st.line([...high, high[0]], [206, 168, 118], 0.09);
  } else { sides(st, low, high, outer, null, 'outer'); const n = FLAT.length; for (let i = 0; i < n; i++) { const a = high[i], b = high[(i + 1) % n]; if (st.near(a) + st.near(b) > 0) st.line([a, b], [214, 178, 128], 0.1); } }
  return st.done();
}
const TONES = [[[118, 82, 54], [136, 96, 62], [84, 56, 38]], [[92, 74, 60], [112, 90, 70], [64, 50, 42]], [[132, 86, 50], [150, 102, 62], [92, 58, 36]]];

/** A Weidling. `people(g, bob)` draws who sits in it, `man` the boatman's hands for his pose. */
export function drawWeidling(g, f, q, index, t, mode, still, { people, man }) {
  const m = model(`weidling|${q.i}|${index}|${mode}`, ['back', 'front'], f.k, (layer, fine) => paintWeidling(layer, fine, (index / 64) * 6.2832, mode, TONES[q.i]), still), k = f.k, near = f.at(0, 1)[1] > f.at(0, 0)[1] ? 1 : -1;
  const bob = 0.03 * Math.sin(t * 1.5 + q.i * 2) * k, rows = q.r > 0.02, a = q.stroke, sweep = rows ? Math.cos(a) * 0.95 : -0.5, lift = rows ? Math.max(0, -Math.sin(a)) * 0.55 : 0.02, dip = rows ? Math.max(0, Math.sin(a)) : 0;
  const oar = (side) => {                                                // pushed standing, facing forwards: the blades go aft through the water and come back through the air
    const pin = [-2.25, side * 0.78, 0.86], hand = f.at(-2.72 - sweep * 0.3, side * 0.2, 1.22 - lift * 0.2), p = f.at(...pin), b = f.at(-2.25 + sweep * 1.15, side * 2.75, 0.02 + lift), n = [p[0] + (b[0] - p[0]) * 0.62, p[1] + (b[1] - p[1]) * 0.62];
    g.lineCap = 'round'; g.strokeStyle = css([120, 84, 52], mode); g.lineWidth = Math.max(0.6, 0.08 * k); const o = f.at(-2.25, side * 0.74, 0.5); g.beginPath(); g.moveTo(o[0], o[1]); g.lineTo(p[0], p[1]); g.stroke();
    if (rows && dip > 0.05 && k > 3) { g.strokeStyle = water(mode, 0.55 * dip); g.lineWidth = Math.max(0.6, 0.06 * k); g.beginPath(); g.ellipse(b[0], b[1], (0.35 + 0.4 * (1 - dip)) * k, (0.18 + 0.2 * (1 - dip)) * k, 0, 0, 6.2832); g.stroke(); }
    if (rows && lift > 0.03 && k > 3) for (let j = 1; j < 5; j++) { const w = f.at(-2.25 - 0.95 + j * 0.03, side * 2.7, 0), u = 1 - lift / 0.55 * 0.5; g.strokeStyle = water(mode, 0.22 * u); g.lineWidth = Math.max(0.5, 0.05 * k); if (j < 3) { g.beginPath(); g.ellipse(w[0], w[1], (0.4 + 0.35 * j) * k, (0.2 + 0.17 * j) * k, 0, 0, 6.2832); g.stroke(); } }
    g.strokeStyle = css([214, 174, 118], mode); g.lineWidth = Math.max(0.7, 0.075 * k); g.beginPath(); g.moveTo(hand[0], hand[1]); g.lineTo(p[0], p[1]); g.lineTo(b[0], b[1]); g.stroke();
    g.lineWidth = Math.max(1, 0.18 * k); g.strokeStyle = css([190, 144, 92], mode); g.lineCap = 'butt'; g.beginPath(); g.moveTo(n[0], n[1]); g.lineTo(b[0], b[1]); g.stroke(); g.lineCap = 'round';
  };
  if (rows && k > 1.2) drawWake(g, straightTrail(f, { half: 4.4 }, q.dx, q.dy, 13), f, { half: 4.4, beam: 1.6 }, q.r * 0.55, mode, t, 0.42);
  g.save(); g.translate(0, bob); if (k > 2.2) oar(-near); g.restore();
  blit(g, m.back, f, bob); if (people) people(g, bob);
  g.save(); g.translate(0, bob); if (man) man(g, { sweep, lift, rows }); g.restore();
  blit(g, m.front, f, bob); g.save(); g.translate(0, bob); if (k > 2.2) oar(near); g.restore();
}

// ---------------------------------------------------------------------------------------------------------------- the boat of the lake station

/** A cabin for the helmsman: windows all round, a mast with a radar bar and an aerial. */
export function wheelhouse(st, white, snow, mast = true) {
  const z0 = FLOOR + 0.1, z1 = 1.55, z2 = 2.45, low = houseLine(0.35, 2.35, 0.92, 0.5, 0), high = low.map(([l, w]) => [l > 1.8 ? l - 0.3 : l, w * 0.9]);
  const n = low.length, order = low.map((_, i) => i).sort((a, b) => st.near(low[a]) - st.near(low[b]));
  for (const i of order) {
    const j = (i + 1) % n, e = [low[j][0] - low[i][0], low[j][1] - low[i][1]], nrm = [e[1], -e[0], 0.1], c = [(low[i][0] + low[j][0]) / 2 - 1.3, (low[i][1] + low[j][1]) / 2]; if (nrm[0] * c[0] + nrm[1] * c[1] < 0) { nrm[0] = -nrm[0]; nrm[1] = -nrm[1]; }
    const p = (q, z) => { const t = (z - z0) / (z2 - z0); return [low[q][0] + (high[q][0] - low[q][0]) * t, low[q][1] + (high[q][1] - low[q][1]) * t, z]; };
    st.face([p(i, z0), p(j, z0), p(j, z1), p(i, z1)], nrm, white); st.face([p(i, z1), p(j, z1), p(j, z2), p(i, z2)], nrm, white);
    const long = Math.hypot(e[0], e[1]) > 0.7, a = 0.08, q = (u, z) => { const s = p(i, z), r = p(j, z); return s.map((v, m) => v + (r[m] - v) * u); };
    if (long && nrm[0] < -0.5) { st.face([q(0.36, z0), q(0.64, z0), q(0.64, z2 - 0.12), q(0.36, z2 - 0.12)], nrm, [92, 110, 126]); st.glass([q(0.06, z1), q(0.3, z1), q(0.3, z2 - 0.16), q(0.06, z2 - 0.16)], nrm); st.glass([q(0.7, z1), q(0.94, z1), q(0.94, z2 - 0.16), q(0.7, z2 - 0.16)], nrm); } else st.glass([q(long ? a : 0, z1), q(long ? 1 - a : 1, z1), q(long ? 1 - a : 1, z2 - 0.16), q(long ? a : 0, z2 - 0.16)], nrm);
  }
  const roof = houseLine(0.1, 2.3, 0.98, 0.5, 0); st.face(raise(roof, 2.53), [0, 0, 1], snow ? [246, 249, 252] : white); st.line([...raise(roof, 2.49), raise(roof, 2.49)[0]], [170, 180, 190], 0.09); if (!mast) return;
  st.line([[0.9, 0, 2.55], [0.9, 0, 3.5]], [220, 224, 228], 0.06); st.line([[0.9, -0.4, 3.2], [0.9, 0.4, 3.2]], [250, 250, 250], 0.14); block(st, 1.18, 1.44, -0.14, 0.14, 2.52, 2.76, [240, 184, 34]); st.line([[1.6, 0.5, 2.55], [1.45, 0.5, 4.1]], [60, 64, 70], 0.035);
}
const TUB = hullLine(7.4, 2.5, 0.3, 14), tubRim = (l) => 0.98 + 0.3 * Math.max(0, l / 3.7) ** 2, FLOOR = 0.5;
export const FRAME = { l: -4.35, z: 3.0, foot: -3.1 }, WINCH = [-2.0, 0], CRATE = [-0.75, 0.62];      // where the line hangs, the drum, the crate with the bottles
function paintTub(layer, fine, heading, mode, snow) {
  const st = makeStage({ reach: 5.0, height: 3.4, up: 6.2, down: 3.3 }, heading, mode, 0, fine), { g } = st, inner = TUB.map(([l, w]) => [l * 0.97, w * 0.92]), bowNear = st.near([1, 0, 0]) > 0;
  const white = [240, 243, 245], alu = [196, 204, 212], blue = [44, 98, 150];
  const cabin = () => wheelhouse(st, white, snow);
  const frame = () => {                                                  // the A-frame over the stern, its block, the motor on its bracket
    for (const s of [-0.42, 0.42]) block(st, -4.15, -3.72, s - 0.18, s + 0.18, 0.46, 1.52, [44, 48, 56], [84, 92, 102]);
    st.line([[-3.7, -near2 * 0.42, 1.1], [-3.95, -near2 * 0.42, 0.1]], [70, 76, 84], 0.2);
    for (const s of [-near2, near2]) st.line([[FRAME.foot, s * 0.95, tubRim(-3) - 0.1], [FRAME.l + 0.05, s * 0.42, FRAME.z]], [236, 172, 48], 0.13);
    st.line([[FRAME.l + 0.05, -0.46, FRAME.z], [FRAME.l + 0.05, 0.46, FRAME.z]], [236, 172, 48], 0.15); st.line([[-2.0, 0, FLOOR], [FRAME.l + 0.12, 0, FRAME.z - 0.05]], [150, 156, 162], 0.05); st.line([[FRAME.l, 0, FRAME.z - 0.05], [FRAME.l, 0, FRAME.z - 0.24]], [60, 64, 70], 0.18);
  };
  const near2 = st.near([0, 1, 0]) > 0 ? 1 : -1;
  if (layer === 'back') {
    waterShade(st, TUB, 1.4, mode);
    if (!bowNear) st.g.globalAlpha = 1;
    st.face(raise(inner, FLOOR), [0, 0, 1], snow ? [226, 232, 238] : [146, 154, 160]); planks(st, inner, FLOOR, 0.2, [104, 112, 120], 0.35);
    sides(st, raise(inner, FLOOR), raise(inner, tubRim), null, [182, 190, 198], 'inner');
    const fore = TUB.filter(([l]) => l > 2.1).map(([l, w]) => [l, w * 0.94]); st.face(raise(fore, (l) => tubRim(l) - 0.02), [0, 0, 1], snow ? [240, 244, 248] : [214, 220, 226]);
    st.line([...raise(TUB, tubRim), raise(TUB, tubRim)[0]], [226, 232, 236], 0.1);
    if (bowNear) frame(); else cabin();
    // the winch with its drum, a blue box, the crate
    block(st, -2.25, -1.75, -0.34, 0.34, FLOOR, 0.82, [70, 78, 88]); const drum = Array.from({ length: 11 }, (_, i) => { const a = (i / 10) * 6.2832; return [-2.0 + Math.cos(a) * 0.25, near2 * 0.26, 0.98 + Math.sin(a) * 0.25]; }); st.line([[-2.0, -0.24, 0.98], [-2.0, 0.24, 0.98]], [206, 210, 206], 0.42); st.face(drum, [0, near2, 0], [236, 172, 48]);
    const y = near2 * CRATE[1]; block(st, -1.05, -0.4, Math.min(y - 0.22, y + 0.22), Math.max(y - 0.22, y + 0.22), FLOOR, 0.86, [188, 62, 48], [96, 40, 34]);
    block(st, -0.55, 0.05, Math.min(-near2 * 0.95, -near2 * 0.45), Math.max(-near2 * 0.95, -near2 * 0.45), FLOOR, 0.98, blue, white);
    return st.done();
  }
  if (bowNear) cabin();
  sides(st, raise(TUB.map(([l, w]) => [l * (l > 0 ? 0.88 : 0.98), w * 0.84]), 0), raise(TUB, tubRim), [[0, 0.16, [52, 64, 80]], [0.16, 0.58, alu], [0.58, 0.74, [232, 114, 34]], [0.74, 0.88, blue], [0.88, 1, [32, 36, 42]]], null, 'outer');
  if (!bowNear) frame();
  // fenders
  for (const l of [-1.6, 0.6]) { const w = near2 * 1.24; st.line([[l, w, 0.86], [l, w, 0.42]], [250, 250, 246], 0.2); }
  if (mode !== 'day') { g.fillStyle = 'rgba(255,244,206,0.95)'; const p = st.at([0.9, 0, 3.52]); g.beginPath(); g.arc(p[0], p[1], 0.09, 0, 7); g.fill(); }
  return st.done();
}

/** The work boat; `people(g)` draws the two on deck, `tackle(g)` what hangs over the stern. */
export function drawTub(g, f, q, index, t, mode, still, snow, { people, tackle }) {
  const m = model(`tub|${index}|${mode}|${+snow}`, ['back', 'front'], f.k, (layer, fine) => paintTub(layer, fine, (index / 64) * 6.2832, mode, snow), still), sprite = { half: 3.7, beam: 2.4 }, near = f.at(0, 1)[1] > f.at(0, 0)[1] ? 1 : -1, bob = 0.05 * Math.sin(t * 1.7) * f.k;
  if (q.r > 0.04) { drawWake(g, straightTrail(f, sprite, q.dx, q.dy, 26), f, sprite, q.r, mode, t, 0.8); drawBow(g, f, sprite, q.r * 0.9, mode, t, -near); }
  blit(g, m.back, f, bob); g.save(); g.translate(0, bob); if (people) people(g); g.restore();
  blit(g, m.front, f, bob);
  if (tackle) tackle(g, bob);                                            // it hangs over the stern, which is towards us when they work
  if (q.r > 0.1) drawBow(g, f, sprite, q.r * 0.9, mode, t, near);
  if (q.r < 0.3 && f.k > 3) { g.strokeStyle = water(mode, 0.3); g.lineWidth = Math.max(0.5, 0.05 * f.k); g.beginPath(); for (let i = 0; i < 4; i++) { const l = -2.6 + i * 1.6 + 0.2 * Math.sin(t + i), w = near * (1.25 + 0.15 * Math.sin(t * 1.4 + i * 1.7)), a = f.at(l - 0.45, w), b = f.at(l + 0.45, w); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); } g.stroke(); }
}

/** Rings where a line enters the water. */
export function drawRings(g, x, y, k, t, mode, strong = 1) {
  g.lineWidth = Math.max(0.5, 0.05 * k);
  for (let i = 0; i < 2; i++) { const u = (t * 0.5 + i * 0.5) % 1, r = (0.12 + 0.75 * u) * k; g.strokeStyle = water(mode, 0.6 * (1 - u) * strong); g.beginPath(); g.ellipse(x, y, r, r * 0.5, 0, 0, 6.2832); g.stroke(); }
}
/** The sampling bottle: a clear tube between two lids; `full`: the water in it. */
export function drawBottle(g, x, y, k, full, mode, wet = 0, t = 0) {
  const w = 0.17 * k, h = 0.62 * k; g.fillStyle = full ? css([126, 186, 190], mode) : css([220, 234, 238], mode); g.fillRect(x - w / 2, y, w, h); g.fillStyle = 'rgba(255,255,255,0.55)'; g.fillRect(x - w * 0.32, y, w * 0.2, h);
  g.fillStyle = css([206, 60, 48], mode); g.fillRect(x - w * 0.72, y - 0.07 * k, w * 1.44, 0.1 * k); g.fillRect(x - w * 0.72, y + h - 0.03 * k, w * 1.44, 0.1 * k);
  if (wet > 0 && k > 6) { g.fillStyle = water(mode, 0.85 * wet); for (let i = 0; i < 4; i++) { const u = (t * 1.6 + i * 0.27) % 1; g.fillRect(x - w * 0.5 + (i / 3) * w, y + h + (0.08 + u * u * 0.9) * k, Math.max(0.7, 0.03 * k), Math.max(1, 0.08 * k)); } }
}
/** The white disc: under water it turns green and dim the deeper it hangs. */
export function drawDisc(g, x, y, k, deep, mode) {
  const a = deep <= 0 ? 1 : Math.exp(-deep / 2.6), r = 0.24 * k, was = g.globalAlpha; if (a < 0.05) return;
  g.globalAlpha = was * Math.min(1, a * 1.05); g.fillStyle = deep > 0 ? css([222 - 90 * (1 - a), 244 - 30 * (1 - a), 238 - 24 * (1 - a)], mode) : css([250, 250, 248], mode); g.beginPath(); g.ellipse(x, y, r, r * 0.52, 0, 0, 6.2832); g.fill();
  if (deep <= 0) { g.fillStyle = css([170, 176, 182], mode); g.beginPath(); g.ellipse(x, y + 0.035 * k, r, r * 0.52, 0, 0.1, 3.04); g.fill(); g.fillStyle = css([250, 250, 248], mode); g.beginPath(); g.ellipse(x, y, r, r * 0.5, 0, 0, 6.2832); g.fill(); }
  g.globalAlpha = was;
}
/** The two of the lake station at their work: who stands where and what the hands do follows from the step `q.step` and how far it is (`q.f`). */
export function drawCrew(g, f, q, t, looks, mode) {
  const k = f.k, near = f.at(0, 1)[1] > f.at(0, 0)[1] ? 1 : -1, step = q.step ? q.step.what : q.kind, u = q.f, right = f.c >= 0 ? 1 : -1, small = k < 6;      // `right`: the bow is to the right
  const lerp = (a, b, v) => a + (b - a) * v, ease = (v) => { const x = Math.max(0, Math.min(1, v)); return x * x * (3 - 2 * x); };
  const list = [];                                                       // [nearness, draw]
  const who = (n, l, w, o = {}) => {
    const p = f.at(l, w, FLOOR), look = looks[n], kk = k * look.tall, face = o.face || right, hands = o.hands ? o.hands.map((h) => h && [((h[0] - p[0]) / kk) * face, (p[1] - h[1]) / kk]) : null;
    list.push([f.s * l + f.c * w, () => { drawFigure(g, p[0], p[1], k, look, { face, hands: small ? null : hands, lean: o.lean, crouch: o.crouch, walk: o.walk, sit: o.sit }, mode); if (o.after && !small) o.after(p, kk, face); }]);
  };
  const board = (p, kk, face, writing) => {                              // clipboard and pencil
    const x = p[0] + face * 0.36 * kk, y = p[1] - kk; g.save(); g.translate(x, y); g.rotate(-face * 0.35); g.fillStyle = css([132, 92, 58], mode); g.fillRect(-0.17 * kk, -0.05 * kk, 0.34 * kk, 0.27 * kk); g.fillStyle = css([250, 250, 246], mode); g.fillRect(-0.14 * kk, -0.02 * kk, 0.28 * kk, 0.21 * kk);
    if (k > 12) { g.strokeStyle = css([110, 124, 150], mode); g.lineWidth = 0.018 * kk; g.beginPath(); for (let i = 0; i < 3; i++) { g.moveTo(-0.1 * kk, (0.03 + i * 0.055) * kk); g.lineTo((0.1 - 0.05 * (i === 2)) * kk, (0.03 + i * 0.055) * kk); } g.stroke(); } g.restore();
    const px = x + face * (0.02 + (writing ? 0.07 * Math.sin(t * 7) : 0.1)) * kk, py = y + (0.05 + (writing ? 0.03 * Math.sin(t * 2.1) : -0.02)) * kk; g.strokeStyle = css([240, 190, 60], mode); g.lineWidth = Math.max(0.7, 0.035 * kk); g.beginPath(); g.moveTo(px, py); g.lineTo(px + face * 0.07 * kk, py - 0.16 * kk); g.stroke();
  };
  const notes = (l, w, writing = true, face = right) => { const p = f.at(l, w, FLOOR), kk = k * looks[1].tall; who(1, l, w, { face, lean: 0.12, hands: [[p[0] + face * (0.4 + (writing ? 0.07 * Math.sin(t * 7) : 0.08)) * kk, p[1] - 0.98 * kk], [p[0] + face * 0.26 * kk, p[1] - 0.86 * kk]], after: (a, b, c) => board(a, b, c, writing) }); };
  const crank = (way) => {                                               // turning the winch
    const a = way * t * 5.2, hub = f.at(WINCH[0], near * 0.42, 0.98), h = [hub[0] + Math.cos(a) * 0.27 * k, hub[1] + Math.sin(a) * 0.27 * k];
    who(1, WINCH[0] - 0.55, near * 0.62, { lean: 0.3 + 0.08 * Math.sin(a), hands: [h, [h[0] - right * 0.03 * k, h[1] + 0.05 * k]], after: () => { g.strokeStyle = css([60, 64, 72], mode); g.lineWidth = Math.max(0.8, 0.055 * k); g.beginPath(); g.moveTo(hub[0], hub[1]); g.lineTo(h[0], h[1]); g.stroke(); } });
  };
  const bottleAt = (x, y, full, wet = 0) => { if (k > 4) drawBottle(g, x, y, k, full, mode, wet, t); };
  const stern = [-3.05, -near * 0.05], box = [CRATE[0] - 0.15, near * 0.12], side = [-1.35, near * 0.72], home = [-0.1, -near * 0.12];
  const walkTo = (a, b, v) => [lerp(a[0], b[0], ease(v)), lerp(a[1], b[1], ease(v))], going = (v) => (v > 0.04 && v < 0.96 ? t * 7 : undefined);
  const over = f.at(-1.5, near * 1.62, 0);
  switch (step) {
    case 'way': who(1, 0.0, -near * 0.35); who(0, -2.75, 0, { lean: 0.05, hands: [f.at(-2.0, near * 0.1, 1.4), null] }); break;      // one steers, one holds on to the winch
    case 'quay': {                                                       // loading or clearing up: boxes go from one end to the other
      const v = (t / 9) % 1, there = v < 0.5 ? v * 2 : 2 - v * 2, p = walkTo(box, [-2.5, near * 0.6], there), at = f.at(p[0], p[1], FLOOR), face = (v < 0.5 ? -1 : 1) * right, kk = k * looks[0].tall;
      who(0, p[0], p[1], { face, walk: going(there), hands: v < 0.5 ? [[at[0] + face * 0.36 * kk, at[1] - 0.86 * kk], [at[0] + face * 0.3 * kk, at[1] - 0.8 * kk]] : null, after: (a, b, c) => { if (v < 0.5) { g.fillStyle = css([44, 98, 150], mode); g.fillRect(a[0] + c * 0.38 * b - 0.18 * b, a[1] - b, 0.36 * b, 0.24 * b); g.fillStyle = css([236, 240, 244], mode); g.fillRect(a[0] + c * 0.38 * b - 0.18 * b, a[1] - 1.04 * b, 0.36 * b, 0.07 * b); } } });
      notes(0.05, -near * 0.2, (t % 14) < 9); break;
    }
    case 'drop': { const v = u * 3, p = walkTo(home, side, v), at = f.at(p[0], p[1], FLOOR), held = v > 1; notes(-0.05, -near * 0.45, u > 0.4); who(0, p[0], p[1], { face: -right, walk: going(v), crouch: held ? 0.5 * ease((v - 1) * 2) * (1 - ease((v - 2.4) * 2)) : 0, lean: held ? 0.35 : 0, hands: held ? [[at[0] - right * 0.45 * k, at[1] - 0.7 * k], [at[0] - right * 0.38 * k, at[1] - 0.62 * k]] : null, after: (a) => { if (v > 1.4) drawDisc(g, a[0] - right * 0.48 * k, a[1] - 0.72 * k, k, -1, mode); } }); break; }
    case 'disc': case 'down': case 'up': case 'down2': case 'raise': case 'look': {
      const looksDown = step === 'look', pull = step === 'raise' || step === 'up' ? 1 : looksDown ? 0 : -1, a = t * 4.4 * (pull || 1), p = f.at(side[0], side[1], FLOOR), y = p[1] - (looksDown ? 0.76 : 0.86) * k, h = pull ? 0.17 * Math.sin(a) : 0;
      who(0, side[0], side[1], { face: over[0] < p[0] ? -1 : 1, lean: looksDown ? 0.95 : 0.5, crouch: looksDown ? 0.35 : 0, hands: [[over[0], y - h * k], looksDown ? null : [over[0], y + (0.12 + h) * k]] });
      notes(home[0], home[1], false, -right); break;
    }
    case 'note': notes(home[0], home[1]); { const p = f.at(box[0], box[1], FLOOR); who(0, box[0], box[1], { face: -right, crouch: 0.55, lean: 0.55, hands: [[p[0] - (0.42 + 0.1 * Math.sin(t * 2.4)) * right * k, p[1] - 0.45 * k], [p[0] - 0.3 * right * k, p[1] - 0.5 * k]] }); } break;
    case 'fetch': case 'carry': case 'back': {
      const v = step === 'fetch' ? 0 : step === 'carry' ? u : 1 - u, p = walkTo(box, stern, v), face = (step === 'carry' ? -1 : 1) * right, at = f.at(p[0], p[1], FLOOR), low = step === 'fetch' ? Math.sin(Math.PI * Math.min(1, u * 1.15)) : 0, hx = at[0] + face * 0.4 * k, hy = at[1] - (0.82 - 0.4 * low) * k;
      if (step === 'back') notes(-0.05, -near * 0.25, false, -right); else who(1, WINCH[0] - 0.55, near * 0.62, { lean: 0.15 });
      who(0, p[0], p[1], { face, walk: step === 'fetch' ? undefined : t * 7, crouch: 0.6 * low, lean: 0.5 * low, hands: [[hx, hy], [hx - face * 0.02 * k, hy + 0.3 * k]], after: () => { if (step !== 'fetch' || u > 0.5) bottleAt(hx, hy, step === 'back'); } }); break;
    }
    case 'hook': case 'take': {
      const b = f.at(FRAME.l, 0, 1.25), full = step === 'take', v = full ? 1 - u : u, w = ease(v < 0.55 ? v / 0.55 : 1), p = f.at(stern[0], stern[1], FLOOR), x = lerp(p[0] - right * 0.4 * k, b[0], w), y = lerp(p[1] - 0.82 * k, b[1] - 0.62 * k, w);
      who(1, WINCH[0] - 0.55, near * 0.62, full ? { lean: 0.1 } : { lean: 0.25, hands: [f.at(WINCH[0], near * 0.42, 1.2), null] });
      who(0, stern[0] - 0.12, stern[1], { face: -right, lean: 0.25 * w, hands: [[x + right * 0.05 * k, y + 0.06 * k], [x + right * 0.05 * k, y + 0.34 * k]] }); list.push([99, () => bottleAt(x, y, full, full ? 0.6 * (1 - u) : 0)]); break;
    }
    case 'lower': case 'haul': crank(step === 'lower' ? -1 : 1); { const p = f.at(stern[0] - 0.1, stern[1], FLOOR), l = f.at(FRAME.l, 0, 1.75); who(0, stern[0] - 0.1, stern[1], { face: -right, lean: 0.22, hands: [[l[0], Math.min(l[1], p[1] - 0.8 * k)], null] }); } break;
    case 'wait': {                                                       // a weight slides down the line and shuts the bottle; one looks at the watch
      const l = f.at(FRAME.l, 0, 1.85), v = u * 18, w = f.at(WINCH[0] - 0.55, near * 0.62, FLOOR); who(0, stern[0] - 0.1, stern[1], { face: -right, lean: v < 3 ? 0.3 : 0.05, hands: v < 3.4 ? [l, null] : null });
      who(1, WINCH[0] - 0.55, near * 0.62, { hands: v > 4 && v < 14 ? [[w[0] + right * 0.32 * k, w[1] - 1.08 * k], [w[0] + right * 0.2 * k, w[1] - 0.98 * k]] : null, lean: 0.08 });
      break;
    }
    case 'fill': {                                                       // from the large bottle into a row of small ones
      const n = Math.min(4, Math.floor(u * 5)), c = f.at(CRATE[0] - 0.24 + n * 0.13, near * CRATE[1], 0.9), hx = c[0] - right * 0.02 * k, hy = c[1] - (0.98 + 0.03 * Math.sin(t * 2)) * k;
      who(0, box[0] - 0.35, box[1], { crouch: 0.35, lean: 0.3, hands: [[hx, hy + 0.1 * k], [c[0], c[1] - 0.18 * k]] });
      list.push([f.c * near * CRATE[1] + f.s * CRATE[0] + 0.2, () => {
        if (k < 5) return;
        for (let i = 0; i < 5; i++) { const b = f.at(CRATE[0] - 0.24 + i * 0.13, near * CRATE[1], 0.86), full = i < n ? 1 : i === n ? (u * 5) % 1 : 0; g.fillStyle = css([222, 236, 238], mode); g.fillRect(b[0] - 0.045 * k, b[1] - 0.2 * k, 0.09 * k, 0.2 * k); g.fillStyle = css([110, 176, 182], mode); g.fillRect(b[0] - 0.045 * k, b[1] - 0.17 * full * k, 0.09 * k, 0.17 * full * k); if (full === 1) { g.fillStyle = css([40, 70, 120], mode); g.fillRect(b[0] - 0.04 * k, b[1] - 0.25 * k, 0.08 * k, 0.06 * k); } }
        g.strokeStyle = water(mode, 0.9); g.lineWidth = Math.max(0.6, 0.03 * k); g.beginPath(); g.moveTo(hx, hy + 0.64 * k); g.lineTo(c[0], c[1] - 0.2 * k); g.stroke(); bottleAt(hx, hy, true);
      }]);
      notes(home[0] + 0.05, home[1] - near * 0.3, true, -right); break;
    }
    default: notes(home[0], home[1]);
  }
  list.sort((a, b) => a[0] - b[0]); for (const [, draw] of list) draw();
}

/** What hangs in the water: the bottle at the frame over the stern, or the white disc over the side. */
export function drawTackle(g, f, q, t, mode, deep, bob) {
  const s = q.step ? q.step.what : null, k = f.k; if (!s || deep === null || k < 3) return;
  const near = f.at(0, 1)[1] > f.at(0, 0)[1] ? 1 : -1, rope = (x0, y0, x1, y1) => { g.strokeStyle = css([236, 232, 214], mode); g.lineWidth = Math.max(0.6, 0.028 * k); g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
  if (['hook', 'take', 'lower', 'wait', 'haul'].includes(s)) {
    const top = f.at(FRAME.l, 0, FRAME.z - 0.24), w = f.at(FRAME.l, 0, 0); top[1] += bob;
    if (s === 'hook' || s === 'take') { rope(top[0], top[1], w[0], w[1] - 1.92 * k + bob); return; }
    const lid = w[1] + (deep - 0.62) * k + bob;                          // upper end of the bottle; what is below the surface is not seen
    if (deep < 0.62) {
      rope(top[0], top[1], w[0], Math.min(lid, w[1])); g.save(); g.beginPath(); g.rect(w[0] - k, w[1] - 4 * k, 2 * k, 4 * k); g.clip(); drawBottle(g, w[0], lid, k, s === 'haul', mode, s === 'haul' && deep < -0.1 ? 1 : 0, t); g.restore(); if (deep > -0.15) drawRings(g, w[0], w[1], k, t, mode, 1);
    } else { rope(top[0], top[1], w[0], w[1]); drawRings(g, w[0], w[1], k, t * 0.6, mode, s === 'wait' ? 0.5 : 0.85); }
    const v = s === 'wait' ? q.f * 18 : 0; if (v > 1.6 && v < 3.4) { const m = f.at(FRAME.l, 0, Math.max(0, 1.85 - 1.85 * ((v - 1.6) / 1.8) ** 2)); g.fillStyle = css([214, 168, 70], mode); g.fillRect(m[0] - 0.06 * k, m[1] - 0.2 * k, 0.12 * k, 0.2 * k); }
    return;
  }
  const w = f.at(-1.5, near * 1.62, 0), hand = f.at(-1.35, near * 0.72, 0.5)[1] - 0.86 * k, was = g.globalAlpha;
  if (deep > 0) { drawDisc(g, w[0], w[1] + deep * 0.16 * k, k, deep, mode); rope(w[0], hand + bob, w[0], w[1]); g.globalAlpha = was * 0.4; rope(w[0], w[1], w[0], w[1] + Math.min(deep, 2.5) * 0.16 * k); g.globalAlpha = was; drawRings(g, w[0], w[1], k, t * 0.7, mode, 0.6); } else { rope(w[0], hand + bob, w[0], w[1] + deep * k); drawDisc(g, w[0], w[1] + deep * k, k, deep, mode); }
}
