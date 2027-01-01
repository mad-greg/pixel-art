/**
 * Everything on the road: cars, vans, lorries, buses, municipal vehicles, the post scooter and bicycles.
 *
 * The vehicles are solid models in metres (solid.js), painted once per heading and light and kept. Lamps, their beams,
 * indicators, beacons, open doors and spray are drawn live, bicycles as a whole.
 */

import { LIGHT, RISE, across, beam, block, blit, frameOf, inTime, indexOf, level, loft, makeStage, onGround, part, plan, wheels } from './solid.js?v=33.10';

const HEADINGS = 128;
const DARK = [44, 47, 56];
const TRIM = [58, 62, 72];
const LAMP = [252, 250, 238];
const TAIL = [196, 34, 34];
/** Glass is either darker than the car or full of sky: [lower edge, upper edge], darker first. */
const CHROME = [214, 220, 228];
const PLATE = [242, 242, 238];
const DRL = [232, 244, 255];
const TAIL_BRIGHT = [244, 48, 42];
const AMBER = [246, 168, 32];
const ZVV_BLUE = [18, 92, 178];
const MUNI_ORG = [226, 98, 28];
const POST_YEL = [246, 202, 26];
const PANES = {
  day: [[[30, 40, 56], [84, 112, 140]], [[104, 138, 166], [196, 220, 238]]],
  sunset: [[[40, 32, 48], [118, 84, 92]], [[172, 122, 116], [250, 200, 160]]],
  night: [[[4, 6, 14], [20, 28, 48]], [[72, 92, 134], [128, 152, 200]]],
};
const PAINT = [
  [186, 34, 32], [240, 242, 244], [38, 70, 116], [154, 160, 168], [32, 36, 42], [206, 211, 217], [70, 76, 86], [96, 120, 142],
  [228, 226, 218], [118, 30, 38], [36, 78, 72], [150, 130, 100],
  [198, 182, 146], [34, 68, 54], [118, 148, 174], [238, 230, 198],
];

const night = (mode) => mode === 'night';

const mean = ([a, b]) => a.map((v, i) => (v + b[i]) / 2);
const apart = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));

const PALE = { day: 120, sunset: 130, night: 175 };

/** Glass for a car of this colour in this light: dark in a pale car, full of sky in a dark one, so that no car looks as if it had no windows. */
export function glassFor(rgb, mode) {
  return PANES[mode][rgb[0] * 0.3 + rgb[1] * 0.59 + rgb[2] * 0.11 > PALE[mode] ? 0 : 1];
}
/** How far glass and paint lie apart for every car and van there is; for the tests. */
export function glassContrast(mode) {
  const { amb, sun } = LIGHT[mode];
  return [...PAINT, ...Object.values(VANS).map((v) => v.rgb)].map((rgb) => apart(mean(glassFor(rgb, mode)), rgb.map((v, i) => Math.min(255, v * (amb[i] + sun[i] * 0.6)))));
}

/** A window on part of a face, in a car of the colour `rgb`. */
function pane(st, q, n, u0, u1, v0, v1, rgb = DARK, gleam = 0.2, pano = false) {
  const [low, high] = pano ? PANES[st.mode][0] : glassFor(rgb, st.mode);
  st.mirror(part(q, u0, u1, v0, v1), n, low, high, gleam);
}

function quadOnX(st, x, y0, y1, z0, z1, rgb, nx = 1) {
  st.face([[x, y0, z0], [x, y1, z0], [x, y1, z1], [x, y0, z1]], [nx, 0, 0], rgb);
}

/** Backface-culled 5-spoke alloy wheels so far-side spokes never draw across bodies. */
function sportWheels(st, l, w, r, alloy = [194, 200, 208], arch = true, spokes = 5) {
  for (const s of [-1, 1]) {
    if (st.near([0, s, 0]) <= 0.02) continue;
    const disc = (k, y = 0) => Array.from({ length: 16 }, (_, i) => {
      const a = (i / 16) * Math.PI * 2;
      return [l + Math.cos(a) * r * k, s * (w + y), r + Math.sin(a) * r * k];
    });
    if (arch) st.face(disc(1.22, -0.015).map((p) => [p[0], p[1], Math.max(0.14, p[2])]), [0, s, 0], [22, 25, 32]);
    st.face(disc(1.0), [0, s, 0], [34, 37, 44]);
    st.face(disc(0.68, 0.01), [0, s, 0], alloy);
    st.face(disc(0.50, 0.014), [0, s, 0], [52, 56, 66]);
    for (let sp = 0; sp < spokes; sp++) {
      const a = (sp / spokes) * Math.PI * 2 + 0.2;
      st.line([
        [l + Math.cos(a) * r * 0.16, s * (w + 0.022), r + Math.sin(a) * r * 0.16],
        [l + Math.cos(a) * r * 0.64, s * (w + 0.022), r + Math.sin(a) * r * 0.64],
      ], alloy, r * 0.18);
    }
    st.face(disc(0.20, 0.026), [0, s, 0], [160, 166, 176]);
  }
}

/** Cabin on top of a body: four sloping sides with a roof. Gives the sides back, to put windows on. */
function cabin(st, low, high, rgb, roof = rgb) {
  const p = ([l0, l1, w, z]) => ({ fr: [l1, w, z], fl: [l1, -w, z], rl: [l0, -w, z], rr: [l0, w, z] });
  const a = p(low); const b = p(high);
  const c = [(low[0] + low[1] + high[0] + high[1]) / 4, 0, (low[3] + high[3]) / 2];
  const side = {
    front: [a.fl, a.fr, b.fr, b.fl], rear: [a.rl, a.rr, b.rr, b.rl], left: [a.rl, a.fl, b.fl, b.rl], right: [a.rr, a.fr, b.fr, b.rr],
  };
  const out = {};
  for (const [name, q] of Object.entries(side)) { const n = across(q, c); st.face(q, n, rgb); out[name] = { q, n }; }
  st.face([b.rl, b.fl, b.fr, b.rr], [0, 0, 1], roof);
  return out;
}

const SHAPES = {
  city: { L: 3.62, W: 1.68, H: 1.52, foot: [-1.72, 0.98], roof: [-1.42, 0.20], split: 0.40, short: true },
  hatch: { L: 4.10, W: 1.79, H: 1.49, foot: [-1.94, 1.00], roof: [-1.46, 0.10], split: 0.47 },
  sedan: { L: 4.72, W: 1.84, H: 1.45, foot: [-1.78, 1.08], roof: [-0.98, 0.12], split: 0.49 },
  estate: { L: 4.76, W: 1.84, H: 1.49, foot: [-2.26, 1.08], roof: [-1.92, 0.12], split: 0.55, long: true },
  suv: { L: 4.52, W: 1.90, H: 1.70, foot: [-2.12, 1.04], roof: [-1.82, 0.14], split: 0.47, suv: true, rails: true, skidPlates: true },
  mpv: { L: 4.62, W: 1.88, H: 1.76, foot: [-2.22, 1.42], roof: [-1.98, 0.32], split: 0.56, long: true, mpv: true },
  coupe: { L: 4.54, W: 1.88, H: 1.36, foot: [-1.72, 0.98], roof: [-0.94, 0.08], split: 0.44, coupe: true, spoiler: true, hoodSlope: 0.16, alloy: [108, 114, 126] },
  ev: { L: 4.68, W: 1.86, H: 1.44, foot: [-1.96, 1.12], roof: [-1.36, 0.14], split: 0.50, ev: true, pano: true, lightBarRear: true, hoodSlope: 0.17, alloy: [176, 182, 194] },
  taxi: { L: 4.72, W: 1.84, H: 1.45, foot: [-1.78, 1.08], roof: [-0.98, 0.12], split: 0.49, taxi: true, grilleStyle: 'chrome' },
  polizei: { L: 4.76, W: 1.84, H: 1.49, foot: [-2.26, 1.08], roof: [-1.92, 0.12], split: 0.55, long: true, polizei: true, rails: true },
};

const shine = (rgb, k) => rgb.map((v) => Math.min(255, v + (255 - v) * k));
const dim = (rgb, k) => rgb.map((v) => v * k);

function paintCabrio(st, fair, rgb) {
  const L = 4.52, h = L / 2, w = 0.92, belt = 0.86, open = fair && st.mode !== 'night';
  const top = (l) => belt - Math.max(0, l - 0.95) * 0.14 - Math.max(0, -1.35 - l) * 0.08;
  const rings = [
    level(plan(-h + 0.12, h - 0.14, w - 0.10, 0.42), 0.17),
    level(plan(-h + 0.01, h - 0.01, w - 0.02, 0.48), 0.34),
    level(plan(-h, h, w, 0.50), 0.54),
    level(plan(-h + 0.02, h - 0.06, w, 0.50), 0.68),
    level(plan(-h + 0.08, h - 0.24, w - 0.06, 0.48), top),
  ];
  st.shade(open ? [rings[3], rings[4], [[0.45, -0.68, 1.24], [0.45, 0.68, 1.24]]] : [rings[3], rings[4], level(plan(-1.02, 0.32, w - 0.22, 0.16), 1.38)], rings[1], fair);
  loft(st, rings, (i, side) => {
    if (i === 0) return DARK;
    if (i === 1 && side === 'front') return DARK;
    if (i === 2 && (side === 'fr' || side === 'fl')) return LAMP;
    if (i === 2 && (side === 'rr' || side === 'rl')) return TAIL;
    return i === 3 ? shine(rgb, 0.12) : rgb;
  }, rgb);
  quadOnX(st, h + 0.005, -0.40, 0.40, 0.42, 0.58, DARK);
  quadOnX(st, h + 0.01, -0.24, 0.24, 0.33, 0.40, PLATE);
  for (const s of [-1, 1]) quadOnX(st, -h - 0.01, s * w * 0.46, s * w * 0.80, belt - 0.26, belt - 0.16, TAIL, -1);
  for (const lf of [0.30, -0.29]) sportWheels(st, L * lf, w - 0.015, 0.33, [206, 212, 220], true);
  if (open) {
    st.face([[-1.26, -w + 0.16, belt - 0.02], [0.88, -w + 0.16, belt - 0.02], [0.88, w - 0.16, belt - 0.02], [-1.26, w - 0.16, belt - 0.02]], [0, 0, 1], [48, 38, 34]);
    const tan = [174, 114, 68], tanHi = [196, 136, 86];
    const seats = () => {
      for (const sx of [-0.95, -0.10]) for (const y of [-0.36, 0.36]) {
        block(st, sx - 0.14, sx + 0.06, y - 0.21, y + 0.21, 0.62, 0.90, tan, tanHi);
        block(st, sx - 0.13, sx + 0.02, y - 0.11, y + 0.11, 0.90, 1.03, tan, tanHi);
      }
      block(st, 0.52, 0.88, -w + 0.18, w - 0.18, 0.64, 0.90, [42, 44, 50]);
    };
    const ws = [[0.84, -w + 0.14, belt - 0.02], [0.84, w - 0.14, belt - 0.02], [0.34, w - 0.22, 1.28], [0.34, -w + 0.22, 1.28]];
    const glass = () => { st.line([...ws, ws[0]], CHROME, 0.065); st.path(ws); st.g.closePath(); st.g.fillStyle = 'rgba(186,222,248,0.44)'; st.g.fill(); };
    if (st.near([1, 0, 0]) > 0) { seats(); glass(); } else { glass(); seats(); }
  } else {
    const g = cabin(st, [-1.32, 0.84, w - 0.14, belt - 0.02], [-0.96, 0.32, w - 0.24, 1.38], [44, 46, 54], [48, 52, 60]);
    pane(st, g.front.q, g.front.n, 0.05, 0.95, 0.06, 0.94, rgb, 0.22, true);
    pane(st, g.rear.q, g.rear.n, 0.18, 0.82, 0.22, 0.80, rgb, 0.12, true);
    for (const s of ['left', 'right']) if (st.near([0, s === 'left' ? -1 : 1, 0]) > 0.01) pane(st, g[s].q, g[s].n, 0.30, 0.92, 0.10, 0.88, rgb, 0.16, true);
  }
  for (const y of [-1, 1]) st.line([[0.64, y * (w - 0.02), belt + 0.05], [0.60, y * (w + 0.12), belt + 0.10]], rgb, 0.13);
  return { half: h, w, lamp: 0.58, stop: 0.92, stopAt: -h + 0.4 };
}

function paintOffroader(st, fair, rgb) {
  const L = 4.66, h = L / 2, w = 0.97, belt = 1.08, H = 1.92;
  const rings = [
    level(plan(-h + 0.10, h - 0.10, w - 0.08, 0.14), 0.30),
    level(plan(-h, h, w + 0.02, 0.14), 0.48),
    level(plan(-h, h, w, 0.14), 0.72),
    level(plan(-h, h, w, 0.14), belt),
  ];
  const roofRing = level(plan(-h + 0.08, 0.92, w - 0.10, 0.10), H);
  st.shade([rings[2], rings[3], roofRing], rings[1], fair);
  loft(st, rings, (i, side) => {
    if (i === 0) return DARK;
    if (i === 1 && (side === 'left' || side === 'right')) return [44, 48, 54];
    if (i === 2 && (side === 'fr' || side === 'fl')) return LAMP;
    if (i === 2 && (side === 'rr' || side === 'rl')) return TAIL;
    return rgb;
  }, rgb);
  quadOnX(st, h + 0.01, -0.78, 0.78, 0.68, 0.96, [34, 38, 44]);
  for (const y of [-0.54, 0.54]) {
    const pts = Array.from({ length: 14 }, (_, i) => { const a = (i / 14) * Math.PI * 2; return [h + 0.02, y + Math.cos(a) * 0.13, 0.82 + Math.sin(a) * 0.13]; });
    st.face(pts, [1, 0, 0], LAMP);
  }
  block(st, h - 0.05, h + 0.08, -w + 0.06, w - 0.06, 0.32, 0.50, [34, 38, 44]);
  quadOnX(st, h + 0.09, -0.24, 0.24, 0.36, 0.45, PLATE);
  for (const lf of [0.30, -0.29]) sportWheels(st, L * lf, w + 0.01, 0.41, [54, 58, 66], true);
  const g = cabin(st, [-h + 0.08, 1.08, w - 0.06, belt - 0.02], [-h + 0.10, 0.90, w - 0.10, H], rgb, [238, 240, 236]);
  pane(st, g.front.q, g.front.n, 0.05, 0.95, 0.08, 0.92, rgb, 0.22);
  pane(st, g.rear.q, g.rear.n, 0.10, 0.90, 0.14, 0.86, rgb, 0.10);
  for (const s of ['left', 'right']) {
    if (st.near([0, s === 'left' ? -1 : 1, 0]) <= 0.01) continue;
    const { q, n } = g[s];
    pane(st, q, n, 0.05, 0.30, 0.12, 0.90, rgb, 0.08);
    pane(st, q, n, 0.34, 0.64, 0.12, 0.90, rgb, 0.14);
    pane(st, q, n, 0.68, 0.95, 0.12, 0.90, rgb, 0.18);
  }
  const sp = Array.from({ length: 16 }, (_, i) => { const a = (i / 16) * Math.PI * 2; return [-h - 0.16, Math.cos(a) * 0.40, 1.08 + Math.sin(a) * 0.40]; });
  st.face(sp, [-1, 0, 0], [34, 38, 44]);
  for (const y of [-w + 0.16, w - 0.16]) st.line([[-h + 0.22, y, H + 0.07], [0.76, y, H + 0.07]], [38, 42, 48], 0.055);
  for (let x = -h + 0.36; x <= 0.72; x += 0.56) st.line([[x, -w + 0.16, H + 0.07], [x, w - 0.16, H + 0.07]], [48, 52, 60], 0.045);
  for (const y of [-1, 1]) st.line([[0.90, y * (w - 0.02), belt + 0.12], [0.86, y * (w + 0.14), belt + 0.16]], DARK, 0.14);
  return { half: h, w, lamp: 0.80, stop: H - 0.10, stopAt: -h + 0.1 };
}

