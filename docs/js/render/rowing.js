/**
 * Rowing boats with their crews, the trainer's motorboat and people on paddle boards. The hulls are small solids in metres, painted once per heading and size; the
 * people are drawn joint by joint, because at every moment of a stroke legs, back and arms stand differently.
 * `l` is metres towards the bow, `w` to the side, `z` up from the water; `f.at(l, w, z)` is the place on the canvas.
 */
import { boat, paintBoard, drawBow, drawWake, hullLine, raise, straightTrail, water, waterShade } from './boats.js?v=33.10';
import { blitGlow } from '../living/draw.js?v=33.10';
import { HULLS } from '../sim/rowing.js?v=33.10';
import { blit, block, makeStage } from './solid.js?v=33.10';
import { css, model, sides } from './lake_events.js?v=33.10';

const mix = (a, b, t) => a + (b - a) * t, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ease = (x) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
const SKIN = [[236, 194, 156], [222, 172, 132], [240, 204, 172], [176, 124, 88]], HAIR = [[74, 52, 38], [44, 38, 34], [138, 98, 56], [176, 138, 80], [96, 60, 40]];

// ---------------------------------------------------------------------------------------------------------------- people out of joints

const inks = new Map();
const ink = (rgb, mode, d) => { const key = `${rgb}|${mode}|${d}`; let c = inks.get(key); if (!c) { if (inks.size > 500) inks.clear(); c = css(rgb, mode, d); inks.set(key, c); } return c; };
/** The joint between two ends of a limb of two parts `a` and `b` long, bent towards `to`. */
function bend(p, q, a, b, to) {
  const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], l = Math.min(a + b - 0.005, Math.max(0.05, Math.hypot(...d))), x = (a * a - b * b + l * l) / (2 * l), h = Math.sqrt(Math.max(0, a * a - x * x)), n = Math.hypot(...d) || 1, u = d.map((v) => v / n);
  const k = to[0] * u[0] + to[1] * u[1] + to[2] * u[2], s = to.map((v, i) => v - k * u[i]), m = Math.hypot(...s) || 1; return p.map((v, i) => v + u[i] * x + (s[i] / m) * h);
}
/**
 * Somebody, from the joints in `J`: hips and shoulders (each the middle), feet and hands (each two), all [l, w, z]; `face`: the direction one looks to in l and w;
 * `knee`, `elbow`: where these bend to. What is farther away is drawn first.
 */
