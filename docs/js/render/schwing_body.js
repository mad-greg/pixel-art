/**
 * People of the Schwinget, drawn from the joints of js/sim/schwingen.js: rounded limbs with a lit side, seen by the camera of the pictures. Used live for the
 * wrestlers and once per posture for the crowd on the benches (schwinget.js).
 */
import { RISE } from './solid.js?v=33.10';

const TINT = { day: [1, 1, 1, 0], sunset: [1.05, 0.88, 0.74, 4], night: [0.42, 0.47, 0.64, 6], lamp: [0.86, 0.74, 0.58, 6] };      // lamp: at night under the lamps of a festival
const mem = new Map();
/** A colour in the light of `mode`, `f` times as bright. */
export function tone(rgb, mode, f = 1) {
  const key = (((rgb[0] << 16) | (rgb[1] << 8) | rgb[2]) * 8 + (mode === 'night' ? 2 : mode === 'sunset' ? 1 : mode === 'lamp' ? 3 : 0)) * 1024 + Math.round(f * 200); let c = mem.get(key);
  if (!c) { const t = TINT[mode] || TINT.day; c = `rgb(${rgb.map((v, i) => Math.max(0, Math.min(255, Math.round(v * t[i] * f + t[3])))).join(',')})`; if (mem.size > 3000) mem.clear(); mem.set(key, c); }
  return c;
}

/**
 * How somebody looks: shirt, sleeve, trousers, shoe, skin, hair, jute (the shorts of the wrestlers), hat, brim, hood, belt; all as [r, g, b]. `bare`: forearms show.
 * Worked out once per light: `paint` holds the shade and the lit colour of everything.
 */
export function dress(look, mode) {
  const all = look.paint || (look.paint = {}); if (all[mode]) return all[mode];
  const two = (c) => [tone(c, mode, 0.78), tone(c, mode, 1.02)], skin = look.skin || [236, 194, 156];
  return (all[mode] = { shirt: two(look.shirt), sleeve: two(look.sleeve || look.shirt), fore: two(look.bare === false ? look.sleeve || look.shirt : skin), legs: two(look.trousers), shoe: tone(look.shoe || [58, 46, 40], mode, 0.9), skin: two(skin), hair: two(look.hair || [74, 54, 38]), jute: look.jute ? two(look.jute) : null, belt: tone(look.belt || [112, 78, 46], mode, 0.85), hat: look.hat ? two(look.hat) : null, hood: look.hood ? two(look.hood) : null, apron: look.apron ? two(look.apron) : null });
}