function paintClassic(st, fair, rgb) {
  const L = 4.62, h = L / 2, w = 0.88, belt = 0.84, H = 1.44;
  const rings = [
    level(plan(-h + 0.08, h - 0.08, w - 0.08, 0.38), 0.22),
    level(plan(-h, h, w, 0.42), 0.42),
    level(plan(-h + 0.02, h - 0.04, w, 0.42), 0.66),
    level(plan(-h + 0.10, h - 0.18, w - 0.06, 0.40), belt),
  ];
  const roofRing = level(plan(-1.12, 0.22, w - 0.22, 0.18), H);
  st.shade([rings[2], rings[3], roofRing], rings[1], fair);
  loft(st, rings, (i, side) => {
    if (i === 0) return DARK;
    if (i === 1 && (side === 'front' || side === 'rear')) return CHROME;
    if (i === 2 && (side === 'fr' || side === 'fl')) return LAMP;
    if (i === 2 && (side === 'rr' || side === 'rl')) return TAIL;
    return rgb;
  }, rgb);
  block(st, h - 0.02, h + 0.10, -w + 0.08, w - 0.08, 0.34, 0.46, CHROME);
  block(st, -h - 0.10, -h + 0.02, -w + 0.08, w - 0.08, 0.34, 0.46, CHROME);
  quadOnX(st, h + 0.015, -0.32, 0.32, 0.48, 0.78, CHROME);
  quadOnX(st, h + 0.02, -0.26, 0.26, 0.50, 0.76, DARK);
  for (const s of [-1, 1]) {
    const pts = Array.from({ length: 14 }, (_, i) => { const a = (i / 14) * Math.PI * 2; return [h + 0.02, s * 0.62 + Math.cos(a) * 0.125, 0.68 + Math.sin(a) * 0.125]; });
    st.face(pts, [1, 0, 0], CHROME);
    const inPts = Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return [h + 0.026, s * 0.62 + Math.cos(a) * 0.09, 0.68 + Math.sin(a) * 0.09]; });
    st.face(inPts, [1, 0, 0], LAMP);
  }
  for (const lf of [0.295, -0.29]) sportWheels(st, L * lf, w - 0.01, 0.34, CHROME, true);
  const cream = [242, 236, 222];
  const g = cabin(st, [-1.42, 0.90, w - 0.10, belt - 0.01], [-1.06, 0.24, w - 0.22, H], cream, cream);
  pane(st, g.front.q, g.front.n, 0.06, 0.94, 0.08, 0.92, cream, 0.22);
  pane(st, g.rear.q, g.rear.n, 0.08, 0.92, 0.12, 0.88, cream, 0.14);
  for (const s of ['left', 'right']) {
    const { q, n } = g[s];
    const y = s === 'left' ? -1 : 1;
    if (st.near([0, y, 0]) <= 0.01) continue;
    pane(st, q, n, 0.08, 0.48, 0.12, 0.90, cream, 0.12);
    pane(st, q, n, 0.52, 0.94, 0.12, 0.90, cream, 0.16);
    st.line([[-h + 0.16, y * (w + 0.01), 0.66], [h - 0.18, y * (w + 0.01), 0.66]], CHROME, 0.04);
  }
  for (const y of [-1, 1]) st.line([[0.58, y * (w - 0.02), belt + 0.06], [0.55, y * (w + 0.12), belt + 0.10]], CHROME, 0.12);
  return { half: h, w, lamp: 0.66, stop: H - 0.08, stopAt: -1.1 };
}

function paintPickup(st, fair, rgb) {
  const L = 5.20, h = L / 2, w = 0.96, belt = 1.04, H = 1.82;
  const rings = [
    level(plan(-h + 0.10, h - 0.12, w - 0.10, 0.22), 0.28),
    level(plan(-h, h - 0.01, w - 0.02, 0.26), 0.46),
    level(plan(-h, h, w, 0.28), 0.72),
    level(plan(-h + 0.02, h - 0.08, w, 0.28), belt),
  ];
  const cabRoof = level(plan(-0.46, 0.82, w - 0.20, 0.14), H);
  st.shade([rings[2], rings[3], cabRoof], rings[1], fair);
  loft(st, rings, (i, side) => {
    if (i === 0) return DARK;
    if (i === 1 && side === 'front') return TRIM;
    if (i === 2 && (side === 'fr' || side === 'fl')) return LAMP;
    if (i === 2 && (side === 'rr' || side === 'rl')) return TAIL;
    return rgb;
  }, rgb);
  st.face([[-h + 0.10, -w + 0.12, belt - 0.04], [-0.52, -w + 0.12, belt - 0.04], [-0.52, w - 0.12, belt - 0.04], [-h + 0.10, w - 0.12, belt - 0.04]], [0, 0, 1], [38, 42, 48]);
  for (const s of [-1, 1]) if (st.near([0, s, 0]) > 0.02) st.line([[-h + 0.06, s * (w - 0.10), belt], [-0.50, s * (w - 0.10), belt]], [44, 48, 56], 0.12);
  if (st.near([-1, 0, 0]) > 0.02) st.line([[-h + 0.06, -w + 0.10, belt], [-h + 0.06, w - 0.10, belt]], [44, 48, 56], 0.12);
  st.face([[1.32, -w + 0.12, belt], [h - 0.12, -w + 0.16, belt - 0.08], [h - 0.12, w - 0.16, belt - 0.08], [1.32, w - 0.12, belt]], [0.1, 0, 1], shine(rgb, 0.05));
  quadOnX(st, h + 0.008, -0.58, 0.58, 0.58, 0.90, DARK);
  st.line([[h + 0.015, -0.56, 0.74], [h + 0.015, 0.56, 0.74]], CHROME, 0.06);
  quadOnX(st, h + 0.012, -0.24, 0.24, 0.42, 0.51, PLATE);
  for (const lf of [0.30, -0.27]) sportWheels(st, L * lf, w - 0.01, 0.39, [186, 192, 200], true);
  const g = cabin(st, [-0.50, 1.36, w - 0.08, belt - 0.02], [-0.44, 0.80, w - 0.20, H], rgb, rgb);
  pane(st, g.front.q, g.front.n, 0.05, 0.95, 0.06, 0.94, rgb, 0.22);
  pane(st, g.rear.q, g.rear.n, 0.08, 0.92, 0.16, 0.88, rgb, 0.08);
  for (const s of ['left', 'right']) {
    if (st.near([0, s === 'left' ? -1 : 1, 0]) <= 0.01) continue;
    const { q, n } = g[s];
    pane(st, q, n, 0.06, 0.48, 0.12, 0.92, rgb, 0.12);
    pane(st, q, n, 0.52, 0.95, 0.12, 0.92, rgb, 0.16);
  }
  for (const y of [-w + 0.22, w - 0.22]) {
    st.line([[-0.56, y, belt], [-0.62, y, H - 0.04]], CHROME, 0.07);
    st.line([[-0.62, y, H - 0.04], [-1.36, y, belt]], CHROME, 0.06);
  }
  st.line([[-0.62, -w + 0.22, H - 0.04], [-0.62, w - 0.22, H - 0.04]], CHROME, 0.07);
  for (const y of [-1, 1]) st.line([[1.02, y * (w - 0.02), belt + 0.12], [0.98, y * (w + 0.16), belt + 0.16]], DARK, 0.16);
  return { half: h, w, lamp: 0.72, stop: H - 0.08, stopAt: -0.46 };
}