function person(g, f, J, look, mode, size = 1) {
  const k = f.k * size, { at } = f, line = (pts, wide, col) => { g.strokeStyle = col; g.lineWidth = Math.max(0.7, wide * k); g.beginPath(); pts.forEach((p, i) => { const q = at(p[0], p[1], p[2]); if (i) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); }); g.stroke(); };
  const [fl, fw] = J.face, px = -fw, pw = fl, skin = SKIN[look.skin || 0], near = (p) => f.s * p[0] + f.c * p[1], parts = [], hip = J.hip, neck = J.neck, fine = k > 2.6, sw = 0.19 * size, hw = 0.09 * size;
  for (const s of [-1, 1]) {
    const i = s < 0 ? 0 : 1, a = [hip[0] + px * hw * s, hip[1] + pw * hw * s, hip[2]], b = J.feet[i], kn = bend(a, b, 0.46 * size, 0.46 * size, J.knee), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const lit = near([px * s, pw * s]) > 0 ? 0.85 : 0.5;
    parts.push([near(m) + (near([px * s, pw * s]) > 0 ? 0.08 : -0.14), () => { const short = look.legs !== 'long'; if (!fine) { line([a, kn, b], 0.15, ink(short ? skin : look.pants, mode, lit)); return; } line([kn, b], 0.13, ink(short ? skin : look.pants, mode, lit)); line([a, short ? [mix(a[0], kn[0], 0.75), mix(a[1], kn[1], 0.75), mix(a[2], kn[2], 0.75)] : kn], 0.18, ink(look.pants, mode, lit)); if (short) line([[mix(a[0], kn[0], 0.75), mix(a[1], kn[1], 0.75), mix(a[2], kn[2], 0.75)], kn], 0.145, ink(skin, mode, lit)); }]);
    const h = J.hands[i]; if (!h) continue;
    const sh = [neck[0] + px * sw * s, neck[1] + pw * sw * s, neck[2] - 0.07 * size], el = bend(sh, h, 0.31 * size, 0.31 * size, J.elbow), reach = near([px * s, pw * s]) > 0;
    parts.push([near(neck) + (reach ? 0.16 : -0.2), () => { const sleeve = look.sleeve ?? 0.45, c = [mix(sh[0], el[0], sleeve), mix(sh[1], el[1], sleeve), mix(sh[2], el[2], sleeve)]; line(sleeve >= 1 ? [sh, el, h] : [c, el, h], 0.1, ink(sleeve >= 1 ? look.shirt : skin, mode, reach ? 0.85 : 0.5)); if (sleeve < 1 && fine) line([sh, c], 0.13, ink(look.shirt || skin, mode, reach ? 0.85 : 0.5)); if (fine) { const q = at(h[0], h[1], h[2]); g.fillStyle = ink(skin, mode, 0.8); g.beginPath(); g.arc(q[0], q[1], 0.062 * k, 0, 6.2832); g.fill(); } }]);
  }
  parts.push([near([(hip[0] + neck[0]) / 2, (hip[1] + neck[1]) / 2]), () => {
    const top = look.shirt || skin, low = [mix(hip[0], neck[0], 0.12), mix(hip[1], neck[1], 0.12), mix(hip[2], neck[2], 0.12)], up = [neck[0], neck[1], neck[2] - 0.13 * size], sh = [[neck[0] - px * sw * 0.72, neck[1] - pw * sw * 0.72, neck[2] - 0.1 * size], [neck[0] + px * sw * 0.72, neck[1] + pw * sw * 0.72, neck[2] - 0.1 * size]];
    line([hip, low], 0.3, ink(look.pants, mode, 0.65)); line([low, up], 0.3, ink(top, mode, 0.62)); line(sh, 0.17, ink(top, mode, 0.75));
    if (fine) { const q = (p) => [p[0], p[1], p[2]]; g.save(); g.translate(-0.04 * k, -0.02 * k); line([q(low), q(up)], 0.19, ink(top, mode, 0.95)); g.restore(); if (look.stripe) line([[mix(low[0], up[0], 0.55), mix(low[1], up[1], 0.55), mix(low[2], up[2], 0.55)], up], 0.07, ink(look.stripe, mode, 0.9)); if (look.vest) { line([[mix(low[0], up[0], 0.2), mix(low[1], up[1], 0.2), mix(low[2], up[2], 0.2)], up], 0.33, ink(look.vest, mode, 0.8)); line([mix3(low, up, 0.45, -px * 0.15, -pw * 0.15), mix3(low, up, 0.45, px * 0.15, pw * 0.15)], 0.045, ink([236, 238, 240], mode, 0.9)); } }
  }]);
  parts.sort((a, b) => a[0] - b[0]); g.lineCap = 'round'; g.lineJoin = 'round'; for (const p of parts) p[1]();
  // the head: hair behind, the face to where one looks, a cap
  const h = J.head || [neck[0] + fl * 0.05 * size, neck[1] + fw * 0.05 * size, neck[2] + 0.13 * size], q = at(h[0], h[1], h[2]), r = 0.15 * k, sx = f.c * fl - f.s * fw, sy = f.s * fl + f.c * fw, hair = HAIR[look.hair || 0];
  if (!fine) { g.fillStyle = ink(look.hat || hair, mode, 0.8); g.beginPath(); g.arc(q[0], q[1], Math.max(0.7, r), 0, 6.2832); g.fill(); return; }
  if (look.tail) { g.strokeStyle = ink(hair, mode, 0.6); g.lineWidth = 0.09 * k; g.beginPath(); g.moveTo(q[0] - sx * r * 0.8, q[1] - sy * r * 0.3); g.lineTo(q[0] - sx * r * 1.5, q[1] - sy * r * 0.5 + r * 1.1); g.stroke(); }
  g.fillStyle = ink(hair, mode, 0.7); g.beginPath(); g.arc(q[0], q[1], r * 1.04, 0, 6.2832); g.fill();
  if (sy > -0.75) { g.fillStyle = ink(skin, mode, 0.9); g.beginPath(); g.ellipse(q[0] + sx * r * 0.3, q[1] + r * 0.16 + sy * r * 0.06, r * mix(0.62, 0.86, clamp((sy + 0.75) / 1.2, 0, 1)), r * 0.84, 0, 0, 6.2832); g.fill(); }
  if (k > 13 && sy > -0.1) { g.fillStyle = 'rgba(40,28,26,0.85)'; for (const e of [-1, 1]) { g.beginPath(); g.arc(q[0] + sx * r * 0.5 + e * r * 0.3 * (0.4 + 0.6 * sy), q[1] + r * 0.12, r * 0.095, 0, 6.2832); g.fill(); } }
  if (look.hat) {
    if (look.hat2) { g.fillStyle = ink(look.hat, mode, 0.6); g.beginPath(); g.ellipse(q[0], q[1] - r * 0.3, r * 1.75, r * 0.62, 0, 0, 6.2832); g.fill(); }
    g.fillStyle = ink(look.hat, mode, 0.85); g.beginPath(); g.arc(q[0], q[1] - r * 0.18, r * 1.08, Math.PI, 0); g.closePath(); g.fill();
    if (!look.hat2) { g.strokeStyle = ink(look.hat, mode, 0.5); g.lineWidth = r * 0.34; g.beginPath(); g.moveTo(q[0] + sx * r * 0.4, q[1] - r * 0.2 + sy * r * 0.12); g.lineTo(q[0] + sx * r * 1.5, q[1] - r * 0.16 + sy * r * 0.5); g.stroke(); }
  }
}
const mix3 = (a, b, t, l, w) => [mix(a[0], b[0], t) + l, mix(a[1], b[1], t) + w, mix(a[2], b[2], t)];

// ---------------------------------------------------------------------------------------------------------------- the rowing boats

