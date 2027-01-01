/**
 * What stands on the school grounds at the Dorffest: stage and band, the big tent, dodgems, carousel, the ride with the little jets, a bouncy castle that is a church,
 * bungee trampoline, goal wall, diving tank, fire engine, stands, chains of lights. Built in metres (p to the right, q towards the viewer, z up) with the pencil
 * of render/schwinget.js; whatever keeps its shape is painted once per size and light and then only placed.
 */
import { TC, TILT, TS } from '../sim/dorffest.js?v=33.12';
import { blitGlow } from '../living/draw.js?v=33.12';
import { joints, newBody } from '../sim/schwingen.js?v=33.12';
import { mulberry32 } from '../sim/rng.js?v=33.12';
import { paintBody, tone } from './schwing_body.js?v=33.12';
import { RISE } from './solid.js?v=33.12';
import { DRY, LOOKS, P0, SIT, drawGuest, drawTable, lay, mug, pen, picture, rect } from './schwinget.js?v=33.12';

const TAU = 6.2832, PI = Math.PI, body = newBody();
const WHITE = [246, 243, 234], RED = [202, 58, 50], ORANGE = [240, 146, 38], YELLOW = [246, 202, 74], BLUE = [54, 112, 184], GREEN = [78, 148, 92], PINK = [232, 128, 164], TEAL = [58, 158, 160], STEEL = [150, 156, 166], DARK = [46, 48, 58], WOOD = [190, 150, 102];
const BULBS = ['255,214,120', '255,120,96', '120,200,255', '150,235,140', '255,170,225'], DOTS = [[255, 226, 140], [255, 128, 104], [130, 206, 255], [160, 236, 150], [255, 176, 226]];
const night = (mode, f = 1.9) => (mode === 'night' ? f : mode === 'lamp' ? 1 + (f - 1) * 0.12 : mode === 'sunset' ? 1.05 : 1), dark = (mode) => mode === 'night' || mode === 'lamp';
/** What has a front stands along the school, not along the picture: a place and a picture turned that way. */
const along = (l, w) => [TC * l - TS * w, (TS * l + TC * w) * 0.5], turned = (g, x, y, k, mode) => Object.assign(pen(g, x, y, k, mode, TILT), { turn: TILT });
const wider = ([l, u, r, d]) => [l + 1.3, u + 0.13 * r, r + 1.3, d + 0.13 * l];
/** Round things seen from above: a disc of radius r at height z, and the band below its edge. */
function disc(s, l, w, z, r, rgb, f = 1, low = null, side = rgb) {
  const g = s.g, x = s.X(l, w), y = s.Y(l, w, z), R = r * s.k;
  if (low !== null) { const h = (z - low) * RISE * s.k; g.fillStyle = s.lit(side, [0, 1, 0], f); g.beginPath(); g.ellipse(x, y + h, R, R / 2, 0, 0, PI); g.lineTo(x - R, y); g.ellipse(x, y, R, R / 2, 0, PI, 0, true); g.closePath(); g.fill(); }
  g.fillStyle = s.lit(rgb, [0, 0, 1], f); g.beginPath(); g.ellipse(x, y, R, R / 2, 0, 0, TAU); g.fill();
}
/** Somebody painted into a picture: posture P, their hips over (l, w) at height z. */
function figure(s, P, l, w, z, a, look, m = 1) { joints(P, 0, 0, a + (s.turn || 0), m, body); const y = s.Y(l, w, z); paintBody(s.g, body, s.X(l, w), y, s.k, look, s.mode, m); return { x: (i) => s.X(l, w) + body[i] * s.k, y: (i) => y + (body[i + 1] * 0.5 - body[i + 2] * RISE) * s.k }; }
const RIDE = P0([0, 0, 0.42], [0, 0.12, 0, 0], [0.36, 0.1, 0.72], [0.36, -0.1, 0.72], [0.3, 0.2, 0.06], [0.3, -0.2, 0.06]);

// ---- crowd -------------------------------------------------------------------------------------------------------------------------------------------------
export const REACH = [2.9, 3.4, 3, 2.1];                                // metres a group reaches from its middle
/** What everybody in a group does now: a posture of SIT, or -1. `beat` counts the beats of the music (or -1); `dry`: no rain. */
export function moodOf(w, T, beat, rnd) {
  const long = 4 + 6 * w.look, n = Math.floor((T + w.ph) / long), c = rnd(w.no, n, 5);
  if (w.does === 'dance') { if (beat < 0) return c < 0.4 ? SIT.talk : SIT.stand; const b = Math.floor(beat * (w.hue < 0.3 ? 0.5 : 1)) & 1; return c < 0.34 ? (b ? SIT.stoodA : SIT.stoodB) : c < 0.8 ? (b ? SIT.talk : SIT.stand) : b ? SIT.stand : SIT.stoodB; }
  if (w.does === 'sit') return c < 0.24 ? SIT.chat : c < 0.38 ? SIT.drink : c < 0.52 ? SIT.left : c < 0.66 ? SIT.right : SIT.ahead;
  if (w.does === 'rest') return c < 0.3 ? SIT.drink : SIT.ahead;
  return c < (w.does === 'drink' ? 0.6 : 0.34) ? SIT.talk : SIT.stand;
}
/** Paints a group anew: tables with those who sit at them, dancers, a queue. `sway` moves dancers from foot to foot. */
export function paintGroup(o, k, kk, mode, codes, alphas, looks, beat, furniture) {
  let p = o.pic; const w = Math.ceil((REACH[0] + REACH[2]) * kk) + 2, h = Math.ceil((REACH[1] + REACH[3]) * kk) + 2;
  if (!p || p.kk !== kk || p.mode !== mode) { const c = p ? p.c : document.createElement('canvas'); c.width = w; c.height = h; p = o.pic = { c, g: c.getContext('2d'), kk, mode, x: Math.ceil(REACH[0] * kk) + 1, y: Math.ceil(REACH[1] * kk) + 1 }; } else p.g.clearRect(0, 0, w, h);
  const g = p.g, one = (i) => {
    const m = o.all[i], c = codes[i]; if (c < 0) return; const child = m.small < (m.does === 'watch' ? 0.34 : m.does === 'queue' ? 0.25 : 0.14) ? 0.7 + m.small * 0.5 : 0.94 + 0.1 * m.hue; let l = m.p, a = m.a;
    if (m.does === 'dance' && beat >= 0) { const b = Math.floor(beat * (m.hue < 0.3 ? 0.5 : 1)) & 1; l += b ? 0.09 : -0.09; a += (b ? 0.35 : -0.35) * (m.hue - 0.2); }
    g.globalAlpha = alphas[i]; drawGuest(g, p.x + l * kk, p.y + m.q * 0.5 * kk - (o.lift || 0) * RISE * kk, kk * (o.kind === 'table' || o.kind === 'inside' ? 1 : child), mode, looks(m), c, a, kk); g.globalAlpha = 1;
  };
  const list = o.order || (o.order = o.all.map((_, i) => i).sort((a, b) => o.all[a].q - o.all[b].q));
  if (furniture) { for (const i of list) if (o.all[i].q < 0) one(i); furniture(g, p.x, p.y, kk); for (const i of list) if (o.all[i].q >= 0) one(i); } else for (const i of list) one(i);
}
export function layGroup(g, o, x, y, k) { const p = o.pic; if (!p) return; const f = k / p.kk; g.imageSmoothingEnabled = f !== 1; g.drawImage(p.c, x - p.x * f, y - p.y * f, p.c.width * f, p.c.height * f); }
export const drawBench = (g, x, y, k, mode, no) => drawTable(g, x, y, k, mode, no, TILT);
export function drawHighTable(g, x, y, k, mode, no) {
  lay(g, picture(`df-high${no % 2}`, k, mode, [0.7, 1.6, 0.8, 0.5], (q, cx, cy, kk) => {
    const s = pen(q, cx, cy, kk, mode), f = night(mode, 1.5), c = no % 2 ? ORANGE : WHITE; s.shade(rect(0, 0, 0.3, 0.3), 1);
    s.tub(0, 0, 0, 1.06, 0.3, 0.13, c); disc(s, 0, 0, 1.1, 0.4, WHITE, f, 1.02, c); mug(s, -0.14, 0.05, 1.1); mug(s, 0.16, -0.05, 1.1); mug(s, 0.05, 0.2, 1.1);
  }), x, y, k);
}
export function drawChair(g, x, y, k, mode, no) {
  lay(g, picture(`df-chair${no % 3}`, k, mode, wider([0.6, 1.3, 0.9, 0.7]), (q, cx, cy, kk) => {
    const s = turned(q, cx, cy, kk, mode), c = [ORANGE, TEAL, RED][no % 3]; s.shade(rect(0, 0, 0.32, 0.4), 0.5);
    for (const l of [-0.3, 0.3]) { s.line([[l, -0.5, 0.95], [l, 0.5, 0.04]], WOOD, 0.05); s.line([[l, -0.45, 0.04], [l, 0.5, 0.5]], WOOD, 0.05); }
    for (let i = 0; i < 6; i++) { const at = (t) => [-0.27 + 0.09 * i, -0.48 + t * 0.95, 0.93 - 1.25 * t + 0.75 * t * t], n = [0, 1, 0.8]; for (let j = 0; j < 5; j++) { const a = at(j / 5), b = at((j + 1) / 5); s.cloth([a, [a[0] + 0.09, a[1], a[2]], [b[0] + 0.09, b[1], b[2]], b], n, i % 2 ? WHITE : c); } }
  }), x, y, k);
}

