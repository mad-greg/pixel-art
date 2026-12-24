/**
 * The boats on the lake: paddle steamer, motor ship, sailing boats, mahogany runabout, boats at their buoys.
 *
 * Every boat is a small solid model in metres. It is lit by the sun of the pictures and seen by the same camera, painted
 * once per heading, light and variant at the resolution of the pictures, and kept. Wakes, smoke and flags are drawn live.
 */

import { getWindVector, samplePathAt } from '../sim/schedule.js?v=20.0';

const MPP = 0.11;                  // metres per picture pixel
const UNIT = 0.25;                 // metres per unit of wScale
const SS = 3;                      // painted this many times larger, then averaged
const HEADINGS = 64;
const RISE = 1.16 * 0.8660254;     // height on the screen per metre, relative to the horizontal
const SUN = [-0.273, 0.678, 0.682];
const VIEW = [0, 0.8660254, 0.5];
const LIGHT = {
  day: { amb: [0.60, 0.64, 0.73], sun: [0.47, 0.43, 0.34] },
  sunset: { amb: [0.50, 0.44, 0.50], sun: [0.62, 0.42, 0.22] },
  night: { amb: [0.17, 0.23, 0.38], sun: [0.07, 0.09, 0.14] },
};
const GLASS = { day: [48, 66, 88], sunset: [92, 74, 82], night: [255, 214, 132] };

const TEAK = [186, 146, 102];
const WHITE = [244, 242, 236];
const CREAM = [236, 226, 204];
const CLOTHES = [[196, 60, 52], [44, 92, 150], [238, 196, 72], [70, 130, 92], [240, 240, 236], [120, 74, 130], [52, 60, 76], [226, 132, 70]];

const normalize = (n) => { const l = Math.hypot(n[0], n[1], n[2]) || 1; return [n[0] / l, n[1] / l, n[2] / l]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** A sheet of paper for one boat at one heading. Points are [along, to starboard, up] in metres. */
function makeStage(size, heading, mode, heel = 0) {
  const w = Math.ceil((size.reach * 2) / MPP) + 4;
  const up = Math.ceil((size.height * RISE + size.reach * 0.5) / MPP) + 4;
  const h = up + Math.ceil((size.reach * 0.62) / MPP) + 4;
  const big = document.createElement('canvas');
  big.width = w * SS;
  big.height = h * SS;
  const g = big.getContext('2d');
  g.scale(SS / MPP, SS / MPP);
  g.translate((w / 2) * MPP, up * MPP);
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
    /** Flat face; `n` its outward normal on the boat. Faces turned away are left out. */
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
    glass(pts, n) {
      const m = turn(lean(normalize(n)));
      if (dot(m, VIEW) <= 0.02) return;
      path(pts);
      g.closePath();
      const c0 = GLASS[mode];
      const k = mode === 'night' ? 1 : 0.86 + 0.34 * Math.max(0, dot(m, SUN));
      g.fillStyle = `rgb(${c0.map((v) => Math.min(255, Math.round(v * k))).join(',')})`;
      g.fill();
    },
    /** Which of two things on the same deck is nearer to the camera: larger is nearer. */
    near: (p) => turn(p)[1],
    done() {
      const out = document.createElement('canvas');
      out.width = w;
      out.height = h;
      const o = out.getContext('2d');
      o.imageSmoothingEnabled = true;
      o.imageSmoothingQuality = 'high';
      o.drawImage(big, 0, 0, w, h);
      return { canvas: out, cx: w / 2, cy: up };
    },
  };
  return stage;
}

/** Outline of a hull: half breadth over the length, pointed bow (+), rounded stern (-). Points run bow - starboard - stern - port. */
function hullLine(length, beam, fullness, steps = 14) {
  const half = length / 2;
  const side = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;                                               // 0 bow, 1 stern
    const l = half - t * length;
    const bow = Math.pow(Math.min(1, t / fullness), 0.62);
    const stern = t > 0.86 ? Math.sqrt(Math.max(0, 1 - ((t - 0.86) / 0.14) ** 2 * 0.72)) : 1;
    side.push([l, (beam / 2) * bow * stern]);
  }
  return [...side, ...side.slice(1).reverse().map(([l, w]) => [l, -w])];
}

const raise = (line, z) => line.map(([l, w]) => [l, w, typeof z === 'function' ? z(l) : z]);

/** Walls between two outlines with the same points, and a lid. Bands: [from, to, colour] over the height, 0..1. */
function shell(st, low, high, bands, lid) {
  const n = low.length;
  const mid = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const order = low.map((_, i) => i).sort((a, b) => st.near(low[a]) - st.near(low[b]));
  for (const i of order) {
    const j = (i + 1) % n;
    const e = [low[j][0] - low[i][0], low[j][1] - low[i][1]];
    const nrm = [-e[1], e[0], 0.12];
    const mx = (low[i][0] + low[j][0]) / 2; const my = (low[i][1] + low[j][1]) / 2;
    if (nrm[0] * mx * 0.02 + nrm[1] * my < 0) { nrm[0] = -nrm[0]; nrm[1] = -nrm[1]; }
    for (const [a, b, rgb] of bands) st.face([mid(low[i], high[i], a), mid(low[j], high[j], a), mid(low[j], high[j], b), mid(low[i], high[i], b)], nrm, rgb);
  }
  if (lid) st.face(high, [0, 0, 1], lid);
}

/** Deckhouse with a rounded front and square or rounded back. */
function houseLine(l0, l1, w, round = 1, back = 0) {
  const pts = [];
  const arc = (l, dir, r) => {
    for (let i = 0; i <= 8; i++) {
      const a = (i / 8 - 0.5) * Math.PI;
      pts.push([l + dir * Math.cos(a) * r, dir * Math.sin(a) * w]);
    }
  };
  if (round > 0) arc(l1 - round, 1, round); else pts.push([l1, -w], [l1, w]);
  if (back > 0) arc(l0 + back, -1, back); else pts.push([l0, w], [l0, -w]);
  return pts;
}

function windows(st, l0, l1, w, z0, z1, pitch, share = 0.72) {
  for (const side of [-1, 1]) {
    for (let l = l0; l + pitch <= l1 + 0.01; l += pitch) {
      const a = l + pitch * (1 - share) * 0.5; const b = l + pitch * (1 + share) * 0.5; const y = side * (w + 0.02);
      st.glass([[a, y, z0], [b, y, z0], [b, y, z1], [a, y, z1]], [0, side, 0]);
    }
  }
}

function railing(st, line, z, height, near) {
  const { g } = st;
  const pick = (i) => (st.near(line[i]) + st.near(line[(i + 1) % line.length])) / 2 > 0;
  g.strokeStyle = st.lit([250, 250, 250], [0, 0, 1]);
  for (let i = 0; i < line.length; i++) {
    if (pick(i) !== near) continue;
    const a = line[i]; const b = line[(i + 1) % line.length];
    g.lineWidth = 0.09;
    st.path([[a[0], a[1], z + height], [b[0], b[1], z + height]]);
    g.stroke();
    g.lineWidth = 0.05;
    st.path([[a[0], a[1], z + height * 0.5], [b[0], b[1], z + height * 0.5]]);
    g.stroke();
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 1.1));
    for (let k = 0; k < n; k++) {
      const l = a[0] + ((b[0] - a[0]) * k) / n; const w = a[1] + ((b[1] - a[1]) * k) / n;
      st.path([[l, w, z], [l, w, z + height]]);
      g.stroke();
    }
  }
}