/** Colours of hull, blades and shirts: the eight, and three more. */
const CREWS = [
  { hull: [240, 240, 236], deck: [226, 208, 172], line: [178, 38, 48], blade: [246, 246, 242], tip: [178, 38, 48], shirt: [246, 246, 244], stripe: [178, 38, 48], pants: [40, 44, 58] },
  { hull: [246, 206, 66], deck: [238, 226, 190], line: [36, 62, 118], blade: [36, 62, 118], tip: [246, 206, 66], shirt: [44, 78, 142], stripe: [240, 240, 240], pants: [32, 40, 62] },
  { hull: [238, 240, 242], deck: [214, 220, 224], line: [40, 112, 96], blade: [40, 112, 96], tip: [246, 246, 242], shirt: [52, 132, 112], stripe: null, pants: [34, 44, 50] },
  { hull: [168, 106, 58], deck: [212, 164, 104], line: [110, 62, 34], blade: [246, 246, 242], tip: [88, 150, 206], shirt: [118, 176, 222], stripe: [250, 250, 250], pants: [38, 44, 60] },
];
const lookOf = (p, i) => { const c = CREWS[p.look], n = i * 7 + p.look * 3 + (p.t0 | 0); return { shirt: c.shirt, stripe: c.stripe, pants: c.pants, skin: n % 7 === 0 ? 3 : n % 3, hair: n % 5, tail: n % 3 === 1, hat: n % 4 === 2 ? [[240, 240, 236], [44, 60, 96], [206, 70, 56]][n % 3] : null, sleeve: 0.45 }; };

/** A narrow hull with pointed ends, covered fore and aft, open where the crew sits. */
function paintHull(layer, fine, heading, mode, kind, c) {
  const H = HULLS[kind], st = makeStage({ reach: H.L / 2 + 0.6, height: 0.7, up: H.L / 4 + 1.2, down: H.L / 4 + 0.9 }, heading, mode, 0, fine), rim = (l) => 0.27 + 0.05 * Math.abs((2 * l) / H.L) ** 2, half = H.L / 2;
  const side = Array.from({ length: 29 }, (_, i) => { const t = 1 - i / 14, a = Math.abs(t); return [half * t, (H.B / 2) * Math.sqrt(Math.max(0, 1 - a ** 2.6))]; }), line = [...side, ...side.slice(1, -1).reverse().map(([l, w]) => [l, -w])];
  const open = [Math.min(...H.seats) - (H.cox ? 2.3 : 1.3), Math.max(...H.seats) + 1.05], well = [...side.filter(([l]) => l > open[0] && l < open[1]).map(([l, w]) => [l, w * 0.74])];
  waterShade(st, line, 0.34, mode);
  sides(st, raise(line.map(([l, w]) => [l * 0.985, w * 0.7]), 0), raise(line, rim), [[0, 0.62, c.hull], [0.62, 0.86, c.line], [0.86, 1, c.hull]], null, 'outer');
  st.face(raise(line, rim), [0, 0, 1], c.deck);
  if (well.length > 1) { const w0 = well[0][1], ring = [[open[1], w0 * 0.8], ...well, [open[0], well[well.length - 1][1] * 0.8]]; st.face([...ring.map(([l, w]) => [l, w, rim(l) + 0.005]), ...ring.slice().reverse().map(([l, w]) => [l, -w, rim(l) + 0.005])], [0, 0, 1], [70, 60, 54]); }
  for (let i = 0; i < H.seats.length; i++) {
    const l = H.seats[i];
    for (const s of [-0.07, 0.07]) st.line([[l - 0.05, s, 0.29], [l + 0.62, s, 0.29]], [176, 182, 188], 0.03);
    for (const s of (H.oars > 1 ? [-1, 1] : [i % 2 ? 1 : -1])) {
      st.line([[l - 0.35, s * 0.22, 0.31], [l, s * PIN[H.oars], 0.42], [l + 0.35, s * 0.22, 0.31]], [206, 212, 220], 0.042);
    }
  }
  st.line([[half - 0.02, 0, 0.3], [half + 0.1, 0, 0.3]], [250, 250, 248], 0.12);
  return st.done();
}

