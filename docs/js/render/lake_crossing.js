/** The boats of the Seeüberquerung as small solids in metres, the buoys at the finish, and swimmers seen from far away or climbing out of the water. */
import { drawBow, drawWake, hullLine, raise, planks, straightTrail, water, waterShade } from './boats.js?v=33.11';
import { blit, block, makeStage } from './solid.js?v=33.11';
import { css, model, sides, wheelhouse } from './lake_events.js?v=33.11';
import { drawFigure } from './lake_figures.js?v=33.11';

const LINE = hullLine(8, 2.6, 0.34, 14), rim = (l) => 0.92 + 0.26 * Math.max(0, l / 4) ** 2, FLOOR = 0.42, WHITE = [240, 243, 245];
const STRIPES = [[44, 98, 150], [40, 128, 112], [196, 138, 40], [206, 58, 40]];

/** An open boat with a bench along each side, or the boat of the lake rescue with a cabin. */
function paintBoat(layer, fine, heading, mode, kind) {
  const st = makeStage({ reach: 5.2, height: 3, up: 5.4, down: 3.4 }, heading, mode, 0, fine), rescue = kind === 3, stripe = STRIPES[kind], hull = rescue ? [226, 88, 46] : WHITE, inner = LINE.map(([l, w]) => [l * 0.97, w * 0.92]);
  const bowNear = st.near([1, 0, 0]) > 0, near = st.near([0, 1, 0]) > 0 ? 1 : -1;
  const motor = () => { block(st, -4.5, -4.05, -0.22, 0.22, 0.5, 1.42, [44, 48, 56], [78, 84, 94]); st.line([[-4.25, 0, 0.8], [-4.4, 0, 0.05]], [60, 66, 74], 0.18); };
  const console_ = () => {
    if (rescue) { wheelhouse(st, WHITE, false, false); st.line([[1.0, -0.55, 2.68], [1.0, 0.55, 2.68]], [60, 64, 70], 0.1); for (const w of [-0.45, 0.45]) block(st, 0.85, 1.25, w - 0.14, w + 0.14, 2.54, 2.78, [44, 134, 244], [96, 174, 255]); st.line([[1.5, 0.3, 2.55], [1.4, 0.3, 4.0]], [70, 74, 80], 0.035); return; }
    block(st, 1.55, 2.0, -0.42, 0.42, FLOOR, 1.28, [214, 220, 226], [92, 100, 110]);
    st.glass([[2.0, -0.46, 1.26], [2.0, 0.46, 1.26], [1.78, 0.4, 1.74], [1.78, -0.4, 1.74]], [1, 0, 0.4], [52, 82, 110]); st.line([[2.0, -0.46, 1.26], [1.78, -0.4, 1.74], [1.78, 0.4, 1.74], [2.0, 0.46, 1.26]], [226, 232, 238], 0.055);
  };
  if (layer === 'back') {
    waterShade(st, LINE, 1.1, mode);
    if (!bowNear) st.g.globalAlpha = 1;
    st.face(raise(inner, FLOOR), [0, 0, 1], [150, 156, 160]); planks(st, inner, FLOOR, 0.22, [110, 116, 122], 0.35);
    sides(st, raise(inner, FLOOR), raise(inner, rim), null, [186, 194, 202], 'inner');
    if (!bowNear) { /* the motor is nearer than the deck */ } else motor();
    const fore = LINE.filter(([l]) => l > 2.4).map(([l, w]) => [l, w * 0.94]); st.face(raise(fore, (l) => rim(l) - 0.02), [0, 0, 1], [218, 224, 230]);
    st.line([...raise(LINE, rim), raise(LINE, rim)[0]], rescue ? [246, 246, 244] : [226, 232, 236], 0.1);
    if (!rescue) for (const s of [-near, near]) { const a = Math.min(s * 0.5, s * 1.0), b = Math.max(s * 0.5, s * 1.0); block(st, -3.3, 1.25, a, b, FLOOR, 0.72, [176, 184, 192], [206, 176, 134]); } else { block(st, -3.2, -2.5, -0.6, 0.6, FLOOR, 0.8, [226, 88, 46], WHITE); for (const w of [-0.95, 0.95]) st.line([[-1.6, w, 0.95], [-1.6, w, 1.5]], [226, 230, 234], 0.05); }
    if (!bowNear || rescue) console_();
    return st.done();
  }
  if (bowNear && !rescue) console_();
  sides(st, raise(LINE.map(([l, w]) => [l * (l > 0 ? 0.88 : 0.98), w * 0.84]), 0), raise(LINE, rim), [[0, 0.16, [44, 52, 66]], [0.16, 0.62, hull], [0.62, 0.82, rescue ? WHITE : stripe], [0.82, 1, hull]], null, 'outer');
  if (!bowNear) motor();
  for (const l of [-2.2, 0.4]) st.line([[l, near * 1.28, 0.84], [l, near * 1.28, 0.42]], [250, 250, 246], 0.18);
  return st.done();
}