function person(st, l, w, z, i, sitting = false) {
  const { g } = st;
  const c = CLOTHES[(i * 5 + 1) % CLOTHES.length];
  const h = sitting ? 0.95 : 1.42;
  const a = st.at([l, w, z]); const b = st.at([l, w, z + h]);
  g.lineCap = 'round';
  g.strokeStyle = st.lit([52, 56, 72], [0, 0.9, 0.3]);
  g.lineWidth = 0.36;
  g.beginPath(); g.moveTo(a[0], a[1] - 0.12); g.lineTo(b[0], b[1] + 0.2); g.stroke();
  g.strokeStyle = st.lit(c, [0, 0.9, 0.3]);
  g.lineWidth = 0.44;
  g.beginPath(); g.moveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 0.05); g.lineTo(b[0], b[1] + 0.12); g.stroke();
  g.fillStyle = st.lit([232, 186, 152], [0, 0.6, 0.7]);
  g.beginPath(); g.arc(b[0], b[1] - 0.2, 0.17, 0, 7); g.fill();
  g.fillStyle = st.lit([[70, 48, 34], [38, 32, 30], [196, 160, 96], [150, 150, 150]][i % 4], [0, 0, 1]);
  g.beginPath(); g.arc(b[0], b[1] - 0.25, 0.18, Math.PI, 0); g.fill();
}

/** Darker water beside and below the hull. */
function waterShade(st, line, height, mode) {
  const { g } = st;
  const a = st.at([0, 0, 0]);
  g.save();
  g.fillStyle = mode === 'night' ? 'rgba(2,6,16,0.34)' : 'rgba(6,28,44,0.26)';
  for (const k of [0.45, 1]) {
    g.save();
    g.translate(0.4 * height * k, -0.5 * height * k);                  // away from the sun
    st.path(raise(line, 0));
    g.closePath();
    g.fill();
    g.restore();
  }
  g.translate(a[0], a[1] + 0.12);
  g.scale(1.03, 1.1);
  g.translate(-a[0], -a[1]);
  st.path(raise(line, 0));
  g.closePath();
  g.fill();
  g.restore();
}

function planks(st, line, z, step, rgb, alpha) {
  const { g } = st;
  g.save();
  st.path(raise(line, z));
  g.closePath();
  g.clip();
  g.globalAlpha = alpha;
  const reach = Math.max(...line.map((p) => Math.abs(p[1])));
  const l1 = Math.max(...line.map((p) => p[0])); const l0 = Math.min(...line.map((p) => p[0]));
  const top = typeof z === 'function' ? z : () => z;
  for (let w = -reach; w <= reach; w += step) st.line([[l0, w, top(l0)], [(l0 + l1) / 2, w, top((l0 + l1) / 2)], [l1, w, top(l1)]], rgb, 0.05);
  g.restore();
}