const IN = 0.4;                                                           // the blades are in the water for this part of a stroke
const PIN = { 1: 0.86, 2: 0.8 }, INNER = { 1: 1.12, 2: 0.86 }, OUTER = { 1: 2.62, 2: 2.0 };
/** Everything about one moment of a stroke: how far the legs are stretched, the back, the angle of the oar, the height of the blade. */
function moment(phase, effort) {
  const p = ((phase % 1) + 1) % 1, drive = p < IN, u = drive ? p / IN : (p - IN) / (1 - IN), run = drive ? 0.5 - 0.5 * Math.cos(Math.PI * (0.06 + 0.94 * u)) : 0.5 + 0.5 * Math.cos(Math.PI * u);
  const legs = drive ? ease(u / 0.72) : 1 - ease((u - 0.3) / 0.7), back = drive ? ease((u - 0.25) / 0.65) : 1 - ease((u - 0.12) / 0.45), arms = drive ? ease((u - 0.55) / 0.42) : 1 - ease(u / 0.26);
  const dip = drive ? ease(u / 0.1) * (1 - ease((u - 0.92) / 0.08)) : 0, lift = drive ? 0 : Math.min(1, u / 0.12, (1 - u) / 0.1);
  return { p, drive, u, legs, back, arms, angle: mix(0.9, -0.56, run), dip: dip * effort, lift: lift * effort, flat: drive ? 1 - dip : clamp(Math.min(u / 0.08, (1 - u) / 0.14), 0, 1), rests: 1 - effort };
}
function oarOf(l, side, n, m) {
  const c = Math.cos(m.angle), s = Math.sin(m.angle), pin = [l, side * PIN[n], 0.42], z = mix(mix(0.24 * m.lift + 0.05, -0.08, m.dip), 0.02, m.rests), hand = 0.42 + (0.42 - z) * (INNER[n] / OUTER[n]);
  return { side, pin, n, m, hand: [l - INNER[n] * s, side * (PIN[n] - INNER[n] * c), hand], neck: [l + (OUTER[n] - 0.55) * s, side * (PIN[n] + (OUTER[n] - 0.55) * c), mix(z, 0.42, 0.55 / OUTER[n])], tip: [l + OUTER[n] * s, side * (PIN[n] + OUTER[n] * c), z], dir: [s, side * c] };
}
function drawOar(g, f, o, c, mode, t) {
  const { at, k } = f, q = (p) => at(p[0], p[1], p[2]), [a, b, n, e] = [q(o.hand), q(o.pin), q(o.neck), q(o.tip)], { m } = o; g.lineCap = 'round';
  if (k > 2.4) { g.strokeStyle = ink([176, 182, 190], mode, 0.7); g.lineWidth = Math.max(0.5, 0.045 * k); g.beginPath(); const u = q([o.pin[0] - 0.5, o.side * 0.2, 0.33]), v = q([o.pin[0] + 0.5, o.side * 0.2, 0.33]); g.moveTo(u[0], u[1]); g.lineTo(b[0], b[1]); g.lineTo(v[0], v[1]); g.stroke(); }
  if (m.dip > 0.05) {                                                    // the water that the blade pushes away
    g.fillStyle = water(mode, 0.5 * m.dip); g.beginPath(); g.ellipse(e[0], e[1] + 0.05 * k, 0.42 * k, 0.2 * k, 0, 0, 6.2832); g.fill();
    if (m.u < 0.35 && k > 3) { g.fillStyle = water(mode, 0.9); for (let i = 0; i < 4; i++) { const h = Math.sin((m.u / 0.35) * 3.14) * (0.16 + 0.1 * (i % 2)); g.beginPath(); g.arc(e[0] + (i - 1.5) * 0.14 * k, e[1] - h * k, Math.max(0.5, 0.045 * k), 0, 6.2832); g.fill(); } }
  } else if (m.lift > 0.3 && m.u < 0.4 && k > 4) { g.fillStyle = water(mode, 0.75 * (1 - m.u / 0.4)); for (let i = 0; i < 3; i++) { const d = (m.u * 2.4 + i * 0.3) % 1; g.beginPath(); g.arc(mix(n[0], e[0], 0.3 + 0.3 * i), mix(n[1], e[1], 0.3 + 0.3 * i) + d * 0.4 * k, Math.max(0.5, 0.035 * k), 0, 6.2832); g.fill(); } }
  g.strokeStyle = ink([58, 60, 66], mode, 0.7); g.lineWidth = Math.max(0.7, 0.06 * k); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(n[0], n[1]); g.stroke();
  if (k > 3) { g.strokeStyle = ink(c.tip, mode, 0.8); g.lineWidth = Math.max(0.8, 0.085 * k); g.beginPath(); const h = q([mix(o.hand[0], o.pin[0], 0.25), mix(o.hand[1], o.pin[1], 0.25), mix(o.hand[2], o.pin[2], 0.25)]); g.moveTo(a[0], a[1]); g.lineTo(h[0], h[1]); g.stroke(); }
  // the blade: upright in the water, flat in the air
  const wide = 0.13, fl = Math.max(m.flat, m.rests), dl = -o.dir[1] * wide * fl, dw = o.dir[0] * wide * fl, dz = 0.13 * (1 - fl), corner = (p, s, z = 1) => q([p[0] + dl * s, p[1] + dw * s, Math.max(p[2] + dz * s * z, m.dip > 0.5 ? 0 : -1)]), P = [corner(o.neck, 0.5), corner(o.tip, 1), corner(o.tip, -1), corner(o.neck, -0.5)];
  const poly = (pts, col) => { g.fillStyle = col; g.strokeStyle = col; g.lineWidth = Math.max(0.6, 0.04 * k); g.lineJoin = 'round'; g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.fill(); g.stroke(); };
  poly(P, ink(c.blade, mode, 0.9)); if (k > 3) poly([[mix(P[0][0], P[1][0], 0.6), mix(P[0][1], P[1][1], 0.6)], P[1], P[2], [mix(P[3][0], P[2][0], 0.6), mix(P[3][1], P[2][1], 0.6)]], ink(c.tip, mode, 0.9));
}

function rower(g, f, l, oars, m, look, mode) {
  const seat = l + 0.12 + 0.56 * m.legs, lean = mix(-0.27, 0.2, m.back), hip = [seat, 0, 0.42], neck = [seat + lean, 0, 0.42 + Math.sqrt(0.56 ** 2 - lean * lean)];
  const hands = oars.length > 1 ? [oars.find((o) => o.side > 0).hand, oars.find((o) => o.side < 0).hand] : [0, 0.3].map((d) => { const o = oars[0], v = [0, 1, 2].map((i) => mix(o.hand[i], o.pin[i], d)); return v; });
  if (oars.length === 1 && oars[0].side > 0) hands.reverse();
  // looking to the stern the right hand is on the side of the smaller w
  person(g, f, { face: [-1, 0], hip, neck, feet: [[l - 0.42, 0.1, 0.34], [l - 0.42, -0.1, 0.34]], hands: [hands[0], hands[1]], knee: [0, 0, 1], elbow: [0.5, 0, -0.6] }, look, mode);
}

