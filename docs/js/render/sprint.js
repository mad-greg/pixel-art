/**
 * What belongs to the Schnällschte Chilchberger: children who sprint, the finish with its clock, the podium, the desk with the numbers, the tent on the school yard.
 * Built in metres with the pencil of render/schwinget.js, which is turned here so that its w runs across the track towards the football field.
 */
import { LANES, TILT, inPicture, laneW } from '../sim/sprint_day.js?v=33.10';
import { joints, newBody } from '../sim/schwingen.js?v=33.10';
import { tone } from './schwing_body.js?v=33.10';
import { paintBody, paintShade, walker, RISE, lay, pen, picture, rect, P0, SIT, LOOKS } from './schwinget.js?v=33.10';

const PI = Math.PI, body = newBody(), P = P0([0, 0, 0.7], [0, 0, 0, 0], [0, 0.2, 1], [0, -0.2, 1]), solo = [{ o: body, x: 0, y: 0 }];
const WHITE = [246, 243, 234], RED = [202, 58, 50], BLUE = [54, 112, 184], STEEL = [170, 176, 186], DARK = [44, 48, 58], WOOD = [196, 156, 106], GOLD = [246, 200, 70], SILVER = [214, 218, 226], BRONZE = [206, 134, 78];
const SHIRTS = [[226, 62, 56], [48, 122, 200], [250, 204, 70], [70, 164, 96], [246, 134, 48], [236, 110, 158], [78, 190, 200], [246, 246, 242], [128, 90, 178], [150, 206, 84]], SHORTS = [[38, 44, 62], [30, 32, 38], [48, 74, 130], [110, 36, 46], [70, 76, 88]];
const HAIR = [[74, 54, 38], [44, 36, 32], [142, 104, 62], [214, 184, 122], [108, 70, 44], [170, 92, 52]], SKIN = [[236, 194, 156], [226, 180, 142], [240, 204, 170], [176, 124, 88]];
const looks = new Map();
/** Shirt, shorts and bare legs of a child. */
function dressOf(kid) { let o = looks.get(kid.no); if (!o) { const skin = SKIN[kid.skin], c = SHORTS[kid.pants]; o = { shirt: SHIRTS[kid.shirt], trousers: skin, jute: c, belt: c, hair: HAIR[kid.hair], skin, shoe: [[240, 240, 236], [232, 84, 60], [70, 180, 210]][kid.no % 3] }; looks.set(kid.no, o); } return o; }