/** Lake steamer of 1909 with paddle boxes, or the plain motor ship. */
function paintShip(heading, mode, paddle) {
  const L = paddle ? 39 : 35;
  const B = paddle ? 6.2 : 6.8;
  const st = makeStage({ reach: L / 2 + 6, height: paddle ? 15 : 12 }, heading, mode);
  const deck = (l) => 1.55 + 0.85 * Math.max(0, l / (L / 2)) ** 2.2 + 0.35 * Math.max(0, -l / (L / 2)) ** 2;
  const line = hullLine(L, B, paddle ? 0.42 : 0.30, 18);
  const water = line.map(([l, w]) => [l * (l > 0 ? 0.955 : 0.985), w * 0.86]);
  waterShade(st, line, 3.2, mode);
  const trim = paddle ? [34, 66, 54] : [34, 74, 128];
  shell(st, raise(water, 0), raise(line, deck), [[0, 0.24, trim], [0.24, 0.88, WHITE], [0.88, 1, paddle ? [176, 128, 74] : trim]], TEAK);
  planks(st, line, deck, 0.42, [120, 86, 56], 0.30);
  const inner = line.map(([l, w]) => [l * 0.985, w * 0.95]);
  const rails = (near) => {
    const { g } = st;
    const pts = inner.map((p) => [p[0], p[1], deck(p[0])]);
    g.strokeStyle = st.lit([250, 250, 250], [0, 0, 1]);
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]; const b = pts[(i + 1) % pts.length];
      if ((st.near(a) + st.near(b)) / 2 > 0 !== near) continue;
      for (const [h, w] of [[1.0, 0.09], [0.55, 0.05]]) { g.lineWidth = w; st.path([[a[0], a[1], a[2] + h], [b[0], b[1], b[2] + h]]); g.stroke(); }
      g.lineWidth = 0.05;
      for (const t of [0, 0.5]) { const l = a[0] + (b[0] - a[0]) * t; const w = a[1] + (b[1] - a[1]) * t; const z = a[2] + (b[2] - a[2]) * t; st.path([[l, w, z], [l, w, z + 1]]); g.stroke(); }
    }
  };
  rails(false);

  const bow = L / 2;
  const crowd = [];
  const put = (l, w, z, i, sit) => crowd.push({ l, w, z, i, sit });
  const lively = mode === 'night' ? 0.4 : 1;
  for (let i = 0; i < 9 * lively; i++) put(bow - 5.2 - (i % 3) * 1.5, ((i * 1.7) % 3) - 1.4, deck(bow - 6), i, false);
  const people = (from, to) => crowd.filter((p) => p.z >= from && p.z < to).sort((a, b) => st.near([a.l, a.w, 0]) - st.near([b.l, b.w, 0])).forEach((p) => person(st, p.l, p.w, p.z, p.i, p.sit));

  // main deck: long saloon
  const z1 = 1.6; const z2 = 4.1;
  const saloon = houseLine(-bow + 4.2, bow - 9.5, B / 2 - 0.75, 1.8, 1.4);
  const box = (side) => {                                              // paddle box: half a drum beside the hull
    const l0 = -0.6; const r = 3.05; const w0 = side * (B / 2 - 0.5); const w1 = side * (B / 2 + 1.75); const z0 = 0.55;
    const arc = (w, k = 1) => Array.from({ length: 13 }, (_, i) => { const a = (i / 12) * Math.PI; return [l0 + Math.cos(a) * r * k, w, z0 + Math.sin(a) * r * 1.12 * k]; });
    const w2 = w1 + side * 0.3; const e = r + 0.75;                     // the sponson it stands on, tapered to the hull
    const plate = (z) => [[l0 - e - 1.6, w0, z], [l0 - e, w2, z], [l0 + e, w2, z], [l0 + e + 1.6, w0, z]];
    const lo = plate(z0 - 0.42); const hi = plate(z0);
    st.face([lo[0], lo[1], hi[1], hi[0]], [-1, side * 0.9, 0], WHITE);
    st.face([lo[2], lo[3], hi[3], hi[2]], [1, side * 0.9, 0], WHITE);
    st.face([lo[1], lo[2], hi[2], hi[1]], [0, side, 0], trim);
    st.face(hi, [0, 0, 1], TEAK, 0.92);
    const a0 = arc(w0); const a1 = arc(w1);
    for (let i = 0; i < 12; i++) { const a = ((i + 0.5) / 12) * Math.PI; st.face([a0[i], a0[i + 1], a1[i + 1], a1[i]], [Math.cos(a), 0, Math.sin(a)], WHITE); }
    if (st.face(a1, [0, side, 0], WHITE)) {
      const y = w1 + side * 0.03;
      for (let i = 0; i < 9; i++) {                                    // the fan of slots
        const a = ((i + 0.5) / 9) * Math.PI; const d = 0.115;
        const p = (ang, k) => [l0 + Math.cos(ang) * r * k, y, z0 + Math.sin(ang) * r * 1.12 * k];
        st.path([p(a - d, 0.86), p(a + d, 0.86), p(a + d * 1.4, 0.44), p(a - d * 1.4, 0.44)]);
        st.g.closePath();
        st.g.fillStyle = st.lit([44, 72, 66], [0, 0.8, 0.4]);
        st.g.fill();
      }
      st.line(arc(y, 0.95), [196, 152, 78], 0.14);
      const hub = Array.from({ length: 9 }, (_, i) => { const a = (i / 8) * Math.PI; return [l0 + Math.cos(a) * r * 0.36, y, z0 + Math.sin(a) * r * 0.42]; });
      st.path(hub); st.g.closePath(); st.g.fillStyle = st.lit([186, 52, 44], [0, 0.8, 0.4]); st.g.fill();
    }
  };
  const nearSide = st.near([0, 1, 0]) > 0 ? 1 : -1;
  if (paddle) box(-nearSide);
  shell(st, raise(saloon, z1), raise(saloon, z2), [[0, 1, WHITE]], null);
  windows(st, -bow + 5.8, bow - 11.4, B / 2 - 0.75, z1 + 0.85, z2 - 0.45, paddle ? 1.35 : 1.7, paddle ? 0.7 : 0.88);
  people(0, 3);
  if (paddle) box(nearSide);
  rails(true);

  // promenade deck
  const prom = houseLine(-bow + 2.6, bow - 8.6, B / 2 - 0.12, 2.6, 2.0);
  shell(st, raise(prom, z2), raise(prom, z2 + 0.24), [[0, 1, WHITE]], TEAK);
  planks(st, prom, z2 + 0.24, 0.42, [120, 86, 56], 0.26);
  const zp = z2 + 0.24;
  for (let i = 0; i < 14 * lively; i++) put(-bow + 4.2 + (i % 7) * 1.35, (i % 2 ? 1 : -1) * (1.1 + ((i * 0.37) % 1.1)), zp, i + 11, i % 3 === 0);
  railing(st, prom, zp, 1.0, false);
  const z3 = zp + 2.35;
  const upper = houseLine(paddle ? -5.6 : -3.5, bow - 12.2, B / 2 - 1.5, 1.4, 0);
  people(3, 6);
  shell(st, raise(upper, zp), raise(upper, z3), [[0, 1, paddle ? CREAM : WHITE]], null);
  windows(st, paddle ? -5.2 : -3.2, bow - 13.8, B / 2 - 1.5, zp + 0.8, z3 - 0.4, 1.35, 0.72);
  // wheelhouse of varnished wood in front of it
  const wheel = houseLine(bow - 12.1, bow - 9.6, 1.35, 0.7, 0);
  shell(st, raise(wheel, zp), raise(wheel, z3 + 0.25), [[0, 0.42, paddle ? [150, 88, 52] : WHITE], [0.42, 0.86, GLASS[mode === 'night' ? 'day' : mode]], [0.86, 1, paddle ? [150, 88, 52] : WHITE]], WHITE);
  railing(st, prom, zp, 1.0, true);
  // sun roof over the after deck, and the roof of the saloon
  const awning = houseLine(-bow + 4.0, bow - 12.6, B / 2 - 0.7, 1.6, 1.5);
  for (const l of [-bow + 5.4, -bow + 8.4, -bow + 11.4]) for (const w of [-1, 1]) st.line([[l, w * (B / 2 - 0.9), zp], [l, w * (B / 2 - 0.9), z3]], [230, 230, 228], 0.09);
  shell(st, raise(awning, z3), raise(awning, z3 + 0.16), [[0, 1, [214, 208, 196]]], paddle ? [240, 236, 224] : [236, 238, 240]);
  st.g.globalAlpha = 0.45;
  for (let l = -bow + 5.2; l < bow - 13; l += 1.5) st.line([[l, -(B / 2 - 0.8), z3 + 0.17], [l, B / 2 - 0.8, z3 + 0.17]], [196, 190, 178], 0.06);
  st.g.globalAlpha = 1;

  // funnel, ventilators, masts
  if (paddle) {
    const ring = (z, r) => Array.from({ length: 16 }, (_, i) => { const a = (i / 16) * Math.PI * 2; return [1.6 - (z - z3) * 0.09 + Math.cos(a) * r, Math.sin(a) * r, z]; });
    const zt = z3 + 4.6;
    for (const l of [-1.6, 4.0]) st.line([[l, 0, z3 + 0.2], [l, 0, z3 + 0.95]], [226, 222, 212], 0.36);
    for (const [a, b, rgb] of [[z3 + 0.1, zt - 1.1, [226, 186, 104]], [zt - 1.1, zt, [44, 46, 52]]]) {
      const p = ring(a, 0.72); const q = ring(b, 0.72);
      for (let i = 0; i < 16; i++) { const t = ((i + 0.5) / 16) * Math.PI * 2; st.face([p[i], p[(i + 1) % 16], q[(i + 1) % 16], q[i]], [Math.cos(t), Math.sin(t), 0], rgb); }
    }
    st.face(ring(zt, 0.72), [0, 0, 1], [26, 26, 30]);
  } else {
    st.line([[bow - 13.4, 0, z3 + 0.2], [bow - 13.4, 0, z3 + 2.6]], [224, 226, 230], 0.16);
    st.line([[bow - 13.4, -0.8, z3 + 1.9], [bow - 13.4, 0.8, z3 + 1.9]], [224, 226, 230], 0.12);
  }
  st.line([[bow - 6.4, 0, deck(bow - 6.4)], [bow - 6.6, 0, 9.6]], [206, 190, 160], 0.15);
  st.line([[-bow + 1.0, 0, deck(-bow + 1)], [-bow + 0.2, 0, 5.0]], [236, 232, 222], 0.1);
  const s = st.done();
  s.flag = [-bow + 0.2, 0, 5.0];
  s.pennant = [bow - 6.6, 0, 9.6];
  if (paddle) s.funnel = [1.2, 0, z3 + 4.7];
  s.half = bow;
  s.beam = B;
  return s;
}

const YACHTS = [
  { hull: [246, 246, 244], stripe: [34, 74, 128], sail: [248, 246, 240], cover: [38, 82, 142] },
  { hull: [32, 56, 96], stripe: [212, 60, 52], sail: [250, 248, 244], cover: [176, 44, 44] },
  { hull: [142, 84, 48], stripe: [236, 226, 204], sail: [244, 232, 204], cover: [220, 170, 60] },
];