function paintCar(st, fair, shape, rgb, extra) {
  if (shape === 'cabrio') return paintCabrio(st, fair, rgb);
  if (shape === 'offroad') return paintOffroader(st, fair, rgb);
  if (shape === 'classic') return paintClassic(st, fair, rgb);
  if (shape === 'pickup') return paintPickup(st, fair, rgb);
  const cfg = SHAPES[shape] || SHAPES.hatch;
  const { L, W, H, foot, roof, split, long, short, suv, mpv, coupe, ev, taxi, polizei, rails, pano, spoiler, lightBarRear, skidPlates, hoodSlope = 0.13, grilleStyle = 'slat', alloy = [194, 200, 208] } = cfg;
  const h = L / 2; const w = W / 2; const lift = suv ? 0.12 : mpv ? 0.05 : 0;
  const belt = 0.90 + lift;
  const wheelR = suv ? 0.37 : coupe ? 0.33 : 0.34;
  const top = (l) => belt - Math.max(0, l - foot[1]) * hoodSlope - Math.max(0, foot[0] - l) * (coupe ? 0.10 : 0.05);
  const baseCol = polizei ? [242, 244, 248] : rgb;
  const rings = [
    level(plan(-h + 0.14, h - 0.16, w - 0.12, 0.34), 0.20 + lift), level(plan(-h + 0.02, h - 0.02, w - 0.03, 0.42), 0.38 + lift),
    level(plan(-h, h, w + (coupe ? 0.02 : 0), 0.44), 0.56 + lift), level(plan(-h + 0.02, h - 0.05, w + (coupe ? 0.02 : 0), 0.46), 0.71 + lift * 0.8),
    level(plan(-h + 0.06, h - 0.14, w - 0.02, 0.46), (l) => top(l) - 0.07), level(plan(-h + 0.14, h - (ev ? 0.24 : 0.30), w - 0.09, 0.46), top),
  ];
  const roofLine = level(plan(roof[0], roof[1], w - (suv ? 0.21 : 0.24), 0.16), H);
  st.shade([rings[3], rings[5], roofLine], rings[1], fair);
  const sill = suv ? [48, 52, 60] : dim(baseCol, 0.60);
  loft(st, rings, (i, side) => {
    if (i === 0) return side === 'left' || side === 'right' ? sill : DARK;
    if (i === 1) {
      if (side === 'front') return skidPlates ? [196, 202, 210] : (ev ? dim(baseCol, 0.90) : DARK);
      if (side === 'rear') return skidPlates ? [196, 202, 210] : (suv ? sill : dim(baseCol, 0.92));
      if (polizei && (side === 'left' || side === 'right')) return [245, 108, 20];
      return suv ? sill : dim(baseCol, 0.90);
    }
    if (i === 2) {
      if (polizei && (side === 'left' || side === 'right')) return [245, 108, 20];
      if (side === 'fr' || side === 'fl') return LAMP;
      if (!lightBarRear && (side === 'rr' || side === 'rl')) return TAIL;
    }
    if (i === 3) {
      if (polizei && (side === 'fr' || side === 'fl' || side === 'rr' || side === 'rl')) return [245, 108, 20];
      if ((long || short || suv) && !lightBarRear && (side === 'rr' || side === 'rl')) return TAIL;
      return shine(baseCol, 0.10);
    }
    return i === 4 ? shine(baseCol, 0.12) : baseCol;
  }, baseCol);
  const flatZ = (l) => top(l) + 0.012;
  st.face([[foot[1], -(w - 0.16), flatZ(foot[1])], [foot[1], w - 0.16, flatZ(foot[1])], [h - 0.34, w - 0.32, flatZ(h - 0.34)], [h - 0.34, -(w - 0.32), flatZ(h - 0.34)]], [0.18, 0, 1], shine(baseCol, 0.05));
  if (!mpv) for (const y of [-1, 1]) st.line([[foot[1] + 0.04, y * (w - 0.36), flatZ(foot[1]) + 0.01], [h - 0.44, y * (w - 0.44), flatZ(h - 0.44) + 0.01]], dim(baseCol, 0.84), 0.03);
  if (ev) {
    quadOnX(st, h + 0.004, -w * 0.44, w * 0.44, 0.27 + lift, 0.36 + lift, DARK);
    for (const s of [-1, 1]) st.face([[h - 0.12, s * (w * 0.42), 0.62], [h - 0.04, s * (w * 0.72), 0.66], [h - 0.04, s * (w * 0.72), 0.72], [h - 0.12, s * (w * 0.42), 0.69]], [0.85, s * 0.45, 0.2], DRL);
  } else {
    const gz0 = suv ? 0.56 + lift : 0.48 + lift, gz1 = suv ? 0.78 + lift : 0.67 + lift;
    quadOnX(st, h + 0.005, -w * 0.42, w * 0.42, gz0, gz1, DARK);
    if (grilleStyle === 'chrome') {
      quadOnX(st, h + 0.01, -w * 0.40, w * 0.40, gz1 - 0.03, gz1, CHROME);
      st.line([[h + 0.012, -w * 0.39, (gz0 + gz1) * 0.5], [h + 0.012, w * 0.39, (gz0 + gz1) * 0.5]], CHROME, 0.035);
    }
    quadOnX(st, h + 0.004, -w * 0.52, w * 0.52, 0.28 + lift, 0.38 + lift, DARK);
    for (const s of [-1, 1]) {
      st.plain([[h + 0.008, s * w * 0.45, 0.59 + lift], [h - 0.04, s * w * 0.79, 0.62 + lift], [h - 0.04, s * w * 0.79, 0.70 + lift], [h + 0.008, s * w * 0.45, 0.67 + lift]], [0.92, s * 0.38, 0], `rgb(${LAMP.join(',')})`);
      st.line([[h + 0.01, s * w * 0.46, 0.66 + lift], [h - 0.035, s * w * 0.78, 0.69 + lift]], DRL, 0.028);
    }
  }
  quadOnX(st, h + 0.012, -0.24, 0.24, 0.40 + lift, 0.48 + lift, PLATE);
  quadOnX(st, -h - 0.01, -0.25, 0.25, 0.56 + lift, 0.65 + lift, PLATE, -1);
  if (lightBarRear) quadOnX(st, -h - 0.012, -w * 0.74, w * 0.74, belt - 0.24, belt - 0.16, TAIL_BRIGHT, -1);
  for (const l of [L * 0.298, -L * 0.285]) sportWheels(st, l, w - 0.015, wheelR, alloy, true);
  const lid = extra === 'black' ? [36, 39, 48] : baseCol;
  const cab = [
    level(plan(foot[0], foot[1], w - (suv ? 0.08 : 0.10), 0.14), belt - 0.02),
    level(plan(roof[0] - (coupe ? 0.24 : 0.05), roof[1] + (mpv ? 0.11 : 0.07), w - (suv ? 0.20 : 0.22), 0.14), H - 0.09),
    level(plan(roof[0], roof[1], w - (suv ? 0.25 : 0.27), 0.16), H - 0.02),
    level(plan(roof[0] + 0.12, roof[1] - 0.10, w - (suv ? 0.34 : 0.36), 0.16), H + 0.02),
  ];
  loft(st, cab, (i) => (i ? lid : baseCol), lid);
  const [a, b] = cab;
  const wall = { front: [a[4], a[3], b[3], b[4]], rear: [a[11], a[12], b[12], b[11]], left: [a[8], a[7], b[7], b[8]], right: [a[15], a[0], b[0], b[15]] };
  const mid = [(foot[0] + foot[1]) / 2, 0, (belt + H) * 0.5];
  const n = {}; for (const k in wall) n[k] = across(wall[k], mid);
  pane(st, wall.front, n.front, -0.05, 1.05, 0.06, 0.97, baseCol, 0.22, pano);
  pane(st, wall.rear, n.rear, -0.02, 1.02, (shape === 'sedan' || coupe) ? 0.06 : 0.22, 0.94, baseCol, 0.18, pano);
  const trimCol = (suv || coupe) ? [42, 46, 54] : CHROME;
  for (const s of ['left', 'right']) {
    const q = wall[s]; const y = s === 'left' ? -1 : 1;
    if (st.near([0, y, 0]) <= 0.02) continue;
    const at = (u) => foot[0] + (foot[1] - foot[0]) * u;
    if (long || mpv || suv) {
      pane(st, q, n[s], 0.03, 0.24, 0.11, 0.93, baseCol, 0.08);
      pane(st, q, n[s], 0.26, split - 0.015, 0.11, 0.93, baseCol, 0.14);
      pane(st, q, n[s], split + 0.015, 0.97, 0.11, 0.93, baseCol, 0.18);
    } else if (short || coupe) {
      pane(st, q, n[s], 0.06, split - 0.02, 0.11, 0.93, baseCol, 0.12);
      pane(st, q, n[s], split + 0.02, 0.96, 0.11, 0.93, baseCol, 0.18);
    } else {
      pane(st, q, n[s], 0.06, 0.20, 0.11, 0.92, baseCol, 0.08);
      pane(st, q, n[s], 0.22, split - 0.02, 0.11, 0.92, baseCol, 0.14);
      pane(st, q, n[s], split + 0.02, 0.96, 0.11, 0.92, baseCol, 0.18);
    }
    st.line([[at(0.02), y * (w - 0.075), belt + 0.02], [at(0.98), y * (w - 0.075), belt + 0.02]], trimCol, 0.032);
    for (const u of (short || coupe) ? [split] : [split, long ? 0.24 : 0.14]) {
      st.line([[at(u), y * (w + 0.004), 0.38 + lift], [at(u), y * (w - 0.01), belt - 0.05]], dim(baseCol, 0.60), 0.03);
      st.line([[at(u) + 0.10, y * (w + 0.012), belt - 0.12], [at(u) + 0.32, y * (w + 0.012), belt - 0.12]], ev ? DARK : CHROME, 0.045);
    }
    if (mpv) st.line([[-h + 0.32, y * (w + 0.01), belt - 0.07], [at(0.32), y * (w + 0.01), belt - 0.07]], DARK, 0.028);
    if (polizei) {
      st.face([[at(0.18), y * (w + 0.01), 0.62], [at(0.76), y * (w + 0.01), 0.62], [at(0.76), y * (w + 0.01), 0.78], [at(0.18), y * (w + 0.01), 0.78]], [0, y, 0], [32, 38, 48]);
      st.line([[at(0.28), y * (w + 0.016), 0.70], [at(0.66), y * (w + 0.016), 0.70]], [250, 250, 248], 0.06);
    }
  }
  if (rails || long || suv) for (const y of [-1, 1]) st.line([[roof[0] + 0.12, y * (w - 0.29), H + 0.045], [roof[1] - 0.12, y * (w - 0.29), H + 0.045]], CHROME, 0.046);
  if (pano || extra === 'sky') pane(st, [[roof[1] - 0.10, -w + 0.38, H + 0.03], [roof[1] - 0.10, w - 0.38, H + 0.03], [roof[0] + 0.24, w - 0.38, H + 0.03], [roof[0] + 0.24, -w + 0.38, H + 0.03]], [0, 0, 1], 0, 1, 0, 1, baseCol, 0.16, true);
  if (extra === 'box') {
    loft(st, [level(plan(roof[0] + 0.02, roof[1] - 0.06, 0.40, 0.16), H + 0.08), level(plan(roof[0], roof[1], 0.42, 0.2), H + 0.22), level(plan(roof[0] + 0.12, roof[1] - 0.28, 0.32, 0.18), H + 0.36)], (i) => (i ? [52, 56, 66] : [34, 37, 46]), [82, 88, 100]);
    for (const s of [-1, 1]) if (st.near([0, s, 0]) > 0.02) st.line([[roof[0] + 0.24, s * 0.42, H + 0.23], [roof[1] - 0.32, s * 0.42, H + 0.23]], CHROME, 0.035);
  }
  if (spoiler) st.face([[-h + 0.08, -w * 0.72, belt + 0.05], [-h + 0.08, w * 0.72, belt + 0.05], [-h + 0.34, w * 0.68, belt + 0.09], [-h + 0.34, -w * 0.68, belt + 0.09]], [-0.2, 0, 1], DARK);
  if (taxi) {
    block(st, -0.18, 0.24, -0.34, 0.34, H + 0.02, H + 0.22, [252, 204, 24], [255, 224, 60]);
    st.plain([[-0.18, -0.28, H + 0.06], [-0.18, 0.28, H + 0.06], [-0.18, 0.28, H + 0.18], [-0.18, -0.28, H + 0.18]], [-1, 0, 0], 'rgb(28,32,40)');
    st.plain([[0.24, -0.28, H + 0.06], [0.24, 0.28, H + 0.06], [0.24, 0.28, H + 0.18], [0.24, -0.28, H + 0.18]], [1, 0, 0], 'rgb(28,32,40)');
  }
  if (polizei) {
    block(st, -0.18, 0.18, -0.62, 0.62, H + 0.02, H + 0.16, [36, 98, 224], [86, 152, 250]);
    block(st, -0.18, 0.18, -0.14, 0.14, H + 0.02, H + 0.16, [238, 242, 246], [248, 250, 252]);
  }
  for (const y of [-1, 1]) st.line([[foot[1] - 0.34, y * (w - 0.02), belt + 0.09], [foot[1] - 0.31, y * (w + 0.11), belt + 0.12]], extra === 'black' ? DARK : dim(baseCol, 0.92), 0.14);
  return { half: h, w, lamp: 0.63 + lift, stop: H - 0.08, stopAt: foot[0] };
}

const VANS = {
  post: { rgb: [246, 200, 30], band: [214, 40, 40] },
  gold: { rgb: [246, 242, 230], band: [212, 162, 44] },
  orange: { rgb: [244, 246, 248], band: [255, 108, 10] },
  coop: { rgb: [244, 246, 248], band: [226, 52, 38], sill: [240, 126, 10] },
  fire: { rgb: [204, 28, 26], band: [246, 248, 250], bar: true },
  ambulance: { rgb: [246, 208, 40], band: [226, 56, 42], roof: [246, 248, 250], bar: true },
  camper: { rgb: [238, 242, 246], lower: [44, 122, 124], windows: true },
  camperBlue: { rgb: [238, 242, 246], lower: [44, 106, 172], windows: true },
};

function paintVan(st, fair, name) {
  const v = VANS[name];
  const L = name === 'camper' || name === 'camperBlue' ? 5.0 : 5.4; const h = L / 2; const w = 1.0;
  const H = v.windows ? 2.10 : 2.34; const lower = v.lower || v.rgb;
  const top = (l) => 1.10 - Math.max(0, l - (h - 0.85)) * 0.20;
  const rings = [
    level(plan(-h + 0.10, h - 0.12, w - 0.10, 0.24), 0.22), level(plan(-h, h - 0.02, w - 0.01, 0.26), 0.44), level(plan(-h, h, w, 0.28), 0.66),
    level(plan(-h, h - 0.04, w, 0.30), 0.86), level(plan(-h, h - 0.20, w - 0.02, 0.30), top),
  ];
  const roof = [-h + 0.06, h - 1.62, w - 0.12, H];
  st.shade([rings[4], level(plan(roof[0], roof[1], roof[2], 0.12), H)], rings[1], fair);
  loft(st, rings, (i, side) => {
    if (i === 0) return DARK;
    if (i === 1 && side === 'front') return TRIM;
    if (i === 2 && (side === 'fr' || side === 'fl')) return LAMP;
    if (i >= 2 && (side === 'rr' || side === 'rl')) return TAIL;
    return i === 1 && v.sill ? v.sill : lower;
  }, lower);
  for (const l of [L * 0.31, -L * 0.28]) sportWheels(st, l, w - 0.02, 0.35, [186, 192, 200], true);
  quadOnX(st, h + 0.005, -0.56, 0.56, 0.52, 0.82, DARK);
  quadOnX(st, h + 0.01, -0.24, 0.24, 0.40, 0.49, PLATE);
  for (const s of [-1, 1]) st.line([[h + 0.01, s * 0.52, 0.68], [h - 0.04, s * 0.84, 0.72]], DRL, 0.042);
  const g = cabin(st, [-h + 0.02, h - 0.80, w - 0.03, 1.06], roof, v.rgb, v.roof || v.rgb);
  pane(st, g.front.q, g.front.n, 0.05, 0.95, 0.10, 0.94, v.rgb);
  st.line([[-h + 0.01, 0, 0.5], [-h + 0.06, 0, H - 0.1]], v.rgb.map((c) => c * 0.72), 0.04);
  for (const u of [[0.10, 0.46], [0.54, 0.90]]) pane(st, g.rear.q, g.rear.n, u[0], u[1], 0.34, 0.86, v.rgb, 0);
  for (const s of ['left', 'right']) {
    const { q, n } = g[s];
    const y = s === 'left' ? -1 : 1;
    if (st.near([0, y, 0]) <= 0.02) continue;
    pane(st, q, n, 0.80, 0.955, 0.12, 0.76, v.rgb, 0);
    if (v.windows) { pane(st, q, n, 0.10, 0.40, 0.18, 0.76, v.rgb); pane(st, q, n, 0.45, 0.74, 0.18, 0.76, v.rgb); } else if (v.band) st.face(part(q, 0.03, 0.74, 0.18, 0.42), n, v.band);
    st.line([[0.30, y * (w + 0.008), 0.46], [0.30, y * (w - 0.02), H - 0.14]], dim(v.rgb, 0.64), 0.035);
    st.line([[-1.65, y * (w + 0.008), 1.06], [0.28, y * (w + 0.008), 1.06]], TRIM, 0.032);
  }
  if (!v.windows) for (let x = -h + 0.5; x < h - 2.0; x += 0.65) st.line([[x, -0.74, H + 0.018], [x, 0.74, H + 0.018]], dim(v.rgb, 0.88), 0.06);
  if (v.windows) block(st, -h + 0.5, h - 2.0, -w + 0.34, w - 0.34, H, H + 0.14, [214, 220, 228], [232, 236, 242]);
  if (name === 'gold') st.face([[-1.6, -0.45, H + 0.01], [0.2, -0.45, H + 0.01], [0.2, 0.45, H + 0.01], [-1.6, 0.45, H + 0.01]], [0, 0, 1], v.band);
  if (v.bar) block(st, 0.42, 0.72, -0.62, 0.62, H, H + 0.14, [52, 96, 176], [76, 130, 214]);
  for (const y of [-1, 1]) st.line([[h - 1.0, y * (w - 0.02), 1.22], [h - 0.95, y * (w + 0.18), 1.30]], [40, 44, 54], 0.16);
  return { half: h, w, lamp: 0.76, stop: H - 0.1, stopAt: -h, bar: v.bar ? [0.57, 0.42, H + 0.16] : null };
}

const LORRIES = [
  { box: [244, 246, 248], band: [212, 44, 40], cab: [226, 232, 240] }, { box: [226, 232, 240], band: [40, 98, 200], cab: [204, 212, 222] },
  { box: [36, 82, 172], band: [246, 248, 250], cab: [32, 62, 128] }, { box: [196, 36, 34], band: [246, 248, 250], cab: [158, 32, 32] },
  { box: [34, 122, 66], band: [246, 204, 40], cab: [30, 96, 56] },
];

/** Cab of a lorry with windscreen, side windows and roof. */
function lorryCab(st, l0, l1, w, H, rgb, low = DARK) {
  const rings = [level(plan(l0, l1 - 0.10, w - 0.04, 0.16), 0.42), level(plan(l0, l1, w, 0.20), 0.62), level(plan(l0, l1, w, 0.22), 1.0), level(plan(l0, l1 - 0.03, w, 0.22), 1.55), level(plan(l0, l1 - 0.22, w - 0.04, 0.24), H - 0.22), level(plan(l0 + 0.08, l1 - 0.45, w - 0.18, 0.26), H)];
  loft(st, rings, (i, side) => (i === 0 ? DARK : (i === 1 ? (side === 'fr' || side === 'fl' ? LAMP : (side === 'front' ? DARK : low)) : (i === 3 && side === 'front' ? 'glass' : rgb))), rgb);
  const a = rings[3]; const b = rings[4];
  pane(st, [a[8], a[7], b[7], b[8]], [0.02, -1, 0.05], 0.34, 0.96, 0.02, 0.92, rgb, 0);
  pane(st, [a[15], a[0], b[0], b[15]], [0.02, 1, 0.05], 0.34, 0.96, 0.02, 0.92, rgb, 0);
  return rings;
}