/** Somebody running at `v` metres a second, `way` metres so far: long steps, knees high, arms bent; right after the start they lean forward. */
function sprint(a, way, v, lean, m) {
  const q = Math.min(1, v / 5), step = (0.62 + 0.62 * q) * (0.4 + 0.6 * m), t = (way / step) * PI, c = Math.cos(t), leg = (i, e) => {
    // the foot: back over the ground, then up behind and forward under the body
    const co = c * e, si = Math.sin(t) * e; P[i] = 0.06 + (0.2 + 0.22 * q) * co - 0.1 * q * Math.max(0, si); P[i + 1] = 0.075 * (i === 13 ? 1 : -1); P[i + 2] = 0.06 + Math.max(0, si) * (0.12 + 0.3 * q) + 0.05 * q * Math.max(0, -co);
  };
  P[0] = 0; P[1] = 0; P[2] = 0.655 + 0.045 * q * Math.abs(Math.sin(t)); P[3] = 0; P[4] = 0.1 + 0.08 * q + lean; P[5] = 0.2 * q * c; P[6] = -0.12 - lean * 0.6; leg(13, 1); leg(16, -1);
  const arm = (i, e, side) => { const x = -c * e; P[i] = 0.1 + lean * 0.5 + 0.3 * q * x; P[i + 1] = side * (0.25 - 0.06 * x); P[i + 2] = 0.94 + 0.16 * q * x - lean * 0.25; }; arm(7, 1, 1); arm(10, -1, -1); return joints(P, 0, 0, a, m, body);
}
const pose = (list, a, m) => joints(list, 0, 0, a, m, body);
const READY = P0([-0.02, 0, 0.58], [0, 0.55, 0.1, -0.3], [-0.2, 0.26, 0.72], [0.36, -0.2, 0.86], [-0.34, 0.1, 0.1], [0.22, -0.1, 0.06]), STILL = P0([0, 0, 0.67], [0, 0.02, 0, 0], [0.06, 0.27, 0.72], [0.05, -0.27, 0.72], [0.04, 0.1, 0.06], [0, -0.1, 0.06]), HIPS = P0([0, 0, 0.67], [0, 0.04, 0, 0], [0.02, 0.2, 0.78], [0.02, -0.2, 0.78], [0.05, 0.13, 0.06], [0, -0.13, 0.06]);
const PUFF = P0([-0.08, 0, 0.62], [0, 0.85, 0, -0.2], [0.24, 0.14, 0.44], [0.24, -0.14, 0.44], [0.06, 0.14, 0.06], [0.04, -0.14, 0.06]), CHEER = [P0([0, 0, 0.68], [0, 0, 0, 0.15], [0.04, 0.34, 1.72], [0.04, -0.34, 1.7], [0.04, 0.1, 0.06], [0, -0.1, 0.06]), P0([0, 0, 0.69], [0, 0, 0.1, 0.15], [0.08, 0.26, 1.78], [0.06, -0.4, 1.62], [0.05, 0.12, 0.06], [0, -0.1, 0.06])];
const WAVE = P0([0, 0, 0.67], [0, 0, 0.2, 0.1], [0.06, 0.36, 1.66], [0.05, -0.27, 0.72], [0.04, 0.1, 0.06], [0, -0.1, 0.06]);

