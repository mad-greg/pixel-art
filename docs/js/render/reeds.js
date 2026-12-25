/**
 * Reed stands and water lilies in the quiet bays.
 *
 * A stand is a patch in shallow water, a few metres long, full of tapered leaves from back to front, some with a plume.
 * Beside it float a handful of round lily pads. Everything is in metres and is placed along the shore of the picture
 * itself, so a stand never drifts out into the open lake.
 */

const ZONES = [                                                        // bays with a natural shore, in picture coordinates
  { u0: 0.336, u1: 0.392, v0: 0.728, v1: 0.788, stands: 5 },
  { u0: 0.646, u1: 0.712, v0: 0.470, v1: 0.524, stands: 5 },
  { u0: 0.778, u1: 0.852, v0: 0.352, v1: 0.426, stands: 5 },
];
const W = 27971; const H = 12293; const MPP = 0.11;                    // size of the picture and of one of its points
const UP = 0.866;                                                      // height as seen by the camera

const rnd = (a, b) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };

const REED = {
  spring: [[58, 118, 58], [92, 158, 72], [150, 196, 98]], summer: [[44, 98, 50], [76, 142, 62], [128, 180, 86]],
  autumn: [[138, 104, 44], [186, 150, 68], [224, 192, 108]], winter: [[132, 122, 92], [178, 166, 128], [214, 204, 168]],
};
const TINT = { day: [1, 1, 1], sunset: [0.98, 0.76, 0.68], night: [0.24, 0.32, 0.50] };
const css = (rgb, t) => `rgb(${rgb.map((v, i) => Math.round(v * t[i])).join(',')})`;

/** The stands of the town, for whoever lives on their lily pads. */
export const planted = [];

/** Stands along the shore stations [{u, v, nx, ny, tx, ty}]; n points to the lake. */
export function plantReeds(stations, isWater) {
  const out = [];
  ZONES.forEach((z, zi) => {
    const shore = stations.filter((p) => p.u >= z.u0 && p.u <= z.u1 && p.v >= z.v0 && p.v <= z.v1);
    if (!shore.length) return;
    for (let k = 0; k < z.stands; k++) {
      const seed = zi * 17 + k;
      const st = shore[Math.min(shore.length - 1, Math.floor(((k + 0.2 + 0.6 * rnd(seed, 1)) / z.stands) * shore.length))];
      // direction to the lake in points of the picture, one metre per step
      let nx = st.nx * W; let ny = st.ny * H; const l = Math.hypot(nx, ny) || 1; nx /= l * MPP; ny /= l * MPP;
      let tx = st.tx * W; let ty = st.ty * H; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;   // along the bank
      let shoreAt = null;
      for (let m = -14; m <= 14; m += 0.5) {
        const wet = (d) => isWater(st.u + (nx * d) / W, st.v + (ny * d) / H);
        if (wet(m) && !wet(m - 0.5) && !wet(m - 2) && wet(m + 2) && wet(m + 5)) { shoreAt = m; break; }
      }
      if (shoreAt === null) continue;
      const at = shoreAt + 0.2;
      const long = 2.4 + 2.2 * rnd(seed, 2);
      const leaves = [];
      for (let i = 0; i < 90; i++) {
        const a = rnd(seed, 10 + i) * 6.2832; const r = Math.sqrt(rnd(seed, 400 + i));
        const along = Math.cos(a) * r * long; const out2 = Math.sin(a) * r * 0.85;
        leaves.push({ x: tx * along + nx * MPP * out2, y: ty * along + ny * MPP * out2 * 0.6, h: (1.5 + 0.9 * rnd(seed, 500 + i)) * (1 - 0.35 * r), lean: (rnd(seed, 600 + i) - 0.45) * 0.7, tone: Math.floor(rnd(seed, 700 + i) * 3), plume: i % 6 === 0, ph: rnd(seed, 800 + i) * 6.28 });
      }
      leaves.sort((a, b) => a.y - b.y);
      const pads = [];
      if (k % 2 === 0) {
        for (let i = 0; i < 9; i++) {
          const a = long * 0.6 + 1.2 + 2.6 * rnd(seed, 910 + i); const o = 0.6 + 2.4 * rnd(seed, 930 + i);
          const x = tx * a + nx * MPP * o; const y = ty * a + ny * MPP * o; const r = 0.32 + 0.20 * rnd(seed, 950 + i);
          if (pads.some((p) => Math.hypot(p.x - x, (p.y - y) * 2) < p.r + r)) continue;
          if (!isWater(st.u + (nx * at + x / MPP) / W, st.v + (ny * at + y / MPP) / H)) continue;
          pads.push({ x, y, r, cut: rnd(seed, 970 + i) * 6.28, bloom: i % 4 === 0, pink: rnd(seed, 990 + i) < 0.4, ph: rnd(seed, 1010 + i) * 6.28 });
        }
      }
      out.push({ u: st.u + (nx * at) / W, v: st.v + (ny * at) / H, long, leaves, pads });
    }
  });
  planted.splice(0, planted.length, ...out);
  return out;
}