function paintLorry(st, fair, k) {
  const c = LORRIES[k];
  const h = 4.9; const w = 1.24;
  st.shade([level(plan(-h, h - 2.3, w, 0.05), 3.35), level(plan(h - 2.2, h, w, 0.2), 2.9)], level(plan(-h, h, w, 0.1), 0), fair);
  block(st, -h + 0.1, h - 1.0, -w + 0.22, w - 0.22, 0.45, 1.0, DARK);
  for (const s of [-1, 1]) if (st.near([0, s, 0]) > 0.02) st.face([[-1.5, s * (w - 0.06), 0.48], [1.9, s * (w - 0.06), 0.48], [1.9, s * (w - 0.06), 0.94], [-1.5, s * (w - 0.06), 0.94]], [0, s, 0], [186, 192, 200]);
  for (const l of [-3.5, -2.35, 3.55]) sportWheels(st, l, w - 0.02, 0.48, [196, 202, 210], false);
  const box = () => {
    const rings = [level(plan(-h, h - 2.35, w, 0.04), 0.98), level(plan(-h, h - 2.35, w, 0.04), 1.55), level(plan(-h, h - 2.35, w, 0.04), 1.95), level(plan(-h, h - 2.35, w, 0.04), 3.3), level(plan(-h + 0.05, h - 2.4, w - 0.05, 0.04), 3.36)];
    loft(st, rings, (i, side) => (i === 1 && (side === 'left' || side === 'right') ? c.band : c.box), c.box);
    st.line([[-h - 0.01, 0, 1.0], [-h - 0.01, 0, 3.28]], c.box.map((v) => v * 0.72), 0.05);
    for (const y of [-0.95, 0.95]) st.plain([[-h - 0.02, y - 0.14, 0.72], [-h - 0.02, y + 0.14, 0.72], [-h - 0.02, y + 0.14, 0.86], [-h - 0.02, y - 0.14, 0.86]], [-1, 0, 0], 'rgb(196,34,34)');
  };
  const cab = () => {
    const l0 = h - 2.15, l1 = h;
    lorryCab(st, l0, l1, w, 2.9, c.cab);
    quadOnX(st, l1 + 0.01, -0.78, 0.78, 0.68, 1.50, [38, 42, 50]);
    for (let z = 0.82; z <= 1.40; z += 0.19) st.line([[l1 + 0.02, -0.68, z], [l1 + 0.02, 0.68, z]], CHROME, 0.045);
    quadOnX(st, l1 + 0.01, -0.25, 0.25, 0.48, 0.57, PLATE);
    block(st, l1 - 0.22, l1 + 0.06, -w + 0.16, w - 0.16, 2.54, 2.70, DARK);
    loft(st, [level(plan(l0 + 0.08, l1 - 0.48, w - 0.14, 0.14), 2.9), level(plan(l0 + 0.02, l0 + 0.85, w - 0.18, 0.10), 3.34)], () => c.cab, c.box);
    for (const y of [-1, 1]) st.line([[l1 - 0.36, y * w, 1.98], [l1 - 0.28, y * (w + 0.24), 2.08]], DARK, 0.15);
  };
  if (st.near([1, 0, 0]) > 0) { box(); cab(); } else { cab(); box(); }
  return { half: h, w, lamp: 0.8, stop: 1.0, stopAt: -h };
}

const BLUE = ZVV_BLUE;
const BUSWHITE = [242, 245, 248];

/** ZVV city bus body: cobalt lower skirt, diagonal accent slash, continuous panoramic glass & LED route matrix. */
function busBody(st, l0, l1, o) {
  const w = 1.27; const H = o.H || 3.16; const low = o.low || BLUE; const up = o.up || BUSWHITE;
  const z1 = o.sill || 1.18; const z2 = o.lintel || 2.64;
  const rings = [
    level(plan(l0 + 0.04, l1 - 0.04, w - 0.06, 0.16), 0.36),
    level(plan(l0, l1, w, 0.20), 0.96),
    level(plan(l0, l1, w, 0.20), z2 - 0.10),
    level(plan(l0 + 0.05, l1 - 0.10, w - 0.04, 0.18), H),
  ];
  const real = (side) => (side === 'front' || side === 'fr' || side === 'fl' ? o.cab : (side === 'rear' || side === 'rr' || side === 'rl' ? o.end : true));
  loft(st, rings, (i, side) => {
    if (!real(side)) return i >= 2 ? up : DARK;
    if (i === 0) return low;
    if (i === 1 && side === 'front' && o.cab) return [24, 30, 40];
    return i === 3 ? [222, 228, 236] : up;
  }, up);
  const lit = GLASSES[st.mode];
  for (const s of [-1, 1]) {
    if (st.near([0, s, 0]) <= 0.01) continue;
    const n = [0, s, 0], y = s * (w + 0.012);
    st.face([[l0 + 0.08, y, 0.38], [l1 - 0.08, y, 0.38], [l1 - 0.08, y, o.skirtTop || 1.00], [l0 + 0.08, y, o.skirtTop || 1.00]], n, low);
    if (o.band) st.face([[l0 + 0.12, y + s * 0.004, 0.72], [l1 - 0.12, y + s * 0.004, 0.72], [l1 - 0.12, y + s * 0.004, 0.96], [l0 + 0.12, y + s * 0.004, 0.96]], n, o.band);
    else st.face([[l1 - 2.3, y, 0.98], [l1 - 0.3, y, 0.98], [l1 - 0.3, y, 1.24], [l1 - 1.6, y, 1.24]], n, [36, 128, 214]);
    st.face([[l0 + 0.24, y, z1], [l1 - 0.22, y, z1], [l1 - 0.22, y, z2], [l0 + 0.24, y, z2]], n, [24, 32, 44]);
    st.glass([[l0 + 0.28, y + s * 0.005, z1 + 0.06], [l1 - 0.26, y + s * 0.005, z1 + 0.06], [l1 - 0.26, y + s * 0.005, z2 - 0.08], [l0 + 0.28, y + s * 0.005, z2 - 0.08]], n, lit);
    for (let x = l0 + 1.5; x < l1 - 0.8; x += 1.48) st.line([[x, y + s * 0.012, z1 + 0.02], [x, y + s * 0.012, z2 - 0.02]], [22, 26, 34], 0.075);
    if (s === 1) for (const d of (o.doors || [])) {
      st.face([[d - 0.56, y + s * 0.01, 0.40], [d + 0.56, y + s * 0.01, 0.40], [d + 0.56, y + s * 0.01, z2 - 0.04], [d - 0.56, y + s * 0.01, z2 - 0.04]], n, [30, 38, 50]);
      st.glass([[d - 0.48, y + s * 0.014, 0.56], [d - 0.04, y + s * 0.014, 0.56], [d - 0.04, y + s * 0.014, z2 - 0.14], [d - 0.48, y + s * 0.014, z2 - 0.14]], n, lit);
      st.glass([[d + 0.04, y + s * 0.014, 0.56], [d + 0.48, y + s * 0.014, 0.56], [d + 0.48, y + s * 0.014, z2 - 0.14], [d + 0.04, y + s * 0.014, z2 - 0.14]], n, lit);
    }
    if (!o.coach) st.face([[l0 + 0.14, y, 2.74], [l1 - 0.14, y, 2.74], [l1 - 0.14, y, 2.94], [l0 + 0.14, y, 2.94]], n, low);
    else for (let x = -2.2; x <= 2.4; x += 1.5) st.line([[x, y + s * 0.008, 0.42], [x, y + s * 0.008, 1.48]], [136, 128, 114], 0.035);
    if (o.sign) st.plain([[l1 - 2.0, y + s * 0.008, z2 + 0.08], [l1 - 0.7, y + s * 0.008, z2 + 0.08], [l1 - 0.7, y + s * 0.008, z2 + 0.28], [l1 - 2.0, y + s * 0.008, z2 + 0.28]], n, 'rgb(255,174,44)');
  }
  if (o.cab) {
    quadOnX(st, l1 + 0.01, -w + 0.08, w - 0.08, 0.96, o.coach ? 3.12 : 2.92, [20, 24, 32]);
    if (o.coach) {
      st.glass([[l1 + 0.02, -w + 0.16, 1.04], [l1 + 0.02, w - 0.16, 1.04], [l1 + 0.02, w - 0.16, 1.98], [l1 + 0.02, -w + 0.16, 1.98]], [1, 0, 0], lit);
      st.glass([[l1 + 0.02, -w + 0.16, 2.18], [l1 + 0.02, w - 0.16, 2.18], [l1 + 0.02, w - 0.16, 3.04], [l1 + 0.02, -w + 0.16, 3.04]], [1, 0, 0], lit);
      quadOnX(st, l1 + 0.022, -0.96, 0.96, 1.98, 2.18, o.band || [208, 168, 78]);
    } else {
      st.mirror([[l1 + 0.018, -w + 0.14, 1.12], [l1 + 0.018, w - 0.14, 1.12], [l1 + 0.018, w - 0.14, 2.52], [l1 + 0.018, -w + 0.14, 2.52]], [1, 0, 0], PANES[st.mode][0][0], PANES[st.mode][0][1], 0.18);
    }
    if (o.sign) {
      quadOnX(st, l1 + 0.022, -0.92, 0.92, 2.60, 2.86, [18, 20, 24]);
      quadOnX(st, l1 + 0.026, -0.86, -0.44, 2.64, 2.82, AMBER);
      quadOnX(st, l1 + 0.026, -0.34, 0.72, 2.68, 2.79, [252, 194, 72]);
    }
    quadOnX(st, l1 + 0.014, -w + 0.12, w - 0.12, 0.42, 0.94, low);
    quadOnX(st, l1 + 0.02, -0.26, 0.26, 0.48, 0.59, PLATE);
    for (const s of [-1, 1]) {
      quadOnX(st, l1 + 0.02, s * 0.88 - 0.22, s * 0.88 + 0.22, 0.68, 0.82, LAMP);
      if (!o.coach) quadOnX(st, l1 + 0.022, s * 0.88 - 0.24, s * 0.88 + 0.24, 0.82, 0.87, DRL);
      st.line([[l1 - 0.10, s * w, 2.26], [l1 + 0.28, s * (w + 0.22), 2.18], [l1 + 0.28, s * (w + 0.22), 1.76]], o.coach ? up : DARK, 0.10);
    }
  }
  if (o.end) {
    quadOnX(st, l0 - 0.012, -w + 0.10, w - 0.10, 0.40, 0.98, low, -1);
    st.glass([[l0 - 0.014, -0.88, 2.12], [l0 - 0.014, 0.88, 2.12], [l0 - 0.014, 0.88, z2 - 0.06], [l0 - 0.014, -0.88, z2 - 0.06]], [-1, 0, 0], lit);
    for (const s of [-1, 1]) quadOnX(st, l0 - 0.018, s * 0.94 - 0.14, s * 0.94 + 0.14, 0.72, 1.38, TAIL, -1);
  }
  for (const l of o.axles) sportWheels(st, l, w + 0.005, 0.49, [196, 202, 210], true);
  for (const [a, b] of o.pods) {
    block(st, a, b, -0.82, 0.82, H, H + 0.26, [224, 228, 236], up);
    block(st, a + 0.3, b - 0.3, -0.60, 0.60, H + 0.26, H + 0.32, [156, 166, 178], [186, 194, 204]);
  }
  return { half: Math.max(Math.abs(l0), l1), w, lamp: 0.72, stop: z2 + 0.1, stopAt: l0 };
}
const GLASSES = { day: [44, 64, 88], sunset: [150, 112, 92], night: [255, 220, 142] };