/** A child of the race: `o` as sim/sprint_day.js gives it (a, does, v, way, t). `number`: what is on the chest; `medal`: 1, 2, 3. */
export function drawKid(g, x, y, k, mode, kid, o, T, { medal = 0, cup = false, bib = true } = {}) {
  const m = kid.tall, does = o.does; let lift = 0;
  if (does === 'run') sprint(o.a, o.way, o.v, 0.32 * Math.max(0, 1 - o.t / 1.1), m);
  else if (does === 'walk') walker(0, 0, o.a, o.way / m, o.v, m, body);
  else if (does === 'ready') pose(READY, o.a, m);
  else if (does === 'puff') pose(PUFF, o.a, m);
  else if (does === 'cheer') { const f = (T * 1.7 + kid.ph) % 1; lift = 0.16 * 4 * f * (1 - f) * (kid.mood > 0.3 ? 1 : 0); pose(CHEER[Math.floor(T * 1.7 + kid.ph) & 1], o.a, m); }
  else pose(does === 'wait' && (T + kid.ph * 9) % 23 < 2.4 ? WAVE : kid.mood > 0.5 ? HIPS : STILL, o.a, m);
  solo[0].x = x; solo[0].y = y; paintShade(g, solo, k, mode, m); const Y = y - lift * RISE * k, dress = dressOf(kid);
  const hairy = kid.girl && k > 5, tail = () => { const X = (i) => x + body[i] * k, hx = X(6) - body[51] * 0.13 * m * k, hy = Y + (body[7] * 0.5 - body[8] * RISE) * k - (body[52] * 0.5 - 0.3) * 0.13 * m * k, s = does === 'run' ? 0.09 * Math.sin((o.way / 1.1) * PI) : 0; g.strokeStyle = tone(dress.hair, mode, 0.9); g.lineWidth = 0.1 * m * k; g.lineCap = 'round'; g.beginPath(); g.moveTo(hx, hy); g.lineTo(hx - (body[51] * (does === 'run' ? 0.24 : 0.08) + s) * m * k, hy + ((-body[52] * (does === 'run' ? 0.24 : 0.08)) * 0.5 + (does === 'run' ? 0.1 : 0.26)) * m * k); g.stroke(); };
  if (hairy && body[52] > 0) tail(); paintBody(g, body, x, Y, k, dress, mode, m); if (hairy && body[52] <= 0) tail();
  // the number on chest and back, and the medal
  const side = body[52] * 0.866 + body[53] * 0.5 > 0 ? 1 : -1, cx = x + (body[0] * 0.4 + body[3] * 0.6 + side * body[51] * 0.13 * m) * k, cy = Y + ((body[1] * 0.4 + body[4] * 0.6 + side * body[52] * 0.13 * m) * 0.5 - (body[2] * 0.4 + body[5] * 0.6) * RISE) * k, wide = (0.1 + 0.12 * Math.abs(body[52])) * m * k, high = 0.16 * m * k;
  if (bib && k > 4) { g.fillStyle = tone(WHITE, mode, 1.02); g.fillRect(cx - wide / 2, cy - high / 2, wide, high); if (k > 13) { g.fillStyle = tone(DARK, mode); for (let i = 0; i < 2; i++) g.fillRect(cx - wide * 0.26 + i * wide * 0.32, cy - high * 0.24, wide * 0.17, high * 0.5); } }
  if (medal && side > 0) { g.strokeStyle = tone(RED, mode); g.lineWidth = Math.max(0.6, 0.035 * k); g.beginPath(); g.moveTo(cx - 0.08 * m * k, cy - 0.3 * m * k); g.lineTo(cx, cy - 0.02 * k); g.lineTo(cx + 0.08 * m * k, cy - 0.3 * m * k); g.stroke(); g.fillStyle = tone([GOLD, SILVER, BRONZE][medal - 1], mode, 1.05); g.beginPath(); g.arc(cx, cy + 0.02 * k, Math.max(0.9, 0.075 * k), 0, 6.2832); g.fill(); }
  if (cup) { const hx = x + body[15] * k, hy = Y + (body[16] * 0.5 - body[17] * RISE) * k; g.fillStyle = tone(GOLD, mode, 1.05); g.beginPath(); g.moveTo(hx - 0.13 * k, hy - 0.36 * k); g.lineTo(hx + 0.13 * k, hy - 0.36 * k); g.quadraticCurveTo(hx + 0.12 * k, hy - 0.12 * k, hx + 0.03 * k, hy - 0.08 * k); g.lineTo(hx + 0.08 * k, hy + 0.04 * k); g.lineTo(hx - 0.08 * k, hy + 0.04 * k); g.lineTo(hx - 0.03 * k, hy - 0.08 * k); g.quadraticCurveTo(hx - 0.12 * k, hy - 0.12 * k, hx - 0.13 * k, hy - 0.36 * k); g.fill(); }
}

/** Those who help: the starter with the wooden clapper, two at the finish with their watches, the speaker. */
const CREW = { ...LOOKS[1], shirt: [250, 146, 40], trousers: [52, 58, 78], hat: null };
export function drawStarter(g, x, y, k, mode, a, up, shut) {
  P.set(STILL); P[7] = 0.05 + 0.12 * (1 - up); P[8] = 0.26; P[9] = 0.72 + 1.06 * up; P[10] = 0.05 + 0.12 * (1 - up); P[11] = -0.26 + 0.2 * up; P[12] = 0.72 + 1.02 * up; pose(P, a, 1); solo[0].x = x; solo[0].y = y; paintShade(g, solo, k, mode, 1); paintBody(g, body, x, y, k, CREW, mode, 1);
  const hx = x + ((body[15] + body[24]) / 2) * k, hy = y + (((body[16] + body[25]) / 2) * 0.5 - ((body[17] + body[26]) / 2) * RISE) * k, w = up > 0.4 && !shut ? 0.24 : 0.04; g.lineCap = 'round'; g.strokeStyle = tone(WOOD, mode, 1.05); g.lineWidth = Math.max(1, 0.09 * k); for (const e of [-1, 1]) { g.beginPath(); g.moveTo(hx, hy); g.lineTo(hx + e * w * k, hy - 0.42 * k); g.stroke(); }
}
export function drawCrew(g, x, y, k, mode, a, no, busy) {
  P.set(STILL); if (busy) { P[7] = 0.3; P[8] = 0.12; P[9] = no === 2 ? 1.34 : 1.06; P[5] = no === 1 ? 0.2 : 0; P[6] = no === 2 ? 0 : -0.3; } pose(P, a, 1); solo[0].x = x; solo[0].y = y; paintShade(g, solo, k, mode, 1); paintBody(g, body, x, y, k, { ...CREW, paint: CREWS[no], shirt: CREW.shirt, hair: LOOKS[no * 3 + 2].hair, skin: LOOKS[no].skin }, mode, 1);
  if (busy) { const hx = x + body[15] * k, hy = y + (body[16] * 0.5 - body[17] * RISE) * k; g.fillStyle = tone(DARK, mode); g.beginPath(); g.arc(hx, hy, Math.max(0.7, 0.06 * k), 0, 6.2832); g.fill(); }
}
const CREWS = [{}, {}, {}, {}];