const wakeOf = { eight: [8.8, 0.5], four: [6.6, 0.5], double: [5.1, 0.45], single: [4.1, 0.4] };
/** A rowing boat with its crew. `q`: what crewAt says. `dark`: a white light at the bow. */
export function drawCrew(g, f, q, index, t, mode, still, dark) {
  const p = q.crew, H = HULLS[p.kind], c = CREWS[p.look], { k } = f, [half, beam] = wakeOf[p.kind], sprite = { half, beam }, near = f.at(0, 1)[1] > f.at(0, 0)[1] ? 1 : -1, m = moment(q.phase, q.effort), bob = 0.02 * Math.sin(t * 1.3 + p.t0) * k;
  if (k > 1 && q.v > 0.5) drawWake(g, straightTrail(f, sprite, q.dx, q.dy, 9 + 2 * q.v), f, sprite, clamp(q.v / 9, 0, 0.6), mode, t, 0.3);
  // rings that the blades leave behind, one pair a stroke
  if (k > 1.6 && q.rate > 4) {
    const beat = 60 / q.rate, since = (m.p - IN + 1) % 1; g.lineWidth = Math.max(0.5, 0.055 * k);
    for (let n = 0; n < 5; n++) { const age = (since + n) * beat, fade = 1 - age / (5 * beat); if (fade <= 0) continue; H.seats.forEach((l, i) => { for (const s of H.oars > 1 ? [-1, 1] : [i % 2 ? 1 : -1]) { const w = s * (PIN[H.oars] + OUTER[H.oars] * 0.8), e = f.at(l - OUTER[H.oars] * 0.4 - q.v * age, w, 0), r = 0.24 + 0.1 * Math.min(age, 5); g.strokeStyle = water(mode, 0.3 * fade); g.beginPath(); g.ellipse(e[0], e[1], r * k, r * 0.5 * k, 0, 0, 6.2832); g.stroke(); } }); }
  }
  const pic = model(`shell|${p.kind}|${p.look}|${index}|${mode}`, ['all'], k, (layer, fine) => paintHull(layer, fine, (index / 64) * 6.2832, mode, p.kind, c), still);
  g.save(); g.translate(0, bob);
  const rows = H.seats.map((l, i) => { const mm = i === 0 ? m : moment(q.phase - 0.004 * ((i * 5) % 3), q.effort); return { l, i, m: mm, oars: (H.oars > 1 ? [-1, 1] : [i % 2 ? 1 : -1]).map((s) => oarOf(l, s, H.oars, mm)) }; });
  const oars = (s) => { if (k > 1.4) for (const r of rows) for (const o of r.oars) if (o.side === s) drawOar(g, f, o, c, mode, t); };
  oars(-near); blit(g, pic.all, f);
  if (k > 1.1) {
    const who = rows.map((r) => [f.s * r.l, () => rower(g, f, r.l, r.oars, r.m, lookOf(p, r.i), mode)]);
    if (H.cox) { const l = H.seats[0] - 1.75; who.push([f.s * l, () => person(g, f, { face: [1, 0], hip: [l, 0, 0.36], neck: [l + 0.03 + 0.05 * Math.sin(q.phase * 6.2832), 0, 0.8], feet: [[l + 0.6, -0.09, 0.32], [l + 0.6, 0.09, 0.32]], hands: [[l + 0.24, -0.2, 0.42], [l + 0.24, 0.2, 0.42]], knee: [0, 0, 1], elbow: [-0.4, 0, -0.5] }, { shirt: [232, 96, 40], pants: c.pants, legs: 'long', hat: [40, 60, 110], hair: 1, skin: 0, sleeve: 1 }, mode, 0.86)]); }
    who.sort((a, b) => a[0] - b[0]); for (const w of who) w[1]();
  }
  oars(near);
  if (dark) for (const l of [H.L / 2 - 0.4, -H.L / 2 + 0.5]) { const e = f.at(l, 0, 0.6); blitGlow(g, e[0], e[1], Math.max(4, 1.5 * k), 'white', 0.7); g.fillStyle = '#fffef4'; g.beginPath(); g.arc(e[0], e[1], Math.max(0.9, 0.09 * k), 0, 6.2832); g.fill(); }
  g.restore();
}

// ---------------------------------------------------------------------------------------------------------------- the trainer in the motorboat