/** Draws all stands that are in view. `k`: canvas points per metre. */
export function drawReeds(g, stands, { toX, toY, k, width, height, tSec, mode, season, wind = 1, snow = 0 }) {
  const t = TINT[mode] || TINT.day;
  const tones = REED[season] || REED.summer;
  for (const s of stands) {
    const x0 = toX(s.u); const y0 = toY(s.v);
    if (x0 < -9 * k || x0 > width + 9 * k || y0 < -9 * k || y0 > height + 9 * k) continue;

    if (season === 'summer') for (const p of s.pads) {
      const x = x0 + p.x * k; const y = y0 + (p.y + Math.sin(tSec * 1.3 + p.ph) * 0.015) * k; const r = p.r * k;
      const pad = (dy, rgb) => { g.fillStyle = css(rgb, t); g.beginPath(); g.moveTo(x, y + dy); g.ellipse(x, y + dy, r, r * 0.5, 0, p.cut + 0.28, p.cut + 6.0); g.fill(); };
      pad(r * 0.14, [20, 66, 58]);
      pad(0, [66, 152, 78]);
      if (p.bloom && mode !== 'night') {
        g.fillStyle = css(p.pink ? [246, 176, 208] : [255, 252, 240], t);
        g.beginPath(); g.ellipse(x, y - r * 0.18, r * 0.46, r * 0.30, 0, 0, 6.2832); g.fill();
        g.fillStyle = css([250, 208, 62], t);
        g.beginPath(); g.ellipse(x, y - r * 0.26, r * 0.17, r * 0.12, 0, 0, 6.2832); g.fill();
      }
    }

    g.fillStyle = mode === 'night' ? 'rgba(6,14,28,0.34)' : 'rgba(10,52,62,0.34)';   // the stand's foot in the water
    g.beginPath(); g.ellipse(x0, y0 + 0.10 * k, (s.long * 0.85 + 0.4) * k, 0.80 * k, 0, 0, 6.2832); g.fill();
    for (const b of s.leaves) {
      const x = x0 + b.x * k; const y = y0 + b.y * k; const h = b.h * UP * k; const w = 0.10 * k;
      const tip = x + (b.lean + Math.sin(tSec * 1.35 + b.ph) * 0.10 * wind) * k;
      g.fillStyle = css(tones[b.tone], t);
      g.beginPath();
      g.moveTo(x - w, y);
      g.quadraticCurveTo(x - w * 0.8, y - h * 0.6, tip, y - h);
      g.quadraticCurveTo(x + w * 1.4, y - h * 0.55, x + w, y);
      g.fill();
      if (b.plume && season !== 'spring') {
        g.fillStyle = css(snow > 0.15 ? [236, 242, 248] : (season === 'summer' ? [150, 112, 84] : [214, 190, 146]), t);
        g.beginPath(); g.ellipse(tip, y - h - 0.05 * k, 0.09 * k, 0.24 * k, b.lean * 0.6, 0, 6.2832); g.fill();
      }
    }
  }
}

/** Water frogs on the pads without a flower: a squat body, two eyes, and now and then a leap into the water. */
export function drawFrogs(g, stand, count, { toX, toY, k, tSec, mode }, ripples) {
  const t = TINT[mode] || TINT.day;
  const seats = stand.pads.filter((p) => !p.bloom).slice(0, count);
  seats.forEach((p, i) => {
    const x = toX(stand.u) + p.x * k; const y = toY(stand.v) + (p.y + Math.sin(tSec * 1.3 + p.ph) * 0.015) * k;
    const beat = tSec * 0.07 + p.ph; const leap = beat - Math.floor(beat);
    if (leap < 0.05) { ripples(x + p.r * 1.5 * k, y, leap / 0.05); return; }
    if (leap < 0.30) return;                                           // still in the water
    const r = 0.17 * k; const left = i % 2 ? -1 : 1;
    const oval = (dx, dy, a, b, rgb) => { g.fillStyle = css(rgb, t); g.beginPath(); g.ellipse(x + dx * r * left, y + dy * r, a * r, b * r, 0, 0, 6.2832); g.fill(); };
    oval(-0.45, -0.10, 0.62, 0.42, [44, 108, 44]);                     // thigh
    oval(0, -0.42, 0.95, 0.62, [86, 160, 58]);                         // body
    oval(0.35, -0.24, 0.55, 0.32, [206, 222, 150]);                    // pale throat
    oval(0.50, -1.00, 0.24, 0.24, [86, 160, 58]);
    oval(0.55, -1.02, 0.11, 0.13, [24, 28, 20]);
    if (mode !== 'day' && Math.sin(tSec * 4.5 + i * 2.1) > 0.35) oval(1.0, -0.36, 0.42, 0.42, [226, 234, 206]);   // it croaks
  });
}