// ---- the big tent ------------------------------------------------------------------------------------------------------------------------------------------
export const HALL = { L: 9.6, W: 5, EAVE: 2.9, TOP: 4.9 };
export function drawHallBack(g, x, y, k, mode, on) {
  lay(g, picture(`df-hall${on ? 1 : 0}`, k, mode, wider([10.4, 8, 12.6, 3.4]), (q, cx, cy, kk) => {
    const s = turned(q, cx, cy, kk, mode), { L, W, EAVE: E } = HALL, f = on ? night(mode, 2.3) : 1; s.shade(rect(0, 0, L, W), 3.8);
    s.face([[-L, -W, 0.03], [L, -W, 0.03], [L, W, 0.03], [-L, W, 0.03]], [0, 0, 1], [158, 128, 88], 0.86 * f); for (let i = 1; i < 10; i++) s.line([[-L, -W + i, 0.04], [L, -W + i, 0.04]], [132, 104, 70], 0.04, 0.9 * f);
    s.face([[-L, -W, 0], [L, -W, 0], [L, -W, E], [-L, -W, E]], [0, 1, 0], [214, 206, 186], 0.72 * f);
    // the counter at the back, barrels, a board with what there is
    s.box(-8.6, -2.6, -3.7, -3.1, 0, 1.05, [150, 108, 66], [200, 156, 100]); for (let i = 0; i < 9; i++) mug(s, -8.3 + i * 0.66, -3.4 + (i % 2) * 0.12, 1.05); for (const l of [3.4, 4.3, 5.2]) s.tub(l, -4, 0, 0.92, 0.32, 0.32, [146, 96, 54], [176, 126, 78]);
    s.box(6.2, 8.4, -4.6, -4.5, 0.9, 2.1, DARK); for (let i = 0; i < 4; i++) s.line([[6.5, -4.44, 1.9 - i * 0.25], [7.4 + (i % 2) * 0.4, -4.44, 1.9 - i * 0.25]], WHITE, 0.05, 0.9);
    s.cloth([[L, W, 0], [L, -W, 0], [L, -W, E], [L, W, E]], [1, 0, 0], WHITE, 0.84 * (on ? night(mode, 1.7) : 1));
  }), x, y, k);
}
export function drawHallRoof(g, x, y, k, mode, on, T) {
  lay(g, picture(`df-roof${on ? 1 : 0}`, k, mode, wider([10.6, 8.2, 10.6, 3]), (q, cx, cy, kk) => {
    const s = turned(q, cx, cy, kk, mode), { L, W, EAVE: E, TOP: Z } = HALL, f = on ? night(mode, 1.75) : 1;
    for (const l of [-L, -L / 2, 0, L / 2, L]) s.line([[l, W, 0], [l, W, E]], [232, 230, 222], 0.12, f);
    s.cloth([[L, W, E], [L, -W, E], [L, 0, Z]], [1, 0, 0.1], WHITE, 0.95 * f); s.cloth([[-L, W, 0], [-L, -W, 0], [-L, -W, E], [-L, W, E]], [-1, 0, 0], WHITE, 0.9 * f); for (const w of [-W / 3, W / 3]) s.line([[-L - 0.01, w, 0], [-L - 0.01, w, E]], [206, 204, 194], 0.05, f);
    const N = 16; for (const e of [-1, 1]) for (let i = 0; i < N; i++) {
      if (e > 0 && i === 0) s.cloth([[-L - 0.2, W, E], [-L - 0.2, -W, E], [-L - 0.2, 0, Z]], [-1, 0, 0.1], WHITE, 0.98 * f);
      const a = -L - 0.3 + ((2 * L + 0.6) * i) / N, b = -L - 0.3 + ((2 * L + 0.6) * (i + 1)) / N, c = i % 2 ? WHITE : ORANGE, z0 = E - 0.06, w0 = (W + 0.35) * e, n = [0, (Z - E) * e, W];
      // the cloth hangs a little between ridge and eaves
      const at = (l, t) => [l, w0 * t, Z + (z0 - Z) * t - 0.22 * Math.sin(PI * t)]; for (let j = 0; j < 5; j++) s.face([at(a, j / 5), at(b, j / 5), at(b, (j + 1) / 5), at(a, (j + 1) / 5)], n, c, f * (1.03 - 0.03 * j));
      const p = [[a, w0, z0], [b, w0, z0]]; for (let j = 8; j >= 0; j--) { const t = j / 8; p.push([a + (b - a) * t, w0, z0 - 0.2 - 0.2 * Math.sin(t * PI)]); } s.face(p, [0, e, 0], c, f);
    }
    s.line([[-L - 0.3, 0, Z], [L + 0.3, 0, Z]], WHITE, 0.09, f); for (const l of [-L, 0, L]) { s.line([[l, 0, Z], [l, 0, Z + 1.1]], [210, 210, 206], 0.05, f); s.cloth([[l, 0, Z + 1.1], [l + 0.85, 0, Z + 0.88], [l, 0, Z + 0.62]], [0, 1, 0], [BLUE, RED, BLUE][Math.round(l / L) + 1], f); }
  }), x, y, k);
  if (on && mode !== 'day') for (let i = 0; i < 6; i++) { const [u, v] = along(-7.8 + i * 3.1, 3.6); blitGlow(g, x + u * k, y + (v - 2.35 * RISE) * k, 1.9 * k, '255,206,120', (dark(mode) ? 0.62 : 0.26) * (0.96 + 0.04 * Math.sin(T * 2 + i))); }
}

