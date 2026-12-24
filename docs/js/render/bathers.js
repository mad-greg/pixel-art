/**
 * Bathing: swimmers, divers, splashes and parasols, drawn as shapes in the perspective of the model.
 * `k` is always the number of canvas points to a metre; `dx`, `dy` a course on the canvas.
 */

const UP = 0.866;                                                     // a metre upwards on the screen; one towards the viewer is 0.5
const SKIN = { day: '#e9b98f', sunset: '#e0a07a', night: '#8f7b74' };
const FOAM = { day: '240,252,255', sunset: '255,238,216', night: '170,200,226' };

/** A frame in the ground plane: f metres ahead, w to the side, z up. */
function frame(x, y, dx, dy, k) {
  const a = Math.atan2(dy * 2, dx); const c = Math.cos(a); const n = Math.sin(a);
  return (f, w, z = 0) => [x + (f * c - w * n) * k, y + ((f * n + w * c) * 0.5 - z * UP) * k];
}

function poly(g, css, pts) {
  g.fillStyle = css;
  g.beginPath();
  for (const p of pts) g.lineTo(p[0], p[1]);
  g.closePath();
  g.fill();
}

function limb(g, css, w, pts) {
  g.strokeStyle = css;
  g.lineWidth = w;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  for (const p of pts) g.lineTo(p[0], p[1]);
  g.stroke();
}

function dot(g, css, p, r) {
  g.fillStyle = css;
  g.beginPath();
  g.arc(p[0], p[1], r, 0, 6.2832);
  g.fill();
}

/** Somebody doing the crawl: the body shines through the water, one arm after the other comes out of it. */
export function drawSwimmer(g, x, y, dx, dy, k, t, o = {}) {
  const mode = o.mode || 'day'; const skin = SKIN[mode]; const foam = FOAM[mode];
  k = Math.max(k, 3.2);
  const at = frame(x, y, dx, dy, k);
  g.save();
  poly(g, `rgba(${foam},0.26)`, [at(-0.7, -0.12), at(-2.3, -0.55), at(-1.7, 0), at(-2.3, 0.55), at(-0.7, 0.12)]);
  g.globalAlpha = 0.72;
  poly(g, skin, [at(0.45, -0.1), at(0.34, -0.25), at(-0.1, -0.19), at(-1.0, -0.1), at(-1.0, 0.1), at(-0.1, 0.19), at(0.34, 0.25), at(0.45, 0.1)]);
  poly(g, o.suit || '#1d3f86', [at(0.02, -0.2), at(-0.3, -0.18), at(-0.3, 0.18), at(0.02, 0.2)]);
  g.globalAlpha = 1;
  for (const side of [-1, 1]) {
    const a = t * 3.6 + (side > 0 ? Math.PI : 0); const h = Math.sin(a); const f = Math.cos(a);
    if (h > -0.1) limb(g, skin, 0.14 * k, [at(0.3, side * 0.24, 0.08), at(0.3 + f * 0.32, side * 0.34, 0.1 + h * 0.34), at(0.3 + f * 0.66, side * 0.26, Math.max(0, h * 0.24))]);
    if (f > 0.75 && h < 0.35) dot(g, `rgba(${foam},0.75)`, at(0.98, side * 0.26), 0.13 * k);
  }
  dot(g, `rgba(${foam},0.55)`, at(-1.05, 0.1 * Math.sin(t * 11)), 0.17 * k);
  dot(g, o.cap || '#f43f5e', at(0.6, 0, 0.06), 0.17 * k);
  dot(g, 'rgba(255,255,255,0.45)', at(0.62, 0, 0.14), 0.07 * k);
  g.restore();
}

/** A diver in the air: `turn` is the angle of the body on the screen (0 upright, PI head down), `tuck` 0 stretched, 1 a ball. */
export function drawDiver(g, x, y, k, turn, tuck, o = {}) {
  const mode = o.mode || 'day'; const skin = SKIN[mode]; const suit = o.suit || '#e11d48';
  k = Math.max(k, 3.2);
  const c = Math.cos(turn); const n = Math.sin(turn);
  const at = (a, b) => [x + (a * c - b * n) * k, y + (a * n + b * c) * k];           // a across the body, b towards the feet
  g.save();
  const knee = [0.30 * tuck, 0.52 - 0.34 * tuck]; const foot = [0.04 * tuck, 0.98 - 0.52 * tuck];
  limb(g, skin, 0.19 * k, [at(0, 0.18), at(...knee), at(...foot)]);
  limb(g, skin, 0.13 * k, tuck > 0.5 ? [at(0, -0.3), at(0.34, -0.06), at(0.24, 0.3)] : [at(0, -0.3), at(0.06, -0.72), at(0, -1.08)]);
  limb(g, suit, 0.30 * k, [at(0, -0.26), at(0, 0.14)]);
  dot(g, skin, at(0.02 + 0.1 * tuck, -0.56 + 0.06 * tuck), 0.16 * k);
  if (o.cap) dot(g, o.cap, at(0.02 + 0.1 * tuck, -0.61 + 0.06 * tuck), 0.15 * k);
  g.restore();
}

