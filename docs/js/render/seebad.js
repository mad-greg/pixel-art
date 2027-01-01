/**
 * What is in the lake off the Seebad only in summer, and the people on their towels: rafts, the big inflatable octopus, yellow buoys. Built in metres with the
 * pencil of render/schwinget.js; whatever keeps its shape is painted once per size and light.
 */
import { lay, pen, picture } from './schwinget.js?v=33.13';
import { tone } from './schwing_body.js?v=33.13';

const TAU = 6.2832, YELLOW = [252, 194, 44], VIOLET = [112, 78, 186];
const mix = (a, b, f) => a.map((v, i) => v + (b[i] - v) * f);
const wet = (mode, a) => `rgba(${mode === 'night' ? '4,12,26' : mode === 'sunset' ? '36,34,52' : '10,52,68'},${a})`;
const foam = (mode, a) => `rgba(${mode === 'night' ? '150,184,214' : mode === 'sunset' ? '255,232,208' : '232,250,252'},${a})`;
const bob = (t, ph) => 0.035 * Math.sin(t * 1.15 + ph) + 0.02 * Math.sin(t * 1.9 + ph * 2);

export const RAFT_TOP = 0.42;                                            // metres from the water to the planks
/** A raft of 5 x 2.6 m: light planks with three pale beams across, floats below, a step at each end. */
export function drawRaft(g, x, y, k, mode, a, t, ph) {
  const q = picture(`raft${a.toFixed(2)}`, k, mode, [3.6, 2.6, 3.6, 2.2], (c, cx, cy, kk) => {
    const s = pen(c, cx, cy, kk, mode, a), L = 2.52, W = 1.3;
    c.fillStyle = wet(mode, 0.36); c.beginPath(); [[-L, -W], [L, -W], [L, W], [-L, W]].forEach(([l, w], i) => { const X = s.X(l * 1.04, w * 1.05), Y = s.Y(l * 1.04, w * 1.05, 0) + 0.34 * kk; if (i) c.lineTo(X, Y); else c.moveTo(X, Y); }); c.closePath(); c.fill();
    for (const w of [-0.86, 0.86]) s.box(-L + 0.1, L - 0.1, w - 0.3, w + 0.3, -0.05, 0.26, [84, 92, 100]);
    for (const e of [-1, 1]) s.box(e > 0 ? L : -L - 0.42, e > 0 ? L + 0.42 : -L, -0.42, 0.42, 0.05, 0.16, [212, 216, 214], [232, 236, 234]);
    s.box(-L, L, -W, W, 0.26, RAFT_TOP, [150, 142, 136], [192, 182, 176]);
    if (kk > 5) for (let l = -L + 0.21; l < L; l += 0.21) s.line([[l, -W, RAFT_TOP], [l, W, RAFT_TOP]], [160, 150, 144], 0.025, 1, 'butt');
    for (const l of [-1.28, 0.04, 1.36, 2.3]) s.face([[l - 0.09, -W, RAFT_TOP + 0.01], [l + 0.09, -W, RAFT_TOP + 0.01], [l + 0.09, W, RAFT_TOP + 0.01], [l - 0.09, W, RAFT_TOP + 0.01]], [0, 0, 1], [246, 246, 242]);
    c.globalAlpha = 0.5; for (const [l, w, r] of [[-1.7, 0.3, 0.5], [-0.5, -0.3, 0.42], [0.8, 0.35, 0.48]]) s.dot(l, w, RAFT_TOP + 0.01, r, [138, 104, 96], 1, 0.5); c.globalAlpha = 1;      // where wet feet were
  });
  lay(g, q, x, y - bob(t, ph) * k, k);
}
export const raftLift = (t, ph) => RAFT_TOP * 1.0046 + bob(t, ph);