// ---- stage -------------------------------------------------------------------------------------------------------------------------------------------------
export const DECK = { L: 5.2, W: 3, Z: 1, TOP: 5.5 };
export function drawDeck(g, x, y, k, mode, on) {
  lay(g, picture(`df-deck${on ? 1 : 0}`, k, mode, wider([6.6, 8.2, 8, 2.6]), (q, cx, cy, kk) => {
    const s = turned(q, cx, cy, kk, mode), { L, W, Z, TOP } = DECK, f = on ? night(mode, 1.7) : 1; s.shade(rect(0, 0, L, W), 4.4);
    s.box(-L, L, -W, W, 0, Z, DARK, [112, 98, 84]); s.face([[-L, W + 0.01, 0], [L, W + 0.01, 0], [L, W + 0.01, Z], [-L, W + 0.01, Z]], [0, 1, 0], [58, 60, 74], f);
    for (let i = 1; i < 8; i++) s.line([[-L + i * 1.3, -W, Z + 0.01], [-L + i * 1.3, W, Z + 0.01]], [90, 78, 66], 0.03, f);
    s.face([[-L, -W, Z], [L, -W, Z], [L, -W, TOP - 0.4], [-L, -W, TOP - 0.4]], [0, 1, 0], [44, 46, 70], 1.1 * f);
    // folds of the curtain, and the skyline of the village on it: church, houses, lake
    for (let i = 0; i < 20; i++) s.line([[-L + 0.2 + i * 0.54, -W + 0.02, Z], [-L + 0.2 + i * 0.54, -W + 0.02, TOP - 0.5]], [58, 62, 92], 0.05, f);
    const sky = [[-4, 2.2], [-3.4, 2.2], [-3.4, 2.6], [-3, 2.95], [-2.6, 2.6], [-2.6, 2.2], [-1.2, 2.2], [-1.2, 3.3], [-0.85, 4.5], [-0.5, 3.3], [-0.5, 2.8], [0.7, 2.8], [1, 2.2], [1.9, 2.2], [1.9, 2.7], [2.4, 3.05], [2.9, 2.7], [2.9, 2.2], [4, 2.2], [4, 1.9], [-4, 1.9]].map(([l, z]) => [l, -W + 0.03, z]);
    s.face(sky, [0, 1, 0], YELLOW, 0.92 * f); s.line([[-4, -W + 0.03, 1.7], [-2, -W + 0.03, 1.76], [0, -W + 0.03, 1.68], [2, -W + 0.03, 1.76], [4, -W + 0.03, 1.7]], [120, 180, 226], 0.08, f);
    for (const l of [-1, 1]) { s.box(l * 5.9 - 0.42, l * 5.9 + 0.42, 1.9, 2.6, 0, 2.7, [40, 42, 50]); for (const z of [0.55, 1.25, 1.95, 2.4]) s.dot(l * 5.9, 2.62, z, z > 2.2 ? 0.14 : 0.27, [84, 88, 98], f, 0.96); }
    s.box(4.4, 5.1, 3, 3.6, 0, 0.5, STEEL); s.box(4.4, 5.1, 3, 3.3, 0.5, 0.8, STEEL);
  }), x, y, k);
}
export function drawDeckRoof(g, x, y, k, mode, on) {
  lay(g, picture(`df-arch${on ? 1 : 0}`, k, mode, wider([6.2, 9.2, 6.2, 2.2]), (q, cx, cy, kk) => {
    const s = turned(q, cx, cy, kk, mode), { L, W, Z, TOP } = DECK, f = on ? night(mode, 1.4) : 1, a = L + 0.1, N = 12;
    for (const l of [-1, 1]) for (const w of [W, -W]) { s.line([[l * a, w, 0], [l * a, w, TOP - 0.7]], STEEL, 0.1, f); s.line([[l * (a - 0.24), w, Z], [l * (a - 0.24), w, TOP - 0.6]], STEEL, 0.05, f); for (let i = 0; i < 9; i++) s.line([[l * a, w, 0.9 + i * 0.44], [l * (a - 0.24), w, 1.12 + i * 0.44]], STEEL, 0.035, f); }
    const arc = (t) => { const m = PI * (1 - t); return [Math.cos(m) * (a + 0.4), TOP - 0.9 + Math.sin(m) * 1.55]; };      // a round roof of white cloth, open in front
    for (let i = 0; i < N; i++) { const [l0, z0] = arc(i / N), [l1, z1] = arc((i + 1) / N); s.face([[l0, W + 0.7, z0], [l1, W + 0.7, z1], [l1, -W - 0.2, z1], [l0, -W - 0.2, z0]], [z0 - z1, 0, l1 - l0], WHITE, f * (i % 3 === 2 ? 0.97 : 1)); }
    const front = Array.from({ length: N + 1 }, (_, i) => arc(i / N)), rim = [...front.map(([l, z]) => [l, W + 0.71, z]), ...front.reverse().map(([l, z]) => [l * 0.95, W + 0.71, z - 0.42])]; s.face(rim, [0, 1, 0], ORANGE, f);
    s.line([[-a, W, TOP - 1], [a, W, TOP - 1]], STEEL, 0.09, f); s.line([[-a, W, TOP - 1.26], [a, W, TOP - 1.26]], STEEL, 0.05, f); for (let i = 0; i < 6; i++) s.box(-4.3 + i * 1.72 - 0.13, -4.3 + i * 1.72 + 0.13, W - 0.12, W + 0.12, TOP - 1.6, TOP - 1.28, [50, 52, 60]);
  }), x, y, k);
}
const BLACK = { shirt: [44, 46, 56], trousers: [40, 44, 60], hair: [44, 36, 32] };
const CREW = [{ ...BLACK, shirt: [198, 54, 60], hair: [206, 178, 120] }, { ...BLACK, hair: [108, 70, 44] }, { ...BLACK, shirt: [66, 92, 140], hair: [74, 54, 38] }, { ...BLACK, shirt: [232, 230, 224], hair: [44, 36, 32] }, { ...BLACK, shirt: [94, 72, 120], hair: [142, 104, 62] }];
const VEST = [[74, 54, 38], [168, 164, 158], [206, 178, 120], [44, 36, 32], [108, 70, 44]].map((hair) => ({ shirt: [150, 40, 46], sleeve: [246, 246, 242], trousers: [44, 46, 60], hair, bare: false }));
const FEET = [[0.05, 0.14, 0.06], [0.03, -0.14, 0.06]], STAND = [0, 0, 0.7];
/** The band: singer, guitar, bass, keyboard, drums; `f` 0..7: where in the beat they are. */
export function drawBand(g, x, y, k, mode, f) {
  lay(g, picture(`df-band${f}`, k, mode, wider([5, 4.4, 5, 0.6]), (q, cx, cy, kk) => {
    const s = turned(q, cx, cy, kk, mode), Z = DECK.Z, a = (f / 8) * TAU, sw = Math.sin(a), up = Math.abs(Math.cos(a)), hit = Math.max(0, Math.cos(a)), hit2 = Math.max(0, -Math.cos(a)), L = night(mode, 1.5);
    // drums: the drummer behind them
    figure(s, P0([0, 0, 0.55], [0, 0.14, 0, 0], [0.42, 0.34, 0.86 + 0.4 * hit], [0.42, -0.22, 0.86 + 0.4 * hit2]), 0.2, -2.1, Z, PI / 2, CREW[3]); disc(s, 0.2, -1.1, Z + 0.95, 0.44, [226, 226, 220], L, Z + 0.1, RED); s.dot(0.2, -0.86, Z + 0.52, 0.4, WHITE, L, 0.96);
    disc(s, -0.45, -1.3, Z + 0.86, 0.24, WHITE, L, Z + 0.6, RED); disc(s, 0.86, -1.3, Z + 0.7, 0.3, WHITE, L, Z + 0.2, RED); for (const [l, z] of [[-0.95, 1.18], [1.36, 1.34]]) { s.line([[l, -1.4, Z], [l, -1.4, Z + z]], STEEL, 0.04, L); s.dot(l, -1.4, Z + z, 0.3, [226, 190, 92], L, 0.42); }
    // keyboard
    figure(s, P0(STAND, [0, 0.2, 0, 0], [0.42, 0.2 + 0.1 * sw, 0.98], [0.42, -0.2 + 0.1 * sw, 0.98 + 0.06 * hit], ...FEET), 3.5, -1.2, Z, PI / 2, CREW[4]); s.box(2.8, 4.2, -0.85, -0.5, Z + 0.86, Z + 0.96, [36, 38, 46], [232, 232, 228]); for (const l of [3, 4]) s.line([[l, -0.7, Z], [7 - l, -0.7, Z + 0.86]], STEEL, 0.05, L);
    const strings = (l, w, look, c, m, lean) => { const b = figure(s, P0(STAND, [0, 0.08 + lean, 0.1 * sw, 0.1], [0.2, 0.1 + 0.05 * hit, 0.86 + 0.16 * hit], [0.3, -0.5, 1.12], ...FEET), l, w, Z, PI / 2 + 0.2 * m, look); const u = b.x(15), v = b.y(15), p = b.x(24), r = b.y(24), n = Math.hypot(p - u, r - v) || 1, dx = (p - u) / n, dy = (r - v) / n; q.strokeStyle = tone([96, 66, 44], mode, L); q.lineWidth = 0.07 * kk; q.lineCap = 'round'; q.beginPath(); q.moveTo(u, v); q.lineTo(p + dx * 0.22 * kk, r + dy * 0.22 * kk); q.stroke(); q.fillStyle = tone(c, mode, L); q.beginPath(); q.ellipse(u - dx * 0.04 * kk, v - dy * 0.04 * kk, 0.3 * kk, 0.17 * kk, Math.atan2(dy, dx), 0, TAU); q.fill(); };
    strings(-3.2, 0.2, CREW[1], [214, 120, 40], 1, 0.06 * sw); strings(2.2, 0.7, CREW[2], [44, 88, 150], -1, -0.04 * sw);
    const b = figure(s, P0(STAND, [0, 0.05 + 0.06 * sw, 0.25 * sw, 0.12], [0.3, 0.02, 1.44], [0.12 + 0.2 * up, -0.4, 0.95 + 0.5 * up], ...FEET), -0.7, 1.4, Z, PI / 2 - 0.15, CREW[0]); q.fillStyle = tone([40, 42, 50], mode, L); q.beginPath(); q.arc(b.x(15), b.y(15) - 0.08 * kk, 0.08 * kk, 0, TAU); q.fill();
  }), x, y, k);
}
/** Village musicians in red waistcoats: clarinets, trumpets, horns, tuba, a big drum. */
export function drawBrass(g, x, y, k, mode, f, plays) {
  lay(g, picture(`df-brass${plays ? f % 4 : 9}`, k, mode, wider([5, 4.4, 5, 0.6]), (q, cx, cy, kk) => {
    const s = turned(q, cx, cy, kk, mode), L = night(mode, 1.5), sw = plays ? Math.sin((f / 4) * TAU) * 0.07 : 0, gold = [236, 192, 84], r = mulberry32(9);
    for (let row = 0; row < 2; row++) for (let i = 0; i < 6; i++) {
      const l = -4 + i * 1.55 + (row ? 0.6 : 0), w = row ? 1 : -1.1, z = DECK.Z + (row ? 0 : 0.35), kind = row ? (i < 3 ? 'clarinet' : 'trumpet') : ['drum', 'horn', 'horn', 'trombone', 'tuba', 'tuba'][i], a = PI / 2 + sw + (r() - 0.5) * 0.3, look = VEST[(i * 2 + row * 3) % 5];
      if (!row) s.box(l - 0.78, l + 0.78, w - 0.5, w + 0.6, DECK.Z, z, [70, 72, 86], [104, 92, 80]);
      const up = plays ? 1 : 0, y0 = kind === 'clarinet' ? 1.12 : 1.4, hands = kind === 'drum' ? [[0.4, 0.42, 1.0 + 0.2 * (f % 2)], [0.4, -0.42, 1.2 - 0.2 * (f % 2)]] : [[0.34 * up + 0.12, 0.08, up ? y0 : 0.8], [0.4 * up + 0.12, -0.08, up ? y0 - 0.02 : 0.8]];
      const b = figure(s, P0(STAND, [0, 0.03, sw, 0], hands[0], hands[1], ...FEET), l, w, z, a, look), hx = b.x(6), hy = b.y(6) + 0.09 * kk, ux = (b.x(15) + b.x(24)) / 2, uy = (b.y(15) + b.y(24)) / 2; q.lineCap = 'round';
      const pipe = (x0, y0_, x1, y1, wide, c) => { q.strokeStyle = tone(c, mode, L); q.lineWidth = wide * kk; q.beginPath(); q.moveTo(x0, y0_); q.lineTo(x1, y1); q.stroke(); }, bell = (px, py, R, flat = 0.7) => { q.fillStyle = tone(gold, mode, L); q.beginPath(); q.ellipse(px, py, R * kk, R * flat * kk, 0, 0, TAU); q.fill(); q.fillStyle = tone([150, 106, 40], mode, L); q.beginPath(); q.ellipse(px, py + 0.02 * kk, R * 0.62 * kk, R * flat * 0.6 * kk, 0, 0, TAU); q.fill(); };
      if (kind === 'clarinet') pipe(hx, hy, ux, uy + 0.3 * kk, 0.07, [36, 34, 38]);
      else if (kind === 'trumpet') { pipe(hx, hy, ux, uy + 0.12 * kk, 0.08, gold); bell(ux, uy + 0.16 * kk, 0.13); }
      else if (kind === 'trombone') { pipe(hx, hy, ux + 0.1 * kk, uy + (0.3 + 0.14 * (f % 3)) * kk, 0.06, gold); bell(ux + 0.02 * kk, uy + 0.1 * kk, 0.15); }
      else if (kind === 'horn') { q.strokeStyle = tone(gold, mode, L); q.lineWidth = 0.08 * kk; q.beginPath(); q.arc(ux, uy + 0.12 * kk, 0.17 * kk, 0, TAU); q.stroke(); bell(ux + 0.2 * kk, uy + 0.24 * kk, 0.17); }
      else if (kind === 'tuba') { pipe(ux, uy + 0.4 * kk, ux, uy - 0.25 * kk, 0.3, gold); pipe(ux + 0.05 * kk, uy + 0.3 * kk, ux + 0.05 * kk, uy - 0.2 * kk, 0.1, [250, 222, 140]); bell(ux + 0.02 * kk, uy - 0.5 * kk, 0.32, 0.62); }
      else { q.fillStyle = tone([240, 238, 228], mode, L); q.beginPath(); q.ellipse(hx, uy + 0.18 * kk, 0.44 * kk, 0.42 * kk, 0, 0, TAU); q.fill(); q.strokeStyle = tone(RED, mode, L); q.lineWidth = 0.08 * kk; q.stroke(); }
    }
  }), x, y, k);
}
/** Coloured light on the stage: three lamps that change with the bars. */
export function drawBeams(g, x, y, k, mode, beat, strong) {
  if (mode === 'day') return; const n = Math.floor(beat / 4), a = strong * (dark(mode) ? 0.5 : 0.22);
  for (let i = 0; i < 4; i++) { const l = -3.6 + i * 2.4 + 0.7 * Math.sin(beat * 0.39 + i * 1.7), [u, v] = along(l, 0.8); blitGlow(g, x + u * k, y + (v - 2.2 * RISE) * k, 1.5 * k, BULBS[(n + i * 2) % 5], a, 2.1 * k); }
}