const order = [0, 1, 2, 3, 4, 5], near = new Float32Array(6);
/** Draws a body, the ground point (0, 0) of its joints at (x, y), k canvas points to the metre. `m` thickness (size of the person). */
export function paintBody(g, o, x, y, k, look, mode, m = 1) {
  const c = dress(look, mode), X = (i) => x + o[i] * k, Y = (i) => y + (o[i + 1] * 0.5 - o[i + 2] * RISE) * k, deep = (i) => o[i + 1] * 0.866 + o[i + 2] * 0.5, fine = k > 9, w = k * m;
  // nearer things cover farther ones: legs, trunk, arms, head
  near[0] = (deep(27) + deep(30) + deep(33)) / 3; near[1] = (deep(36) + deep(39) + deep(42)) / 3; near[2] = (deep(0) + deep(3)) / 2; near[3] = (deep(12) + deep(15)) / 2; near[4] = (deep(21) + deep(24)) / 2; near[5] = deep(6) + (o[8] > o[5] ? 0.08 : 0);
  for (let i = 0; i < 6; i++) order[i] = i;
  for (let i = 1; i < 6; i++) { const v = order[i]; let j = i - 1; while (j >= 0 && near[order[j]] > near[v]) { order[j + 1] = order[j]; j--; } order[j + 1] = v; }
  const line = (a, b, d, wide, colour, sx = 0, sy = 0) => { g.strokeStyle = colour; g.lineWidth = wide * w; g.beginPath(); g.moveTo(X(a) + sx * w, Y(a) + sy * w); g.lineTo(X(b) + sx * w, Y(b) + sy * w); if (d !== null) g.lineTo(X(d) + sx * w, Y(d) + sy * w); g.stroke(); };
  const some = (a, b, f, wide, colour, sx = 0, sy = 0) => { g.strokeStyle = colour; g.lineWidth = wide * w; g.beginPath(); g.moveTo(X(a) + sx * w, Y(a) + sy * w); g.lineTo(X(a) + (X(b) - X(a)) * f + sx * w, Y(a) + (Y(b) - Y(a)) * f + sy * w); g.stroke(); };
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (let n = 0; n < 6; n++) {
    const v = order[n];
    if (v < 2) {                                                       // a leg, its shoe, and half of the shorts
      const h = v ? 36 : 27, t = v ? 48 : 45;
      line(h, h + 3, h + 6, 0.19, c.legs[0]); if (fine) line(h, h + 3, h + 6, 0.12, c.legs[1], -0.025, -0.02);
      line(h + 6, t, null, 0.13, c.shoe);
      if (c.jute) { some(h, h + 3, 0.74, 0.27, c.jute[0]); if (fine) some(h, h + 3, 0.7, 0.18, c.jute[1], -0.03, -0.025); }
      if (c.apron) some(h, h + 3, 0.95, 0.25, c.apron[v]);
    } else if (v === 2) {                                              // the trunk: shoulders wider than hips
      if (c.jute) line(27, 36, null, 0.31, c.jute[0]);
      line(0, 3, null, 0.36, c.shirt[0]); line(9, 18, null, 0.2, c.shirt[0]);
      if (fine) { line(0, 3, null, 0.24, c.shirt[1], -0.045, -0.03); some(18, 9, 1, 0.12, c.shirt[1], -0.02, -0.03); }
      if (c.jute) { line(27, 36, null, 0.25, c.jute[1], -0.02, 0.02); if (fine) { const q = 0.16, bx = X(27) + o[54] * q * k, by = Y(27) + (o[55] * 0.5 - o[56] * RISE) * q * k, ex = X(36) + o[54] * q * k, ey = Y(36) + (o[55] * 0.5 - o[56] * RISE) * q * k; g.lineCap = 'butt'; g.strokeStyle = c.belt; g.lineWidth = 0.05 * w; g.beginPath(); g.moveTo(bx + (bx - ex) * 0.4, by + (by - ey) * 0.4); g.lineTo(ex + (ex - bx) * 0.4, ey + (ey - by) * 0.4); g.stroke(); g.lineCap = 'round'; } }
      if (c.apron && o[52] > -0.2) some(0, 3, 0.55, 0.3, c.apron[1]);
    } else if (v < 5) {                                                // an arm: sleeve and forearm
      const s = v === 3 ? 9 : 18;
      line(s, s + 3, null, 0.155, c.sleeve[0]); if (fine) line(s, s + 3, null, 0.095, c.sleeve[1], -0.02, -0.02);
      line(s + 3, s + 6, null, 0.12, c.fore[0]); if (fine) line(s + 3, s + 6, null, 0.08, c.fore[1], -0.015, -0.02);
    } else {                                                           // the head: hair all round, the face where he looks
      const hx = X(6), hy = Y(6), r = 0.172 * w, fx = o[51], fy = o[52] * 0.5 - o[53] * RISE, seen = o[52] * 0.866 + o[53] * 0.5;
      line(3, 6, null, 0.14, c.skin[0]);
      const disc = (dx, dy, rr, colour) => { g.fillStyle = colour; g.beginPath(); g.arc(hx + dx, hy + dy, rr, 0, 6.2832); g.fill(); };
      if (c.hood) { disc(0, 0, r * 1.12, c.hood[0]); disc(-0.15 * r, -0.18 * r, r * 0.86, c.hood[1]); if (seen > -0.25) disc(fx * r * 0.42, fy * r * 0.42 + 0.08 * r, r * 0.66, c.skin[1]); continue; }
      disc(0, 0, r, c.hair[0]); if (fine) disc(-0.16 * r, -0.2 * r, r * 0.76, c.hair[1]);
      if (seen > -0.45) disc(fx * r * 0.34, fy * r * 0.34 + 0.12 * r, r * 0.82, c.skin[0]); if (seen > -0.45 && fine) disc(fx * r * 0.34 - 0.08 * r, fy * r * 0.34 + 0.06 * r, r * 0.7, c.skin[1]);
      if (c.hat && o[56] > 0.5) { const ux = o[54] * r, uy = (o[55] * 0.5 - o[56] * RISE) * r; g.fillStyle = c.hat[0]; g.beginPath(); g.ellipse(hx + ux * 0.42, hy + uy * 0.42, r * 1.42, r * 0.62, 0, 0, 6.2832); g.fill(); g.fillStyle = c.hat[1]; g.beginPath(); g.ellipse(hx + ux * 0.72, hy + uy * 0.72, r * 0.86, r * 0.62, 0, 0, 6.2832); g.fill(); }
    }
  }
}

/** Shadows of some bodies on the ground: one stroke for all, so that they do not darken each other. */
export function paintShade(g, list, k, mode, m = 1) {
  g.lineCap = 'round'; g.lineJoin = 'round';
  if (mode !== 'night') {
    const l = mode === 'sunset' ? 1.25 : 1; g.strokeStyle = mode === 'sunset' ? 'rgba(26,18,46,0.26)' : 'rgba(18,24,46,0.26)'; g.lineWidth = 0.36 * k * m; g.beginPath();
    for (const { o, x, y } of list) {
      const X = (i) => x + (o[i] + o[i + 2] * 0.4 * l) * k, Y = (i) => y + (o[i + 1] * 0.5 - o[i + 2] * 0.497 * l) * k;
      g.moveTo((X(33) + X(42)) / 2, (Y(33) + Y(42)) / 2); g.lineTo(X(0), Y(0)); g.lineTo(X(3), Y(3)); g.lineTo(X(6), Y(6));
    }
    g.stroke();
  }
  g.fillStyle = mode === 'night' ? 'rgba(6,10,20,0.36)' : 'rgba(14,18,30,0.26)'; g.beginPath();
  for (const { o, x, y } of list) { const hx = x + ((o[33] + o[42]) * 0.3 + o[0] * 0.4) * k, hy = y + ((o[34] + o[43]) * 0.3 + o[1] * 0.4) * 0.5 * k; g.moveTo(hx + 0.36 * k, hy); g.ellipse(hx, hy, 0.36 * k, 0.17 * k, 0, 0, 6.2832); }
  g.fill();
}