/** Sloop of 7.8 m. tack: the side the sails stand to (-1, 1), or 0 with the sails down. */
function paintYacht(heading, mode, variant, tack) {
  const look = YACHTS[variant % YACHTS.length];
  const st = makeStage({ reach: 7.6, height: 11.5 }, heading, mode, tack * 0.16);
  const L = 7.8;
  const line = hullLine(L, 2.5, 0.56, 14);
  const water = line.map(([l, w]) => [l * (l > 0 ? 0.90 : 0.95), w * 0.78]);
  const deck = (l) => 0.78 + 0.24 * Math.max(0, l / 3.9) ** 2;
  waterShade(st, line, tack ? 2.4 : 1.2, mode);
  shell(st, raise(water, 0), raise(line, deck), [[0, 0.16, [40, 46, 58]], [0.16, 0.74, look.hull], [0.74, 0.90, look.stripe], [0.90, 1, look.hull]], [228, 222, 208]);
  // cockpit, cabin
  st.face([[-3.1, -0.72, 0.8], [-0.7, -0.78, 0.8], [-0.7, 0.78, 0.8], [-3.1, 0.72, 0.8]], [0, 0, 1], [150, 108, 70]);
  st.face([[-2.9, -0.4, 0.8], [-0.8, -0.42, 0.8], [-0.8, 0.42, 0.8], [-2.9, 0.4, 0.8]], [0, 0, 1], [112, 80, 54]);
  const cabin = houseLine(-0.6, 1.9, 0.74, 0.9, 0);
  shell(st, raise(cabin, 0.85), raise(cabin.map(([l, w]) => [l, w * 0.86]), 1.36), [[0, 1, look.hull === YACHTS[2].hull ? [176, 112, 66] : WHITE]], [236, 232, 222]);
  for (const s of [-1, 1]) st.glass([[-0.3, s * 0.74, 1.0], [0.9, s * 0.72, 1.0], [0.8, s * 0.67, 1.24], [-0.3, s * 0.68, 1.24]], [0, s, 0.2]);

  const mast = 0.7; const top = 10.6;
  const wire = (a, b) => { st.g.globalAlpha = 0.55; st.line([a, b], [212, 218, 226], 0.05); st.g.globalAlpha = 1; };
  const crew = () => { if (tack) { person(st, -2.3, -tack * 0.75, 0.75, variant * 3 + 1, true); person(st, -1.3, -tack * 0.8, 0.75, variant * 3 + 2, true); } };
  /** Sail between luff and leech with a belly to the side of the tack. */
  const sail = (luff, leech, belly, rgb, battens) => {
    const N = 7; const M = 10;
    const grid = [];
    for (let i = 0; i <= M; i++) {
      const t = i / M;
      const a = luff(t); const b = leech(t);
      const row = [];
      for (let j = 0; j <= N; j++) {
        const s = j / N;
        const k = belly * Math.sin(Math.PI * Math.pow(s, 0.8)) * Math.sin(Math.PI * (0.12 + 0.80 * t));
        row.push([a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s + tack * k, a[2] + (b[2] - a[2]) * s]);
      }
      grid.push(row);
    }
    for (let i = 0; i < M; i++) {
      for (let j = 0; j < N; j++) {
        const p = grid[i][j]; const q = grid[i][j + 1]; const r = grid[i + 1][j];
        const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]]; const v = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
        st.cloth([p, q, grid[i + 1][j + 1], r], [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], rgb);
      }
    }
    st.g.globalAlpha = 0.35;
    for (const i of battens) st.line(grid[i], [150, 150, 158], 0.05);
    st.g.globalAlpha = 1;
  };
  const boom = tack ? 0.36 : 0;
  const end = [mast - 3.5 * Math.cos(boom), tack * 3.5 * Math.sin(boom), 1.75];
  const main = () => {
    st.line([[mast, 0, 1.7], end], [206, 210, 216], 0.13);
    if (tack) {
      sail((t) => [mast - 0.05, 0, 1.85 + t * (top - 2.1)],
        (t) => [mast + (end[0] - mast) * (1 - t) ** 0.88 - 0.22 * Math.sin(Math.PI * t), end[1] * (1 - t) ** 0.8, 1.9 + t * (top - 2.15)], 0.42, look.sail, [3, 5, 7]);
    } else {
      st.line([[mast - 0.2, 0, 1.93], [end[0] + 0.2, 0, 1.88]], look.cover, 0.34);
    }
  };
  const jib = () => {
    if (!tack) return;
    sail((t) => [3.75 - t * (3.75 - mast - 0.35), 0, 1.0 + t * (top - 2.6)],
      (t) => [mast - 0.35 + 0.55 * t, tack * 1.0 * (1 - t) ** 0.8, 1.35 + t * (top - 2.95)], 0.36, look.sail.map((v) => v * 0.97), []);
  };
  wire([3.85, 0, 0.95], [mast, 0, top - 0.3]);
  wire([-3.8, 0, 0.85], [mast, 0, top]);
  const nose = st.near([1, 0, 0]) > 0;                                 // what is nearer comes last
  const lee = tack * st.near([0, 1, 0]) > 0;
  if (!lee) { main(); jib(); }
  crew();
  st.line([[mast, 0, 0.9], [mast, 0, top]], [214, 218, 224], 0.15);
  if (lee) { if (nose) { main(); jib(); } else { jib(); main(); } }
  for (const s of [-1, 1]) wire([mast - 0.2, s * 1.15, 0.85], [mast, 0, top - 1.4]);
  const out = st.done();
  out.pennant = [mast, 0, top + 0.1];
  out.half = L / 2;
  out.beam = 2.4;
  return out;
}

/** Varnished mahogany runabout of 6.4 m. */
function paintRunabout(heading, mode) {
  const st = makeStage({ reach: 5.4, height: 3 }, heading, mode);
  const L = 6.4;
  const line = hullLine(L, 2.25, 0.50, 14);
  const water = line.map(([l, w]) => [l * (l > 0 ? 0.88 : 0.97), w * 0.80]);
  const deck = (l) => 0.72 + 0.26 * Math.max(0, l / 3.2) ** 1.6;
  waterShade(st, line, 1.1, mode);
  shell(st, raise(water, 0), raise(line, deck), [[0, 0.14, [226, 220, 206]], [0.14, 0.90, [138, 66, 34]], [0.90, 1, [226, 222, 214]]], [172, 92, 48]);
  planks(st, line.map(([l, w]) => [l * 0.97, w * 0.92]), deck, 0.26, [232, 196, 146], 0.55);
  st.face([[-2.3, -0.82, 0.76], [0.55, -0.86, 0.76], [0.55, 0.86, 0.76], [-2.3, 0.82, 0.76]], [0, 0, 1], [92, 48, 30]);
  for (const l of [-2.0, -0.7]) {
    st.face([[l, -0.74, 0.86], [l + 0.62, -0.74, 0.86], [l + 0.62, 0.74, 0.86], [l, 0.74, 0.86]], [0, 0, 1], [240, 232, 214]);
    st.face([[l, -0.74, 0.86], [l, 0.74, 0.86], [l - 0.1, 0.74, 1.28], [l - 0.1, -0.74, 1.28]], [1, 0, 0.2], [230, 220, 200]);
  }
  person(st, -0.45, 0.36, 0.8, 4, true);
  person(st, -0.45, -0.36, 0.8, 9, true);
  st.g.globalAlpha = 0.62;
  st.face([[0.7, -0.9, 0.85], [0.7, 0.9, 0.85], [0.38, 0.8, 1.42], [0.38, -0.8, 1.42]], [0.9, 0, 0.45], [206, 226, 240]);
  st.g.globalAlpha = 1;
  st.line([[0.38, -0.8, 1.42], [0.38, 0.8, 1.42]], [240, 242, 246], 0.07);
  st.line([[-3.0, 0, 0.8], [-3.25, 0, 1.75]], [236, 232, 222], 0.07);
  const out = st.done();
  out.flag = [-3.25, 0, 1.75];
  out.half = L / 2;
  out.beam = 2.2;
  return out;
}