// ---- on the track --------------------------------------------------------------------------------------------------------------------------------------------
/** A letter board: text along the w axis on the side one can see. Letters are drawn as strokes so that they lie in the plane of the cloth. */
const GLYPH = { Z: [[0, 1, 1, 1, 0, 0, 1, 0]], I: [[0.5, 1, 0.5, 0]], E: [[1, 1, 0, 1, 0, 0, 1, 0], [0, 0.52, 0.8, 0.52]], L: [[0, 1, 0, 0, 1, 0]], S: [[1, 0.86, 0.75, 1, 0.25, 1, 0, 0.78, 0.25, 0.54, 0.75, 0.46, 1, 0.22, 0.75, 0, 0.25, 0, 0, 0.14]], T: [[0, 1, 1, 1], [0.5, 1, 0.5, 0]], A: [[0, 0, 0.5, 1, 1, 0], [0.2, 0.36, 0.8, 0.36]], R: [[0, 0, 0, 1, 0.75, 1, 1, 0.78, 0.75, 0.54, 0, 0.54], [0.5, 0.54, 1, 0]], N: [[0, 0, 0, 1, 1, 0, 1, 1]], U: [[0, 1, 0, 0.2, 0.25, 0, 0.75, 0, 1, 0.2, 1, 1]], M: [[0, 0, 0, 1, 0.5, 0.4, 1, 1, 1, 0]] };
function write(s, text, at, w, h, gap, rgb, wide, f = 1) { let x = 0; for (const c of text) { for (const p of GLYPH[c] || []) { const pts = []; for (let i = 0; i < p.length; i += 2) pts.push(at(x + p[i] * w, p[i + 1] * h)); s.line(pts, rgb, wide, f); } x += w + gap; } }
const HALF = 2.95;
/** The far half (`near` false: the post behind the runners) and the near half with the banner of the finish. */
export function drawGate(g, x, y, k, mode, near) {
  lay(g, picture(`sp-gate${near ? 1 : 0}`, k, mode, [4.6, 5.6, 5.6, 3], (q, cx, cy, kk) => {
    const s = pen(q, cx, cy, kk, mode, TILT), post = (w) => { s.tub(0, w, 0, 0.22, 0.3, 0.26, [96, 100, 110]); s.line([[0, w, 0.2], [0, w, 3.5]], STEEL, 0.11); };
    if (!near) { s.shade(rect(0, -HALF, 0.1, 0.1), 3.4); s.shade(rect(0, HALF, 0.1, 0.1), 3.4); post(-HALF); return; }
    post(HALF);
    // Subtle vertical cloth fold shading strips across the blue ZIEL banner
    const strips = 10;
    for (let i = 0; i < strips; i++) {
      const w0 = -HALF + (2 * HALF * i) / strips;
      const w1 = -HALF + (2 * HALF * (i + 1)) / strips;
      s.cloth([[0, w0, 3.5], [0, w1, 3.5], [0, w1, 2.65], [0, w0, 2.65]], [-1, 0, 0], BLUE, 1.04 + 0.08 * Math.sin(i * 1.4));
    }
    // Crisp top/bottom tension ropes & corner brass eyelets
    for (const z of [2.65, 3.5]) s.line([[-0.01, -HALF, z], [-0.01, HALF, z]], WHITE, 0.055);
    for (const e of [-1, 1]) for (const z of [2.74, 3.41]) s.dot(-0.025, e * (HALF - 0.12), z, 0.055, GOLD);
    write(s, 'ZIEL', (l, z) => [-0.025, -1.32 + l, 2.82 + z], 0.44, 0.5, 0.29, WHITE, 0.1);
    for (const e of [-1, 1]) {
      for (let i = 0; i < 6; i++) {
        const w = e * 2.24 + (i % 3 - 1) * 0.2, z = 2.95 + Math.floor(i / 3) * 0.2;
        s.cloth([[-0.02, w - 0.1, z], [-0.02, w + 0.1, z], [-0.02, w + 0.1, z + 0.2], [-0.02, w - 0.1, z + 0.2]], [-1, 0, 0], i % 2 ? WHITE : DARK);
      }
      // Small Kilchberg-inspired azure/white/gold race badge beside each checkered end block
      const bw = e * 1.66;
      s.cloth([[-0.025, bw - 0.14, 2.94], [-0.025, bw + 0.14, 2.94], [-0.025, bw + 0.14, 3.22], [-0.025, bw - 0.14, 3.22]], [-1, 0, 0], [26, 95, 182]);
      s.dot(-0.03, bw, 3.08, 0.095, WHITE);
      s.dot(-0.035, bw, 3.08, 0.04, GOLD);
    }
  }), x, y, k);
}
/** The lines and the numbers of the lanes, on the ground: the start, and the finish. */
export function paintLines(g, X, Y, k, mode, start, finish) {
  g.lineCap = 'butt'; const line = (l0, w0, l1, w1, wide, c) => { g.strokeStyle = tone(c, mode); g.lineWidth = Math.max(0.6, wide * k); g.beginPath(); g.moveTo(X(l0, w0), Y(l0, w0)); g.lineTo(X(l1, w1), Y(l1, w1)); g.stroke(); };
  line(start, -2.4, start, 2.4, 0.12, WHITE); line(finish, -2.4, finish, 2.4, 0.16, WHITE);
  const D = [[0.5, 1, 0.5, 0], [0, 1, 1, 1, 1, 0.5, 0, 0.5, 0, 0, 1, 0], [0, 1, 1, 1, 1, 0.5, 0.3, 0.5, 1, 0.5, 1, 0, 0, 0], [0.8, 0, 0.8, 1, 0, 0.35, 1, 0.35]]; if (k > 3) for (let i = 0; i < LANES; i++) { g.strokeStyle = tone(WHITE, mode); g.lineWidth = Math.max(0.6, 0.09 * k); g.lineJoin = 'round'; g.beginPath(); for (let j = 0; j < D[i].length; j += 2) { const l = start + 1.5 - (D[i][j + 1] - 0.5) * 0.9, w = laneW(i) + (D[i][j] - 0.5) * 0.5; (j ? g.lineTo : g.moveTo).call(g, X(l, w), Y(l, w)); } g.stroke(); }
}
/** Table with the time keeping under a small roof. */
export function drawTiming(g, x, y, k, mode) {
  lay(g, picture('sp-timing', k, mode, [3, 4.4, 4, 2.4], (q, cx, cy, kk) => {
    const s = pen(q, cx, cy, kk, mode, TILT), L = 1.35, W = 1.1, E = 2.15; s.shade(rect(0, 0, L, W), 2.2); for (const w of [-W, W]) for (const l of [-L, L]) s.line([[l, w, 0], [l, w, E]], STEEL, 0.06);
    s.box(-0.95, 0.95, -0.3, 0.3, 0.66, 0.72, WOOD, [216, 182, 134]); for (const l of [-0.8, 0.8]) s.line([[l, 0, 0], [l, 0, 0.66]], STEEL, 0.05); s.box(-0.5, -0.1, -0.06, 0.02, 0.72, 0.98, DARK); s.box(0.25, 0.55, -0.12, 0.12, 0.72, 0.86, [226, 226, 222]);
    roof(s, L + 0.15, W + 0.15, E, 0.7, BLUE, WHITE);
  }), x, y, k);
}
/** A roof of cloth that rises to a point: four sides, with a fringe. */
function roof(s, L, W, E, up, c, trim) {
  const top = [0, 0, E + up], at = [[-L, -W, E], [L, -W, E], [L, W, E], [-L, W, E]], N = [[0, -up, W], [up, 0, L], [0, up, W], [-up, 0, L]]; for (const i of [0, 1, 3, 2]) s.face([at[i], at[(i + 1) % 4], top], N[i], c);
  s.cloth([[-L, W, E], [L, W, E], [L, W, E - 0.24], [-L, W, E - 0.24]], [0, 1, 0], trim); s.cloth([[-L, -W, E], [-L, W, E], [-L, W, E - 0.24], [-L, -W, E - 0.24]], [-1, 0, 0], trim, 0.96); s.face([[L, W, E], [L, -W, E], [L, -W, E - 0.24], [L, W, E - 0.24]], [1, 0, 0], trim, 0.9);
}
const SEG = [0x77, 0x24, 0x5d, 0x6d, 0x2e, 0x6b, 0x7b, 0x25, 0x7f, 0x6f];
/** The clock beside the finish: seconds and tenths, stops when the first one is in. */
export function drawClock(g, x, y, k, mode, t) {
  lay(g, picture('sp-clock', k, mode, [1.6, 2.8, 2.4, 1.2], (q, cx, cy, kk) => { const s = pen(q, cx, cy, kk, mode, TILT); s.shade(rect(0, 0, 0.12, 0.6), 1.8); for (const w of [-0.4, 0.4]) { s.line([[0, w, 0], [0, w, 1.1]], STEEL, 0.06); s.line([[-0.25, w, 0.03], [0.25, w, 0.03]], STEEL, 0.06); } s.box(-0.08, 0.08, -0.62, 0.62, 1.05, 1.66, DARK); }), x, y, k);
  if (k < 5) return; const s = pen(g, x, y, k, mode, TILT), n = Math.max(0, Math.min(999, Math.floor(t * 10))), d = [n >= 100 ? Math.floor(n / 100) : -1, Math.floor(n / 10) % 10, n % 10], pts = [[0, 1, 1, 1], [0, 1, 0, 0.5], [1, 1, 1, 0.5], [0, 0.5, 1, 0.5], [0, 0.5, 0, 0], [1, 0.5, 1, 0], [0, 0, 1, 0]], bit = [0, 1, 2, 3, 4, 5, 6];
  g.strokeStyle = 'rgb(255,196,64)'; g.lineWidth = Math.max(0.7, 0.05 * k); g.lineCap = 'round'; g.beginPath(); d.forEach((v, i) => { if (v < 0) return; const w0 = [-0.5, -0.14, 0.28][i]; for (const b of bit) if (SEG[v] >> b & 1) { const [a0, z0, a1, z1] = pts[b]; g.moveTo(s.X(-0.09, w0 + a0 * 0.22), s.Y(-0.09, w0 + a0 * 0.22, 1.17 + z0 * 0.36)); g.lineTo(s.X(-0.09, w0 + a1 * 0.22), s.Y(-0.09, w0 + a1 * 0.22, 1.17 + z1 * 0.36)); } }); g.stroke();
  g.fillStyle = 'rgb(255,196,64)'; g.fillRect(s.X(-0.09, 0.18) - 0.03 * k, s.Y(-0.09, 0.18, 1.19) - 0.03 * k, 0.06 * k, 0.06 * k);
}
export function drawSpeaker(g, x, y, k, mode) { lay(g, picture('sp-speaker', k, mode, [1, 3, 1.8, 0.8], (q, cx, cy, kk) => { const s = pen(q, cx, cy, kk, mode, TILT); s.shade(rect(0, 0, 0.2, 0.2), 2); for (let i = 0; i < 3; i++) { const a = 0.6 + i * 2.1; s.line([[Math.cos(a) * 0.4, Math.sin(a) * 0.4, 0], [0, 0, 0.6]], DARK, 0.05); } s.line([[0, 0, 0.5], [0, 0, 1.5]], DARK, 0.06); s.box(-0.2, 0.2, -0.17, 0.17, 1.4, 2.1, DARK, [70, 74, 86]); s.dot(0, 0.18, 1.62, 0.11, [96, 102, 116]); s.dot(0, 0.18, 1.92, 0.06, [96, 102, 116]); }), x, y, k); }