// ---- dodgems -----------------------------------------------------------------------------------------------------------------------------------------------
export const HALL2 = { L: 9.2, W: 5.1, Z: 0.35, TOP: 6.2 };
export function drawFloor(g, x, y, k, mode, on) {
  lay(g, picture(`df-floor${on ? 1 : 0}`, k, mode, wider([9.8, 8, 12.6, 3.4]), (q, cx, cy, kk) => {
    const s = turned(q, cx, cy, kk, mode), { L, W, Z } = HALL2, f = on ? night(mode, 2.2) : 1; s.shade(rect(0, 0, L, W), 4.6);
    s.box(-L, L, -W, W, 0, Z, [120, 60, 120], [92, 98, 112]); s.face([[-L, -W, Z], [L, -W, Z], [L, W, Z], [-L, W, Z]], [0, 0, 1], [96, 104, 122], f); s.face([[-L, W + 0.01, 0], [L, W + 0.01, 0], [L, W + 0.01, Z], [-L, W + 0.01, Z]], [0, 1, 0], [198, 64, 96], f);
    for (let i = 1; i < 9; i++) s.line([[-L + i * 2.04, -W, Z + 0.01], [-L + i * 2.04, W, Z + 0.01]], [82, 90, 106], 0.03, f); for (const w of [-1.7, 1.7]) s.line([[-L, w, Z + 0.01], [L, w, Z + 0.01]], [82, 90, 106], 0.03, f);
    for (let i = 0; i < 14; i++) { const a = -L + (i * 2 * L) / 14, b = -L + ((i + 1) * 2 * L) / 14; s.face([[a, -W, Z], [b, -W, Z], [b, -W, 2], [a, -W, 2]], [0, 1, 0], i % 2 ? [92, 74, 148] : [232, 188, 70], 0.95 * f); }
    s.line([[-L + 0.3, -W + 0.3, Z + 0.14], [L - 0.3, -W + 0.3, Z + 0.14], [L - 0.3, W - 0.3, Z + 0.14], [-L + 0.3, W - 0.3, Z + 0.14], [-L + 0.3, -W + 0.3, Z + 0.14]], [52, 52, 62], 0.22, f);
  }), x, y, k);
}
export function drawFloorRoof(g, x, y, k, mode, on, T) {
  lay(g, picture(`df-top${on ? 1 : 0}`, k, mode, wider([10.2, 8.8, 10.2, 3]), (q, cx, cy, kk) => {
    const s = turned(q, cx, cy, kk, mode), { L, W, Z, TOP } = HALL2, f = on ? night(mode, 1.7) * (mode === 'lamp' ? 0.82 : 1) : 1;
    for (const l of [-L + 0.2, -L / 3, L / 3, L - 0.2]) { s.line([[l, W - 0.1, Z], [l, W - 0.1, TOP - 0.7]], [238, 208, 110], 0.18, f); s.line([[l - 0.05, W - 0.08, Z], [l - 0.05, W - 0.08, TOP - 0.7]], WHITE, 0.05, f); }
    s.line([[-L + 0.2, -W + 0.1, Z], [-L + 0.2, -W + 0.1, TOP - 0.7]], [238, 208, 110], 0.18, f); const e = 0.45; s.face([[-L - e, -W - e, TOP], [L + e, -W - e, TOP], [L + e, W + e, TOP], [-L - e, W + e, TOP]], [0, 0, 1], [92, 74, 148], f);
    for (let i = 0; i < 9; i++) { const a = -L - e + (i * (2 * L + 2 * e)) / 9; if (i % 2 === 0) s.face([[a, -W - e, TOP + 0.01], [a + (2 * L + 2 * e) / 9, -W - e, TOP + 0.01], [a + (2 * L + 2 * e) / 9, W + e, TOP + 0.01], [a, W + e, TOP + 0.01]], [0, 0, 1], [112, 92, 172], f); }
    s.face([[-L - e, W + e, TOP - 0.85], [L + e, W + e, TOP - 0.85], [L + e, W + e, TOP], [-L - e, W + e, TOP]], [0, 1, 0], [222, 74, 104], 1.02 * f); s.face([[-L - e, W + e, TOP - 0.85], [-L - e, -W - e, TOP - 0.85], [-L - e, -W - e, TOP], [-L - e, W + e, TOP]], [-1, 0, 0], [222, 74, 104], f);
    // stars and flashes along the front
    for (let i = 0; i < 9; i++) { const l = -8 + i * 2, z = TOP - 0.43; if (i % 2) { const pts = []; for (let j = 0; j < 10; j++) { const a = (j / 10) * TAU - PI / 2, r = j % 2 ? 0.13 : 0.32; pts.push([l + Math.cos(a) * r, W + e + 0.02, z - Math.sin(a) * r]); } s.face(pts, [0, 1, 0], YELLOW, f); } else s.face([[l - 0.5, W + e + 0.02, z + 0.2], [l + 0.1, W + e + 0.02, z + 0.26], [l, W + e + 0.02, z + 0.04], [l + 0.5, W + e + 0.02, z + 0.02], [l - 0.2, W + e + 0.02, z - 0.3], [l - 0.02, W + e + 0.02, z - 0.04]], [0, 1, 0], WHITE, f); }
    s.line([[-L - e, W + e, TOP], [L + e, W + e, TOP]], WHITE, 0.07, f); s.line([[-L - e, W + e, TOP - 0.85], [L + e, W + e, TOP - 0.85]], WHITE, 0.07, f);
  }), x, y, k);
  if (on) lamps(g, x, y, k, mode, T, 'front');
}
/** Small lamps that run along an edge: painted once in three states. */
function lamps(g, x, y, k, mode, T, kind) {
  const n = Math.floor(T * 5) % 3; lay(g, picture(`df-run${kind}${n}`, k, mode, wider([10.2, 6.5, 10.2, 1]), (q, cx, cy, kk) => {
    const s = turned(q, cx, cy, kk, mode), { L, W, TOP } = HALL2;
    for (let i = 0; i <= 38; i++) { const l = -L - 0.4 + (i * (2 * L + 0.8)) / 38, on = i % 3 === n, c = on ? [255, 246, 200] : [214, 160, 90]; for (const z of [TOP - 0.06, TOP - 0.8]) { q.fillStyle = `rgb(${c.join(',')})`; q.beginPath(); q.arc(s.X(l, W + 0.47), s.Y(l, W + 0.47, z), Math.max(0.5, 0.075 * kk), 0, TAU); q.fill(); if (on && dark(mode)) blitGlow(q, s.X(l, W + 0.47), s.Y(l, W + 0.47, z), 0.34 * kk, BULBS[0], 0.6); } }
  }), x, y, k);
}
const PAINT = [RED, BLUE, YELLOW, GREEN, ORANGE, PINK, TEAL];
/** One dodgem, with somebody in it or empty. `a`: heading. */
export function drawBumper(g, x, y, k, mode, a, no, rider) {
  const n = ((Math.round((a / TAU) * 24) % 24) + 24) % 24, f = night(mode, 1.9);
  lay(g, picture(`df-car${no % 7}|${n}|${rider ? 1 : 0}`, k, mode, [1.2, 1.9, 1.2, 0.9], (q, cx, cy, kk) => {
    const s = pen(q, cx, cy, kk, mode, (n / 24) * TAU), c = PAINT[no % 7], round = (L, W, z, col, m = 1) => { const p = []; for (let i = 0; i < 24; i++) { const t = (i / 24) * TAU, r = (v, e) => Math.sign(v) * Math.abs(v) ** e; p.push([L * r(Math.cos(t), 0.65), W * r(Math.sin(t), 0.65), z]); } q.fillStyle = s.lit(col, [0, 0, 1], m); q.beginPath(); p.forEach((v, i) => (i ? q.lineTo(s.X(v[0], v[1]), s.Y(...v)) : q.moveTo(s.X(v[0], v[1]), s.Y(...v)))); q.closePath(); q.fill(); };
    q.fillStyle = 'rgba(10,12,24,0.3)'; q.beginPath(); q.ellipse(cx, cy, 0.95 * kk, 0.5 * kk, 0, 0, TAU); q.fill();
    for (let i = 0; i < 4; i++) round(0.98, 0.7, 0.1 + i * 0.06, [44, 44, 54], f * (0.8 + i * 0.1)); for (let i = 0; i < 6; i++) round(0.84, 0.56, 0.32 + i * 0.05, c, f * (0.72 + i * 0.055)); round(0.42, 0.4, 0.6, [58, 50, 60], f);
    if (rider) figure({ ...s, X: (l, w) => s.X(l, w), Y: s.Y }, P0([0, 0, 0.4], [0, 0.05, 0, 0], [0.42, 0.12, 0.74], [0.42, -0.12, 0.74], [0.4, 0.1, 0.2], [0.4, -0.1, 0.2]), -0.18, 0, 0.22, (n / 24) * TAU, LOOKS[(no * 5 + 2) % DRY], 1.06);
    s.line([[0.42, -0.24, 0.72], [0.42, 0.24, 0.72]], [40, 40, 48], 0.07, f); const nose = s.X(0.82, 0), ny = s.Y(0.82, 0, 0.5); q.fillStyle = 'rgb(255,250,220)'; q.beginPath(); q.arc(nose, ny, 0.08 * kk, 0, TAU); q.fill();
    s.line([[-0.78, 0, 0.5], [-0.86, 0, 2.6]], STEEL, 0.04, f);
  }), x, y, k);
}
export function drawSpark(g, x, y, k, f) { g.strokeStyle = `rgba(255,244,170,${1 - f})`; g.lineWidth = Math.max(0.6, 0.04 * k); g.beginPath(); for (let i = 0; i < 6; i++) { const a = i * 1.05 + 0.4, r0 = (0.1 + 0.4 * f) * k, r1 = (0.25 + 0.7 * f) * k; g.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0 * 0.7); g.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1 * 0.7); } g.stroke(); }

/** While a ride is set up or taken apart, its parts come one after the other: sets how much of the part between `a` and `z` is there. */
const built = (g, b) => { const was = g.globalAlpha; return (a, z) => { const f = Math.max(0, Math.min(1, (b - a) / (z - a))); g.globalAlpha = was * f; return f > 0; }; };