/** Clinker-built rowing boat of 5 m with somebody at the oars. */
function paintSkiff(heading, mode) {
  const st = makeStage({ reach: 4.4, height: 2.6 }, heading, mode);
  const line = hullLine(5.0, 1.5, 0.46, 14);
  const water = line.map(([l, w]) => [l * 0.92, w * 0.70]);
  const rim = (l) => 0.50 + 0.20 * (l / 2.5) ** 2;
  waterShade(st, line, 0.7, mode);
  const inner = line.map(([l, w]) => [l * 0.95, w * 0.86]);
  shell(st, raise(water, 0), raise(line, rim), [[0, 0.5, [128, 74, 40]], [0.5, 0.88, [154, 92, 50]], [0.88, 1, [222, 184, 128]]], [222, 184, 128]);
  st.path(raise(inner, rim));
  st.g.closePath();
  st.g.fillStyle = st.lit([104, 64, 38], [0, 0, 1]);
  st.g.fill();
  for (const l of [-1.5, -0.2, 1.15]) {
    const w = 0.66 - 0.16 * Math.abs(l) / 1.5;
    st.face([[l, -w, 0.46], [l + 0.34, -w, 0.46], [l + 0.34, w, 0.46], [l, w, 0.46]], [0, 0, 1], [206, 164, 108]);
  }
  person(st, -0.05, 0, 0.42, 6, true);
  const out = st.done();
  out.half = 2.5; out.beam = 1.4;
  return out;
}

const BOARDS = [[56, 189, 248], [251, 191, 36], [244, 114, 96]];

/** Paddle board of 3.3 m, without the paddler. */
function paintBoard(heading, mode, variant) {
  const st = makeStage({ reach: 2.4, height: 0.6 }, heading, mode);
  const line = hullLine(3.3, 0.86, 0.58, 14);
  waterShade(st, line, 0.3, mode);
  const c = BOARDS[variant % BOARDS.length];
  shell(st, raise(line.map(([l, w]) => [l * 0.98, w * 0.94]), 0), raise(line, 0.13), [[0, 1, c.map((v) => v * 0.86)]], WHITE);
  st.face(raise(line.map(([l, w]) => [l * 0.95 + 0.02, w * 0.80]), 0.135), [0, 0, 1], c);
  st.face([[-1.2, -0.3, 0.14], [0.35, -0.3, 0.14], [0.35, 0.3, 0.14], [-1.2, 0.3, 0.14]], [0, 0, 1], [70, 82, 96]);
  const out = st.done();
  out.half = 1.65; out.beam = 0.8;
  return out;
}

const kept = new Map();
export function boat(kind, index, mode, variant = 0, tack = 0) {
  const key = `${kind}:${variant}:${tack}:${index}:${mode}`;
  let s = kept.get(key);
  if (s) return s;
  const heading = (index / HEADINGS) * Math.PI * 2;
  if (kind === 'yacht') s = paintYacht(heading, mode, variant, tack);
  else if (kind === 'runabout') s = paintRunabout(heading, mode);
  else if (kind === 'skiff') s = paintSkiff(heading, mode);
  else if (kind === 'board') s = paintBoard(heading, mode, variant);
  else s = paintShip(heading, mode, kind === 'paddle');
  if (kept.size > 360) kept.delete(kept.keys().next().value);
  kept.set(key, s);
  return s;
}

/** Direction on the water of a direction on the screen. */
function onWater(tx, ty) {
  const l = Math.hypot(tx, ty * 2) || 1;
  return [tx / l, (ty * 2) / l];
}

const indexOf = (gx, gy) => ((Math.round((Math.atan2(gy, gx) / (Math.PI * 2)) * HEADINGS) % HEADINGS) + HEADINGS) % HEADINGS;

/** Places a boat's points on the canvas: metres along, to starboard, up. */
function frameOf(cam, wx, wy, index, wScale, grow = 1) {
  const a = (index / HEADINGS) * Math.PI * 2;
  const c = Math.cos(a); const s = Math.sin(a);
  const k = ((cam.scale * wScale) / UNIT) * grow;                      // canvas pixels per metre
  const ox = cam.offsetX + wx * cam.scale; const oy = cam.offsetY + wy * cam.scale;
  return { k, ox, oy, at: (l, w, z = 0) => [ox + (c * l - s * w) * k, oy + ((s * l + c * w) * 0.5 - z * RISE) * k] };
}

function blit(g, sprite, f, dy = 0) {
  const s = f.k * MPP;
  g.imageSmoothingEnabled = s < 0.96 || Math.abs(s - Math.round(s)) > 0.03;
  g.imageSmoothingQuality = s < 0.6 ? 'high' : 'low';
  const w = sprite.canvas.width * s; const h = sprite.canvas.height * s;
  const x = f.ox - sprite.cx * s; const y = f.oy - sprite.cy * s + dy;
  const whole = !g.imageSmoothingEnabled;
  g.drawImage(sprite.canvas, whole ? Math.round(x) : x, whole ? Math.round(y) : y, w, h);
}

const water = (mode, a) => (mode === 'night' ? `rgba(150,190,232,${(a * 0.5).toFixed(3)})` : (mode === 'sunset' ? `rgba(255,232,208,${(a * 0.85).toFixed(3)})` : `rgba(236,250,255,${a.toFixed(3)})`));

/**
 * The trail of a moving boat: churned water behind the stern that calms down, and the crests of the bow wave, which lie
 * staggered along the two arms of the wake, each turned a little further out than the arm itself.
 */