const LAUNCH = hullLine(5.2, 1.9, 0.4, 14), edge = (l) => 0.62 + 0.2 * Math.max(0, l / 2.6) ** 2, FLOOR = 0.24;
function paintLaunch(layer, fine, heading, mode) {
  const st = makeStage({ reach: 3.3, height: 1.6, up: 3.4, down: 2.2 }, heading, mode, 0, fine), inner = LAUNCH.map(([l, w]) => [l * 0.96, w * 0.88]), bowNear = st.near([1, 0, 0]) > 0, alu = [206, 212, 218];
  const motor = () => { block(st, -2.95, -2.6, -0.17, 0.17, 0.42, 1.08, [46, 50, 58], [86, 92, 102]); st.line([[-2.75, 0, 0.6], [-2.85, 0, 0.02]], [60, 66, 74], 0.14); st.line([[-2.6, 0, 0.86], [-2.05, 0.12, 0.92]], [40, 42, 48], 0.07); };
  if (layer === 'back') {
    waterShade(st, LAUNCH, 0.8, mode); st.face(raise(inner, FLOOR), [0, 0, 1], [142, 148, 154]); sides(st, raise(inner, FLOOR), raise(inner, edge), null, [178, 186, 194], 'inner');
    if (bowNear) motor(); const fore = LAUNCH.filter(([l]) => l > 1.55).map(([l, w]) => [l, w * 0.93]); st.face(raise(fore, (l) => edge(l) - 0.02), [0, 0, 1], alu);
    for (const l of [-1.95, -0.35]) block(st, l - 0.16, l + 0.16, -0.72, 0.72, FLOOR, 0.5, [168, 176, 184], [196, 150, 96]);
    block(st, -1.45, -1.05, -0.34, 0.34, FLOOR, 0.96, [238, 241, 243], [90, 98, 110]);
    st.glass([[-1.04, -0.38, 0.94], [-1.04, 0.38, 0.94], [-1.22, 0.32, 1.36], [-1.22, -0.32, 1.36]], [0.9, 0, 0.4], [52, 82, 110]);
    st.line([...raise(LAUNCH, edge), raise(LAUNCH, edge)[0]], [236, 240, 242], 0.08); return st.done();
  }
  sides(st, raise(LAUNCH.map(([l, w]) => [l * (l > 0 ? 0.88 : 0.98), w * 0.82]), 0), raise(LAUNCH, edge), [[0, 0.2, [70, 78, 92]], [0.2, 0.7, [238, 241, 243]], [0.7, 0.88, [178, 38, 48]], [0.88, 1, [238, 241, 243]]], null, 'outer'); if (!bowNear) motor();
  st.line([[0.9, -0.72, 0.74], [2.35, -0.32, 0.90], [2.35, 0.32, 0.90], [0.9, 0.72, 0.74]], [214, 220, 228], 0.045);
  return st.done();
}
const TRAINER = { shirt: [206, 62, 48], pants: [44, 52, 74], legs: 'long', hat: [242, 242, 238], hair: 0, skin: 0, sleeve: 1 }, DRIVER = { shirt: [52, 82, 118], pants: [70, 74, 82], legs: 'long', vest: [240, 150, 40], hair: 2, skin: 1, sleeve: 1, tail: true };