const BUILD = {
  car: (st, fair, v) => paintCar(st, fair, v[0], PAINT[v[1] % PAINT.length], v[2]),
  van: (st, fair, v) => paintVan(st, fair, v),
  lorry: (st, fair, v) => paintLorry(st, fair, v),
  bus(st, fair) {
    st.shade([level(plan(-5.9, 5.9, 1.27, 0.3), 3.05)], level(plan(-5.9, 5.9, 1.27, 0.3), 0), fair);
    return busBody(st, -5.95, 5.95, { cab: true, end: true, axles: [3.35, -2.75], doors: [4.75, 0.35, -4.4], pods: [[0.6, 3.4], [-3.6, -1.2]], sign: true });
  },
  busFront(st, fair) {
    st.shade([level(plan(-5.1, 5.1, 1.27, 0.2), 3.05)], level(plan(-5.1, 5.1, 1.27, 0.2), 0), fair);
    return busBody(st, -5.1, 5.15, { cab: true, end: false, axles: [2.5, -3.2], doors: [3.95, -0.4], pods: [[0.4, 3.0]], sign: true });
  },
  busRear(st, fair) {
    st.shade([level(plan(-3.6, 3.6, 1.27, 0.2), 3.05)], level(plan(-3.6, 3.6, 1.27, 0.2), 0), fair);
    return busBody(st, -3.65, 3.6, { cab: false, end: true, axles: [-0.9], doors: [1.0], pods: [[-2.4, 0.2]] });
  },
  coach(st, fair) {
    st.shade([level(plan(-5.65, 5.65, 1.28, 0.3), 3.52)], level(plan(-5.65, 5.65, 1.28, 0.3), 0), fair);
    return busBody(st, -5.65, 5.65, { cab: true, end: true, coach: true, axles: [3.35, -2.35, -3.65], doors: [4.4], pods: [[-2.2, 2.0]], H: 3.62, skirtTop: 0.72, sill: 1.66, lintel: 3.12, low: [78, 46, 28], up: [244, 238, 224], band: [208, 168, 78] });
  },
  refuse(st, fair) {
    const h = 4.1, w = 1.24, white = [240, 242, 245], green = [42, 134, 78];
    st.shade([level(plan(-h, h - 2.3, w, 0.1), 3.16), level(plan(1.6, h, w, 0.2), 2.6)], level(plan(-h, h, w, 0.1), 0), fair);
    const tail = () => {
      block(st, -h - 0.1, -3.2, -w, w, 1.02, 2.96, [224, 228, 232], [202, 206, 214]);
      block(st, -h - 0.28, -h - 0.02, -w + 0.08, w - 0.08, 0.62, 1.48, MUNI_ORG, shine(MUNI_ORG, 0.15));
      if (st.near([-1, 0, 0]) > 0.02) for (const s of [-1, 1]) st.line([[-h - 0.18, s * 0.96, 0.64], [-h - 0.18, s * 0.96, 2.08]], CHROME, 0.05);
    };
    const compactor = () => {
      block(st, -3.2, 1.45, -w, w, 0.90, 3.16, white, [220, 224, 230]);
      block(st, -3.2, 1.45, -w + 0.12, w - 0.12, 0.44, 0.92, DARK);
      for (const s of [-1, 1]) {
        if (st.near([0, s, 0]) <= 0.02) continue;
        const y = s * (w + 0.018);
        st.face([[-3.1, y, 1.38], [1.4, y, 1.38], [1.4, y, 1.88], [-3.1, y, 1.88]], [0, s, 0], green);
        for (let x = -2.6; x <= 0.9; x += 0.88) st.line([[x, y + s * 0.02, 0.96], [x, y + s * 0.02, 3.10]], [186, 192, 200], 0.10);
      }
    };
    const cab = () => {
      block(st, 1.6, h, -w + 0.06, w - 0.06, 0.46, 2.58, white, [232, 236, 240]);
      block(st, 1.7, h + 0.02, -w + 0.04, w - 0.04, 0.34, 0.92, MUNI_ORG, MUNI_ORG);
      quadOnX(st, h + 0.015, -0.82, 0.82, 0.92, 1.48, DARK);
      for (const z of [1.08, 1.24, 1.40]) st.line([[h + 0.025, -0.78, z], [h + 0.025, 0.78, z]], CHROME, 0.04);
      st.glass([[h + 0.018, -w + 0.14, 1.60], [h + 0.018, w - 0.14, 1.60], [h + 0.018, w - 0.14, 2.42], [h + 0.018, -w + 0.14, 2.42]], [1, 0, 0], GLASSES[st.mode]);
      block(st, h - 0.05, h + 0.20, -w + 0.08, w - 0.08, 2.46, 2.60, DARK);
      for (const s of [-0.72, 0.72]) block(st, 2.5, 2.75, s - 0.10, s + 0.10, 2.58, 2.80, AMBER, shine(AMBER, 0.25));
      for (const s of [-1, 1]) {
        if (st.near([0, s, 0]) > 0.02) st.glass([[2.0, s * (w - 0.04), 1.62], [h - 0.18, s * (w - 0.04), 1.62], [h - 0.18, s * (w - 0.04), 2.38], [2.0, s * (w - 0.04), 2.38]], [0, s, 0], GLASSES[st.mode]);
        st.line([[h - 0.24, s * (w - 0.02), 2.24], [h - 0.18, s * (w + 0.18), 2.16], [h - 0.18, s * (w + 0.18), 1.72]], DARK, 0.08);
        quadOnX(st, h + 0.024, s * 0.88 - 0.18, s * 0.88 + 0.18, 0.56, 0.72, LAMP);
      }
    };
    if (st.near([1, 0, 0]) > 0) { tail(); compactor(); cab(); } else { cab(); compactor(); tail(); }
    for (const ax of [2.85, -1.65, -2.95]) sportWheels(st, ax, w + 0.006, 0.48, [182, 188, 198], true);
    return { half: h, w, lamp: 0.68, stop: 1.2, stopAt: -h, beacon: [h - 1.0, 0, 2.76] };
  },
  plough(st, fair) {
    const w = 1.18;
    st.shade([level(plan(-3.1, 0.2, w, 0.1), 2.26), level(plan(0.2, 2.35, w, 0.2), 2.66)], level(plan(-3.2, 3.3, w, 0.1), 0), fair);
    const hopper = () => {
      block(st, -3.1, 0.2, -w + 0.12, w - 0.12, 0.56, 0.96, DARK);
      loft(st, [level(plan(-2.95, 0.05, 0.52, 0.06), 0.96), level(plan(-3.05, 0.12, w - 0.06, 0.08), 2.26)], () => [206, 174, 96], [190, 198, 208]);
      block(st, -3.38, -2.98, -0.22, 0.22, 0.42, 1.18, [160, 168, 178]);
      st.face([[-3.45, -0.34, 0.38], [-2.95, -0.34, 0.38], [-2.95, 0.34, 0.38], [-3.45, 0.34, 0.38]], [0, 0, 1], [218, 52, 42]);
    };
    const cab = () => {
      block(st, 0.2, 2.35, -w + 0.08, w - 0.08, 0.66, 2.66, MUNI_ORG, shine(MUNI_ORG, 0.14));
      block(st, 0.2, 2.42, -w + 0.06, w - 0.06, 0.42, 0.86, DARK);
      st.glass([[2.36, -w + 0.18, 1.56], [2.36, w - 0.18, 1.56], [2.36, w - 0.18, 2.42], [2.36, -w + 0.18, 2.42]], [1, 0, 0], GLASSES[st.mode]);
      for (const s of [-1, 1]) {
        if (st.near([0, s, 0]) > 0.02) st.glass([[0.65, s * (w - 0.07), 1.58], [2.10, s * (w - 0.07), 1.58], [2.10, s * (w - 0.07), 2.38], [0.65, s * (w - 0.07), 2.38]], [0, s, 0], GLASSES[st.mode]);
        st.line([[2.40, s * 0.72, 2.46], [2.52, s * 0.72, 2.46]], LAMP, 0.14);
      }
      block(st, 1.2, 1.48, -0.14, 0.14, 2.66, 2.94, AMBER, shine(AMBER, 0.3));
    };
    const blade = () => {
      st.line([[2.35, -0.45, 0.62], [3.35, -0.35, 0.54]], DARK, 0.11);
      st.line([[2.35, 0.45, 0.62], [3.22, 0.35, 0.54]], DARK, 0.11);
      const b0 = [3.55, -1.62], b1 = [3.13, 1.62];
      st.face([[b0[0], b0[1], 0.08], [b1[0], b1[1], 0.08], [b1[0] - 0.04, b1[1], 0.22], [b0[0] - 0.04, b0[1], 0.22]], [1, 0.1, 0], DARK);
      st.face([[b0[0] - 0.04, b0[1], 0.22], [b1[0] - 0.04, b1[1], 0.22], [b1[0] - 0.20, b1[1], 1.18], [b0[0] - 0.20, b0[1], 1.18]], [1, 0.1, 0.2], MUNI_ORG);
      st.face([[b0[0] - 0.20, b0[1], 1.18], [b1[0] - 0.20, b1[1], 1.18], [b1[0] - 0.08, b1[1], 1.36], [b0[0] - 0.08, b0[1], 1.36]], [1, 0.1, -0.3], [244, 246, 248]);
      for (const b of [b0, b1]) { st.line([[b[0] - 0.12, b[1], 1.12], [b[0] - 0.12, b[1], 1.72]], [216, 40, 40], 0.075); st.line([[b[0] - 0.12, b[1], 1.30], [b[0] - 0.12, b[1], 1.48]], [244, 246, 248], 0.08); }
    };
    if (st.near([1, 0, 0]) > 0) { hopper(); cab(); blade(); } else { blade(); cab(); hopper(); }
    for (const ax of [1.55, -1.95]) sportWheels(st, ax, w + 0.005, 0.49, [156, 162, 170], true);
    return { half: 3.4, w, lamp: 0.90, stop: 1.0, stopAt: -3.1, beacon: [1.34, 0, 2.94] };
  },
  sweeper(st, fair) {
    const w = 0.86;
    st.shade([level(plan(-2.05, 1.85, w, 0.2), 2.15)], level(plan(-2.05, 1.85, w, 0.2), 0), fair);
    const hopper = () => {
      block(st, -2.05, 0.18, -w, w, 0.56, 2.02, [196, 204, 212], [218, 224, 232]);
      block(st, -2.05, 0.18, -w + 0.04, w - 0.04, 0.40, 0.68, MUNI_ORG);
      for (const s of [-1, 1]) {
        if (st.near([0, s, 0]) <= 0.02) continue;
        st.face([[-1.85, s * (w + 0.012), 1.38], [0.0, s * (w + 0.012), 1.38], [0.0, s * (w + 0.012), 1.66], [-1.85, s * (w + 0.012), 1.66]], [0, s, 0], MUNI_ORG);
        for (let x = -1.65; x < -0.3; x += 0.28) st.line([[x, s * (w + 0.018), 0.90], [x, s * (w + 0.018), 1.24]], [96, 104, 114], 0.06);
      }
    };
    const cab = () => {
      block(st, 0.25, 1.85, -w + 0.04, w - 0.04, 0.36, 1.02, MUNI_ORG, shine(MUNI_ORG, 0.1));
      const c = cabin(st, [0.28, 1.82, w - 0.06, 1.02], [0.36, 1.54, w - 0.10, 2.22], DARK, MUNI_ORG);
      pane(st, c.front.q, c.front.n, 0.06, 0.94, 0.06, 0.92, MUNI_ORG, 0.24, true);
      pane(st, c.rear.q, c.rear.n, 0.12, 0.88, 0.12, 0.88, MUNI_ORG, 0.12, true);
      for (const s of ['left', 'right']) if (st.near([0, s === 'left' ? -1 : 1, 0]) > 0.02) pane(st, c[s].q, c[s].n, 0.08, 0.92, 0.08, 0.92, MUNI_ORG, 0.18, true);
      block(st, 0.82, 1.08, -0.11, 0.11, 2.22, 2.48, AMBER, shine(AMBER, 0.3));
    };
    const arms = () => { for (const s of [-1, 1]) st.line([[1.82, s * 0.42, 0.44], [2.42, s * 0.82, 0.18]], DARK, 0.08); };
    if (st.near([1, 0, 0]) > 0) { hopper(); cab(); arms(); } else { arms(); cab(); hopper(); }
    for (const ax of [1.22, -1.24]) sportWheels(st, ax, w + 0.005, 0.34, [156, 162, 172], true);
    return { half: 1.9, w, lamp: 0.65, stop: 0.85, stopAt: -2.05, beacon: [0.95, 0, 2.48] };
  },
  roadster(st, fair, v) {                                              // Moon-grey Mazda MX-5
    const open = v !== 'closed'; const driver = v === 'driven';
    const L = 4.02, h = L / 2, w = 0.89, belt = 0.86, H = 1.24;
    const rgb = [142, 150, 162], dk = dim(rgb, 0.62), tan = [184, 126, 76], soft = [34, 36, 42];
    const top = (l) => belt - Math.max(0, l - 0.45) * 0.13 - Math.max(0, -1.25 - l) * 0.06;
    const rings = [
      level(plan(-h + 0.12, h - 0.14, w - 0.12, 0.36), 0.16),
      level(plan(-h + 0.01, h - 0.01, w - 0.02, 0.46), 0.32),
      level(plan(-h, h, w + 0.02, 0.50), 0.52),
      level(plan(-h + 0.03, h - 0.08, w + 0.01, 0.50), 0.72),
      level(plan(-h + 0.09, h - 0.24, w - 0.06, 0.48), top),
    ];
    st.shade(open ? [rings[2], rings[4], [[0.16, -0.62, 1.22], [0.16, 0.62, 1.22]]] : [rings[2], rings[4], level(plan(-0.88, 0.12, w - 0.26, 0.14), H + 0.04)], rings[1], fair);
    loft(st, rings, (i, side) => {
      if (i === 0) return (side === 'left' || side === 'right') ? dk : DARK;
      if (i === 1 && side === 'front') return DARK;
      if (i === 2 && (side === 'fr' || side === 'fl')) return LAMP;
      if (i === 2 && (side === 'rr' || side === 'rl')) return TAIL;
      return shine(rgb, i === 3 ? 0.12 : 0.18);
    }, shine(rgb, 0.16));
    quadOnX(st, h + 0.008, -0.50, 0.50, 0.24, 0.46, [24, 26, 32]);
    st.line([[h + 0.015, -0.54, 0.22], [h + 0.015, 0.54, 0.22]], DARK, 0.05);
    quadOnX(st, h + 0.014, -0.22, 0.22, 0.36, 0.45, PLATE);
    for (const s of [-1, 1]) {
      st.line([[h - 0.16, s * 0.62, 0.56], [h - 0.04, s * 0.46, 0.52]], DRL, 0.06);
      quadOnX(st, -h - 0.012, s * 0.56 - 0.12, s * 0.56 + 0.12, 0.54, 0.68, TAIL, -1);
      quadOnX(st, -h - 0.016, s * 0.56 - 0.06, s * 0.56 + 0.06, 0.57, 0.65, [252, 110, 96], -1);
      if (st.near([0, s, 0]) > 0.02) {
        st.line([[0.36, s * (w + 0.024), 0.30], [0.36, s * (w + 0.024), 0.72]], dk, 0.025);
        st.line([[-0.56, s * (w + 0.024), 0.30], [-0.56, s * (w + 0.024), 0.72]], dk, 0.025);
        st.line([[-0.28, s * (w + 0.025), 0.66], [-0.14, s * (w + 0.025), 0.66]], CHROME, 0.032);
      }
      st.line([[0.48, s * (w - 0.06), 0.80], [0.46, s * (w + 0.11), 0.86]], rgb, 0.10);
    }
    for (const lf of [0.32, -0.31]) sportWheels(st, L * lf, w + 0.005, 0.32, [96, 104, 116], true);
    if (open) {
      st.face([[-0.98, -0.66, 0.78], [0.56, -0.66, 0.78], [0.56, 0.66, 0.78], [-0.98, 0.66, 0.78]], [0, 0, 1], [34, 36, 42]);
      const seats = () => {
        block(st, 0.24, 0.56, -0.66, 0.66, 0.76, 0.90, [32, 34, 40], [46, 50, 58]);
        st.face([[0.23, -0.10, 0.90], [0.23, 0.10, 0.90], [0.23, 0.10, 0.99], [0.23, -0.10, 0.99]], [-1, 0, 0], [100, 180, 224]);
        for (const s of [-0.33, 0.33]) {
          block(st, -0.68, -0.28, s - 0.19, s + 0.19, 0.76, 0.92, tan, shine(tan, 0.12));
          block(st, -0.78, -0.60, s - 0.18, s + 0.18, 0.84, 1.12, tan, shine(tan, 0.16));
          st.line([[-0.84, s - 0.11, 0.86], [-0.84, s - 0.06, 1.16], [-0.84, s + 0.06, 1.16], [-0.84, s + 0.11, 0.86]], CHROME, 0.048);
        }
        if (driver) {
          block(st, -0.58, -0.34, -0.46, -0.20, 0.84, 1.12, [34, 52, 78], [46, 68, 98]);
          st.line([[-0.44, -0.33, 1.12], [-0.44, -0.33, 1.20]], [228, 184, 148], 0.18);
          st.line([[-0.46, -0.33, 1.20], [-0.46, -0.33, 1.25]], [76, 52, 34], 0.19);
          st.line([[-0.48, -0.33, 1.11], [-0.70, -0.26, 1.08]], [204, 48, 44], 0.06);
        }
      };
      const glass = () => {
        st.glass([[0.64, -0.72, 0.84], [0.64, 0.72, 0.84], [0.16, 0.62, 1.22], [0.16, -0.62, 1.22]], [0.7, 0, 0.72], [58, 86, 114]);
        st.line([[0.64, -0.72, 0.84], [0.16, -0.62, 1.22], [0.16, 0.62, 1.22], [0.64, 0.72, 0.84]], DARK, 0.055);
      };
      if (st.near([1, 0, 0]) > 0) { seats(); glass(); } else { glass(); seats(); }
    } else {
      const c = cabin(st, [-1.18, 0.62, w - 0.14, belt - 0.02], [-0.88, 0.12, w - 0.26, H + 0.04], soft, [42, 46, 54]);
      pane(st, c.front.q, c.front.n, 0.05, 0.95, 0.06, 0.94, rgb, 0.24, true);
      pane(st, c.rear.q, c.rear.n, 0.20, 0.80, 0.24, 0.78, rgb, 0.14, true);
      for (const s of ['left', 'right']) if (st.near([0, s === 'left' ? -1 : 1, 0]) > 0.01) pane(st, c[s].q, c[s].n, 0.34, 0.92, 0.10, 0.88, rgb, 0.16, true);
      st.line([[0.12, -0.62, H + 0.04], [0.12, 0.62, H + 0.04]], DARK, 0.05);
    }
    return { half: h, w, lamp: 0.56, stop: 0.84, stopAt: -h + 0.3 };
  },
  scooter(st, fair) {                                                  // KYBURZ DXP Swiss Post E-Scooter
    const red = [212, 26, 26], navy = [32, 46, 72], white = [244, 246, 248];
    st.shade([level(plan(-1.04, 0.98, 0.44, 0.1), 1.18), [[0, 0, 1.68]]], level(plan(-1.04, 0.98, 0.44, 0.1), 0), fair);
    const wheel = (x, y, r) => {
      const s = y >= 0 ? 1 : -1;
      const disc = (k, dy = 0) => Array.from({ length: 14 }, (_, i) => { const a = (i / 14) * Math.PI * 2; return [x + Math.cos(a) * r * k, y + dy, r + Math.sin(a) * r * k]; });
      st.face(disc(1.0), [0, s, 0], [32, 35, 42]);
      st.face(disc(0.56, s * 0.01), [0, s, 0], [188, 194, 202]);
    };
    const rear = () => {
      wheel(-0.56, -0.44, 0.24);
      block(st, -1.04, -0.20, -0.44, 0.44, 0.40, 1.18, POST_YEL, shine(POST_YEL, 0.16));
      for (const s of [-1, 1]) {
        if (st.near([0, s, 0]) <= 0.01) continue;
        st.face([[-1.00, s * 0.452, 0.70], [-0.24, s * 0.452, 0.70], [-0.24, s * 0.452, 0.84], [-1.00, s * 0.452, 0.84]], [0, s, 0], red);
        st.face([[-1.00, s * 0.452, 0.58], [-0.24, s * 0.452, 0.58], [-0.24, s * 0.452, 0.68], [-1.00, s * 0.452, 0.68]], [0, s, 0], [34, 36, 42]);
      }
      quadOnX(st, -1.05, -0.42, 0.42, 0.70, 0.84, red, -1);
      wheel(-0.56, 0.44, 0.24);
    };
    const rider = () => {
      block(st, -0.84, 0.62, -0.42, 0.42, 0.22, 0.40, DARK);
      block(st, -0.16, 0.24, -0.18, 0.18, 0.42, 0.88, navy, navy);
      block(st, -0.18, 0.18, -0.22, 0.22, 0.88, 1.38, POST_YEL, shine(POST_YEL, 0.12));
      block(st, -0.19, 0.19, -0.225, 0.225, 0.88, 1.06, navy);
      st.line([[0.06, -0.22, 1.28], [0.42, -0.28, 1.10]], navy, 0.10);
      st.line([[0.06, 0.22, 1.28], [0.42, 0.28, 1.10]], navy, 0.10);
      st.line([[0.02, 0, 1.48], [0.02, 0, 1.56]], [232, 190, 152], 0.22);
      st.line([[0.0, 0, 1.56], [0.0, 0, 1.68]], white, 0.26);
      st.line([[0.06, 0, 1.62], [0.14, 0, 1.62]], POST_YEL, 0.18);
    };
    const front = () => {
      wheel(0.86, 0, 0.24);
      block(st, 0.32, 0.88, -0.32, 0.32, 0.36, 0.92, POST_YEL, shine(POST_YEL, 0.14));
      st.line([[0.86, 0, 0.24], [0.56, 0, 1.04]], DARK, 0.07);
      st.face([[0.64, -0.14, 0.48], [1.06, -0.14, 0.44], [1.06, 0.14, 0.44], [0.64, 0.14, 0.48]], [0.2, 0, 1], DARK);
      quadOnX(st, 0.90, -0.14, 0.14, 0.72, 0.88, LAMP);
      block(st, 0.62, 0.98, -0.34, 0.34, 0.90, 1.18, [222, 182, 22], POST_YEL);
      st.line([[0.44, -0.36, 1.08], [0.44, 0.36, 1.08]], DARK, 0.055);
      st.glass([[0.58, -0.34, 1.02], [0.58, 0.34, 1.02], [0.42, 0.30, 1.56], [0.42, -0.30, 1.56]], [0.85, 0, 0.5], [140, 186, 218]);
      st.line([[0.42, -0.30, 1.56], [0.42, 0.30, 1.56]], DARK, 0.04);
    };
    if (st.near([1, 0, 0]) > 0) { rear(); rider(); front(); } else { front(); rider(); rear(); }
    return { half: 0.98, w: 0.34, lamp: 0.80, stop: 0.65, stopAt: -1.04 };
  },
};
const SIZE = { car: [2.7, 2.1], van: [2.9, 2.6], lorry: [5.3, 3.6], bus: [6.3, 3.6], busFront: [5.5, 3.6], busRear: [4.0, 3.6], coach: [6.0, 3.9], refuse: [4.5, 3.4], plough: [4.2, 3.1], sweeper: [2.6, 2.6], roadster: [2.2, 1.5], scooter: [1.3, 1.9] };