function drawWake(g, trail, f, sprite, strength, mode, tSec, wide) {
  const n = trail.length;
  if (n < 4) return;
  const b = sprite.beam * 0.42;
  const put = (p, d, back = 0) => [p.x - p.gy * d * f.k - p.gx * back * f.k, p.y + (p.gx * d - p.gy * back) * 0.5 * f.k];
  const total = trail[n - 1].d;
  const along = (d) => {
    const t = Math.max(0, Math.min(n - 1.001, (d / total) * (n - 1)));
    const i = Math.floor(t); const u = t - i; const p = trail[i]; const q = trail[i + 1];
    return { x: p.x + (q.x - p.x) * u, y: p.y + (q.y - p.y) * u, gx: p.gx + (q.gx - p.gx) * u, gy: p.gy + (q.gy - p.gy) * u };
  };
  g.save();
  // churned water: three nested tongues, each shorter and brighter
  const steps = 18;
  for (const [reach, w0, a] of [[0.92, 1.0, 0.13], [0.62, 0.74, 0.17], [0.34, 0.46, 0.30]]) {
    const left = []; const right = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const p = along(t * total * reach);
      const w = b * w0 * Math.sqrt(1 - t) * (1 + 0.5 * t);
      const ripple = (0.10 + 0.16 * t) * b * Math.sin(i * 1.9 - tSec * 2.2 + w0 * 7);
      left.push(put(p, -(w + ripple * Math.sqrt(1 - t))));
      right.push(put(p, w + ripple * Math.sqrt(1 - t)));
    }
    g.fillStyle = water(mode, a * strength);
    g.beginPath();
    g.moveTo(left[0][0], left[0][1]);
    for (let i = 1; i <= steps; i++) g.lineTo(left[i][0], left[i][1]);
    for (let i = steps; i >= 0; i--) g.lineTo(right[i][0], right[i][1]);
    g.closePath();
    g.fill();
  }
  // crests along the arms
  const crests = 11;
  for (let i = 0; i < crests; i++) {
    const t = (i + 0.4) / crests;
    const d = t * total;
    const p = along(d);
    const len = (1.5 + 2.6 * t) * wide; const thick = (0.34 + 0.20 * t) * wide;
    g.fillStyle = water(mode, 0.62 * (1 - t) ** 1.3 * strength);
    for (const s of [-1, 1]) {
      const m = b + d * 0.31;
      const lift = 0.10 * wide * Math.sin(tSec * 2.6 + i * 1.3 + s);
      const a = put(p, s * (m - len * 0.26), -len * 0.5); const c = put(p, s * (m + len * 0.42), len * 0.5);
      const o = put(p, s * (m + len * 0.20 + thick + lift), -thick * 0.4); const k = put(p, s * (m + len * 0.02), 0);
      g.beginPath();
      g.moveTo(a[0], a[1]); g.quadraticCurveTo(o[0], o[1], c[0], c[1]); g.quadraticCurveTo(k[0], k[1], a[0], a[1]);
      g.fill();
    }
  }
  g.restore();
}

/** White water where the bow parts the lake, on one side. */
function drawBow(g, f, sprite, strength, mode, tSec, s) {
  const h = sprite.half; const b = sprite.beam * 0.42;
  const wob = 0.10 * Math.sin(tSec * 5 + s);
  for (const [a, k] of [[0.34, 1], [0.62, 0.5]]) {
    const p = [f.at(h * 0.94, 0), f.at(h * 0.66, s * b * (0.70 + 0.34 * k) + s * wob), f.at(h * 0.12, s * b * (1.04 + 0.44 * k)), f.at(h * 0.42, s * b * 1.0)];
    g.fillStyle = water(mode, a * strength);
    g.beginPath();
    g.moveTo(...p[0]); g.quadraticCurveTo(...p[1], ...p[2]); g.quadraticCurveTo(...p[3], ...p[0]);
    g.fill();
  }
}

/** Swiss flag or pennant in the wind; two bends run along it. */
function drawFlag(g, p, size, tSec, wind, mode, colour) {
  if (size < 1.6) return;
  const k = LIGHT[mode].amb; const s = LIGHT[mode].sun;
  const col = (rgb, d) => `rgb(${rgb.map((v, i) => Math.min(255, Math.round(v * (k[i] + s[i] * d)))).join(',')})`;
  const dir = (wind && wind.wx < 0) ? -1 : 1;
  const N = 6;
  const w = colour ? size * 1.5 : size; const h = colour ? size * 0.55 : size;
  const y = (t) => Math.sin(t * 5.2 - tSec * 5.5) * size * 0.10 * t + t * size * 0.10;
  for (let i = 0; i < N; i++) {
    const a = i / N; const b = (i + 1) / N;
    const x0 = p[0] + dir * a * w; const x1 = p[0] + dir * (b * w + 0.4);
    const ya = p[1] + y(a); const yb = p[1] + y(b);
    const taper = colour ? [a * h * 0.5, b * h * 0.5] : [0, 0];
    g.fillStyle = col(colour || [214, 40, 40], 0.75 + 0.35 * Math.cos(a * 5.2 - tSec * 5.5));
    g.beginPath();
    g.moveTo(x0, ya + taper[0]); g.lineTo(x1, yb + taper[1]); g.lineTo(x1, yb + h - taper[1]); g.lineTo(x0, ya + h - taper[0]);
    g.fill();
  }
  if (!colour && size >= 4) {
    g.fillStyle = col([255, 255, 255], 1);
    const cx = p[0] + dir * w * 0.5; const cy = p[1] + y(0.5) + h * 0.5; const u = size * 0.1;
    g.fillRect(cx - u, cy - u * 3, u * 2, u * 6);
    g.fillRect(cx - u * 3, cy - u, u * 6, u * 2);
  }
}

const puffs = {};
/** One soft puff, painted once per light: shaded below, bright towards the sun. */
function puff(mode) {
  if (puffs[mode]) return puffs[mode];
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const g = c.getContext('2d');
  const [lit, dim] = mode === 'night' ? ['96,108,136', '58,68,96'] : (mode === 'sunset' ? ['255,226,204', '190,150,156'] : ['250,250,250', '186,194,206']);
  for (const [x, y, r, rgb] of [[33, 34, 30, dim], [29, 28, 24, lit]]) {
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, `rgba(${rgb},0.75)`); grad.addColorStop(0.55, `rgba(${rgb},0.42)`); grad.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  }
  puffs[mode] = c;
  return c;
}

function drawSmoke(g, f, sprite, tSec, wind, mode, speed) {
  const base = f.at(...sprite.funnel);
  const o = f.at(0, 0); const e = f.at(1, 0);
  const dx = ((wind && wind.wx) || 0) * 7 - ((e[0] - o[0]) / f.k) * 9 * speed;
  const dy = ((wind && wind.wy) || 0) * 3 - ((e[1] - o[1]) / f.k) * 9 * speed;
  const img = puff(mode);
  const count = 16;
  g.save();
  g.imageSmoothingEnabled = true;
  for (let i = 0; i < count; i++) {
    const t = (i / count + tSec * 0.09) % 1;
    const r = (0.75 + 2.7 * t) * f.k;
    const x = base[0] + (dx * t + Math.sin(i * 2.1 + t * 5) * 0.4 * t) * f.k;
    const y = base[1] + (dy * t - 5.6 * t ** 0.75) * f.k;
    g.globalAlpha = (1 - t) ** 1.2 * Math.min(1, t * 12) * 0.62;
    g.drawImage(img, x - r, y - r, r * 2, r * 2);
  }
  g.restore();
}