/** The motorboat: one steers, the trainer stands and speaks to the crew through a megaphone. */
export function drawCoach(g, f, q, index, t, mode, still, dark) {
  const { k } = f, m = model(`launch|${index}|${mode}`, ['back', 'front'], k, (layer, fine) => paintLaunch(layer, fine, (index / 64) * 6.2832, mode), still), sprite = { half: 2.6, beam: 1.8 }, near = f.at(0, 1)[1] > f.at(0, 0)[1] ? 1 : -1, bob = 0.03 * Math.sin(t * 1.9) * k, runs = q.v > 0.4;
  if (runs) { drawWake(g, straightTrail(f, sprite, q.dx, q.dy, 5 + 3 * q.v), f, sprite, q.r * 0.8, mode, t, 0.7); if (q.r > 0.2) drawBow(g, f, sprite, q.r * 0.6, mode, t, -near); }
  blit(g, m.back, f, bob);
  if (k > 1.1) {
    g.save(); g.translate(0, bob);
    const [al, aw] = q.aim, sway = 0.02 * Math.sin(t * 1.4), up = q.call ? ease((q.call.at + 0.6) / 0.45) * (1 - ease((q.call.at - 2.15) / 0.4)) : 0, L0 = 0.8;
    const neck = [L0 + al * 0.05 + sway, aw * 0.05, FLOOR + 1.4], mouth = [neck[0] + al * 0.2, neck[1] + aw * 0.2, neck[2] + 0.1], low = [L0 + al * 0.3, aw * 0.3, FLOOR + 0.92], grip = [0, 1, 2].map((i) => mix(low[i], mouth[i] + [al * 0.12, aw * 0.12, -0.06][i], up)), wave = up * Math.max(0, Math.sin(t * 5.2)) * 0.25;
    const other = q.call && q.call.n % 2 ? [L0 + al * (0.42 + wave), aw * (0.42 + wave), FLOOR + 0.95 + 0.42 * up + wave] : [L0 - aw * 0.22 + al * 0.1, al * 0.22 + aw * 0.1, FLOOR + 0.8];
    const trainer = () => person(g, f, { face: [al, aw], hip: [L0, 0, FLOOR + 0.82], neck, feet: [[L0 + aw * 0.17, -al * 0.17, FLOOR], [L0 - aw * 0.17, al * 0.17, FLOOR]], hands: [grip, other], knee: [al, aw, 0], elbow: [0, 0, -1] }, TRAINER, mode, 1.02);
    const horn = () => { const a = [0, 1, 2].map((i) => mix(low[i] + [al * -0.05, aw * -0.05, 0][i], mouth[i], up)), d = [al, aw, mix(-0.55, 0.06, up)], n = Math.hypot(...d), e = a.map((v, i) => v + (d[i] / n) * 0.62), A = f.at(...a), E = f.at(...e), dx = E[0] - A[0], dy = E[1] - A[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l, r0 = 0.05 * k, r1 = 0.22 * k; g.fillStyle = ink([244, 244, 240], mode, 0.85); g.beginPath(); g.moveTo(A[0] + nx * r0, A[1] + ny * r0); g.lineTo(E[0] + nx * r1, E[1] + ny * r1); g.lineTo(E[0] - nx * r1, E[1] - ny * r1); g.lineTo(A[0] - nx * r0, A[1] - ny * r0); g.closePath(); g.fill(); const face = Math.max(0.3, Math.min(1, Math.abs(f.s * al + f.c * aw))); g.save(); g.translate(E[0], E[1]); g.rotate(Math.atan2(dy, dx)); g.fillStyle = ink([196, 40, 44], mode, 0.85); g.beginPath(); g.ellipse(0, 0, r1 * 0.42 * (0.5 + face), r1 * 1.05, 0, 0, 6.2832); g.fill(); if (f.s * al + f.c * aw > 0) { g.fillStyle = ink([92, 24, 28], mode, 0.6); g.beginPath(); g.ellipse(0, 0, r1 * 0.26 * (0.5 + face), r1 * 0.72, 0, 0, 6.2832); g.fill(); } g.restore();
      if (up > 0.8 && k > 3) { g.strokeStyle = water(mode, 0.55); g.lineWidth = Math.max(0.6, 0.05 * k); for (let i = 0; i < 3; i++) { const u = (t * 1.3 + i / 3) % 1, R = (0.35 + 1.1 * u) * k; g.globalAlpha = 0.9 * (1 - u) * (up - 0.8) * 5; g.beginPath(); g.ellipse(E[0], E[1], R, R * 0.85, Math.atan2(dy, dx), -0.55, 0.55); g.stroke(); } g.globalAlpha = 1; } };
    const steers = () => person(g, f, { face: [1, 0], hip: [-1.95, 0, 0.6], neck: [-1.9, 0, 1.13], feet: [[-1.4, -0.12, FLOOR], [-1.4, 0.12, FLOOR]], hands: [[-2.02, -0.3, 0.94], [-1.6, 0.16, 0.72]], knee: [0.6, 0, 1], elbow: [-0.3, 0, -1] }, DRIVER, mode);
    const list = [[f.s * L0 + 0.01, () => { if (f.s * al + f.c * aw < 0) { horn(); trainer(); } else { trainer(); horn(); } }], [f.s * -1.95, steers]].sort((a, b) => a[0] - b[0]); for (const p of list) p[1](); g.restore();
  }
  blit(g, m.front, f, bob); if (runs && q.r > 0.2) drawBow(g, f, sprite, q.r * 0.6, mode, t, near);
  if (dark) { const e = f.at(2.3, 0, 1.0); blitGlow(g, e[0], e[1] + bob, Math.max(4, 1.6 * k), 'white', 0.7); }
}

// ---------------------------------------------------------------------------------------------------------------- people on paddle boards

const SUITS = [[214, 74, 66], [32, 100, 160], [40, 44, 56], [22, 138, 126], [240, 176, 56], [130, 84, 160], [232, 120, 150], [74, 150, 84]];
/** Somebody for a number: shorts, or a shirt, or a swimsuit; a hat now and then. */
export function boarder(n) {
  const h = Math.imul(n + 5, 2654435761) >>> 0, a = SUITS[h % 8], b = SUITS[(h >>> 5) % 8], kind = (h >>> 9) % 4, hat = (h >>> 13) % 5;
  return { n, board: (h >>> 17) % 7, pants: kind === 1 ? a : b, shirt: kind === 0 ? null : kind === 1 ? a : [[246, 246, 242], a, [70, 160, 200], [250, 206, 90]][(h >>> 20) % 4], skin: (h >>> 23) % 9 === 0 ? 3 : (h >>> 23) % 3, hair: (h >>> 3) % 5, tail: kind === 1 || (h >>> 7) % 5 === 0, hat: hat === 0 ? [240, 236, 226] : hat === 1 ? [44, 60, 96] : hat === 2 ? [226, 204, 150] : null, hat2: hat === 2, vest: (h >>> 11) % 6 === 0 && kind !== 0 ? [238, 108, 44] : null, sleeve: kind === 1 ? 0 : 0.5, side: h & 1 ? 1 : -1 };
}
const STROKE = 2.2;                                                       // seconds for one stroke
/** A board with who stands, kneels or sits on it. `pose`: 'stands', 'kneels', 'sits'; `rides`: 'dog' or 'child' in front. */
export function drawBoarder(g, cam, f, q, index, t, mode, look, pose, rides) {
  const { k, at } = f, sprite = boat('board', index, mode, look.board), fine = k > 5.5 ? model(`board|${look.board}|${index}|${mode}`, ['all'], k, (layer, n) => paintBoard((index / 64) * 6.2832, mode, look.board, n), false).all : null, near = f.at(0, 1)[1] > f.at(0, 0)[1] ? 1 : -1, z = 0.15, ph = look.n * 1.7, goes = clamp(q.v / 0.5, 0, 1), sway = 0.03 * Math.sin(t * 1.1 + ph);
  if (q.v > 0.12 && k > 0.8) drawWake(g, straightTrail(f, sprite, q.dx, q.dy, 5), f, sprite, q.v * 0.4, mode, t, 0.34);
  blit(g, fine || sprite, f); if (k < 1) return;
  const eight = Math.floor((t / STROKE + ph) / 7), sides_ = (eight + look.n) % 2 ? 1 : -1, u = (((t / STROKE + ph) % 7) + 7) % 7, p = u % 1, change = 1 - Math.min(1, Math.min(u, 7 - u) * 3), dips = p < 0.48, run = dips ? 0.5 - 0.5 * Math.cos((p / 0.48) * Math.PI) : 0.5 + 0.5 * Math.cos(((p - 0.48) / 0.52) * Math.PI), rest = 1 - goes;
  const low = pose === 'stands' ? 0 : pose === 'kneels' ? 0.42 : 0.62, hipZ = z + (pose === 'stands' ? 0.8 : pose === 'kneels' ? 0.36 : 0.14), lean = goes * mix(0.2, 0.02, run) + 0.03, neck = [0.02 + lean + sway * 0.5, sides_ * 0.03 * goes + sway, hipZ + 0.55];
  const w = sides_ * 0.5 * (1 - change), blade = [mix(mix(0.95, -0.1, run), 0.55, rest), mix(w, sides_ * 0.45, rest), dips ? mix(-0.14, 0.1, rest) : mix(0.26 + 0.3 * change, 0.1, rest)], top = [0.3 + lean * 0.7 - 0.15 * run * goes, w * 0.18, neck[2] + mix(0.1, 0.02, rest) - low * 0.15];
  const mid = [0, 1, 2].map((i) => mix(top[i], blade[i], 0.42)), across = pose === 'sits' && rest > 0.5;
  const feet = pose === 'stands' ? [[0.06, -0.17, z], [0.06, 0.17, z]] : pose === 'kneels' ? [[-0.42, -0.13, z + 0.05], [-0.42, 0.13, z + 0.05]] : [[0.32, -0.46, -0.12], [0.32, 0.46, -0.12]], hip = [pose === 'kneels' ? -0.2 : 0, sway * 0.4, hipZ];
  const paddle = () => {
    const A = across ? [0.34, -0.9, hipZ + 0.24] : top, B = across ? [0.34, 0.85, hipZ + 0.2] : blade, a = at(...A), b = at(...B), n = at(...A.map((v, i) => mix(v, B[i], 0.8)));
    if (dips && goes > 0.4 && !across) { g.fillStyle = water(mode, 0.42); g.beginPath(); g.ellipse(b[0], b[1], 0.3 * k, 0.14 * k, 0, 0, 6.2832); g.fill(); }
    g.lineCap = 'round'; g.strokeStyle = ink([52, 56, 64], mode, 0.7); g.lineWidth = Math.max(0.7, 0.055 * k); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(n[0], n[1]); g.stroke(); g.strokeStyle = ink(SUITS[(look.n * 3) % 8], mode, 0.85); g.lineWidth = Math.max(1, 0.17 * k); g.beginPath(); g.moveTo(n[0], n[1]); g.lineTo(b[0], b[1]); g.stroke();
  };
  const hands = across ? [[0.34, -0.25, hipZ + 0.24], [0.34, 0.25, hipZ + 0.23]] : sides_ > 0 ? [top, mid] : [mid, top];
  const who = () => person(g, f, { face: [1, 0], hip, neck, feet, hands, knee: pose === 'kneels' ? [1, 0, -0.4] : [1, 0, 0.5], elbow: [-0.2, 0, -1] }, look, mode, 0.97);
  const front = () => { if (rides === 'dog') dog(g, f, t + ph, mode, look.n); else if (rides === 'child') person(g, f, { face: [1, 0], hip: [0.92, 0, z + 0.09], neck: [0.9, sway, z + 0.45], feet: [[1.28, -0.12, z], [1.28, 0.12, z]], hands: [[1.05, -0.28, z + 0.1], [1.05, 0.28, z + 0.1]], knee: [0, 0, 1], elbow: [-0.5, 0, -0.3] }, { shirt: [250, 214, 80], pants: [44, 110, 170], vest: [238, 108, 44], hair: (look.n + 2) % 5, skin: 0, sleeve: 0.4, hat: look.n % 2 ? [240, 240, 236] : null }, mode, 0.62); };
  const sideFar = sides_ !== near && !across; if (sideFar) paddle(); if (f.s < 0) front(); who(); if (f.s >= 0) front(); if (!sideFar) paddle();
}
/** A dog that sits at the front of the board and looks ahead. */
function dog(g, f, t, mode, n) {
  const k = f.k, coat = [[176, 122, 70], [64, 54, 50], [232, 222, 204], [120, 84, 58]][n % 4], c = ink(coat, mode, 0.8), d = ink(coat, mode, 0.45), q = (l, w, z) => f.at(l, w, z), line = (a, b, wide, col) => { g.strokeStyle = col; g.lineWidth = Math.max(0.8, wide * k); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); };
  g.lineCap = 'round'; const wag = 0.12 * Math.sin(t * 7), look = 0.1 * Math.sin(t * 0.5), a = q(0.72, 0, 0.27), b = q(0.98, 0, 0.55), h = q(1.05, look, 0.74), nose = q(1.22, look * 1.6, 0.7);
  line(q(0.6, 0, 0.2), q(0.4, wag, 0.3), 0.06, d); line(b, q(1.02, 0.07, 0.17), 0.08, d); line(b, q(1.04, -0.07, 0.17), 0.08, c); line(a, b, 0.24, c); line(b, h, 0.16, c); g.fillStyle = c; g.beginPath(); g.arc(h[0], h[1], 0.12 * k, 0, 6.2832); g.fill(); line(h, nose, 0.09, c); g.fillStyle = 'rgb(30,26,28)'; g.beginPath(); g.arc(nose[0], nose[1], Math.max(0.5, 0.035 * k), 0, 6.2832); g.fill(); for (const s of [-1, 1]) line(q(1.0, look + s * 0.08, 0.82), q(0.96, look + s * 0.13, 0.7), 0.06, d);
}