const kept = new Map();
let exact = true;                      // the picture handed out last is the one asked for, no stand-in
/** The picture of a vehicle in one direction. While there is no time to paint it: a neighbouring direction, another light, or null. */
export function vehicle(kind, variant, index, mode, fair, must = false) {
  const keyOf = (i, light = mode, sun = fair) => `${kind}:${variant}:${(i + HEADINGS) % HEADINGS}:${light}:${sun ? 1 : 0}`;
  const key = keyOf(index);
  let s = kept.get(key);
  exact = !!s;
  if (s) return s;
  s = inTime(() => {
    const [reach, height] = SIZE[kind];
    const st = makeStage({ reach: reach + 1.4, height }, (index / HEADINGS) * Math.PI * 2, mode);
    const info = BUILD[kind](st, fair, variant);
    return Object.assign(st.done(), info);
  }, must);
  if (!s) {
    for (let d = 1; d <= 6; d++) {
      s = kept.get(keyOf(index + d)) || kept.get(keyOf(index - d));
      if (s) return s;
    }
    for (const light of ['day', 'sunset', 'night']) {                 // the light has just changed
      s = kept.get(keyOf(index, light, true)) || kept.get(keyOf(index, light, false));
      if (s) return s;
    }
    return null;
  }
  if (kept.size > 1400) kept.delete(kept.keys().next().value);
  kept.set(key, s);
  exact = true;
  return s;
}

const colour = (rgb, mode, d = 0.7) => `rgb(${rgb.map((v, i) => Math.min(255, Math.round(v * (LIGHT[mode].amb[i] + LIGHT[mode].sun[i] * d)))).join(',')})`;

function spot(g, p, r, rgb, a = 1) {
  g.fillStyle = `rgba(${rgb},${a})`;
  g.beginPath();
  g.arc(p[0], p[1], Math.max(0.6, r), 0, 6.2832);
  g.fill();
}

/** Light on the road, drawn before the vehicle. */
function lightsBelow(g, f, s, mode, o) {
  const dusk = night(mode) || mode === 'sunset';
  const wet = o.wetness || 0;
  if (o.front !== false && o.lit !== false && (dusk || wet > 0.45)) beam(g, f, s.half, (3.2 + 4.6 * o.dim) * (o.long || 1), s.w, '255,240,190', (night(mode) ? 0.40 : (dusk ? 0.16 : 0.12)) * o.dim);
  if (o.rear !== false && o.lit !== false && (dusk || o.braking)) beam(g, f, -s.half, -(o.braking ? 2.6 : 1.9), s.w, '255,44,36', o.braking ? (night(mode) ? 0.42 : 0.20) : (night(mode) ? 0.22 : 0.09));
}

/** Lamps, brake lights and indicators, drawn on the vehicle. */
function lightsAbove(g, f, s, mode, o, tSec) {
  const dusk = night(mode) || mode === 'sunset';
  const frontSeen = f.s > 0.06; const rearSeen = f.s < -0.06;
  const y = s.w * 0.70;
  if (frontSeen && o.front !== false && o.lit !== false && (dusk || (o.wetness || 0) > 0.45)) for (const w of [-y, y]) { const p = f.at(s.half - 0.04, w, s.lamp); spot(g, p, 0.42 * f.k, '255,244,206', 0.26); spot(g, p, 0.17 * f.k, '255,252,236'); }
  if (rearSeen && o.rear !== false) {
    if (o.braking || (dusk && o.lit !== false)) for (const w of [-y, y]) { const p = f.at(-s.half + 0.03, w, s.lamp); spot(g, p, (o.braking ? 0.46 : 0.34) * f.k, '255,40,34', o.braking ? 0.34 : 0.22); spot(g, p, (o.braking ? 0.18 : 0.13) * f.k, o.braking ? '255,74,60' : '236,40,36'); }
    if (o.braking) { const p = f.at(s.stopAt, 0, s.stop); spot(g, p, 0.11 * f.k, '255,74,60'); }
    if (o.reversing) for (const w of [-y * 0.72, y * 0.72]) { const p = f.at(-s.half + 0.03, w, s.lamp); spot(g, p, 0.3 * f.k, '255,255,250', 0.35); spot(g, p, 0.12 * f.k, '255,255,250'); }
  }
  if (o.blinker && o.blinker !== 'none' && Math.floor(tSec * 2.8) % 2 === 0) {
    for (const w of (o.blinker === 'hazard' ? [-1, 1] : (o.blinker === 'right' ? [1] : [-1]))) {
      const sideSeen = w * f.c > 0;
      const dots = [];
      if (o.front !== false && (frontSeen || sideSeen)) dots.push(s.half - 0.16);
      if (o.rear !== false && (rearSeen || sideSeen)) dots.push(-s.half + 0.16);
      for (const l of dots) { const p = f.at(l, w * (s.w - 0.03), s.lamp + 0.04); if (dusk) spot(g, p, 0.36 * f.k, '255,166,20', 0.3); spot(g, p, 0.13 * f.k, '255,172,28'); }
    }
  }
}

/** Fine spray behind the wheels on a wet road. */
function spray(g, f, s, mode, tSec, wet, seed) {
  for (let i = 0; i < 3; i++) {
    const a = (((tSec * 1.9 + seed * 0.41 + i / 3) % 1) + 1) % 1;
    for (const w of [-0.7, 0.7]) spot(g, f.at(-s.half - 0.1 - a * 1.3, w * s.w, 0.15 + a * 0.35), (0.14 + a * 0.26) * f.k, night(mode) ? '150,172,206' : '222,234,246', (1 - a) * wet * 0.24);
  }
}

const seen = (f, cam, r) => !(f.ox < -r || f.ox > cam.width + r || f.oy < -r || f.oy > cam.height + r);

function place(cam, pos, wScale) {
  const [gx, gy] = onGround(pos.tx, pos.ty);
  return frameOf(cam, pos.wx, pos.wy, indexOf(gx, gy, HEADINGS), wScale, 1, HEADINGS);
}

const options = (signals, dim = 1) => ({
  lit: !(signals && signals.parked), reversing: !!(signals && signals.reversing),
  braking: !!(signals && signals.braking), blinker: (signals && signals.blinker) || 'none', wetness: signals && Number.isFinite(signals.wetness) ? signals.wetness : 0,
  dim: Math.max(0.25, Math.min(1, signals && typeof signals.headlightDim === 'number' ? signals.headlightDim : dim)),
});

function drawVehicle(g, cam, pos, wScale, mode, kind, variant, signals, tSec, extra = {}) {
  const [gx, gy] = onGround(pos.tx, pos.ty);
  const index = indexOf(gx, gy, HEADINGS);
  const f = frameOf(cam, pos.wx, pos.wy, index, wScale, 1, HEADINGS);
  if (!seen(f, cam, 9 * f.k + 20)) return null;
  const tiny = f.k < 2.4;                                              // a few pixels from afar: fewer directions and one body for most cars
  const lodVar = tiny && kind === 'car' ? (['suv', 'offroad', 'pickup'].includes(variant[0]) ? ['suv', variant[1], ''] : ['hatch', variant[1], '']) : variant;
  const s = vehicle(kind, lodVar, f.k < 1.5 ? (index & ~7) : tiny ? (index & ~1) : index, mode, !(signals && signals.overcast));
  if (!s) return null;
  const o = { ...options(signals), ...extra };
  if (!tiny || mode !== 'day') lightsBelow(g, f, s, mode, o);
  blit(g, s, f);
  if (tiny && mode === 'day') return { f, s, o };
  lightsAbove(g, f, s, mode, o, tSec);
  if (o.wetness > 0.35 && !o.braking && o.lit && !(signals && (signals.isDwelling || signals.speedKmh < 8)) && !extra.parked) spray(g, f, s, mode, tSec, o.wetness, extra.seed || 0);
  return { f, s, o };
}

/** Which vehicle a colour number stands for. */
export function carOf(colorIdx) {
  const c = Math.abs(colorIdx || 0);
  if (c % 29 === 17) return ['van', Math.floor(c / 29) % 2 === 1 ? 'ambulance' : 'fire'];
  if (c % 11 === 4) return ['van', 'post'];
  if (c % 13 === 7) return ['van', 'gold'];
  if (c % 17 === 9) return ['van', 'orange'];
  if (c % 19 === 11) return ['van', 'coop'];
  if (c % 15 === 3) return ['van', c % 2 === 0 ? 'camper' : 'camperBlue'];
  if (c % 97 === 41) return ['car', ['polizei', 1, '']];
  if (c % 47 === 12) return ['car', ['taxi', c % 2 ? 15 : 4, '']];
  if (c % 43 === 8) return ['car', ['classic', c % PAINT.length, '']];
  if (c % 37 === 5) return ['car', ['pickup', c % PAINT.length, '']];
  if (c % 31 === 9) return ['car', ['cabrio', c % PAINT.length, '']];
  if (c % 23 === 6) return ['car', ['offroad', c % PAINT.length, '']];
  if (c % 19 === 3) return ['car', ['coupe', c % PAINT.length, '']];
  if (c % 17 === 4) return ['car', ['ev', c % PAINT.length, '']];
  const shape = c % 7 === 5 ? 'suv' : c % 7 === 2 ? 'city' : c % 13 === 1 ? 'mpv' : ['estate', 'hatch', 'sedan'][c % 3];
  const extra = shape === 'city' ? (c % 2 ? 'black' : '') : c % 9 === 2 && (shape === 'estate' || shape === 'suv') ? 'box' : c % 5 === 1 && shape !== 'sedan' ? 'sky' : '';
  return ['car', [shape, c % PAINT.length, extra]];
}

