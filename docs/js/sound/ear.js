/**
 * An observer in the air above Kilchberg, and what they hear from where they are: plain physics.
 *
 * The observer hovers over the spot in the middle of the picture, the higher the more of it one sees. They and everything that makes a sound have a
 * place in space: metres east and north, and the height of the ground, the slope included. The straight line between the two is what counts, whether
 * the thing is in the picture or beyond its edge: a sound loses 6 dB with every doubling of that distance, and the air takes the high notes first.
 *
 * Left and right are those of the picture: in the middle both ears hear the same; what is off the picture is heard on its own side only, and in between
 * it glides.
 */
import { unproject } from '../town/net.js?v=33.14';

export const W_M = 27971 * 0.11, H_M = (12293 * 0.11) / 0.5;           // the whole picture in metres on level ground (it is seen at a slant)
export const NEAR = 2;                                                 // how far from a thing its loudness is given, in metres
const QUIET_AT = 30;                                                   // metres; from this height nothing is added or taken

/** The spot on the ground (x, y, z in metres) that one sees at a place in the picture. The higher the ground, the higher up it is drawn. */
export function placeOf(u, v, land, out = {}) {
  let z = 40; unproject(u, v, z, out);
  if (land) for (let i = 0; i < 9; i++) { const g = land.zAt(out.x, out.y); if (Math.abs(g - z) < 0.5) break; z += (g - z) * 0.75; unproject(u, v, z, out); }
  out.z = z;
  return out;
}

/** The observer of a view, which is given in fractions of the picture. */
export function earOf(u0, v0, u1, v1, land = null, out = {}) {
  out.u = (u0 + u1) / 2; out.w = Math.max(1, (u1 - u0) * W_M); out.h = Math.max(1, (v1 - v0) * H_M);
  const size = Math.sqrt(out.w * out.h);
  placeOf(out.u, (v0 + v1) / 2, land, out);
  out.up = 0.35 * size; out.z += out.up;                               // up: metres above that ground
  // One listens more closely when it is quiet: a quarter of what the height alone takes away comes back, for all
  // sounds alike, so that one is as much louder than another as it really is.
  out.lift = 5 * Math.log10(out.up / QUIET_AT);
  const a = Math.max(0, Math.min(1, (size - 300) / 1400));
  out.aloft = a * a * (3 - 2 * a);                                     // 0 among the houses, 1 high above the town
  return out;
}

/** What a sound at `p` (x, y, z in metres), drawn at `u`, is to the observer: { way (metres), loss (dB lost on it), cut (Hz), pan (-1 left .. 1 right), room (0..1) } */
export function hear(ear, p, u, o = {}) {
  const dx = p.x - ear.x, dy = p.y - ear.y, dz = p.z - ear.z, way = Math.max(NEAR, Math.sqrt(dx * dx + dy * dy + dz * dz));
  o.way = way; o.loss = 20 * Math.log10(way / NEAR);
  o.cut = Math.max(500, Math.min(17000, 2500 * (500 / way) ** 0.75));
  const side = (u - ear.u) * W_M, q = Math.min(1, Math.abs(side) / (ear.w * 0.55)), s = q * q * (3 - 2 * q);      // a little beyond the edge it is all on one side
  o.pan = side < 0 ? -s : s;
  o.room = Math.min(0.45, 0.04 + way / 1500);
  return o;
}