// ---- carousel ----------------------------------------------------------------------------------------------------------------------------------------------
const HORSE = [[244, 240, 230], [188, 128, 76], [92, 74, 66]], SADDLE = [RED, BLUE, GREEN];
function horse(g, x, y, k, mode, a, no, rider) {
  const n = ((Math.round((a / TAU) * 16) % 16) + 16) % 16;
  lay(g, picture(`df-horse${no % 3}|${n}|${rider ? 1 : 0}`, k, mode, [1.35, 2.5, 1.35, 0.5], (q, cx, cy, kk) => {
    const s = pen(q, cx, cy, kk, mode, (n / 16) * TAU), f = night(mode, 1.7), c = HORSE[no % 3], dark = c.map((v) => v * 0.78), mane = no % 3 ? [48, 38, 34] : [214, 176, 96], near = Math.cos((n / 16) * TAU) >= 0 ? 1 : -1;
    const legs = (w, m) => { for (const [l, b, e] of [[0.42, 0.72, 0.42], [-0.44, -0.3, -0.62]]) s.line([[l, w, 0.95], [b, w, 0.58], [e, w, 0.34]], m, 0.11, f); };
    legs(-0.14 * near, dark); s.line([[-0.55, 0, 1.12], [-0.86, 0, 0.98], [-0.92, 0, 0.6]], mane, 0.12, f);
    s.line([[-0.42, 0, 1.04], [0.4, 0, 1.06]], dark, 0.46, f); s.line([[-0.4, 0, 1.1], [0.38, 0, 1.12]], c, 0.34, f); s.line([[0.44, 0, 1.16], [0.74, 0, 1.62]], c, 0.25, f); s.line([[0.76, 0, 1.66], [1.02, 0, 1.5]], c, 0.19, f); s.line([[0.4, 0, 1.4], [0.62, 0, 1.78]], mane, 0.1, f); s.line([[0.72, 0, 1.76], [0.7, 0, 1.88]], c, 0.06, f); s.dot(0.84, 0.05 * near, 1.66, 0.03, [20, 20, 24], f);
    legs(0.14 * near, c); s.line([[-0.12, 0, 1.32], [0.14, 0, 1.32]], SADDLE[no % 3], 0.2, f); s.line([[0, 0.2 * near, 1.24], [0.02, 0.2 * near, 0.92]], SADDLE[no % 3], 0.22, f); s.line([[0.5, 0.12 * near, 1.3], [0.42, 0.16 * near, 1.0]], YELLOW, 0.05, f);
    if (rider) figure(s, P0([0, 0, 0], [0, 0.1, 0, 0], [0.34, 0.06, 0.42], [0.34, -0.06, 0.42], [0.12, 0.3, -0.42], [0.12, -0.3, -0.42]), 0, 0, 1.42, (n / 16) * TAU, LOOKS[(no * 7 + 3) % DRY], 0.74);
  }), x, y, k);
}
/** The whole carousel. `a`: how far it has turned, `riders(i)`: is seat i taken. */
export function drawCarousel(g, x, y, k, mode, a, seats, R, riders, on, T, b = 1) {
  const f = on ? 1 : 0, parts = built(g, b);
  parts(0, 0.15); lay(g, picture(`df-merry${f}`, k, mode, [5.8, 5.4, 8, 3.6], (q, cx, cy, kk) => { const s = pen(q, cx, cy, kk, mode), l = f ? night(mode, 2.1) : 1; s.shade(Array.from({ length: 12 }, (_, i) => [Math.cos((i / 12) * TAU) * 5, Math.sin((i / 12) * TAU) * 5]), 3.6); disc(s, 0, 0, 0.36, 5.1, [206, 168, 112], l, 0, RED); disc(s, 0, 0, 0.37, 4.8, [222, 188, 132], l); for (let i = 0; i < 24; i++) { const t = (i / 24) * TAU; s.line([[Math.cos(t) * 1, Math.sin(t) * 1, 0.38], [Math.cos(t) * 4.8, Math.sin(t) * 4.8, 0.38]], [196, 158, 104], 0.03, l); } }), x, y, k);
  const b2 = b, all = []; for (let i = 0; i < seats; i++) { const b = a + (i / seats) * TAU, r = R[i % 2]; all.push([Math.sin(b), i, b, r]); } all.sort((p, q) => p[0] - q[0]); let core = false;
  const middle = () => { core = true; parts(0.15, 0.3); lay(g, picture(`df-core${f}|${Math.floor((((a / TAU) * 8) % 1 + 1) * 6) % 6}`, k, mode, [1.4, 4.6, 1.4, 1], (q, cx, cy, kk) => { const s = pen(q, cx, cy, kk, mode), l = f ? night(mode, 2.1) : 1, turn = (Math.floor((((a / TAU) * 8) % 1 + 1) * 6) % 6) / 6 * (TAU / 8); for (let i = 0; i < 16; i++) { const p = turn + (i / 16) * TAU, r = turn + ((i + 1) / 16) * TAU; s.face([[Math.cos(p) * 1.1, Math.sin(p) * 1.1, 0.4], [Math.cos(r) * 1.1, Math.sin(r) * 1.1, 0.4], [Math.cos(r) * 1.1, Math.sin(r) * 1.1, 3.8], [Math.cos(p) * 1.1, Math.sin(p) * 1.1, 3.8]], [Math.cos((p + r) / 2), Math.sin((p + r) / 2), 0], i % 2 ? [236, 224, 190] : [150, 190, 214], l); } }), x, y, k); };
  const gold = tone([240, 206, 110], mode, on ? night(mode, 1.7) : 1);
  for (const [deep, i, b, r] of all) {
    if (!core && deep > -0.05) middle(); if (b2 < 0.3 + (0.45 * i) / seats) continue; parts(0, 0.01); const bob = 0.24 * Math.sin(a * 5 + i * 2.1), px = x + Math.cos(b) * r * k, py = y + Math.sin(b) * r * 0.5 * k;
    g.strokeStyle = gold; g.lineWidth = Math.max(0.7, 0.07 * k); g.beginPath(); g.moveTo(px, py - 0.4 * RISE * k); g.lineTo(px, py - 3.75 * RISE * k); g.stroke(); horse(g, px, py - (0.3 + bob) * RISE * k, k, mode, b + PI / 2, i, riders(i));
  }
  if (!parts(0.8, 1)) { parts(0, 0.01); return; }
  const step = Math.floor((((a / TAU) * 8) % 1 + 1) * 12) % 12;      // the roof has eight pairs of stripes: twelve pictures show the whole turn
  lay(g, picture(`df-cap${f}|${step}`, k, mode, [5.7, 7.6, 5.7, 0.2], (q, cx, cy, kk) => {
    const s = pen(q, cx, cy, kk, mode), l = f ? night(mode, 1.75) : 1, t0 = (step / 12) * (TAU / 8), at = (t, r, z) => [Math.cos(t) * r, Math.sin(t) * r, z], N = 16, wedge = [];
    for (let i = 0; i < N; i++) { const p = t0 + (i / N) * TAU, r = t0 + ((i + 1) / N) * TAU; wedge.push([Math.sin((p + r) / 2), p, r, i]); } wedge.sort((p, r) => p[0] - r[0]);
    for (const [, p, r, i] of wedge) { const m = (p + r) / 2, c = i % 2 ? WHITE : RED, pts = [at(p, 5.25, 3.9)]; for (let j = 1; j <= 3; j++) pts.push(at(p + ((r - p) * j) / 3, 5.25, 3.9)); pts.push(at(r, 2.4, 5.1), [0, 0, 6]); pts.push(at(p, 2.4, 5.1)); s.face(pts, [Math.cos(m) * 0.4, Math.sin(m) * 0.4, 1], c, l); }
    for (const [d, p, r, i] of wedge) if (d > -0.15) { const pts = []; for (let j = 0; j <= 3; j++) pts.push(at(p + ((r - p) * j) / 3, 5.3, 3.95)); for (let j = 6; j >= 0; j--) pts.push(at(p + ((r - p) * j) / 6, 5.3, 3.5 - 0.26 * Math.sin((j / 6) * PI))); s.face(pts, [Math.cos((p + r) / 2), Math.sin((p + r) / 2), 0], i % 2 ? YELLOW : [46, 92, 160], l); }
    s.tub(0, 0, 6, 6.3, 0.16, 0.1, YELLOW); s.cloth([[0, 0, 7], [0.8, 0, 6.8], [0, 0, 6.6]], [0, 1, 0], RED, l); s.line([[0, 0, 6.2], [0, 0, 7]], YELLOW, 0.05, l);
    if (f) for (let i = 0; i < 32; i++) { const t = t0 + (i / 32) * TAU; if (Math.sin(t) < -0.1) continue; const u = s.X(Math.cos(t) * 5.32, 0), v = s.Y(0, Math.sin(t) * 5.32, 3.62); q.fillStyle = 'rgb(255,240,190)'; q.beginPath(); q.arc(u, v, Math.max(0.5, 0.07 * kk), 0, TAU); q.fill(); if (dark(mode)) blitGlow(q, u, v, 0.36 * kk, BULBS[0], 0.5); }
  }), x, y, k);
  parts(0, 0.01); if (on && mode !== 'day') blitGlow(g, x, y - 1.4 * k, 5.4 * k, '255,206,130', dark(mode) ? 0.42 : 0.16, 2.6 * k);
}

// ---- the ride with the little jets -------------------------------------------------------------------------------------------------------------------------
function jet(g, x, y, k, mode, a, no, rider) {
  const n = ((Math.round((a / TAU) * 24) % 24) + 24) % 24;
  lay(g, picture(`df-jet${no % 4}|${n}|${rider ? 1 : 0}`, k, mode, [1.7, 2.1, 1.7, 1.2], (q, cx, cy, kk) => {
    const s = pen(q, cx, cy, kk, mode, (n / 24) * TAU), f = night(mode, 1.8), c = [WHITE, RED, [70, 130, 200], YELLOW][no % 4], d = c.map((v) => v * 0.8), near = Math.cos((n / 24) * TAU) >= 0 ? 1 : -1, wing = (e) => s.face([[0.25, 0.2 * e, 0.1], [-0.5, 0.2 * e, 0.1], [-0.75, 1 * e, 0.12], [-0.4, 1 * e, 0.12]], [0, 0, 1], no % 4 === 1 ? WHITE : RED, f);
    wing(-near); s.line([[-0.95, 0, 0.12], [0.8, 0, 0.12]], d, 0.6, f); s.line([[-0.9, 0, 0.2], [0.9, 0, 0.2]], c, 0.44, f); s.line([[1, 0, 0.16], [1.3, 0, 0.12]], c, 0.2, f);
    if (rider) for (const l of [0.2, -0.35]) figure(s, P0([0, 0, 0], [0, 0.02, 0, 0], [0.34, 0.12, 0.3], [0.34, -0.12, 0.3], [0.5, 0.1, -0.1], [0.5, -0.1, -0.1]), l, 0, 0.24, (n / 24) * TAU, LOOKS[(no * 3 + (l > 0 ? 1 : 9)) % DRY], 0.8);
    s.line([[-0.6, 0, 0.38], [0.45, 0, 0.38]], d, 0.12, f); s.face([[-0.7, 0, 0.3], [-1.15, 0, 1.0], [-1.35, 0, 1.0], [-1.1, 0, 0.25]], [0, near, 0], no % 4 === 1 ? WHITE : RED, f); s.face([[-0.7, 0, 0.3], [-1.15, 0, 1.0], [-1.35, 0, 1.0], [-1.1, 0, 0.25]], [0, -near, 0], no % 4 === 1 ? WHITE : RED, f); wing(near);
  }), x, y, k);
}
export function drawJets(g, x, y, k, mode, a, v, seats, R, riders, on, T, b = 1) {
  const f = on ? 1 : 0, b2 = b, parts = built(g, b);
  parts(0, 0.2); lay(g, picture(`df-jetbase${f}`, k, mode, [8, 5, 8.6, 4.6], (q, cx, cy, kk) => { const s = pen(q, cx, cy, kk, mode), l = f ? night(mode, 2) : 1; q.fillStyle = 'rgba(12,14,28,0.22)'; q.beginPath(); q.ellipse(cx + 0.6 * kk, cy + 0.1 * kk, 7.6 * kk, 3.8 * kk, 0, 0, TAU); q.fill(); disc(s, 0, 0, 0.3, 7.4, [120, 126, 142], l, 0, [50, 90, 150]); disc(s, 0, 0, 0.31, 7, [148, 154, 168], l); disc(s, 0, 0, 0.32, 3.4, [68, 82, 128], l); for (let i = 0; i < 12; i++) { const t = (i / 12) * TAU; s.line([[Math.cos(t) * 3.5, Math.sin(t) * 3.5, 0.32], [Math.cos(t) * 6.9, Math.sin(t) * 6.9, 0.32]], [128, 134, 150], 0.04, l); } }), x, y, k);
  const list = []; for (let i = 0; i < seats; i++) { const b = a + (i / seats) * TAU, z = 1.05 + v * (1.5 + 1.25 * Math.sin(b * 2 + a * 0.35)); list.push([Math.sin(b), i, b, z]); } list.sort((p, q) => p[0] - q[0]);
  const l = on ? night(mode, 1.8) : 1, arm = tone([214, 220, 230], mode, l), arm2 = tone([128, 136, 152], mode, l); let core = false;
  const middle = () => { core = true; parts(0.2, 0.35); lay(g, picture(`df-hub${f}`, k, mode, [1.8, 5.6, 1.8, 1], (q, cx, cy, kk) => { const s = pen(q, cx, cy, kk, mode), m = f ? night(mode, 2) : 1; s.tub(0, 0, 0.3, 2.1, 1.25, 0.8, BLUE, [90, 150, 214]); disc(s, 0, 0, 2.2, 1.0, WHITE, m, 2.02, RED); s.tub(0, 0, 2.2, 3.9, 0.42, 0.14, [226, 232, 240]); s.tub(0, 0, 3.9, 4.6, 0.3, 0.02, RED); }), x, y, k); };
  for (const [deep, i, b, z] of list) {
    if (!core && deep > 0) middle(); if (b2 < 0.4 + (0.6 * i) / seats) continue; parts(0, 0.01); const c = Math.cos(b), s = Math.sin(b), x0 = x + c * 0.9 * k, y0 = y + (s * 0.45 - 1.9 * RISE) * k, x1 = x + c * R * k, y1 = y + (s * R * 0.5 - z * RISE) * k;
    if (k > 2.4) { g.fillStyle = 'rgba(12,14,28,0.24)'; g.beginPath(); g.ellipse(x1 + z * 0.3 * k, y + (s * R * 0.5 - 0.35 - z * 0.3) * k, 0.8 * k, 0.4 * k, 0, 0, TAU); g.fill(); }
    g.lineCap = 'round'; g.strokeStyle = arm2; g.lineWidth = Math.max(0.8, 0.2 * k); g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); g.strokeStyle = arm; g.lineWidth = Math.max(0.5, 0.09 * k); g.beginPath(); g.moveTo(x0, y0 - 0.05 * k); g.lineTo(x1, y1 - 0.05 * k); g.stroke();
    jet(g, x1, y1, k, mode, b + PI / 2, i, riders(i)); if (on && mode !== 'day') { const m = (Math.floor(T * 4) + i) % 3 === 0 ? 0.75 : 0.35, h = 0.55; blitGlow(g, x0 + (x1 - x0) * h, y0 + (y1 - y0) * h, 0.7 * k, BULBS[i % 5], dark(mode) ? m : m * 0.4); }
  }
  parts(0, 0.01); if (on && mode !== 'day') blitGlow(g, x, y - 1.6 * k, 5 * k, '150,190,255', dark(mode) ? 0.4 : 0.14, 2.8 * k);
}