/** Lamps of a ship under way at night and their light on the water. */
function drawLamps(g, f, sprite, mode, sail, tSec) {
  const spot = (p, rgb, r) => {
    for (const [k, a] of [[3.2, 0.12], [1.8, 0.25], [0.8, 1]]) { g.fillStyle = `rgba(${rgb},${a})`; g.beginPath(); g.arc(p[0], p[1], Math.max(0.7, r * k * f.k), 0, 7); g.fill(); }
  };
  const h = sprite.half; const b = sprite.beam / 2;
  if (sail) { spot(f.at(...sprite.pennant), '255,240,200', 0.2); return; }
  const near = f.at(0, 1)[1] > f.at(0, 0)[1] ? 1 : -1;
  if (h > 8) {
    for (let i = 0; i < 12; i++) {                                     // saloon light on the lake
      const l = -h + 5 + i * 2; const wob = Math.sin(tSec * 2.4 + i * 1.7) * 0.3;
      const p = f.at(l + wob, near * (b + 1.6));
      g.fillStyle = 'rgba(255,206,120,0.16)';
      g.beginPath(); g.ellipse(p[0], p[1] + 0.8 * f.k, 0.9 * f.k, 0.32 * f.k * (1 + 0.3 * wob), 0, 0, 7); g.fill();
    }
  }
  spot(f.at(h * 0.45, -b * 0.8, h > 8 ? 5.2 : 1.1), '255,70,64', h > 8 ? 0.22 : 0.12);
  spot(f.at(h * 0.45, b * 0.8, h > 8 ? 5.2 : 1.1), '60,232,140', h > 8 ? 0.22 : 0.12);
  spot(sprite.pennant ? f.at(...sprite.pennant) : f.at(-h, 0, 1.4), '255,244,206', h > 8 ? 0.24 : 0.12);
}

const PREVAILING = onWater(0.92, -0.16);                               // the wind the sails stand to: from the south-west

/** A boat of the fleet with its wake. `st`: { frac, speedRatio, isDocked, visible }. */
export function drawBoat(g, depthMgr, cam, ship, kind, st, sIdx, worldW, worldH, wScale, mode, tSec) {
  if (!st || !st.visible || st.frac < 0 || st.frac > 1) return false;
  const pos = samplePathAt(ship.pts, st.frac, worldW, worldH, 3);
  if (!pos) return false;
  const yacht = kind === 'yacht';
  const [gx, gy] = onWater(pos.tx, pos.ty);
  const index = indexOf(gx, gy);
  const tack = yacht ? ((gx * PREVAILING[1] - gy * PREVAILING[0]) < 0 ? 1 : -1) : 0;
  const sprite = boat(kind, index, mode, yacht ? sIdx % 3 : 0, tack);
  const small = kind === 'yacht' || kind === 'runabout';
  const f = frameOf(cam, pos.wx, pos.wy, index, wScale, small ? growth(cam) : 1);
  const reach = sprite.canvas.width * f.k * MPP;
  if (f.ox < -reach * 3 || f.ox > cam.width + reach * 3 || f.oy < -reach * 3 || f.oy > cam.height + reach * 3) return false;
  const speed = st.isDocked ? 0 : Math.max(0, Math.min(1, st.speedRatio));
  const wind = getWindVector(tSec);

  if (speed > 0.03) {
    const step = (small ? 1.5 : 3.6) * (0.5 + 0.5 * speed);            // metres between the points of the trail
    const len = Math.max(1, ship.length_m || 900);
    const trail = [];
    for (let i = 0; i <= (small ? 14 : 16); i++) {
      const d = i * step;
      let q = st.frac - (d + sprite.half * 0.86) / len;
      if (ship.closed) q = ((q % 1) + 1) % 1; else if (q <= 0) break;
      const p = samplePathAt(ship.pts, q, worldW, worldH, 3);
      if (!p) break;
      const [ax, ay] = onWater(p.tx, p.ty);
      trail.push({ x: cam.offsetX + p.wx * cam.scale, y: cam.offsetY + p.wy * cam.scale, gx: ax, gy: ay, d });
    }
    drawWake(g, trail, f, sprite, speed * (yacht ? 0.6 : 1), mode, tSec, small ? 0.7 : 1.6);
  }
  const u = wScale * ((f.k * UNIT) / (cam.scale * wScale));
  const span = (sprite.canvas.width * MPP) / UNIT / 2;
  const bounds = { ex: span * u, eyUp: ((sprite.cy * MPP) / UNIT) * u, eyDn: (((sprite.canvas.height - sprite.cy) * MPP) / UNIT) * u };
  const bob = Math.sin(tSec * (small ? 2.4 : 1.6) + sIdx * 1.9) * (small ? 0.07 : 0.06) * f.k;
  depthMgr.drawDepthMasked(g, cam, pos.wx, pos.wy, bounds, pos.d16, worldW, worldH, (t) => {
    if (mode === 'night' && !small) drawLamps(t, f, sprite, mode, false, tSec);
    const near = gx > 0 ? 1 : -1;
    const foam = speed * (yacht ? 0.55 : 1);
    if (speed > 0.1) drawBow(t, f, sprite, foam, mode, tSec, -near);
    blit(t, sprite, f, bob);
    if (speed > 0.1) drawBow(t, f, sprite, foam, mode, tSec, near);
    if (sprite.funnel) drawSmoke(t, f, sprite, tSec, wind, mode, speed);
    if (sprite.flag) drawFlag(t, f.at(...sprite.flag), (small ? 0.7 : 1.7) * f.k, tSec, wind, mode, null);
    if (sprite.pennant) drawFlag(t, f.at(...sprite.pennant), (small ? 0.55 : 1.1) * f.k, tSec, wind, mode, yacht ? YACHTS[sIdx % 3].stripe : [34, 74, 128]);
    if (mode === 'night') drawLamps(t, f, sprite, mode, yacht, tSec);
  }, 6.0);
  return true;
}

/** Small boats stay a little larger than life when seen from far away. */
function growth(cam) {
  const zoom = cam.scale / (cam.dpr > 0 ? cam.dpr : 1);
  return Math.max(1, Math.min(2.2, 0.13 / Math.max(1e-4, zoom)));
}

/** A yacht at its buoy, bow to the wind, sails down. */
export function drawMoored(g, cam, wx, wy, idx, wScale, mode, tSec, windStrength, colour) {
  const swing = 0.16 * Math.sin(tSec * 0.23 + idx * 2.1);
  const a = Math.atan2(-PREVAILING[1], -PREVAILING[0]) + swing + (idx % 3 - 1) * 0.12;
  const index = indexOf(Math.cos(a), Math.sin(a));
  const sprite = boat('yacht', index, mode, idx, 0);
  const f = frameOf(cam, wx, wy, index, wScale, growth(cam));
  const reach = sprite.canvas.width * f.k * MPP;
  if (f.ox < -reach || f.ox > cam.width + reach || f.oy < -reach || f.oy > cam.height + reach) return;
  const buoy = f.at(6.0, 0.5);
  const bow = f.at(3.8, 0, 0.85);
  if (f.k > 3) {
    g.strokeStyle = mode === 'night' ? 'rgba(120,130,150,0.7)' : 'rgba(226,222,206,0.8)';
    g.lineWidth = Math.max(0.6, 0.06 * f.k);
    g.beginPath(); g.moveTo(bow[0], bow[1]); g.quadraticCurveTo((bow[0] + buoy[0]) / 2, (bow[1] + buoy[1]) / 2 + 0.35 * f.k, buoy[0], buoy[1]); g.stroke();
    const r = 0.36 * f.k;
    g.fillStyle = water(mode, 0.35);
    g.beginPath(); g.ellipse(buoy[0], buoy[1] + r * 0.3, r * 1.7, r * 0.7, 0, 0, 7); g.fill();
    g.fillStyle = mode === 'night' ? 'rgb(96,60,50)' : 'rgb(232,112,44)';
    g.beginPath(); g.arc(buoy[0], buoy[1] - r * 0.3, r, 0, 7); g.fill();
    g.fillStyle = mode === 'night' ? 'rgb(130,136,156)' : 'rgb(252,246,236)';
    g.fillRect(buoy[0] - r, buoy[1] - r * 0.5, r * 2, r * 0.42);
  }
  blit(g, sprite, f, Math.sin(tSec * (1.5 + idx * 0.13) + idx * 1.7) * 0.07 * f.k * (0.4 + windStrength));
  drawFlag(g, f.at(...sprite.pennant), 0.6 * f.k, tSec + idx, getWindVector(tSec), mode, colour);
  if (mode === 'night') drawLamps(g, f, sprite, mode, true, tSec);
}