/** Where somebody went in: a crown of water that rises and falls back, and the ring that runs away from it. */
export function drawSplash(g, x, y, k, p, o = {}) {
  if (p <= 0 || p >= 1) return;
  const foam = FOAM[o.mode || 'day'];
  k = Math.max(k, 3.2);
  g.save();
  for (const lag of [0, 0.22]) {
    const q = (p - lag) / (1 - lag);
    if (q <= 0) continue;
    const r = (0.35 + 2.3 * Math.sqrt(q)) * k;
    g.strokeStyle = `rgba(${foam},${(0.7 * (1 - q)).toFixed(3)})`;
    g.lineWidth = Math.max(0.8, (0.22 - 0.14 * q) * k);
    g.beginPath();
    g.ellipse(x, y, r, r * 0.5, 0, 0, 6.2832);
    g.stroke();
  }
  const u = p / 0.62;
  if (u < 1) {
    const h = 4 * u * (1 - u); const w = 0.28 + 0.5 * u;
    g.fillStyle = `rgba(${foam},${(0.9 - 0.45 * u).toFixed(3)})`;
    g.beginPath();
    g.moveTo(x - w * 0.8 * k, y);
    for (let i = 0; i < 5; i++) {
      const a = (i - 2) / 2; const tip = (0.75 + 0.6 * (1 - Math.abs(a))) * h;
      g.quadraticCurveTo(x + (a * w - 0.06) * k, y - tip * 0.5 * k, x + a * w * 1.35 * k, y - tip * k);
      g.quadraticCurveTo(x + (a * w + 0.08) * k, y - tip * 0.4 * k, x + (a + 0.5) * w * 0.8 * k, y - 0.12 * h * k);
    }
    g.closePath();
    g.fill();
    for (let i = 0; i < 7; i++) {                                       // drops on their own arcs
      const a = (i / 6) * 2 - 1; const v = 1.0 + 0.5 * Math.sin(i * 2.4);
      dot(g, `rgba(${foam},${(0.95 * (1 - u)).toFixed(3)})`, [x + a * (0.3 + 1.25 * u) * k, y - (h * v * 1.25 + 0.05) * k], (0.09 - 0.04 * u) * k);
    }
  }
  g.restore();
}

/** A parasol of eight panels on a pole, like those painted beside the pool. (x, y): foot of the pole. */
export function drawParasol(g, x, y, k, colours, o = {}) {
  const mode = o.mode || 'day'; const R = 1.3; const top = 2.45; const rim = 2.02;
  k = Math.max(k, 2.4);
  if (mode === 'day') {
    g.fillStyle = 'rgba(16,28,52,0.30)';
    g.beginPath();
    g.ellipse(x + 1.25 * k, y + 0.56 * k, R * k, R * 0.5 * k, 0, 0, 6.2832);
    g.fill();
  }
  g.fillStyle = mode === 'night' ? '#39404e' : '#5a5f6b';
  g.fillRect(x - 0.05 * k, y - rim * UP * k, Math.max(1, 0.1 * k), rim * UP * k);
  const at = (a, z, r) => [x + Math.cos(a) * r * k, y + (Math.sin(a) * r * 0.5 - z * UP) * k];
  const apex = [x, y - top * UP * k];
  for (let i = 0; i < 8; i++) {
    const a = ((i + 4.5) % 8) * 0.7854;                                 // from the far side to the near one
    const lit = 0.90 + 0.16 * Math.cos(a - 3.6);
    const [r, q, b] = colours[i % 2];
    poly(g, `rgb(${Math.min(255, r * lit) | 0},${Math.min(255, q * lit) | 0},${Math.min(255, b * lit) | 0})`, [apex, at(a, rim, R), at(a + 0.8, rim, R)]);
  }
  dot(g, 'rgba(255,255,255,0.8)', apex, 0.07 * k);
}