// ---- for the children --------------------------------------------------------------------------------------------------------------------------------------
/** A bouncy castle in the shape of a church. `kids`: heights of the children who jump, or null. */
export function drawBouncy(g, x, y, k, mode, kids) {
  const box = [4.2, 7.4, 5.4, 2.8], c1 = [98, 166, 222], c2 = [250, 214, 92], c3 = [232, 98, 88];
  lay(g, picture('df-bouncy', k, mode, wider(box), (q, cx, cy, kk) => {
    const s = turned(q, cx, cy, kk, mode), f = night(mode, 1.2), roll = (pts, rgb, wide) => { s.line(pts, rgb.map((v) => v * 0.8), wide, f); q.save(); q.translate(-0.05 * kk, -0.06 * kk); s.line(pts, rgb, wide * 0.7, f); q.restore(); };
    s.shade(rect(0, 0, 3.2, 2.6), 2.4); s.box(-3.2, 3.2, -2.6, 2.6, 0, 0.6, c3, [252, 226, 140]); for (let i = 1; i < 7; i++) s.line([[-3 + i * 0.86, -2.5, 0.61], [-3 + i * 0.86, 2.5, 0.61]], [236, 200, 104], 0.07, f);
    // back wall with nave and tower
    s.face([[-3, -2.4, 0.6], [3, -2.4, 0.6], [3, -2.4, 2.9], [-3, -2.4, 2.9]], [0, 1, 0], [244, 240, 226], f); s.face([[-3.3, -2.35, 2.8], [1, -2.35, 2.8], [0.6, -2.35, 4], [-2.9, -2.35, 4]], [0, 1, 0.3], c3, f);
    for (const l of [-2.2, -1, 0.2]) { s.face([[l - 0.28, -2.3, 1.3], [l + 0.28, -2.3, 1.3], [l + 0.28, -2.3, 2.1], [l, -2.3, 2.5], [l - 0.28, -2.3, 2.1]], [0, 1, 0], c1, f); }
    roll([[1.2, -2.3, 0.7], [1.2, -2.3, 4.5]], WHITE, 0.4); roll([[2.8, -2.3, 0.7], [2.8, -2.3, 4.5]], WHITE, 0.4); s.face([[1.2, -2.32, 0.6], [2.8, -2.32, 0.6], [2.8, -2.32, 4.6], [1.2, -2.32, 4.6]], [0, 1, 0], [250, 247, 236], f); s.face([[0.9, -2.25, 4.5], [3.1, -2.25, 4.5], [2, -2.25, 7]], [0, 1, 0.2], c3, f);
    s.dot(2, -2.25, 3.8, 0.42, WHITE, f, 0.98); s.dot(2, -2.25, 3.8, 0.34, [60, 78, 120], f, 0.98); s.line([[2, -2.2, 3.8], [2, -2.2, 4.06]], YELLOW, 0.05, f); s.line([[2, -2.2, 3.8], [2.17, -2.2, 3.72]], YELLOW, 0.05, f);
  }), x, y, k);
  if (kids) kids.forEach((h, i) => { const [u, v] = along([-1.9, -0.7, 0.4, 1.6, -0.1][i], [-0.8, 0.6, -0.9, 0.3, 1.4][i]); drawGuest(g, x + u * k, y + (v - (0.6 + h * 0.85) * RISE) * k, k * 0.68, mode, (i * 5 + 1) % DRY, h > 0.35 ? SIT.stoodA : SIT.stand, 1.2 + i, k); });
  lay(g, picture('df-bouncy2', k, mode, wider(box), (q, cx, cy, kk) => {
    const s = turned(q, cx, cy, kk, mode), f = night(mode, 1.2), roll = (pts, rgb, wide) => { s.line(pts, rgb.map((v) => v * 0.8), wide, f); q.save(); q.translate(-0.06 * kk, -0.07 * kk); s.line(pts, rgb, wide * 0.68, f); q.restore(); };
    for (const e of [-1, 1]) { for (const z of [0.95, 1.4, 1.85]) roll([[3 * e, -2.3, z], [3 * e, 2.4, z]], z > 1 && z < 1.6 ? c2 : c1, 0.5); roll([[3 * e, 2.45, 0.7], [3 * e, 2.45, 2.5]], c3, 0.56); s.dot(3 * e, 2.45, 2.85, 0.32, c2, f, 0.96); }
    roll([[-2.6, 2.6, 0.42], [2.6, 2.6, 0.42]], c1, 0.44);
  }), x, y, k);
}
/** Three trampolines in a frame with rubber ropes. `kids`: [height 0..1, turn] or null for each. */
export function drawBungee(g, x, y, k, mode, kids) {
  lay(g, picture('df-bungee', k, mode, wider([4.8, 3.4, 5.6, 2.4]), (q, cx, cy, kk) => {
    const s = turned(q, cx, cy, kk, mode), f = night(mode, 1.2); s.shade(rect(0, 0, 4, 1.4), 0.8);
    for (const l of [-2.6, 0, 2.6]) { for (const [a, b] of [[-1.1, -1.1], [1.1, -1.1], [1.1, 1.1], [-1.1, 1.1]]) s.line([[l + a, b, 0], [l + a, b, 0.8]], STEEL, 0.06, f); s.box(l - 1.2, l + 1.2, -1.2, 1.2, 0.72, 0.84, BLUE, BLUE); s.face([[l - 0.95, -0.95, 0.85], [l + 0.95, -0.95, 0.85], [l + 0.95, 0.95, 0.85], [l - 0.95, 0.95, 0.85]], [0, 0, 1], [48, 50, 60], f); }
  }), x, y, k);
  const f = night(mode, 1.2), pole = (l0, l1, w) => { g.strokeStyle = tone([226, 84, 60], mode, f); g.lineWidth = Math.max(0.8, 0.13 * k); g.lineCap = 'round'; g.beginPath(); const [u0, v0] = along(l0, w), [u1, v1] = along(l1, w); g.moveTo(x + u0 * k, y + v0 * k); g.lineTo(x + u1 * k, y + (v1 - 6.4 * RISE) * k); g.stroke(); };
  for (const l of [-3.9, -1.3, 1.3, 3.9]) pole(l, l * 1.04, -0.2);
  kids.forEach((q, i) => {
    if (!q) return; const l = -2.6 + i * 2.6, z = 0.86 + q[0] * 3.3, [pu, pv] = along(l, 0), u = x + pu * k, v = y + (pv - (z + 0.95) * RISE) * k; g.strokeStyle = tone([240, 214, 90], mode, f); g.lineWidth = Math.max(0.6, 0.05 * k); g.beginPath(); for (const e of [-1, 1]) { const [tu, tv] = along((l + e * 1.32) * 1.04, -0.2); g.moveTo(x + tu * k, y + (tv - 6.3 * RISE) * k); g.lineTo(u + e * 0.2 * k, v); } g.stroke();
    g.save(); g.translate(u, v); g.rotate(q[1]); drawGuest(g, 0, 0.95 * RISE * k, k * 0.76, mode, (i * 6 + 4) % DRY, q[0] > 0.3 ? SIT.stoodA : SIT.stand, 1.57, k); g.restore();
  });
}
export function drawGoal(g, x, y, k, mode, shot, busy) {
  lay(g, picture('df-goal', k, mode, wider([2.6, 3.4, 3.6, 1]), (q, cx, cy, kk) => {
    const s = turned(q, cx, cy, kk, mode), f = night(mode, 1.2); s.shade(rect(0, 0, 1.9, 0.2), 2.1); s.face([[-1.9, 0, 0], [1.9, 0, 0], [1.9, 0, 2.2], [-1.9, 0, 2.2]], [0, 1, 0], [238, 240, 236], f);
    for (let i = 1; i < 8; i++) s.line([[-1.9 + i * 0.475, 0.01, 0.05], [-1.9 + i * 0.475, 0.01, 2.15]], [206, 212, 210], 0.03, f); s.line([[-1.95, 0.02, 0], [-1.95, 0.02, 2.25], [1.95, 0.02, 2.25], [1.95, 0.02, 0]], RED, 0.12, f);
    for (const [l, z] of [[-1.15, 0.5], [1.15, 1.6]]) { s.dot(l, 0.03, z, 0.42, RED, f, 0.98); s.dot(l, 0.03, z, 0.34, [40, 46, 56], f, 0.98); }
  }), x, y, k);
  if (!busy) return; const [pu, pv] = along(-0.4, 4.6), bx = x + pu * k, by = y + pv * k, r = shot.run; drawGuest(g, bx - 0.4 * (1 - r) * k, by + 0.5 * (1 - r) * k + 0.12 * k, k * 0.78, mode, 8, shot.kick > 0.4 ? SIT.talk : SIT.stand, -1.4, k);
  const ball = (u, v) => { g.fillStyle = 'rgba(14,18,30,0.25)'; g.beginPath(); g.ellipse(u, v + 0.1 * k, 0.12 * k, 0.05 * k, 0, 0, TAU); g.fill(); g.fillStyle = tone([250, 250, 248], mode, 1.1); g.beginPath(); g.arc(u, v, 0.12 * k, 0, TAU); g.fill(); };
  if (shot.x < 0) ball(bx + 0.2 * k, by - 0.12 * k); else { const h = shot.x, tl = shot.hole ? (shot.side > 0 ? 1.15 : -1.15) : shot.side * 1.6, tz = shot.hole ? (shot.side > 0 ? 1.6 : 0.5) : 0.3 + 1.6 * shot.high, [tu, tv] = along(tl, 0); ball(bx + 0.2 * k + (x + tu * k - bx - 0.2 * k) * h, by - 0.12 * k + (y + (tv - tz * RISE) * k - by + 0.12 * k) * h - Math.sin(h * PI) * 0.4 * k); }
}
export function drawTank(g, x, y, k, mode, T, busy) {
  lay(g, picture('df-tank', k, mode, [2.2, 4.2, 3.4, 1.4], (q, cx, cy, kk) => {
    const s = pen(q, cx, cy, kk, mode); s.shade(rect(0, 0, 1.5, 1.5), 2.2); disc(s, 0, 0, 0.3, 1.65, STEEL, 1, 0, DARK); const u = cx, R = 1.5 * kk, top = s.Y(0, 0, 2.9), low = s.Y(0, 0, 0.3), w = q.createLinearGradient(u - R, 0, u + R, 0), c = dark(mode) ? [[26, 96, 146], [96, 198, 226], [22, 78, 128]] : [[46, 134, 184], [142, 214, 234], [38, 112, 166]]; c.forEach((v, i) => w.addColorStop([0, 0.36, 1][i], `rgb(${v.join(',')})`));
    q.fillStyle = w; q.beginPath(); q.ellipse(u, low, R, R / 2, 0, 0, PI); q.lineTo(u - R, top); q.ellipse(u, top, R, R / 2, 0, PI, 0, true); q.closePath(); q.fill(); q.fillStyle = dark(mode) ? 'rgb(130,214,236)' : 'rgb(190,232,242)'; q.beginPath(); q.ellipse(u, top, R, R / 2, 0, 0, TAU); q.fill();
    for (const l of [1.62, 1.95]) s.line([[l, 0.5, 0], [l, 0.5, 3.3]], STEEL, 0.06); for (let i = 0; i < 8; i++) s.line([[1.62, 0.5, 0.4 + i * 0.36], [1.95, 0.5, 0.4 + i * 0.36]], STEEL, 0.05);
  }), x, y, k);
  if (busy) {
    const z = 1.5 + 0.35 * Math.sin(T * 0.5), l = 0.5 * Math.sin(T * 0.31), was = g.globalAlpha; g.globalAlpha = was * 0.82; g.save(); g.translate(x + l * k, y - z * RISE * k); g.rotate((Math.cos(T * 0.31) > 0 ? 1.1 : -1.1) + 0.1 * Math.sin(T)); drawDiver(g, k, mode, T); g.restore();
    g.fillStyle = 'rgba(236,250,255,0.75)'; for (let i = 0; i < 7; i++) { const f = (T * 0.45 + i / 7) % 1; g.beginPath(); g.arc(x + (l + 0.12 * Math.sin(T * 3 + i * 2)) * k, y - (z + 0.35 + f * (2.75 - z - 0.35)) * RISE * k, (0.03 + 0.05 * f) * k, 0, TAU); g.fill(); } g.globalAlpha = was;
  }
  lay(g, picture('df-glass', k, mode, [1.8, 4, 1.8, 1], (q, cx, cy, kk) => { const s = pen(q, cx, cy, kk, mode), R = 1.5 * kk, top = s.Y(0, 0, 2.95), low = s.Y(0, 0, 0.3); q.strokeStyle = 'rgba(240,250,255,0.55)'; q.lineWidth = 0.14 * kk; q.beginPath(); q.moveTo(cx - R * 0.66, top + 0.5 * kk); q.lineTo(cx - R * 0.66, low + 0.2 * kk); q.stroke(); q.strokeStyle = tone([210, 218, 226], mode, 1.2); q.lineWidth = 0.09 * kk; q.beginPath(); q.ellipse(cx, top, R, R / 2, 0, 0, TAU); q.stroke(); }), x, y, k);
}
function drawDiver(g, k, mode, T) {
  const kick = Math.sin(T * 4) * 0.14; g.lineCap = 'round'; const line = (c, w, ...p) => { g.strokeStyle = tone(c, mode, 1.3); g.lineWidth = w * k; g.beginPath(); p.forEach((q, i) => (i ? g.lineTo(q[0] * k, q[1] * k) : g.moveTo(q[0] * k, q[1] * k))); g.stroke(); };
  line([40, 44, 56], 0.16, [-0.05, 0.25], [-0.08 + kick, 0.75]); line([40, 44, 56], 0.16, [0.05, 0.25], [0.08 - kick, 0.75]); line(YELLOW, 0.12, [-0.08 + kick, 0.78], [-0.12 + kick * 1.6, 1.08]); line(YELLOW, 0.12, [0.08 - kick, 0.78], [0.12 - kick * 1.6, 1.08]);
  line([48, 54, 70], 0.3, [0, -0.2], [0, 0.25]); line(ORANGE, 0.16, [0.16, -0.22], [0.16, 0.2]); line([48, 54, 70], 0.1, [-0.1, -0.2], [-0.34, 0.06]); g.fillStyle = tone([236, 194, 156], mode, 1.2); g.beginPath(); g.arc(0, -0.48 * k, 0.15 * k, 0, TAU); g.fill(); line([30, 34, 44], 0.12, [-0.12, -0.5], [0.06, -0.52]);
}
export function drawEngine(g, x, y, k, mode, T, on) {
  lay(g, picture('df-engine', k, mode, wider([4.8, 5, 6.4, 2.2]), (q, cx, cy, kk) => {
    const s = turned(q, cx, cy, kk, mode), f = night(mode, 1.35), red = [206, 40, 40], L = 4.1, W = 1.22; s.shade(rect(0, 0, L, W), 2.7);
    for (const l of [-2.6, 2.7]) { s.tub(l, 0, 0.1, 0.12, 0.01, 0.01, DARK); s.dot(l, W, 0.52, 0.52, [30, 30, 36], 1, 0.98); s.dot(l, W + 0.02, 0.52, 0.27, [190, 194, 200], f, 0.98); }
    s.box(-L, L - 1.9, -W, W, 0.55, 2.75, red, [226, 226, 222]); s.box(L - 1.9, L, -W, W, 0.5, 2.5, red, [236, 236, 230]); for (const l of [-2.6, 2.7]) { s.dot(l, W + 0.01, 0.56, 0.6, [60, 20, 22], 1, 0.96); s.dot(l, W + 0.02, 0.52, 0.5, [30, 30, 36], 1, 0.98); s.dot(l, W + 0.03, 0.52, 0.25, [190, 194, 200], f, 0.98); }
    for (let i = 0; i < 3; i++) { const l = -3.85 + i * 1.95; if (i !== 1) { s.face([[l, W + 0.01, 1.15], [l + 1.7, W + 0.01, 1.15], [l + 1.7, W + 0.01, 2.5], [l, W + 0.01, 2.5]], [0, 1, 0], [186, 190, 196], f); for (let j = 1; j < 6; j++) s.line([[l, W + 0.02, 1.15 + j * 0.225], [l + 1.7, W + 0.02, 1.15 + j * 0.225]], [150, 154, 162], 0.025, f); } else { s.face([[l, W + 0.01, 1.15], [l + 1.7, W + 0.01, 1.15], [l + 1.7, W + 0.01, 2.5], [l, W + 0.01, 2.5]], [0, 1, 0], [58, 58, 66], f); for (let j = 0; j < 3; j++) s.dot(l + 0.35 + j * 0.5, W + 0.03, 1.5, 0.2, [226, 186, 70], f, 0.98); s.line([[l + 0.2, W + 0.03, 2.1], [l + 1.5, W + 0.03, 2.1]], STEEL, 0.1, f); } }
    s.face([[2.55, W + 0.01, 1.45], [3.7, W + 0.01, 1.45], [3.55, W + 0.01, 2.3], [2.55, W + 0.01, 2.3]], [0, 1, 0], [120, 160, 190], f); s.face([[L + 0.01, -W + 0.15, 1.4], [L + 0.01, W - 0.15, 1.4], [L + 0.01, W - 0.15, 2.3], [L + 0.01, -W + 0.15, 2.3]], [1, 0, 0], [130, 172, 200], f);
    s.line([[-L, W + 0.02, 0.88], [L, W + 0.02, 0.88]], [246, 236, 90], 0.16, f); s.line([[-L, W + 0.02, 1.02], [L, W + 0.02, 1.02]], WHITE, 0.06, f);
    for (const w of [-0.35, 0.35]) s.line([[-3.9, w, 2.98], [2, w, 2.98]], [206, 210, 216], 0.08, f); for (let i = 0; i < 13; i++) s.line([[-3.7 + i * 0.45, -0.35, 2.98], [-3.7 + i * 0.45, 0.35, 2.98]], [206, 210, 216], 0.05, f); s.box(2.9, 3.4, -1, 1, 2.5, 2.72, [60, 110, 214]);
  }), x, y, k);
  if (on && Math.floor(T * 2.2) % 4 === 0) blitGlow(g, x + along(3.15, 0)[0] * k, y + (along(3.15, 0)[1] - 2.7 * RISE) * k, 1.1 * k, '110,170,255', dark(mode) ? 0.9 : 0.55);
}

