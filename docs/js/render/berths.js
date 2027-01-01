/**
 * Boats at their berths and buoys: the places, headings, lengths and colours come from the aerial photograph
 * (../sim/harbour_boats.js), the boats are drawn here as shapes. Three kinds: under a cover, a sailing boat with its
 * sails stowed, an open motorboat. Painted once per kind, colour, heading and light.
 */

import { blit, block, frameOf, inTime, indexOf, makeStage, onGround } from './solid.js?v=33.12';
import { place } from './stamps.js?v=33.12';
import { houseLine, hullLine, planks, raise, shell, waterShade } from './boats.js?v=33.12';

/** Below so many canvas pixels to the metre a boat is a hull and its cover. */
export const TINY = 1.3;
const L = 6.4;                                                         // the model; boats are painted in five sizes of it
const SIZES = [0.78, 0.92, 1.06, 1.24, 1.46];
const WHITE = [242, 240, 234];
const SNOW = [236, 241, 249];
const COLOURS = [
  [236, 235, 230], [230, 219, 194], [162, 166, 172], [82, 88, 100], [54, 82, 176], [46, 60, 112], [70, 136, 150], [172, 62, 52], [156, 104, 64], [96, 128, 92],
];

/** Which of the colours of covers and hulls a colour of the photograph is. */
function colourOf(hex) {
  const c = [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
  const y = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
  let best = 0; let least = Infinity;
  COLOURS.forEach((q, i) => {
    const v = 0.3 * q[0] + 0.59 * q[1] + 0.11 * q[2];
    const d = 0.35 * (y - v) ** 2 + [0, 1, 2].reduce((a, k) => a + ((c[k] - y) - (q[k] - v)) ** 2, 0) * 1.6;
    if (d < least) { least = d; best = i; }
  });
  return best;
}

const cross = (a, b, c) => {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  return n[2] < 0 ? n.map((q) => -q) : n;
};
const whiter = (rgb, t) => rgb.map((v, i) => v + (SNOW[i] - v) * t);

/** Cloth stretched over a ridge from bow to stern, between the stations l0 and l1. */
function cover(st, line, rim, ridge, rgb, l0, l1) {
  const n = (line.length + 1) / 2;
  const side = line.slice(0, Math.ceil(n)).filter(([l]) => l >= l0 && l <= l1);
  const quads = [];
  for (let i = 0; i + 1 < side.length; i++) {
    const [a, b] = [side[i], side[i + 1]];
    for (const s of [-1, 1]) quads.push([[a[0], s * a[1], rim(a[0])], [b[0], s * b[1], rim(b[0])], [b[0], 0, ridge(b[0])], [a[0], 0, ridge(a[0])]]);
  }
  quads.sort((p, q) => st.near(p[0]) + st.near(p[1]) - st.near(q[0]) - st.near(q[1]));
  for (const q of quads) st.face(q, cross(q[0], q[1], q[2]), rgb);
  const tail = side[side.length - 1];
  st.face([[tail[0], -tail[1], rim(tail[0])], [tail[0], tail[1], rim(tail[0])], [tail[0], 0, ridge(tail[0])]], [-1, 0, 0.2], rgb);
}

function paint(kind, colour, size, heading, mode, snow) {
  const mast = L * 1.28;
  const st = makeStage({ reach: L * 0.56 * size, height: (kind === 'sail' ? mast + 0.6 : 2.4) * size }, heading, mode);
  st.g.scale(size, size);
  const own = COLOURS[colour];
  const dark = colour >= 2;                                            // coloured cloth; light ones are hulls as well
  const line = hullLine(L, 2.15, 0.52, 14);
  const water = line.map(([l, w]) => [l * (l > 0 ? 0.88 : 0.96), w * 0.80]);
  const deck = (l) => 0.66 + 0.26 * Math.max(0, l / (L / 2)) ** 1.8;
  const wood = kind === 'open' && colour === 8;
  const hull = wood ? [146, 78, 42] : (colour === 1 ? [232, 222, 200] : WHITE);
  waterShade(st, line, kind === 'cover' ? 1.3 : 1.0, mode);
  shell(st, raise(water, 0), raise(line, deck), [[0, 0.16, wood ? [222, 214, 198] : [58, 66, 82]], [0.16, 0.76, hull], [0.76, 0.90, dark && !wood ? own : [176, 180, 188]], [0.90, 1, hull]],
    snow ? SNOW : (wood ? [172, 96, 52] : [226, 221, 208]));
  const cloth = snow ? whiter(own, 0.78) : own;
  const inner = line.map(([l, w]) => [l * 0.97, w * 0.95]);

  if (kind === 'cover') {
    const ridge = (l) => deck(l) + 0.62 * Math.sin(Math.PI * Math.min(1, Math.max(0.04, (l + L * 0.5) / (L * 1.02)))) ** 0.7;
    cover(st, inner, (l) => deck(l) + 0.02, ridge, cloth, -L, L * 0.40);
  } else if (kind === 'open') {
    if (wood) planks(st, inner, deck, 0.24, [232, 196, 146], 0.55);
    const floor = snow ? SNOW : (wood ? [96, 52, 32] : [156, 164, 174]);
    if (!wood && !snow) st.face([[1.2, -0.58, 0.72], [2.4, -0.36, 0.82], [2.4, 0.36, 0.82], [1.2, 0.58, 0.72]], [0, 0, 1], [218, 224, 230]);
    st.face([[-2.4, -0.74, 0.7], [0.7, -0.80, 0.7], [0.7, 0.80, 0.7], [-2.4, 0.74, 0.7]], [0, 0, 1], floor);
    for (const s of [-0.42, 0.42]) block(st, -0.22, 0.36, s - 0.22, s + 0.22, 0.72, 1.14, snow ? SNOW : (dark && !wood ? own : WHITE), snow ? SNOW : [228, 220, 204]);
    st.face([[-2.55, -0.70, 0.78], [-1.40, -0.72, 0.78], [-1.40, 0.72, 0.78], [-2.55, 0.70, 0.78]], [0, 0, 1], snow ? SNOW : (dark && !wood ? own : [232, 224, 208]));
    st.glass([[0.92, -0.84, 0.82], [0.92, 0.84, 0.82], [0.56, 0.72, 1.36], [0.56, -0.72, 1.36]], [0.9, 0, 0.45], mode === 'night' ? [34, 48, 70] : [46, 72, 98]);
    st.line([[0.92, -0.84, 0.82], [0.56, -0.72, 1.36], [0.56, 0.72, 1.36], [0.92, 0.84, 0.82]], [214, 220, 228], 0.06);
    block(st, -3.40, -2.96, -0.21, 0.21, 0.48, 1.24, [38, 42, 50], [74, 82, 92]);
  } else {
    const cabin = houseLine(-0.3, 1.95, 0.72, 0.9, 0);
    shell(st, raise(cabin, 0.78), raise(cabin.map(([l, w]) => [l, w * 0.86]), 1.20), [[0, 1, WHITE]], snow ? SNOW : [238, 236, 228]);
    for (const s of [-1, 1]) {
      if (st.near([0, s, 0]) <= 0.02) continue;
      st.glass([[-0.1, s * 0.72, 0.9], [0.98, s * 0.70, 0.9], [0.88, s * 0.65, 1.10], [-0.1, s * 0.66, 1.10]], [0, s, 0.2], mode === 'night' ? [30, 38, 58] : [32, 48, 68]);
      st.line([[-0.15, s * 0.56, 1.22], [1.05, s * 0.56, 1.22]], [166, 122, 76], 0.05);
    }
    const boom = dark ? cloth : (snow ? SNOW : [66, 92, 158]);
    if (dark) cover(st, inner, (l) => deck(l) + 0.02, (l) => deck(l) + 0.1 + 0.55 * Math.min(1, (l + 3.4) / 2), cloth, -L, -0.35);
    else st.face([[-2.6, -0.62, 0.70], [-0.4, -0.66, 0.70], [-0.4, 0.66, 0.70], [-2.6, 0.62, 0.70]], [0, 0, 1], snow ? SNOW : [150, 108, 70]);
    const foot = 0.6;
    const stay = (a, b, rgb, w, k) => { st.g.globalAlpha = k; st.line([a, b], rgb, w); st.g.globalAlpha = 1; };
    stay([L * 0.49, 0, 0.9], [foot, 0, mast - 0.6], dark ? own : [232, 232, 228], 0.13, 1);          // jib rolled around its stay
    stay([-L * 0.49, 0, 0.7], [foot, 0, mast], [212, 218, 226], 0.05, 0.5);
    st.line([[foot, 0, 0.8], [foot, 0, mast]], [214, 218, 224], 0.14);
    st.line([[foot - 0.15, 0, 1.62], [foot - 2.9, 0, 1.56]], boom, 0.30);
    for (const s of [-1, 1]) stay([foot - 0.15, s, 0.75], [foot, 0, mast - 1.2], [212, 218, 226], 0.05, 0.5);
  }
  const out = st.done();
  out.top = (kind === 'sail' ? mast : 1.6) * size;
  return out;
}

const kept = new Map();
function sprite(kind, colour, size, index, mode, snow) {
  const keyOf = (light, white) => `${kind}:${colour}:${size}:${index}:${light}:${white ? 1 : 0}`;
  const key = keyOf(mode, snow);
  let s = kept.get(key);
  if (!s) {
    s = inTime(() => paint(kind, colour, size, (index / 64) * Math.PI * 2, mode, snow));
    if (!s) {                                                          // no time left: as it looked in another light, if at all
      for (const light of ['day', 'sunset', 'night']) s = s || kept.get(keyOf(light, snow));
      return s || null;
    }
    if (kept.size > 420) kept.delete(kept.keys().next().value);
    kept.set(key, s);
  }
  return s;
}

/** Rows of the survey as boats with their kind, colour and heading. */
export function readBerths(rows) {
  return rows.map(([u, v, deg, length, hex, berth, allYear], i) => {
    const a = (deg * Math.PI) / 180;
    const e = Math.cos(a); const n = Math.sin(a);
    const [gx, gy] = onGround(0.20791 * e + 0.97815 * n, 0.48907 * e - 0.10396 * n);
    const h = (Math.imul(i + 11, 2654435761) >>> 0) / 4294967296;
    const colour = colourOf(hex);
    const light = colour < 2;
    const size = SIZES.reduce((a, q) => (Math.abs(q * L - length) < Math.abs(a * L - length) ? q : a));
    let kind = 'cover';
    if (length > 5.9 && h < (berth ? 0.34 : 0.62)) kind = 'sail';
    else if (colour === 8 || (light && h > (berth ? 0.62 : 0.70))) kind = 'open';
    return { u, v, index: indexOf(gx, gy), angle: Math.atan2(gy, gx), length, size, colour, kind, berth: !!berth, allYear: !!allYear, h };
  });
}

const POST = { day: [[124, 98, 74], [240, 238, 230]], sunset: [[112, 78, 66], [238, 204, 178]], night: [[34, 38, 56], [84, 94, 124]] };

/** Boat `b` at (wx, wy), rocking a little; with its mooring post or its buoy. */
export function drawBerthed(g, depthMgr, cam, b, wx, wy, d16, worldW, worldH, wScale, mode, tSec, wind, snow) {
  const swing = b.berth ? 0 : 0.10 * Math.sin(tSec * 0.21 + b.h * 40);
  const index = b.berth ? b.index : indexOf(Math.cos(b.angle + swing), Math.sin(b.angle + swing));
  const f = frameOf(cam, wx, wy, index, wScale);
  const m = f.k;                                                       // canvas pixels per metre
  const own = L * b.size;
  const reach = 0.62 * own * m;
  if (f.ox < -reach || f.ox > cam.width + reach || f.oy < -reach || f.oy > cam.height + reach + 9 * f.k) return;
  if (f.k < TINY) {                                                    // from far away: a hull and its cover
    const paint = (g, cx, cy, m) => {
      const turn = Math.atan2(f.s * 0.5, f.c);
      const long = Math.max(0.9, 0.5 * own * m * Math.hypot(f.c, f.s * 0.5)); const wide = Math.max(0.6, 0.85 * b.size * m);
      const dim = mode === 'night' ? 0.32 : (mode === 'sunset' ? 0.84 : 0.96);
      const css = (c) => `rgb(${c.map((q) => Math.round(q * dim)).join(',')})`;
      g.fillStyle = css(WHITE); g.beginPath(); g.ellipse(cx, cy, long, wide, turn, 0, 7); g.fill();
      if (b.colour > 1 && !snow) { g.fillStyle = css(COLOURS[b.colour]); g.beginPath(); g.ellipse(cx, cy, long * 0.8, wide * 0.7, turn, 0, 7); g.fill(); }
    };
    const box = (kk) => { const r = Math.max(1, 0.5 * own * kk); return [r, r, r, r]; };
    if (!place(g, `berth|${index}|${b.size}|${b.colour}|${mode}|${snow ? 1 : 0}`, f.ox, f.oy - 0.4 * f.k, m, box, (q, kk) => paint(q, 0, 0, kk))) paint(g, f.ox, f.oy - 0.4 * f.k, m);
    return;
  }
  const s = sprite(b.kind, b.colour, b.size, index, mode, snow);
  if (!s) return;                                                      // no time left in this picture; the next one asks again
  const u = f.k / cam.scale;                                            // picture pixels per metre of the model
  const bounds = { ex: own * 0.66 * u, eyUp: (s.top * 1.02 + own * 0.36) * u, eyDn: own * 0.38 * u };
  const bob = Math.sin(tSec * (1.3 + 0.5 * b.h) + b.h * 50) * 0.05 * m * (0.5 + wind);
  const show = (t) => {
    if (m > 3.2) {
      const [wood, cap] = POST[mode];
      const post = (l, w, h) => {
        const p = f.at(l, w, 0); const q = f.at(l, w, h);
        t.strokeStyle = `rgb(${wood.join(',')})`; t.lineWidth = Math.max(0.8, 0.22 * m); t.lineCap = 'butt';
        t.beginPath(); t.moveTo(p[0], p[1]); t.lineTo(q[0], q[1]); t.stroke();
        t.fillStyle = `rgb(${cap.join(',')})`; t.beginPath(); t.arc(q[0], q[1], Math.max(0.6, 0.17 * m), 0, 7); t.fill();
      };
      if (b.berth) post(-own * 0.5 - 0.7, 0.35 + 1.0 * b.size, 1.2);
      else {
        const p = f.at(own * 0.5 + 2.3, 0.3); const bow = f.at(own * 0.49, 0, 0.8 * b.size); const r = 0.30 * m;
        t.strokeStyle = mode === 'night' ? 'rgba(120,130,150,0.7)' : 'rgba(226,222,206,0.8)'; t.lineWidth = Math.max(0.6, 0.06 * m);
        t.beginPath(); t.moveTo(bow[0], bow[1]); t.quadraticCurveTo((bow[0] + p[0]) / 2, (bow[1] + p[1]) / 2 + 0.3 * m, p[0], p[1]); t.stroke();
        t.fillStyle = mode === 'night' ? 'rgb(96,60,50)' : 'rgb(232,112,44)';
        t.beginPath(); t.arc(p[0], p[1] - r * 0.3, r, 0, 7); t.fill();
      }
    }
    blit(t, s, f, bob);
  };
  if (depthMgr.neverCovered && depthMgr.neverCovered(b, wx, wy, bounds, d16, worldW, worldH)) show(g);
  else depthMgr.drawDepthMasked(g, cam, wx, wy, bounds, d16, worldW, worldH, show, 6.0);
}