// ---- desk, podium, tent ----------------------------------------------------------------------------------------------------------------------------------------
/** The desk where the children get their numbers. */
export function drawDesk(g, x, y, k, mode, on) {
  lay(g, picture(`sp-desk${on ? 1 : 0}`, k, mode, [3.4, 4.6, 4.4, 2.6], (q, cx, cy, kk) => {
    const s = pen(q, cx, cy, kk, mode, TILT), L = 1.7, W = 1.15, E = 2.2; s.shade(rect(0, 0, L, W), 2.3); for (const l of [-L, L]) s.line([[l, -W, 0], [l, -W, E]], STEEL, 0.06);
    if (on) for (const [l, i] of [[-0.8, 3], [0.75, 6]]) { pose(P0([0, 0, 0.67], [0, 0.12, 0, -0.2], [0.34, 0.16, 0.92], [0.3, -0.14, 0.92], [0.04, 0.1, 0.06], [0, -0.1, 0.06]), PI / 2 + TILT, 1); paintBody(q, body, s.X(l, -0.3), s.Y(l, -0.3, 0), kk, { ...LOOKS[i], shirt: CREW.shirt, hat: null }, mode, 1); }
    s.box(-1.6, 1.6, 0.1, 0.65, 0, 0.78, WHITE, [232, 230, 222]); for (let i = 0; i < 7; i++) s.box(-1.4 + i * 0.44, -1.12 + i * 0.44, 0.24, 0.5, 0.78, 0.82, i % 2 ? WHITE : [250, 204, 70]);
    write(s, 'START', (l, z) => [-0.98 + l, 0.67, 0.26 + z], 0.26, 0.32, 0.17, BLUE, 0.06); for (const l of [-L, L]) s.line([[l, W, 0], [l, W, E]], STEEL, 0.06); roof(s, L + 0.15, W + 0.15, E, 0.75, RED, WHITE);
  }), x, y, k);
}
/** The podium with 1, 2 and 3; for the cup only one broad step. */
export function drawPodium(g, x, y, k, mode, steps) {
  lay(g, picture('sp-podium', k, mode, [2.6, 2.6, 3, 2], (q, cx, cy, kk) => {
    const s = pen(q, cx, cy, kk, mode, TILT), one = (l, z, c, n) => { s.box(l - 0.5, l + 0.5, -0.42, 0.42, 0, z, WHITE, [226, 222, 210]); s.face([[l - 0.5, 0.425, z - 0.07], [l + 0.5, 0.425, z - 0.07], [l + 0.5, 0.425, z], [l - 0.5, 0.425, z]], [0, 1, 0], c); const at = (a, b) => [l + (a - 0.5) * 0.16, 0.43, z * 0.42 + (b - 0.5) * 0.2], D = [[0.5, 1, 0.5, 0], [0, 1, 1, 1, 1, 0.5, 0, 0.5, 0, 0, 1, 0], [0, 1, 1, 1, 1, 0.5, 0.3, 0.5, 1, 0.5, 1, 0, 0, 0]][n], pts = []; for (let i = 0; i < D.length; i += 2) pts.push(at(D[i], D[i + 1])); s.line(pts, DARK, 0.045); };
    s.shade(rect(0, 0, 1.55, 0.42), 0.5); one(-steps[1].l, steps[1].z, SILVER, 1); one(0, steps[0].z, GOLD, 0); one(-steps[2].l, steps[2].z, BRONZE, 2);
  }), x, y, k);
}
export const HALL = { L: 6, W: 3.2, EAVE: 2.5, TOP: 4 };
/** The festival tent, open towards the yard, with two tables inside. */
export function drawHall(g, x, y, k, mode, on) {
  lay(g, picture(`sp-hall${on ? 1 : 0}`, k, mode, [7.6, 8.4, 9.6, 6.2], (q, cx, cy, kk) => {
    const s = pen(q, cx, cy, kk, mode, TILT), { L, W, EAVE: E, TOP: Z } = HALL, N = 12; s.shade(rect(0, 0, L, W), 3.2);
    s.cloth([[-L, -W, 0], [L, -W, 0], [L, -W, E], [-L, -W, E]], [0, 1, 0], [214, 208, 192], 0.72); s.cloth([[L, W, 0], [L, -W, 0], [L, -W, E], [L, W, E]], [-1, 0, 0], WHITE, 0.72); s.face([[-L, -W, 0.02], [L, -W, 0.02], [L, W, 0.02], [-L, W, 0.02]], [0, 0, 1], [60, 62, 72], 0.8, false);
    for (const l of [-3.4, 0, 3.4]) { s.box(l - 1.1, l + 1.1, -1.4, -0.9, 0.7, 0.76, [220, 166, 84]); s.box(l - 1.1, l + 1.1, -0.6, -0.36, 0.4, 0.45, [206, 150, 72]); for (const e of [-0.9, 0.9]) s.line([[l + e, -1.15, 0], [l + e, -1.15, 0.7]], [70, 104, 76], 0.05); }
    for (const l of [-L, -L / 2, 0, L / 2, L]) s.line([[l, W, 0], [l, W, E]], [232, 230, 222], 0.1);
    s.cloth([[-L, W, 0], [-L, -W, 0], [-L, -W, E], [-L, W, E]], [-1, 0, 0], WHITE, 0.96);
    for (const e of [-1, 1]) { for (let i = 0; i < N; i++) { const a = -L - 0.2 + ((2 * L + 0.4) * i) / N, b = a + (2 * L + 0.4) / N, w0 = (W + 0.25) * e, c = i % 2 ? WHITE : BLUE; s.face([[a, w0, E], [b, w0, E], [b, 0, Z], [a, 0, Z]], [0, (Z - E) * e, W], c); const p = [[a, w0, E], [b, w0, E]]; for (let j = 6; j >= 0; j--) p.push([a + (b - a) * (j / 6), w0, E - 0.16 - 0.16 * Math.sin((j / 6) * PI)]); s.face(p, [0, e, 0], c); } if (e < 0) { s.face([[-L, W, E], [-L, -W, E], [-L, 0, Z]], [-1, 0, 0], WHITE, 0.98); s.face([[L, W, E], [L, -W, E], [L, 0, Z]], [1, 0, 0], WHITE, 0.92); } }
    s.line([[-L - 0.2, 0, Z], [L + 0.2, 0, Z]], WHITE, 0.08);
  }), x, y, k);
}

/** What somebody who watches does now: like at the Dorffest, but with arms up when a race is on. */
export function moodOf(m, T, thrill, rnd) {
  const long = 3 + 5 * m.look, n = Math.floor((T + m.ph) / long), c = rnd(m.no, n, 5);
  if (m.does === 'watch' && thrill > 0 && rnd(m.no, 3, 7) < thrill * 0.62) { const b = Math.floor(T * (1.7 + m.hue) + m.ph) & 1; return m.hue < 0.55 ? (b ? SIT.stoodA : SIT.stoodB) : b ? SIT.talk : SIT.stoodB; }
  if (m.does === 'sit') return c < 0.24 ? SIT.chat : c < 0.38 ? SIT.drink : c < 0.52 ? SIT.left : c < 0.66 ? SIT.right : SIT.ahead;
  return c < 0.36 ? SIT.talk : SIT.stand;
}
export { inPicture };