/** Trail straight behind a small craft. */
function straightTrail(f, sprite, gx, gy, length) {
  const out = [];
  for (let i = 0; i <= 8; i++) {
    const d = (i / 8) * length;
    const back = (d + sprite.half * 0.8) * f.k;
    out.push({ x: f.ox - gx * back, y: f.oy - gy * back * 0.5, gx, gy, d });
  }
  return out;
}

/** Rowing boat; the oars swing back through the air and forward through the water. */
export function drawSkiff(g, cam, wx, wy, tx, ty, wScale, mode, tSec, speed) {
  const [gx, gy] = onWater(tx, ty);
  const index = indexOf(gx, gy);
  const sprite = boat('skiff', index, mode);
  const f = frameOf(cam, wx, wy, index, wScale, growth(cam));
  if (speed > 0.05) drawWake(g, straightTrail(f, sprite, gx, gy, 9), f, sprite, speed * 0.7, mode, tSec, 0.5);
  const beat = tSec * 1.9;
  const sweep = Math.sin(beat) * 0.55; const lift = Math.max(0, Math.cos(beat)) * 0.45;
  const oar = (s) => {
    const a = f.at(-0.25, s * 0.25, 0.85); const m = f.at(0.05, s * 0.72, 0.68);
    const b = f.at(0.05 + sweep * 1.7, s * 2.5, 0.05 + lift);
    const lit = LIGHT[mode].amb.map((v, i) => v + LIGHT[mode].sun[i] * 0.7);
    g.lineCap = 'round';
    g.strokeStyle = `rgb(${[226, 186, 130].map((v, i) => Math.round(v * lit[i])).join(',')})`;
    g.lineWidth = Math.max(0.8, 0.08 * f.k);
    g.beginPath(); g.moveTo(...a); g.lineTo(...m); g.lineTo(...b); g.stroke();
    g.lineWidth = Math.max(1, 0.2 * f.k);
    g.beginPath(); g.moveTo(b[0] + (m[0] - b[0]) * 0.24, b[1] + (m[1] - b[1]) * 0.24); g.lineTo(...b); g.stroke();
    if (lift < 0.08) {
      g.fillStyle = water(mode, 0.5);
      g.beginPath(); g.ellipse(b[0], b[1], 0.42 * f.k, 0.2 * f.k, 0, 0, 7); g.fill();
    }
  };
  const near = gx > 0 ? 1 : -1;
  oar(-near);
  blit(g, sprite, f, Math.sin(beat) * 0.03 * f.k);
  oar(near);
}

/** Paddle board with its trail; the paddler is added by the caller. */
export function drawPaddleBoard(g, cam, wx, wy, tx, ty, wScale, mode, tSec, speed, variant) {
  const [gx, gy] = onWater(tx, ty);
  const index = indexOf(gx, gy);
  const sprite = boat('board', index, mode, variant);
  const f = frameOf(cam, wx, wy, index, wScale, growth(cam));
  if (speed > 0.08) drawWake(g, straightTrail(f, sprite, gx, gy, 6), f, sprite, speed * 0.6, mode, tSec, 0.36);
  blit(g, sprite, f);
}

/** Springboard on the bathing raft: foot at `a`, tip at `b` (canvas pixels), `m` canvas pixels per metre, `bend` of the tip. */
export function drawSpringboard(g, a, b, m, mode, bend) {
  const { amb, sun } = LIGHT[mode];
  const col = (rgb, d) => `rgb(${rgb.map((v, i) => Math.min(255, Math.round(v * (amb[i] + sun[i] * d)))).join(',')})`;
  const l = Math.hypot(b[0] - a[0], (b[1] - a[1]) * 2) || 1;
  const nx = (-(b[1] - a[1]) * 2 / l) * 0.26 * m; const ny = ((b[0] - a[0]) / l) * 0.13 * m;
  const h = 0.72 * m;
  const mid = [a[0] + (b[0] - a[0]) * 0.36, a[1] + (b[1] - a[1]) * 0.36];
  g.fillStyle = 'rgba(8,30,44,0.26)';                                  // its shadow on deck and water
  g.beginPath();
  g.moveTo(a[0] + nx + 0.3 * m, a[1] + ny - 0.3 * m); g.lineTo(b[0] + nx + 0.3 * m, b[1] + ny - 0.3 * m); g.lineTo(b[0] - nx + 0.3 * m, b[1] - ny - 0.3 * m); g.lineTo(a[0] - nx + 0.3 * m, a[1] - ny - 0.3 * m);
  g.fill();
  g.strokeStyle = col([122, 134, 148], 0.8);
  g.lineWidth = Math.max(1, 0.12 * m);
  g.lineCap = 'round';
  g.beginPath();
  for (const p of [a, mid]) for (const s of [-0.8, 0.8]) { g.moveTo(p[0] + nx * s, p[1] + ny * s); g.lineTo(p[0] + nx * s, p[1] + ny * s - h); }
  g.stroke();
  const edge = (s, t) => {
    g.lineTo(mid[0] + nx * s, mid[1] + ny * s - h + t);
    g.quadraticCurveTo((mid[0] + b[0]) / 2 + nx * s, (mid[1] + b[1]) / 2 + ny * s - h + t, b[0] + nx * s, b[1] + ny * s - h + t + bend);
  };
  const plank = (t, fill) => {
    g.fillStyle = fill;
    g.beginPath();
    g.moveTo(a[0] + nx, a[1] + ny - h + t);
    edge(1, t);
    g.lineTo(b[0] - nx, b[1] - ny - h + t + bend);
    g.quadraticCurveTo((mid[0] + b[0]) / 2 - nx, (mid[1] + b[1]) / 2 - ny - h + t, mid[0] - nx, mid[1] - ny - h + t);
    g.lineTo(a[0] - nx, a[1] - ny - h + t);
    g.closePath();
    g.fill();
  };
  plank(Math.max(1, 0.1 * m), col([150, 160, 172], 0.6));
  plank(0, col([246, 248, 250], 1));
  const q = (t) => [b[0] + (a[0] - b[0]) * t, b[1] + (a[1] - b[1]) * t - h + bend * (1 - t * 2.5)];
  const p0 = q(0.02); const p1 = q(0.2);
  g.fillStyle = col([32, 140, 206], 0.9);
  g.beginPath();
  g.moveTo(p0[0] + nx * 0.8, p0[1] + ny * 0.8); g.lineTo(p1[0] + nx * 0.8, p1[1] + ny * 0.8); g.lineTo(p1[0] - nx * 0.8, p1[1] - ny * 0.8); g.lineTo(p0[0] - nx * 0.8, p0[1] - ny * 0.8);
  g.fill();
}
