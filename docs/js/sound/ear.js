/**
 * What one hears of a sound at a place, looking at this part of the picture.
 *
 * Everything in the picture is heard at its full strength for this height; whoever looks from high up hears less of the single things. What lies
 * outside is dimmed in proportion to its distance from the edge of the picture until it is gone; on the way it also loses its high notes.
 */
export const W_M = 27971 * 0.11, H_M = (12293 * 0.11) / 0.5;           // the whole picture in metres on the ground (it is seen at a slant)

/** The view as the ear needs it, from the fractions of the picture that are visible. */
export function earOf(u0, v0, u1, v1, out = {}) {
  out.x0 = u0 * W_M; out.x1 = u1 * W_M; out.y0 = v0 * H_M; out.y1 = v1 * H_M;
  out.x = (out.x0 + out.x1) / 2; out.y = (out.y0 + out.y1) / 2;
  out.w = Math.max(1, out.x1 - out.x0); out.h = Math.max(1, out.y1 - out.y0);
  out.up = 0.3 * Math.sqrt(out.w * out.h);                             // how high above the ground one seems to float
  return out;
}

/** `o`: { gain, cut (Hz), pan (-1..1), room (0..1), far (metres outside the picture) } for something that is heard over `reach` metres. */
export function hear(ear, u, v, reach, o = {}) {
  const x = u * W_M, y = v * H_M;
  const dx = Math.max(ear.x0 - x, 0, x - ear.x1), dy = Math.max(ear.y0 - y, 0, y - ear.y1), far = Math.hypot(dx, dy);
  const fade = reach * 1.7 + 0.3 * Math.sqrt(ear.w * ear.h);           // metres over which it fades outside the picture
  const near = reach / (reach + ear.up);
  o.far = far; o.gain = far >= fade ? 0 : near * (1 - far / fade);
  const way = far + ear.up * 0.8;
  o.cut = Math.max(420, 17000 * Math.exp(-way / 520));
  o.pan = Math.max(-0.92, Math.min(0.92, (0.72 * (x - ear.x)) / (ear.w / 2)));
  o.room = Math.min(0.6, 0.05 + way / 900);
  o.way = Math.hypot(x - ear.x, y - ear.y, ear.up);
  return o;
}