/** Car or delivery van. Gives back whether this picture may be kept for a car that stands there parked. */
export function drawCar(g, cam, pos, colorIdx, wScale, mode, tSec = 0, signals = null) {
  const [kind, variant] = carOf(colorIdx);
  const d = drawVehicle(g, cam, pos, wScale, mode, kind, variant, signals, tSec, { seed: colorIdx });
  if (d && d.s.bar) {
    const on = Math.floor(tSec * 6 + colorIdx) % 2 ? 1 : -1;
    const p = d.f.at(d.s.bar[0], on * d.s.bar[1], d.s.bar[2]);
    spot(g, p, 0.62 * d.f.k, '70,170,255', night(mode) ? 0.42 : 0.24);
    spot(g, p, 0.17 * d.f.k, '150,214,255');
  }
  return exact && !!d && !d.s.bar;
}

export function drawLorry(g, cam, pos, colorIdx, wScale, mode, tSec = 0, signals = null) {
  drawVehicle(g, cam, pos, wScale, mode, 'lorry', Math.abs(colorIdx || 0) % LORRIES.length, signals, tSec, { seed: colorIdx, long: 1.2 });
}

/** Open doors: light from inside, on the pavement at night. */
function openDoors(g, f, mode, doors) {
  if (f.c <= 0.02) return;                                             // the doors are on the right, turned away
  for (const d of doors) {
    const q = [f.at(d - 0.6, 1.29, 0.42), f.at(d + 0.6, 1.29, 0.42), f.at(d + 0.6, 1.27, 2.5), f.at(d - 0.6, 1.27, 2.5)];
    g.fillStyle = mode === 'day' ? 'rgb(232,222,196)' : 'rgb(255,232,168)';
    g.beginPath(); g.moveTo(...q[0]); g.lineTo(...q[1]); g.lineTo(...q[2]); g.lineTo(...q[3]); g.fill();
    if (mode !== 'day') { const a = [f.at(d - 0.65, 1.35), f.at(d + 0.65, 1.35), f.at(d + 1.0, 2.7), f.at(d - 1.0, 2.7)]; g.fillStyle = `rgba(255,222,140,${night(mode) ? 0.30 : 0.16})`; g.beginPath(); g.moveTo(...a[0]); g.lineTo(...a[1]); g.lineTo(...a[2]); g.lineTo(...a[3]); g.fill(); }
  }
}

export function drawBus(g, cam, pos, wScale, mode, tSec = 0, speedRatio = 1, isDwelling = false, signals = null) {
  const d = drawVehicle(g, cam, pos, wScale, mode, 'bus', 0, signals, tSec, { braking: isDwelling || speedRatio < 0.45 || !!(signals && signals.braking), blinker: (signals && signals.blinker) || (isDwelling ? 'hazard' : 'none'), long: 1.2, parked: isDwelling });
  if (d && isDwelling) openDoors(g, d.f, mode, [4.75, 0.35, -4.4]);
}

/** Articulated bus: two bodies and the bellows between them. */
export function drawArticulatedBus(g, cam, rear, midRear, midFront, front, wScale, mode, tSec = 0, speedRatio = 1, isDwelling = false, signals = null) {
  const body = (a, b) => ({ wx: (a.wx + b.wx) / 2, wy: (a.wy + b.wy) / 2, tx: b.wx - a.wx, ty: b.wy - a.wy });
  const pf = body(midFront, front); const pr = body(rear, midRear);
  const ff = place(cam, pf, wScale); const fr = place(cam, pr, wScale);
  if (!seen(ff, cam, 16 * ff.k + 20)) return;
  const fair = !(signals && signals.overcast);
  const index = (p) => indexOf(...onGround(p.tx, p.ty), HEADINGS);
  const sf = vehicle('busFront', 0, index(pf), mode, fair, true); const sr = vehicle('busRear', 0, index(pr), mode, fair, true);
  const o = { ...options(signals), braking: isDwelling || speedRatio < 0.45 || !!(signals && signals.braking), blinker: (signals && signals.blinker) || (isDwelling ? 'hazard' : 'none'), long: 1.2 };
  lightsBelow(g, ff, sf, mode, { ...o, rear: false }); lightsBelow(g, fr, sr, mode, { ...o, front: false });
  const drawFront = () => { blit(g, sf, ff); lightsAbove(g, ff, sf, mode, { ...o, rear: false }, tSec); if (isDwelling) openDoors(g, ff, mode, [3.95, -0.4]); };
  const drawRear = () => { blit(g, sr, fr); lightsAbove(g, fr, sr, mode, { ...o, front: false }, tSec); if (isDwelling) openDoors(g, fr, mode, [1.0]); if (o.wetness > 0.35 && !o.braking) spray(g, fr, sr, mode, tSec, o.wetness, 1); };
  const bellows = () => {
    const s = ff.c >= 0 ? 1 : -1; const w = 1.12; const z0 = 0.5; const z1 = 2.9;
    const a = (z, y) => ff.at(-5.08, y, z); const b = (z, y) => fr.at(3.58, y, z);
    const quad = (p, css) => { g.fillStyle = css; g.beginPath(); g.moveTo(...p[0]); g.lineTo(...p[1]); g.lineTo(...p[2]); g.lineTo(...p[3]); g.fill(); };
    quad([a(z0, s * w), b(z0, s * w), b(z1, s * w), a(z1, s * w)], colour([56, 62, 72], mode, 0.5));
    quad([a(z1, -w), b(z1, -w), b(z1, w), a(z1, w)], colour([84, 92, 104], mode, 0.7));
    g.strokeStyle = colour([112, 120, 134], mode, 0.7);
    g.lineWidth = Math.max(0.5, 0.05 * ff.k);
    for (const t of [0.16, 0.33, 0.50, 0.67, 0.84]) {
      const m = (p, q) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      const p0 = m(a(z0, s * w), b(z0, s * w)); const p1 = m(a(z1, s * w), b(z1, s * w)); const p2 = m(a(z1, -s * w), b(z1, -s * w));
      g.beginPath(); g.moveTo(...p0); g.lineTo(...p1); g.lineTo(...p2); g.stroke();
    }
  };
  if (fr.oy <= ff.oy) { drawRear(); bellows(); drawFront(); } else { drawFront(); bellows(); drawRear(); }
}

function beacon(g, d, mode, tSec, rate) {
  if (!d || !d.s.beacon) return;
  const p = d.f.at(...d.s.beacon);
  const a = Math.max(0, Math.sin(tSec * rate));
  spot(g, p, 0.16 * d.f.k, a > 0 ? '255,196,60' : '190,96,20');
  if (a > 0) spot(g, p, 0.75 * d.f.k, '255,180,40', a * (mode === 'day' ? 0.22 : 0.42));
}

/** Snow plough with salt spreader; snow flies off to the right of the blade. */
export function drawPlough(g, cam, pos, wScale, mode, tSec) {
  const d = drawVehicle(g, cam, pos, wScale, mode, 'plough', 0, null, tSec);
  if (!d) return;
  const { f } = d;
  for (let i = 0; i < 9; i++) {
    const a = (((tSec * 1.5 + i / 9) % 1) + 1) % 1;
    spot(g, f.at(2.75 - a * 1.4, 1.35 + a * 1.9, 0.25 + 1.3 * a * (1 - a) * 2), (0.12 + 0.30 * a) * f.k, night(mode) ? '176,194,226' : '250,252,255', (1 - a) * 0.75);
  }
  beacon(g, d, mode, tSec, 12.5);
}

export function drawRefuseLorry(g, cam, pos, wScale, mode, tSec, dwelling) {
  beacon(g, drawVehicle(g, cam, pos, wScale, mode, 'refuse', 0, null, tSec, { blinker: dwelling ? 'hazard' : 'none', braking: !!dwelling }), mode, tSec, 10);
}

/** Street sweeper with two turning brushes. */
export function drawSweeper(g, cam, pos, wScale, mode, tSec) {
  const f = place(cam, pos, wScale);
  const brush = (y) => {
    const c = f.at(1.5, y, 0.05); const r = 0.42 * f.k;
    g.fillStyle = colour([92, 104, 120], mode); g.beginPath(); g.ellipse(c[0], c[1], r, r * 0.5, 0, 0, 7); g.fill();
    g.strokeStyle = colour([214, 220, 228], mode); g.lineWidth = Math.max(0.5, 0.06 * f.k);
    g.beginPath();
    for (let i = 0; i < 6; i++) { const a = tSec * 7.5 + (i / 6) * 6.2832; g.moveTo(...c); g.lineTo(c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r * 0.5); }
    g.stroke();
  };
  const near = f.c >= 0 ? 1 : -1;
  brush(-near * 0.72);
  if (f.s < 0) brush(near * 0.72);
  const d = drawVehicle(g, cam, pos, wScale, mode, 'sweeper', 0, null, tSec);
  if (f.s >= 0) brush(near * 0.72);
  beacon(g, d, mode, tSec, 9);
}

export function drawCoach(g, cam, pos, wScale, mode, tSec, dwelling) {
  drawVehicle(g, cam, pos, wScale, mode, 'coach', 0, null, tSec, { blinker: dwelling ? 'hazard' : 'none', braking: !!dwelling, long: 1.2 });
}

export function drawPostScooter(g, cam, pos, wScale, mode, tSec = 0, signals = null) {
  drawVehicle(g, cam, pos, wScale, mode, 'scooter', 0, signals, tSec);
}

/** The moon-grey roadster. opts: { topDown, lightsOn, isDriving, braking }. */
export function drawRoadster(g, cam, pos, wScale, mode, opts = {}) {
  const open = opts.topDown !== false;
  drawVehicle(g, cam, pos, wScale, mode, 'roadster', open ? (opts.isDriving ? 'driven' : 'open') : 'closed', { braking: !!opts.braking, overcast: !!opts.overcast }, 0, { lit: !!opts.lightsOn, parked: true });
}

const JERSEYS = [[217, 56, 46], [38, 98, 214], [234, 179, 8], [16, 148, 136], [234, 88, 12], [30, 160, 82]];
const HELMETS = [[244, 247, 250], [238, 68, 68], [250, 204, 24], [60, 184, 240], [244, 247, 250], [250, 146, 60]];
const TOWN_FRAMES = [[38, 82, 68], [40, 56, 86], [70, 74, 84], [116, 38, 46], [108, 132, 152], [218, 214, 200]];
const SPORT_FRAMES = [[44, 48, 56], [204, 38, 38], [238, 242, 246], [34, 92, 198]];
const TOWN_COATS = [[64, 94, 118], [138, 92, 58], [76, 108, 84], [164, 70, 62], [86, 88, 102], [194, 156, 78]];
const TOWN_PANTS = [[40, 48, 62], [58, 64, 72], [72, 66, 54], [48, 58, 76], [42, 42, 48], [62, 72, 62]];
const TOWN_HAIR = [[58, 44, 34], [122, 84, 48], [38, 36, 38], [168, 138, 92], [82, 52, 36], [112, 110, 108]];
const TOWN_HELMETS = [[54, 62, 76], [218, 222, 226], [68, 88, 78], [182, 68, 54]];
const PANNIERS = [[74, 78, 86], [124, 78, 44], [48, 62, 78]];

/**
 * Bicycle with its rider; the legs turn with the pedals.
 * Dual style:
 *   - 'town' (default for commuters/citizens): upright Swiss city/trekking bike, fenders, rack, optional pannier,
 *     full-length trousers + jacket + natural hair/cap or matte urban helmet.
 *   - 'sport' (explicit opts.style === 'sport' or opts.jersey): aero road bike, drop bars, jersey + bib shorts + road helmet.
 * opts: { style, jersey, helmet, band, lit, overcast }.
 */