/** `people(g, bob)` draws who sits in it. */
export function drawCrossingBoat(g, f, q, index, t, mode, still, people) {
  const m = model(`crossing|${q.i}|${index}|${mode}`, ['back', 'front'], f.k, (layer, fine) => paintBoat(layer, fine, (index / 64) * 6.2832, mode, q.i), still), sprite = { half: 4, beam: 2.5 }, near = f.at(0, 1)[1] > f.at(0, 0)[1] ? 1 : -1, bob = 0.045 * Math.sin(t * 1.6 + q.i * 2) * f.k, runs = !q.astern && q.r > 0.04;
  if (runs) { drawWake(g, straightTrail(f, sprite, q.dx, q.dy, 8 + 20 * q.r), f, sprite, q.r, mode, t, 0.8); if (q.r > 0.15) drawBow(g, f, sprite, q.r * 0.9, mode, t, -near); }
  blit(g, m.back, f, bob); if (people) people(g, bob); blit(g, m.front, f, bob);
  if (runs && q.r > 0.15) drawBow(g, f, sprite, q.r * 0.9, mode, t, near);
  if (q.r < 0.2 && f.k > 3) { const n = q.astern || q.stage === 'leaves' ? 5 : 2; g.fillStyle = water(mode, 0.4); for (let i = 0; i < n; i++) { const p = f.at(-4.6 - 0.35 * i + 0.1 * Math.sin(t * 5 + i), 0.5 * Math.sin(t * 3.1 + i * 2), 0); g.beginPath(); g.ellipse(p[0], p[1], 0.32 * f.k, 0.15 * f.k, 0, 0, 6.2832); g.fill(); } }
}

/** One of the two large buoys in front of the finish: an inflated ball with a white band, a handle on top. */
export function drawBuoy(g, x, y, k, t, mode, n) {
  const b = 0.05 * Math.sin(t * 1.3 + n * 2), r = 0.78 * k, up = 0.52 * k;
  g.save(); g.fillStyle = 'rgba(8,30,44,0.28)'; g.beginPath(); g.ellipse(x + 0.35 * k, y + 0.12 * k, r * 1.15, r * 0.5, 0, 0, 6.2832); g.fill();
  g.strokeStyle = water(mode, 0.5); g.lineWidth = Math.max(0.5, 0.06 * k); g.beginPath(); g.ellipse(x, y, r * (1.18 + 0.1 * Math.sin(t * 1.7 + n)), r * 0.55, 0, 0, 6.2832); g.stroke();
  g.translate(x, y - up - b * k); g.rotate(0.07 * Math.sin(t * 0.9 + n));
  g.fillStyle = css([70, 74, 82], mode, 0.7); g.fillRect(-0.09 * k, -r * 1.16, 0.18 * k, 0.22 * k);
  g.beginPath(); g.arc(0, 0, r, 0, 6.2832); g.save(); g.clip();
  g.fillStyle = css([236, 100, 30], mode, 0.9); g.fillRect(-r, -r, 2 * r, 2 * r);
  g.strokeStyle = css([250, 250, 246], mode, 0.9); g.lineWidth = 0.3 * k; g.beginPath(); g.ellipse(0, -0.12 * k, r * 1.02, r * 0.42, 0, 0, 3.1416); g.stroke();
  g.fillStyle = 'rgba(70,20,30,0.24)'; g.beginPath(); g.arc(0, 0, r * 1.5, 0, 6.2832); g.arc(-r * 0.42, -r * 0.42, r * 1.18, 0, 6.2832, true); g.fill();
  g.fillStyle = `rgba(255,255,255,${mode === 'night' ? 0.12 : 0.4})`; g.beginPath(); g.ellipse(-r * 0.4, -r * 0.5, r * 0.24, r * 0.15, -0.7, 0, 6.2832); g.fill();
  g.restore(); g.restore();
}

/** A swimmer seen from far away: the cap, an arm now and then, a little foam behind. */
export function drawFar(g, x, y, dx, dy, k, t, cap, mode) {
  const r = Math.max(k * 0.2, 1.15), l = Math.max(k, 3), h = Math.hypot(dx, dy) || 1;
  g.strokeStyle = water(mode, 0.42); g.lineWidth = r * 1.1; g.lineCap = 'round'; g.beginPath(); g.moveTo(x - (dx / h) * l * 0.5, y - (dy / h) * l * 0.25); g.lineTo(x - (dx / h) * l * 2.1, y - (dy / h) * l * 1.05); g.stroke();
  if (Math.sin(t * 3.6) > 0.3) { g.fillStyle = water(mode, 0.85); g.beginPath(); g.arc(x + (dx / h) * l * 0.5, y + (dy / h) * l * 0.25 - r * 0.6, r * 0.6, 0, 6.2832); g.fill(); }
  g.fillStyle = css(cap, mode, 0.9); g.beginPath(); g.arc(x, y, r, 0, 6.2832); g.fill();
}

/** Somebody standing up in shallow water: `f` 0 up to the chest, 1 only the feet are wet. */
export function drawWading(g, x, y, k, look, pose, f, mode) {
  const deep = 0.85 * (1 - f) + 0.04;
  g.save(); g.beginPath(); g.rect(x - 3 * k, y - 4 * k, 6 * k, 4 * k); g.clip(); drawFigure(g, x, y + deep * k, k, look, { ...pose, bare: true }, mode); g.restore();
  g.strokeStyle = water(mode, 0.7 * (1 - 0.5 * f)); g.lineWidth = Math.max(0.6, 0.07 * k); g.beginPath(); g.ellipse(x, y, (0.34 + 0.3 * f) * k, (0.16 + 0.14 * f) * k, 0, 0, 6.2832); g.stroke();
}