// ---- stands ------------------------------------------------------------------------------------------------------------------------------------------------
const GOODS = { grill: [RED, WHITE], beer: [BLUE, WHITE], crepes: [ORANGE, WHITE], candy: [PINK, WHITE], ice: [TEAL, WHITE], crafts: [GREEN, [244, 230, 190]], cake: [BLUE, WHITE], snakes: [YELLOW, WHITE], bar: [[214, 178, 110], [196, 158, 92]] };
/** `a`: turned like this; `kind` cake and snakes are sold at the race on the running track. */
export function drawStall(g, x, y, k, mode, kind, on, T, a = TILT) {
  const f0 = on ? 1 : 0;
  lay(g, picture(`df-stall${kind}${f0}${a === TILT ? '' : a.toFixed(2)}`, k, mode, a === TILT ? wider([2.6, 5, 3.6, 2]) : [3.4, 5.6, 4.6, 3], (q, cx, cy, kk) => {
    const s = Object.assign(pen(q, cx, cy, kk, mode, a), { turn: a }), f = on ? night(mode, 2.1) : 1, [c1, c2] = GOODS[kind], L = 1.7, W = 1.15, E = 2.35, r = mulberry32(kind.length * 77 + kind.charCodeAt(0)); s.shade(rect(0, 0, L, W), 2.3);
    s.face([[-L, -W, 0], [L, -W, 0], [L, -W, E], [-L, -W, E]], [0, 1, 0], [198, 176, 140], 0.7 * f); s.face([[-L, -W, 0.02], [L, -W, 0.02], [L, W, 0.02], [-L, W, 0.02]], [0, 0, 1], [140, 118, 88], 0.8 * f);
    for (let i = 0; i < 6; i++) s.box(-1.4 + i * 0.5, -1.1 + i * 0.5, -1.05, -0.85, 1.3, 1.5 + r() * 0.2, [[RED, YELLOW, GREEN, BLUE, PINK, ORANGE][Math.floor(r() * 6)]][0]);
    if (on) for (const [l, i] of kind === 'candy' || kind === 'crafts' ? [[0.2, 0]] : [[-0.7, 0], [0.7, 1]]) figure(s, P0(STAND, [0, 0.08, 0.2, 0], [0.34, 0.16, 1.04], [0.3, -0.14, 1.02], ...FEET), l, -0.25, 0, PI / 2, { ...LOOKS[(kind.charCodeAt(1) * 3 + i * 5) % DRY], hat: null, apron: kind === 'crafts' ? undefined : [240, 238, 230] });
    for (const e of [-1, 1]) s.cloth([[L * e, W, 0], [L * e, -W, 0], [L * e, -W, E], [L * e, W * 0.2, E], [L * e, W, 1]], [e, 0, 0], c2, 0.86 * f);
    s.box(-L, L, W - 0.5, W, 0, 1, kind === 'bar' ? WOOD : c1, [214, 178, 124]); if (kind !== 'bar') for (let i = 0; i < 3; i++) s.line([[-L + 0.1, W + 0.01, 0.22 + i * 0.28], [L - 0.1, W + 0.01, 0.22 + i * 0.28]], c2, 0.06, f);
    if (kind === 'grill') { s.box(-1.2, 0.5, W - 0.44, W - 0.08, 1, 1.1, [58, 60, 68], [200, 92, 46]); for (let i = 0; i < 9; i++) s.line([[-1.1 + i * 0.18, W - 0.38, 1.16], [-1.06 + i * 0.18, W - 0.14, 1.16]], i % 3 ? [168, 92, 48] : [222, 180, 134], 0.08, f); } else if (kind === 'beer' || kind === 'bar') { for (let i = 0; i < 8; i++) if (kind === 'beer') mug(s, -1.4 + i * 0.36, W - 0.25, 1); else { const l = -1.3 + i * 0.36, c = [ORANGE, PINK, YELLOW, TEAL][i % 4]; s.box(l - 0.05, l + 0.05, W - 0.3, W - 0.2, 1, 1.18, c); s.line([[l, W - 0.25, 1.18], [l + 0.06, W - 0.25, 1.32]], WHITE, 0.025, f); } } else if (kind === 'candy') for (let i = 0; i < 5; i++) { const l = -1.3 + i * 0.62; s.line([[l, W - 0.2, 1], [l, W - 0.2, 1.4]], WOOD, 0.03, f); s.dot(l, W - 0.2, 1.52, 0.21, i % 2 ? [250, 196, 216] : [196, 222, 250], f, 0.94); } else if (kind === 'cake') for (let i = 0; i < 5; i++) { const l = -1.3 + i * 0.62; s.tub(l, W - 0.25, 1, 1.12, 0.22, 0.22, [[126, 78, 50], [240, 214, 160], [214, 96, 90], [246, 236, 214], [150, 96, 60]][i], [[92, 56, 38], [250, 232, 186], [232, 130, 120], [255, 250, 238], [120, 72, 44]][i]); } else if (kind === 'snakes') for (let i = 0; i < 6; i++) { const l = -1.3 + i * 0.5, c = [RED, GREEN, ORANGE, YELLOW, PINK, TEAL][i]; s.box(l - 0.16, l + 0.16, W - 0.42, W - 0.08, 1, 1.2, [232, 238, 240], c); s.line([[l - 0.1, W - 0.1, 1.22], [l, W - 0.02, 1.02], [l + 0.08, W + 0.02, 0.86]], c, 0.05, f); } else if (kind === 'ice') for (let i = 0; i < 6; i++) s.dot(-1.25 + i * 0.5, W - 0.25, 1.05, 0.17, [[250, 236, 200], [240, 150, 160], [130, 84, 60], [180, 220, 160], [250, 210, 110], [224, 200, 236]][i], f, 0.6); else if (kind === 'crepes') { for (const l of [-1, 0]) s.dot(l, W - 0.25, 1.06, 0.3, [60, 60, 66], f, 0.5); s.dot(-1, W - 0.25, 1.09, 0.26, [240, 204, 130], f, 0.5); s.dot(1, W - 0.25, 1.06, 0.3, [214, 92, 52], f, 0.5); s.dot(1, W - 0.25, 1.08, 0.22, [246, 214, 120], f, 0.5); } else for (let i = 0; i < 7; i++) { const l = -1.4 + i * 0.45; s.tub(l, W - 0.25, 1, 1.18 + r() * 0.16, 0.1, 0.07, [RED, BLUE, YELLOW, GREEN, WHITE][Math.floor(r() * 5)]); }
    for (const l of [-L, L]) s.line([[l, W, 1], [l, W, E]], WHITE, 0.07, f);
    if (kind === 'bar') { for (let j = 0; j < 4; j++) { const z = 3.5 - j * 0.32, o = 0.5 + j * 0.62, p = []; for (let i = 0; i <= 24; i++) { const t = (i / 24) * TAU; p.push([Math.cos(t) * o * 1.18, Math.sin(t) * o * 0.8, z - 0.34 - (i % 2) * 0.1]); } for (let i = 0; i < 24; i++) { const m = ((i + 0.5) / 24) * TAU; s.face([[0, 0, z], p[i], p[i + 1]], [Math.cos(m) * 0.5, Math.sin(m) * 0.5, 1], i % 2 ? c1 : c2, f * (1.04 - 0.05 * j), false); } } } else {
      const N = 8; for (const e of [-1, 1]) for (let i = 0; i < N; i++) { const a = -L - 0.15 + ((2 * L + 0.3) * i) / N, b = a + (2 * L + 0.3) / N, c = i % 2 ? c2 : c1, w0 = (W + 0.3) * e; s.face([[a, w0, E], [b, w0, E], [b, 0, E + 0.8], [a, 0, E + 0.8]], [0, 0.8 * e, W], c, f); const p = [[a, w0, E], [b, w0, E]]; for (let j = 6; j >= 0; j--) p.push([a + (b - a) * (j / 6), w0, E - 0.14 - 0.14 * Math.sin((j / 6) * PI)]); s.face(p, [0, e, 0], c, f); }
    }
  }), x, y, k);
  if (on && mode !== 'day') blitGlow(g, x, y + (0.4 - 1.8 * RISE) * k, 1.7 * k, '255,206,124', (dark(mode) ? 0.55 : 0.2) * (0.97 + 0.03 * Math.sin(T * 3)));
}
/** Chain of bulbs from (0, 0) to (dl, dw) with festive Swiss/Zürich/Kilchberg Wimpel bunting by day. */
export function drawChain(g, x, y, k, mode, key, dl, dw, dz, on) {
  const Z = 4.5, m = Math.hypot(dl, dw), box = [Math.max(0, -dl) + 1, Z + 1 + Math.max(0, -dw * 0.5) + Math.max(0, dz) * RISE, Math.max(0, dl) + 1, Math.max(0, dw * 0.5) + 1];
  lay(g, picture(`df-chain${key}${on ? 1 : 0}`, k, mode, box, (q, cx, cy, kk) => {
    const s = pen(q, cx, cy, kk, mode), n = Math.round(m / 0.9), at = (t) => [dl * t, dw * t, Z + dz * t - Math.min(1.1, m * 0.055) * 4 * t * (1 - t)];
    s.line(Array.from({ length: 21 }, (_, i) => at(i / 20)), [60, 62, 70], 0.03);
    for (let i = 1; i < n; i++) {
      const p = at(i / n), u = s.X(p[0], p[1]), v = s.Y(...p);
      if (i % 2 && mode === 'day') {
        const idx = (i >> 1) % 5;
        const hw = 0.21 * kk, fh = 0.44 * kk, sway = Math.sin(i * 1.7 + String(key).length) * 0.06 * kk;
        const isSwallow = idx % 2 === 1;
        const base = idx === 0 ? RED : idx === 1 ? [28, 102, 186] : idx === 2 ? [26, 95, 182] : idx === 3 ? YELLOW : GREEN;
        // Lit left half
        q.fillStyle = tone(base, mode, 1.06);
        q.beginPath();
        q.moveTo(u - hw, v); q.lineTo(u, v);
        q.lineTo(u + sway * 0.5, v + (isSwallow ? fh * 0.66 : fh));
        if (isSwallow) q.lineTo(u - hw * 0.72 + sway, v + fh);
        q.closePath(); q.fill();
        // Shaded right half (Zürich splits white/blue!)
        q.fillStyle = idx === 1 ? tone(WHITE, mode, 0.98) : tone(base, mode, 0.84);
        q.beginPath();
        q.moveTo(u, v); q.lineTo(u + hw, v);
        if (isSwallow) q.lineTo(u + hw * 0.72 + sway, v + fh);
        q.lineTo(u + sway * 0.5, v + (isSwallow ? fh * 0.66 : fh));
        q.closePath(); q.fill();
        if (kk > 7 && idx === 0) { // tiny Swiss white cross tick
          q.fillStyle = tone(WHITE, mode, 1);
          q.fillRect(u - 0.03 * kk + sway * 0.2, v + 0.08 * kk, 0.06 * kk, 0.16 * kk);
          q.fillRect(u - 0.08 * kk + sway * 0.2, v + 0.13 * kk, 0.16 * kk, 0.06 * kk);
        } else if (kk > 7 && idx === 2) { // tiny Kilchberg white/gold blossom dot
          q.fillStyle = tone(WHITE, mode, 1);
          q.beginPath(); q.arc(u + sway * 0.2, v + 0.17 * kk, 0.075 * kk, 0, TAU); q.fill();
          q.fillStyle = tone(YELLOW, mode, 1);
          q.beginPath(); q.arc(u + sway * 0.2, v + 0.17 * kk, 0.035 * kk, 0, TAU); q.fill();
        }
        continue;
      }
      q.fillStyle = on ? `rgb(${DOTS[i % 5].join(',')})` : tone(DOTS[i % 5], mode, 0.8);
      q.beginPath(); q.arc(u, v + 0.06 * kk, Math.max(0.5, 0.085 * kk), 0, TAU); q.fill();
      if (on && mode !== 'day') blitGlow(q, u, v + 0.06 * kk, 0.52 * kk, BULBS[i % 5], dark(mode) ? 0.7 : 0.3);
    }
  }), x, y, k);
}
export function drawPole(g, x, y, k, mode) { lay(g, picture('df-pole', k, mode, [0.6, 5.2, 2.6, 0.5], (q, cx, cy, kk) => { const s = pen(q, cx, cy, kk, mode); s.shade(rect(0, 0, 0.1, 0.1), 4.4); s.tub(0, 0, 0, 0.3, 0.34, 0.3, [120, 122, 128]); s.line([[0, 0, 0.2], [0, 0, 4.6]], [206, 208, 212], 0.09); }), x, y, k); }
export function drawLorry(g, x, y, k, mode) {
  lay(g, picture('df-lorry', k, mode, wider([4.6, 4.6, 6, 2]), (q, cx, cy, kk) => {
    const s = turned(q, cx, cy, kk, mode); s.shade(rect(0, 0, 3.8, 1.2), 2.6); for (const l of [-2.4, 2.6]) { s.dot(l, 1.2, 0.48, 0.48, [30, 30, 36], 1, 0.98); s.dot(l, 1.22, 0.48, 0.22, [170, 174, 180], 1, 0.98); }
    s.box(-3.8, 1.7, -1.2, 1.2, 0.7, 1.4, [92, 98, 108], [168, 140, 100]); s.box(1.9, 3.8, -1.15, 1.15, 0.6, 2.5, [238, 146, 44], [246, 190, 110]); for (const l of [-2.4, 2.6]) { s.dot(l, 1.22, 0.48, 0.48, [30, 30, 36], 1, 0.98); s.dot(l, 1.24, 0.48, 0.22, [170, 174, 180], 1, 0.98); }
    s.face([[2.4, 1.16, 1.4], [3.5, 1.16, 1.4], [3.4, 1.16, 2.25], [2.4, 1.16, 2.25]], [0, 1, 0], [120, 156, 180]); s.face([[3.81, -1, 1.4], [3.81, 1, 1.4], [3.81, 1, 2.25], [3.81, -1, 2.25]], [1, 0, 0], [130, 168, 192]); for (let i = 0; i < 5; i++) s.box(-3.5 + i * 0.2, 0.9 + i * 0.1, -0.7 + i * 0.3, -0.5 + i * 0.3, 1.4, 1.52 + (i % 2) * 0.1, WOOD);
  }), x, y, k);
}
/** On the ground: the sand of the beach bar, cables under mats, light that falls on the asphalt. */
export function drawSand(g, x, y, k, mode) { g.fillStyle = tone([232, 210, 158], mode, 0.98); g.beginPath(); const r = mulberry32(5), n = 26; for (let i = 0; i <= n; i++) { const a = (i / n) * TAU, m = 1 + 0.12 * Math.sin(a * 3 + 1) + 0.05 * Math.sin(a * 7); (i ? g.lineTo : g.moveTo).call(g, x + Math.cos(a) * 6.4 * m * k, y + Math.sin(a) * 1.9 * m * k); } g.closePath(); g.fill(); g.fillStyle = tone([214, 188, 134], mode, 0.98); for (let i = 0; i < 60; i++) { const a = r() * TAU, m = Math.sqrt(r()) * 0.9; g.fillRect(x + Math.cos(a) * 6 * m * k, y + Math.sin(a) * 1.8 * m * k, 0.09 * k, 0.05 * k); } }
export function drawPool(g, x, y, k, r, colour, a) { blitGlow(g, x, y, r * k, colour, a, r * 0.5 * k); }