export function drawBicycle(g, cam, pos, colorIdx, wScale, mode, tSec, opts = {}) {
  const [gx, gy] = onGround(pos.tx, pos.ty);
  const f = frameOf(cam, pos.wx, pos.wy, 0, wScale);
  if (!seen(f, cam, 4 * f.k + 20)) return;
  const k = f.k;
  const at = (l, w, z) => [f.ox + (gx * l - gy * w) * k, f.oy + ((gy * l + gx * w) * 0.5 - z * RISE) * k];
  const isSport = opts.style === 'sport' || (opts.style !== 'town' && !!opts.jersey);
  const ci = Math.abs(colorIdx | 0);
  const frameCol = isSport ? SPORT_FRAMES[ci % SPORT_FRAMES.length] : TOWN_FRAMES[ci % TOWN_FRAMES.length];
  const rimCol = isSport ? [62, 66, 74] : [182, 190, 202];
  const jersey = opts.jersey || (isSport ? JERSEYS[ci % JERSEYS.length] : TOWN_COATS[ci % TOWN_COATS.length]);
  const pantsCol = isSport ? [36, 40, 50] : TOWN_PANTS[ci % TOWN_PANTS.length];
  const helmet = opts.helmet || (isSport ? HELMETS[(ci * 3 + 1) % HELMETS.length] : TOWN_HELMETS[ci % TOWN_HELMETS.length]);
  const wearHelmet = isSport || (ci % 2 === 1);
  const line = (pts, rgb, w, d = 0.72) => { g.strokeStyle = colour(rgb, mode, d); g.lineWidth = Math.max(0.65, w * k); g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(...at(...p)) : g.moveTo(...at(...p)))); g.stroke(); };
  const fillPoly = (pts, rgb, d = 0.78) => { g.fillStyle = colour(rgb, mode, d); g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(...at(...p)) : g.moveTo(...at(...p)))); g.closePath(); g.fill(); };
  const lit = opts.lit != null ? opts.lit : mode !== 'day';
  const cap = g.lineCap; const join = g.lineJoin;
  g.lineCap = 'round'; g.lineJoin = 'round';

  // Headlight beam
  if (lit) for (const e of [1, 0.6]) { g.fillStyle = `rgba(255,248,210,${night(mode) ? 0.16 : 0.08})`; g.beginPath(); g.moveTo(...at(0.7, 0, 0.62)); g.lineTo(...at(0.7 + 2.8 * e, 0.68 * e, 0)); g.lineTo(...at(0.7 + 2.8 * e, -0.68 * e, 0)); g.fill(); }

  // Ground shadow
  if (!opts.overcast && !night(mode)) {
    const gnd = (l, z) => { const p = at(l, 0, 0); return [p[0] + z * 0.40 * k, p[1] - z * 0.497 * k]; };
    g.strokeStyle = mode === 'sunset' ? 'rgba(26,18,46,0.24)' : 'rgba(16,22,46,0.28)';
    g.lineWidth = Math.max(1.0, 0.34 * k);
    g.beginPath(); g.moveTo(...gnd(-0.22, 0.90)); g.lineTo(...gnd(isSport ? 0.34 : 0.10, isSport ? 1.50 : 1.62)); g.stroke();
    g.lineWidth = Math.max(0.7, 0.13 * k);
    g.beginPath(); g.moveTo(...gnd(-0.54, 0.08)); g.lineTo(...gnd(0.54, 0.08)); g.lineTo(...gnd(0, 0.88)); g.stroke();
  }
  // Subtle contact AO under tyres
  g.fillStyle = night(mode) ? 'rgba(6,10,20,0.38)' : 'rgba(14,18,30,0.26)';
  for (const wl of [-0.53, 0.53]) {
    const cp = at(wl, 0, 0);
    g.beginPath(); g.ellipse(cp[0], cp[1], 0.36 * k, 0.12 * k, 0, 0, 6.2832); g.fill();
  }

  const a = tSec * (isSport ? 9.6 : 7.4) + ci * 1.7;
  const near = gx >= 0 ? 1 : -1;
  const shoeCol = isSport ? [242, 244, 248] : [34, 32, 36];

  // Rider posture anchors
  const hipPt = isSport ? [-0.18, 0, 0.98] : [-0.20, 0, 0.96];
  const shPt = isSport ? [0.22, 0, 1.35] : [0.02, 0, 1.44];
  const headPt = isSport ? [0.35, 0, 1.52] : [0.09, 0, 1.64];
  const gripL = (s) => (isSport ? [0.49, s * 0.19, 0.96] : [0.34, s * 0.21, 1.07]);

  const drawRiderLeg = (s) => {
    const ph = a + (s > 0 ? 0 : Math.PI);
    const foot = [0.02 + Math.cos(ph) * 0.17, s * 0.11, 0.30 + Math.sin(ph) * 0.17];
    const hip = [hipPt[0], s * 0.085, hipPt[2]];
    const knee = [(foot[0] + hip[0]) * 0.5 + (isSport ? 0.22 : 0.20), s * 0.105, (foot[2] + hip[2]) * 0.5 + 0.08];
    const shade = s === near ? 0.85 : 0.58;
    if (isSport) {
      line([hip, knee], pantsCol, 0.165, shade);
      line([knee, foot], [228, 182, 148], 0.11, shade);
    } else {
      // Full-length everyday trousers
      line([hip, knee], pantsCol, 0.165, shade);
      line([knee, foot], pantsCol, 0.13, shade * 0.95);
    }
    line([[foot[0] - 0.04, foot[1], foot[2]], [foot[0] + 0.15, foot[1], foot[2] - 0.02]], shoeCol, 0.095, s === near ? 0.9 : 0.65);
  };

  const drawRiderArm = (s) => {
    const grip = gripL(s);
    const sh = [shPt[0], s * 0.15, shPt[2] - 0.04];
    const elb = isSport
      ? [0.34, s * 0.20, 1.14]
      : [0.16, s * 0.22, 1.18];
    const d = s === near ? 0.92 : 0.62;
    line([sh, elb, grip], jersey, 0.115, d);
    const hp = at(...grip);
    g.fillStyle = colour([232, 188, 152], mode, d);
    g.beginPath(); g.arc(hp[0], hp[1], Math.max(0.6, 0.055 * k), 0, 6.2832); g.fill();
  };

  // Far-side leg & far-side arm (behind frame/torso)
  drawRiderLeg(-near);
  drawRiderArm(-near);

  // Far-side pannier bag on town bikes
  if (!isSport && ci % 2 === 0 && near < 0) {
    fillPoly([[-0.66, 0.15, 0.72], [-0.30, 0.15, 0.72], [-0.30, 0.15, 0.42], [-0.66, 0.15, 0.42]], PANNIERS[ci % PANNIERS.length], 0.65);
  }

  // Wheels: dark tyres, alloy rims, rotating spokes, hubs
  for (const l of [-0.53, 0.53]) {
    const wheel = Array.from({ length: 17 }, (_, i) => { const b = (i / 16) * Math.PI * 2; return [l + Math.cos(b) * 0.33, 0, 0.34 + Math.sin(b) * 0.33]; });
    const rim = Array.from({ length: 17 }, (_, i) => { const b = (i / 16) * Math.PI * 2; return [l + Math.cos(b) * 0.285, 0, 0.34 + Math.sin(b) * 0.285]; });
    line(wheel, [32, 36, 44], 0.068, 0.8);
    line(rim, rimCol, 0.028, 0.9);
    if (k > 4.5) {
      for (let sp = 0; sp < 3; sp++) {
        const ang = -a + sp * (Math.PI / 3);
        line([[l + Math.cos(ang) * 0.27, 0, 0.34 + Math.sin(ang) * 0.27], [l - Math.cos(ang) * 0.27, 0, 0.34 - Math.sin(ang) * 0.27]], [168, 176, 188], 0.018, 0.8);
      }
    }
    const hub = at(l, 0, 0.34);
    g.fillStyle = colour([196, 202, 210], mode, 0.9);
    g.beginPath(); g.arc(hub[0], hub[1], Math.max(0.55, 0.042 * k), 0, 6.2832); g.fill();

    // City mudguards / fenders hugging upper half of tyres
    if (!isSport) {
      const a0 = l < 0 ? 0.15 : 0.45;
      const a1 = l < 0 ? 2.75 : 2.35;
      const fender = Array.from({ length: 10 }, (_, i) => {
        const b = a0 + (i / 9) * (a1 - a0);
        return [l + Math.cos(b) * 0.365, 0, 0.34 + Math.sin(b) * 0.365];
      });
      line(fender, [48, 52, 60], 0.045, 0.78);
    }
  }

  // Rear rack on town bikes
  if (!isSport) {
    line([[-0.70, 0, 0.74], [-0.22, 0, 0.74]], [64, 68, 76], 0.042, 0.8);
    line([[-0.53, 0, 0.34], [-0.66, 0, 0.74]], [64, 68, 76], 0.032, 0.75);
  }

  // Bicycle frame (diamond road / step-through or classic city trekking)
  const stepThrough = !isSport && ci % 3 === 1;
  line([[-0.53, 0, 0.34], [-0.16, 0, 0.84]], frameCol, 0.052, 0.88);
  line([[-0.53, 0, 0.34], [0.02, 0, 0.30]], frameCol, 0.046, 0.82);
  line([[0.02, 0, 0.30], [-0.16, 0, 0.86]], frameCol, 0.056, 0.88);
  line([[0.02, 0, 0.30], [0.40, 0, 0.80]], frameCol, 0.056, 0.90);
  if (stepThrough) {
    line([[-0.10, 0, 0.62], [0.40, 0, 0.78]], frameCol, 0.048, 0.90);
  } else {
    line([[-0.16, 0, 0.84], [0.40, 0, 0.86]], frameCol, 0.050, 0.92);
  }
  // Fork & head tube
  line([[0.53, 0, 0.34], [0.39, 0, 0.94]], frameCol, 0.050, 0.90);
  // Chainring & crank
  const cr = at(0.02, near * 0.05, 0.30);
  g.fillStyle = colour([124, 130, 140], mode, 0.85);
  g.beginPath(); g.arc(cr[0], cr[1], Math.max(0.6, 0.085 * k), 0, 6.2832); g.fill();
  // Saddle
  line([[-0.28, 0, 0.92], [-0.08, 0, 0.92]], [36, 36, 42], 0.075, 0.78);
  line([[-0.16, 0, 0.84], [-0.18, 0, 0.92]], [164, 170, 180], 0.042, 0.85);

  // Handlebars (dropped aero vs swept-back upright city bars)
  if (isSport) {
    line([[0.39, 0, 0.94], [0.48, 0, 0.98]], [56, 60, 68], 0.044, 0.88);
    line([[0.48, -0.19, 0.96], [0.48, 0.19, 0.96]], [46, 50, 58], 0.042, 0.88);
    line([[0.48, near * 0.19, 0.96], [0.54, near * 0.19, 0.86], [0.44, near * 0.19, 0.80]], [40, 44, 52], 0.040, 0.85);
  } else {
    line([[0.39, 0, 0.94], [0.39, 0, 1.10]], [164, 170, 180], 0.044, 0.88);
    line([[0.34, -0.21, 1.07], [0.42, -0.06, 1.10], [0.42, 0.06, 1.10], [0.34, 0.21, 1.07]], [52, 56, 64], 0.046, 0.86);
  }

  // Near-side pannier on town bikes
  if (!isSport && ci % 2 === 0 && near > 0) {
    fillPoly([[-0.66, near * 0.14, 0.72], [-0.30, near * 0.14, 0.72], [-0.30, near * 0.14, 0.42], [-0.66, near * 0.14, 0.42]], PANNIERS[ci % PANNIERS.length], 0.88);
    line([[-0.66, near * 0.14, 0.65], [-0.30, near * 0.14, 0.65]], [210, 214, 220], 0.025, 0.95);
  }

  // Near-side leg
  drawRiderLeg(near);

  // Shaded 3D sculpted torso (wider shoulders, slim waist/hips, clipped stripe — no pill capsule!)
  const torsoPts = (hipOff, shOff, zH, zS) => [
    [hipPt[0] - hipOff, -near * 0.02, zH],
    [hipPt[0] + hipOff, near * 0.03, zH],
    [shPt[0] + shOff, near * 0.05, zS],
    [shPt[0] - shOff, -near * 0.04, zS],
  ];
  const hRad = isSport ? 0.13 : 0.155;
  const sRad = isSport ? 0.155 : 0.185;
  // Back/shaded silhouette
  fillPoly(torsoPts(hRad, sRad, hipPt[2] - 0.02, shPt[2] + 0.05), jersey.map((v) => v * 0.78), 0.74);
  // Lit front/upper panel for crisp cel-shaded depth
  fillPoly([
    [hipPt[0] - hRad * 0.15, near * 0.03, hipPt[2] - 0.01],
    [hipPt[0] + hRad, near * 0.04, hipPt[2] - 0.01],
    [shPt[0] + sRad, near * 0.06, shPt[2] + 0.04],
    [shPt[0] - sRad * 0.22, near * 0.05, shPt[2] + 0.04],
  ], jersey, 1.0);
  // Crisp horizontal chest stripe wrapped cleanly across torso on sport jerseys
  if (opts.band) {
    const lerpz = (t) => [
      hipPt[0] + (shPt[0] - hipPt[0]) * t,
      hipPt[2] + (shPt[2] - hipPt[2]) * t,
    ];
    const [b0l, b0z] = lerpz(0.42);
    const [b1l, b1z] = lerpz(0.62);
    const w0 = hRad + (sRad - hRad) * 0.42;
    const w1 = hRad + (sRad - hRad) * 0.62;
    fillPoly([
      [b0l - w0, -near * 0.02, b0z],
      [b0l + w0, near * 0.04, b0z],
      [b1l + w1, near * 0.05, b1z],
      [b1l - w1, -near * 0.02, b1z],
    ], opts.band, 0.98);
  }
  // Subtle rounded collar / scarf accent on upright town rider & jacket hem
  if (!isSport) {
    const sc = ci % 3 === 2 ? [196, 62, 54] : [224, 220, 212];
    line([[shPt[0] - 0.07, -0.04, shPt[2] + 0.07], [shPt[0] + 0.07, 0.06, shPt[2] + 0.07]], sc, 0.11, 0.96);
    line([[hipPt[0] - hRad * 0.9, near * 0.03, hipPt[2] - 0.02], [hipPt[0] + hRad * 0.9, near * 0.03, hipPt[2] - 0.02]], jersey.map((v) => v * 0.62), 0.06, 0.80);
  }

  // Near-side arm gripping handlebar
  drawRiderArm(near);

  // Head + clean helmet OR natural hair (NO vertical stripe across face!)
  const h = at(...headPt);
  g.fillStyle = colour([232, 188, 152], mode, 0.9);
  g.beginPath(); g.arc(h[0], h[1], 0.128 * k, 0, 6.2832); g.fill();
  if (wearHelmet) {
    g.fillStyle = colour(helmet, mode, 1.0);
    g.beginPath();
    g.ellipse(h[0], h[1] - 0.048 * k, (isSport ? 0.168 : 0.158) * k, 0.122 * k, 0, Math.PI, 6.2832);
    g.fill();
    // Subtle dark shell rim/visor pointing forward
    g.strokeStyle = colour(helmet.map((v) => v * 0.66), mode, 0.92);
    g.lineWidth = Math.max(0.5, 0.032 * k);
    g.beginPath();
    g.moveTo(h[0] - gx * 0.14 * k, h[1] - 0.048 * k);
    g.lineTo(h[0] + gx * (isSport ? 0.19 : 0.18) * k, h[1] - 0.042 * k);
    g.stroke();
    // Side ear/jaw chin strap offset BACK away from nose/face!
    if (Math.abs(gx) > 0.35) {
      g.strokeStyle = colour([42, 46, 54], mode, 0.78);
      g.lineWidth = Math.max(0.45, 0.018 * k);
      g.beginPath();
      g.moveTo(h[0] - gx * 0.08 * k, h[1] - 0.03 * k);
      g.lineTo(h[0] - gx * 0.03 * k, h[1] + 0.095 * k);
      g.stroke();
    }
    // Aero vent slash highlight on sport helmets
    if (isSport && k > 8) {
      g.strokeStyle = colour(helmet.map((v) => v * 0.62), mode, 0.85);
      g.lineWidth = Math.max(0.5, 0.022 * k);
      g.beginPath();
      g.moveTo(h[0] - gx * 0.06 * k, h[1] - 0.115 * k);
      g.lineTo(h[0] + gx * 0.05 * k, h[1] - 0.125 * k);
      g.stroke();
    }
  } else {
    g.fillStyle = colour(TOWN_HAIR[ci % TOWN_HAIR.length], mode, 0.95);
    g.beginPath();
    g.arc(h[0] - gx * 0.03 * k, h[1] - 0.038 * k, 0.138 * k, Math.PI * 0.86, Math.PI * 2.14);
    g.fill();
  }

  // Front & rear bicycle lights
  if (lit) {
    if (gy > -0.2) { const p = at(0.55, 0, 0.96); spot(g, p, 0.22 * k, '255,250,220', 0.35); spot(g, p, 0.07 * k, '255,254,240'); }
    if (gy < 0.2 && Math.floor(tSec * 4 + ci * 1.3) % 2 === 0) { const p = at(-0.62, 0, 0.74); spot(g, p, 0.24 * k, '255,46,40', 0.35); spot(g, p, 0.08 * k, '255,70,60'); }
  }
  g.lineCap = cap; g.lineJoin = join;
}
