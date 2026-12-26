/**
 * What one hears of a sound at a place, looking at this part of the picture.
 *
 * What one looks at is heard best: full strength in the middle of the picture, a little less towards its edge. Outside, the strength in decibels falls
 * in proportion to the distance from the edge, quickly, until it is gone; only what is very loud, a bell or a horn, carries on for longer. Whoever
 * rises above the town hears less and less of the single things; they melt into its hum.
 */
export const W_M = 27971 * 0.11, H_M = (12293 * 0.11) / 0.5;           // the whole picture in metres on the ground (it is seen at a slant)

/** The view as the ear needs it, from the fractions of the picture that are visible. */
export function earOf(u0, v0, u1, v1, out = {}) {
  out.x0 = u0 * W_M; out.x1 = u1 * W_M; out.y0 = v0 * H_M; out.y1 = v1 * H_M;
  out.x = (out.x0 + out.x1) / 2; out.y = (out.y0 + out.y1) / 2;
  out.w = Math.max(1, out.x1 - out.x0); out.h = Math.max(1, out.y1 - out.y0);
  out.size = Math.sqrt(out.w * out.h);
  out.up = 0.3 * out.size;                                             // how high above the ground one seems to float
  const a = Math.max(0, Math.min(1, (out.up - 90) / 420));
  out.aloft = a * a * (3 - 2 * a);                                     // 0 among the houses, 1 high above the town
  return out;
}

/** `o`: { gain, cut (Hz), pan (-1..1), room (0..1), far (metres outside the picture) } for a sound of so many dB(A) at ten metres. */
export function hear(ear, u, v, dB, o = {}) {
  const x = u * W_M, y = v * H_M;
  const dx = Math.max(ear.x0 - x, 0, x - ear.x1), dy = Math.max(ear.y0 - y, 0, y - ear.y1), far = Math.hypot(dx, dy);
  const reach = 25 + ear.size * (0.36 + Math.max(0, dB - 68) / 48), out = far / reach;      // metres outside the picture where nothing is left
  const r = Math.min(1, Math.max(Math.abs(x - ear.x) / (ear.w / 2), Math.abs(y - ear.y) / (ear.h / 2)));
  const near = Math.min(1, (85 / (45 + ear.up)) ** 1.05);
  o.far = far; o.gain = out >= 1 ? 0 : near * (1 - 0.35 * r * r) * 10 ** (-1.5 * out) * (1 - out) * (1 - 0.5 * ear.aloft);
  const way = far * 1.6 + ear.up * 0.9;
  o.cut = Math.max(380, 17000 * Math.exp(-way / 420));
  o.pan = Math.max(-0.92, Math.min(0.92, (0.72 * (x - ear.x)) / (ear.w / 2)));
  o.room = Math.min(0.55, 0.04 + way / 1000);
  o.way = Math.hypot(x - ear.x, y - ear.y, ear.up);
  return o;
}