const ARMS = Array.from({ length: 8 }, (_, i) => (i / 8) * TAU + 0.2);
/** The inflatable octopus, six and a half metres across: eight yellow arms with white tips that curl a little, round a violet body on which one sits. */
export function drawOctopus(g, x, y, k, mode, t) {
  const q = picture('octopus', k, mode, [4.1, 2.9, 4.1, 2.9], (c, cx, cy, kk) => {
    const s = pen(c, cx, cy, kk, mode), arm = (a, f) => { const r = 1.0 + 2.3 * f, b = a + 0.34 * f * f; return [Math.cos(b) * r, Math.sin(b) * r, 0.34 + 0.3 * f * f]; };
    const strand = (a, from, to, wide, rgb, up, light) => { const pts = []; for (let i = 0; i <= 10; i++) { const p = arm(a, from + ((to - from) * i) / 10); pts.push([p[0], p[1], p[2] + up]); } s.line(pts, rgb, wide, light); };
    c.save(); c.translate(0.1 * kk, 0.36 * kk); for (const a of ARMS) { c.strokeStyle = wet(mode, 0.3); c.lineCap = 'round'; c.lineWidth = 0.72 * kk; c.beginPath(); for (let i = 0; i <= 8; i++) { const p = arm(a, i / 8); if (i) c.lineTo(s.X(p[0], p[1]), s.Y(p[0], p[1], 0)); else c.moveTo(s.X(p[0], p[1]), s.Y(p[0], p[1], 0)); } c.stroke(); } c.restore();
    for (const a of [...ARMS].sort((p, r) => Math.sin(p) - Math.sin(r))) {
      strand(a, 0, 1, 0.86, YELLOW, -0.1, 0.7); strand(a, 0, 1, 0.74, YELLOW, 0.02, 0.92); strand(a, 0, 0.98, 0.34, [255, 222, 104], 0.2, 1.04);
      strand(a, 0.86, 1, 0.84, [250, 246, 236], -0.02, 0.86); strand(a, 0.88, 1, 0.5, [255, 253, 246], 0.14, 1.02);
      if (kk > 6) for (const f of [0.3, 0.47, 0.64]) { const p = arm(a, f), w = arm(a, f + 0.02), d = Math.hypot(w[0] - p[0], w[1] - p[1]), n = [-(w[1] - p[1]) / d, (w[0] - p[0]) / d]; s.line([[p[0] - n[0] * 0.32, p[1] - n[1] * 0.32, p[2] + 0.12], [p[0], p[1], p[2] + 0.36], [p[0] + n[0] * 0.32, p[1] + n[1] * 0.32, p[2] + 0.12]], [226, 150, 30], 0.05, 0.95); }      // seams of the air chambers
    }
    const ring = (r, z, wide, rgb, f) => { c.strokeStyle = tone(rgb, mode, f); c.lineWidth = wide * kk; c.beginPath(); c.ellipse(s.X(0, 0), s.Y(0, 0, z), r * kk, r * 0.5 * kk, 0, 0, TAU); c.stroke(); };
    c.fillStyle = tone(VIOLET, mode, 0.62); c.beginPath(); c.ellipse(s.X(0, 0), s.Y(0, 0, 0.3), 1.5 * kk, 0.78 * kk, 0, 0, TAU); c.fill();
    ring(1.12, 0.42, 0.62, VIOLET, 0.8); ring(1.1, 0.54, 0.42, VIOLET, 1); ring(1.06, 0.66, 0.13, mix(VIOLET, [255, 255, 255], 0.45), 1);
    c.fillStyle = tone([74, 50, 138], mode, 0.9); c.beginPath(); c.ellipse(s.X(0, 0), s.Y(0, 0, 0.42), 0.8 * kk, 0.38 * kk, 0, 0, TAU); c.fill();
  });
  const up = bob(t, 1.3);
  g.strokeStyle = foam(mode, 0.34 + 0.12 * Math.sin(t * 1.4)); g.lineWidth = Math.max(0.6, 0.07 * k); g.beginPath(); g.ellipse(x, y + 0.1 * k, (3.62 + 0.1 * Math.sin(t * 0.9)) * k, 1.86 * k, 0, 0.25, 2.9); g.stroke();
  lay(g, q, x, y - up * k, k);
}
/** Seats on the octopus: metres to the right, towards the viewer, up. */
export const SEATS = [[-1.05, 0.1, 0.72], [0.98, -0.2, 0.72], [-0.12, -0.52, 0.72], [0.35, 0.5, 0.72]];

/** A yellow ball on the water. */
export function drawYellowBuoy(g, x, y, k, mode, t, ph) {
  const r = Math.max(0.9, 0.36 * k), up = (0.2 + bob(t, ph)) * k;
  g.fillStyle = wet(mode, 0.3); g.beginPath(); g.ellipse(x + 0.3 * r, y + 0.35 * r, r * 1.15, r * 0.5, 0, 0, TAU); g.fill();
  g.fillStyle = tone([222, 160, 26], mode); g.beginPath(); g.arc(x, y - up, r, 0, TAU); g.fill();
  g.fillStyle = tone([252, 206, 62], mode, 1.03); g.beginPath(); g.arc(x - 0.16 * r, y - up - 0.18 * r, r * 0.76, 0, TAU); g.fill();
}

const SKIN = [[236, 194, 156], [226, 176, 138], [240, 204, 170], [190, 138, 100], [214, 160, 120], [132, 92, 66]], HAIR = [[74, 54, 38], [44, 36, 32], [142, 104, 62], [206, 178, 120], [168, 164, 158], [108, 70, 44]];
const SUIT = [[29, 63, 134], [179, 39, 58], [34, 37, 45], [13, 122, 116], [106, 63, 160], [217, 102, 44], [47, 111, 63]], TOWEL = [[238, 236, 228], [84, 146, 190], [222, 112, 92], [246, 206, 92], [120, 172, 142], [146, 124, 178], [226, 140, 170], [70, 104, 150]];
const PARASOL = [[[222, 62, 92], [240, 116, 140]], [[242, 176, 40], [250, 206, 92]], [[112, 82, 168], [150, 120, 198]], [[206, 52, 48], [246, 246, 242]], [[60, 134, 170], [120, 184, 208]]];

/** Somebody lying or sitting on a towel: 0 on the back, 1 on the belly with a book, 2 sitting with a hand behind, 3 nobody. The head points along `p.a`. */
function person(s, kk, i, kind, w0) {
  const skin = SKIN[(i * 5 + (i >> 2)) % 6], hair = HAIR[(i * 3 + 1) % 6], suit = SUIT[(i * 3 + (i >> 1)) % 7], cloth = TOWEL[(i * 5 + 2) % 8], M = (l, w, z) => [l, w0 + w, z], full = i % 2 === 0;
  s.face([M(-0.98, -0.42, 0.02), M(0.98, -0.42, 0.02), M(0.98, 0.42, 0.02), M(-0.98, 0.42, 0.02)], [0, 0, 1], cloth);
  if (kk > 5) for (const l of [-0.8, 0.8]) s.face([M(l - 0.07, -0.42, 0.03), M(l + 0.07, -0.42, 0.03), M(l + 0.07, 0.42, 0.03), M(l - 0.07, 0.42, 0.03)], [0, 0, 1], mix(cloth, [255, 255, 255], 0.55));
  if (kind === 3) { s.line([M(0.5, -0.2, 0.09), M(0.78, 0.12, 0.09)], mix(cloth, [255, 255, 255], 0.35), 0.26); return; }      // gone for a swim, the shirt lies there
  const g = s.g, was = g.globalAlpha; g.globalAlpha = 0.26; s.line([M(-0.8, 0.1, 0.03), M(0.6, 0.1, 0.03)], [20, 24, 40], 0.34); g.globalAlpha = was;
  if (kind === 2) {
    for (const w of [-0.1, 0.1]) s.line([M(0.3, w, 0.12), M(-0.16, w * 1.2, 0.5), M(-0.52, w, 0.08)], skin, 0.14, w < 0 ? 0.88 : 1);
    s.line([M(0.42, 0.26, 0.78), M(0.62, 0.32, 0.42), M(0.74, 0.3, 0.06)], skin, 0.1); s.line([M(0.32, 0, 0.16), M(0.42, 0, 0.7)], full ? suit : skin, 0.32); if (!full) s.line([M(0.3, 0, 0.12), M(0.32, 0, 0.22)], suit, 0.34);
    s.line([M(0.38, -0.2, 0.76), M(0.14, -0.2, 0.62), M(-0.1, -0.12, 0.54)], skin, 0.1); s.dot(M(0.4, 0, 1.02)[0], w0, 1.02, 0.17, hair); s.dot(M(0.34, 0, 1)[0], w0 + 0.03, 0.99, 0.13, skin); return;
  }
  const back = kind === 0, z = 0.13;
  for (const w of [-0.11, 0.11]) s.line([M(-0.08, w * 0.9, z), M(back && w > 0 ? -0.42 : -0.46, w * 1.2, back && w > 0 && i % 3 === 0 ? 0.42 : z), M(-0.86, w * 1.3, 0.09)], skin, 0.14, w < 0 ? 0.9 : 1);
  if (back) for (const w of [-1, 1]) s.line(i % 3 === 1 ? [M(0.5, w * 0.18, z), M(0.72, w * 0.4, z), M(0.86, w * 0.12, z)] : [M(0.48, w * 0.2, z), M(0.24, w * 0.32, z), M(0.0, w * 0.27, z)], skin, 0.1); else for (const w of [-1, 1]) s.line([M(0.48, w * 0.18, z), M(0.7, w * 0.3, z), M(0.92, w * 0.12, z)], skin, 0.1);
  s.line([M(0.02, 0, z + 0.03), M(0.46, 0, z + 0.04)], full ? suit : skin, 0.33); s.line([M(0, 0, z + 0.03), M(0.08, 0, z + 0.03)], suit, 0.34);
  s.dot(M(0.74, 0, z + 0.06)[0], w0, z + 0.07, 0.16, hair); if (back) s.dot(M(0.7, 0, 0)[0], w0, z + 0.09, 0.12, skin);
  if (!back && i % 2) s.face([M(0.96, -0.16, 0.06), M(1.18, -0.16, 0.06), M(1.18, 0.16, 0.06), M(0.96, 0.16, 0.06)], [0, 0, 1], [248, 246, 238]);
}
export function drawResting(g, x, y, k, mode, p) {
  lay(g, picture(`bather${p.i}${p.kind === 3 ? '_away' : ''}`, k, mode, [2.7, 3.6, 3.4, 2], (c, cx, cy, kk) => {
    const s = pen(c, cx, cy, kk, mode, p.a), S = pen(c, cx, cy, kk, mode), near = Math.cos(p.a) > 0 ? 1 : -1;
    const pole = p.shade ? [0.3, -1.0 * near] : null;
    if (pole) { c.fillStyle = mode === 'sunset' ? 'rgba(26,18,46,0.26)' : 'rgba(16,22,46,0.28)'; c.beginPath(); c.ellipse(s.X(...pole) + 0.8 * kk, s.Y(...pole, 0) - 0.2 * kk, 1.15 * kk, 0.58 * kk, 0, 0, TAU); c.fill(); }
    if (p.pair && !p.shade) person(s, kk, p.i + 51, (p.kind + 1) % 3, -0.98 * near);
    if (pole) {                                                       // it stands behind whoever lies in front of it
      const l = Math.cos(p.a) * pole[0] - Math.sin(p.a) * pole[1], w = Math.sin(p.a) * pole[0] + Math.cos(p.a) * pole[1], [one, two] = PARASOL[p.i % 5];
      S.line([[l, w, 0], [l, w, 2.05]], [226, 226, 222], 0.07);
      for (let i = 0; i < 8; i++) { const a = ((i + 4.5) % 8) * 0.7854, P = (b) => [l + Math.cos(b) * 1.12, w + Math.sin(b) * 1.12, 1.72]; S.face([[l, w, 2.12], P(a), P(a + 0.7854)], [Math.cos(a + 0.39) * 0.5, Math.sin(a + 0.39) * 0.5, 0.9], i % 2 ? one : two); }
    }
    person(s, kk, p.i, p.kind, 0);
    if (p.i % 3 === 0) { s.box(0.62, 0.98, 0.56 * near, 0.56 * near + 0.24, 0, 0.3, TOWEL[(p.i * 3) % 8], mix(TOWEL[(p.i * 3) % 8], [0, 0, 0], 0.25)); }
  }, 20), x, y, k);
}
/** Rings round somebody standing in the water. */
export function drawRings(g, x, y, k, mode, t, ph) {
  g.strokeStyle = foam(mode, 0.42); g.lineWidth = Math.max(0.5, 0.06 * k); const f = (t * 0.5 + ph) % 1;
  g.beginPath(); g.ellipse(x, y, (0.36 + 0.7 * f) * k, (0.18 + 0.35 * f) * k, 0, 0, TAU); const was = g.globalAlpha; g.globalAlpha = was * (1 - f); g.stroke(); g.globalAlpha = was;
}
/** A ball in the air between two people in the water. */
export function drawBall(g, x, y, k, mode) { const r = Math.max(1, 0.17 * k); g.fillStyle = tone([250, 246, 236], mode); g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); g.fillStyle = tone([220, 60, 60], mode); g.beginPath(); g.arc(x, y, r, 0.3, 1.9); g.lineTo(x, y); g.fill(); }
