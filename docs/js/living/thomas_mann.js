/**
 * Thomas Mann's evening walk. His last home was Alte Landstrasse 39, and he is buried beside the Reformed church. Every evening an old
 * gentleman with a hat and a cane leaves that house in time to be at the church at sunset, looks over the lake while it gets dark, and is
 * gone with the mist. He is a guest from another time: nobody of the town meets him, and he is not one of the residents.
 */
import { blitGlow, drawMiniPersonV2, drawSpot } from './draw.js?v=21.0';
import { shadeHex } from '../render/vehicles.js?v=21.0';
import { dayInfo } from '../town/calendar.js?v=21.0';
import { dayNumber } from '../town/buses.js?v=21.0';

// his front door, and a bend in the churchyard with the church behind and the lake below
const HOME = [0.77302, 0.27397], CHURCH = [0.27779, 0.34261];
const PACE = 1.15, RISE = 14, STAYS = 540, FADES = 45;                    // metres and seconds
const MIST = '216,224,234';

export const MANN_ID = 'thomas_mann';
const STORY = 'The novelist spent the last sixteen months of his life here, from April 1954 to August 1955, in the house at Alte Landstrasse 39. He is buried beside the Reformed church. In this Kilchberg he still takes his evening walk from the one to the other: he arrives at sunset, looks over the lake, and the mist takes him.';

const smooth = (x) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
const hhmm = (sec) => { const m = Math.round(sec / 60); return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };

export function createThomasMann() {
  let way = null, len = 1500, of = null, sec0 = 0, t0 = 0, open = null;
  const P = {};

  /** The real pavements and paths between his house and the church. */
  function lay(town) {
    if (!town || town === of) return;
    of = town;
    const w = town.trail(HOME[0], HOME[1], CHURCH[0], CHURCH[1]);
    if (w.pts.length > 10) { way = w.pts; len = w.len; open = new Float32Array(way.length + 80).fill(-1); }
  }
  /** When he is out on a day, in seconds of that day. */
  function hours(clock) {
    const c = clock || {}, n = c.year && c.month && c.dayOfMonth ? dayNumber(c.year, c.month, c.dayOfMonth) : dayNumber(2026, c.month || 10, c.dayOfMonth || 14);
    const there = dayInfo(n).dusk * 60, from = there - Math.round(len / PACE) - RISE;
    return { from, there, to: there + STAYS + FADES };
  }
  const isOut = (clock, sec) => { const h = hours(clock); return sec >= h.from && sec < h.to; };

  function at(f, W, H) {
    const x = Math.max(0, Math.min(1, f)) * (way.length - 1), i = Math.min(way.length - 2, Math.floor(x)), t = x - i, p = way[i], q = way[i + 1], a = way[Math.max(0, i - 3)], b = way[Math.min(way.length - 1, i + 4)];
    P.u = p[0] + (q[0] - p[0]) * t; P.v = p[1] + (q[1] - p[1]) * t; P.d16 = Math.round(p[3] + (q[3] - p[3]) * t); P.wx = P.u * W; P.wy = P.v * H; P.tx = b[0] - a[0];
    return P;
  }

  /** Where he is at a second of the day; `always` lets him walk again and again, to try him out. */
  function pose(clock, sec, tSec, W, H, always = false) {
    if (!way) return null;
    const live = sec + (tSec - t0) - sec0 > -1.2 && Math.abs(sec - sec0 - (tSec - t0)) < 1.2;   // between two seconds of the clock he keeps walking
    if (!live) { sec0 = sec; t0 = tSec; }
    const now = sec0 + (tSec - t0), h = hours(clock), all = h.to - h.from, s = always ? ((now % all) + all) % all : now - h.from, walk = h.there - h.from - RISE;
    if (s < 0 || s >= all) return null;
    const walking = s > RISE * 0.4 && s < RISE + walk, p = at((s - RISE) / walk, W, H), left = all - s;
    return {
      u: P.u, v: P.v, wx: P.wx, wy: P.wy, d16: P.d16, f: (s - RISE) / walk, walking, facing: walking && p.tx < 0 ? -1 : 1, phase: walking ? tSec * 4.1 : 0,
      alpha: Math.min(smooth(s / RISE), smooth(left / FADES)), mist: Math.max(1 - smooth((s - RISE) / 60), 1 - smooth((left - FADES) / 90), 0.62),
      says: s < RISE ? 'Leaving home' : walking ? `On his way to the church, there at ${hhmm(h.there)}` : left > FADES ? 'Looking over the lake' : 'Gone with the mist',
    };
  }

  /** The old gentleman himself: a long light coat, a hat with a brim, a scarf, a moustache and a cane; an umbrella when it rains. */
  function figure(g, x, y, s, m, mode, wet = false, W = 4096, H = 4096) {
    const dark = mode === 'night', p = Math.max(0.95, s * 1.04), c = (hex) => shadeHex(hex, 1, mode), swing = Math.sin(m.phase), up = Math.abs(swing) * 0.2 * p, dir = m.facing;
    const line = (x0, y0, x1, y1, w, col) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
    drawMiniPersonV2(g, x, y, p, { coatCol: c('#d8c6a2'), pantsCol: c('#343843'), hatCol: c('#4a3f38'), scarfCol: c('#f2efe6'), umbrellaCol: wet ? c('#2b2d35') : null, facing: dir, isNight: dark, overcast: true, phase: m.phase, canvasW: W, canvasH: H });
    const cap = g.lineCap, neck = y - 4.45 * p - up, hy = neck - 0.85 * p;
    g.lineCap = 'round';
    line(x - 0.42 * p, y - 2.5 * p - up, x - (0.62 + swing * 0.12) * p, y - 1.35 * p, 0.95 * p, c('#d8c6a2'));      // the coat reaches below the knees
    line(x + 0.38 * p, y - 2.5 * p - up, x + (0.55 - swing * 0.12) * p, y - 1.35 * p, 0.95 * p, c('#b8a582'));
    line(x - 1.28 * p, hy - 0.22 * p, x + 1.28 * p, hy - 0.22 * p, 0.42 * p, c('#3a312c'));                              // the brim
    if (p > 1.6) {
      line(x - 0.8 * p, hy - 0.55 * p, x + 0.8 * p, hy - 0.55 * p, 0.26 * p, c('#231e1b'));                            // its band
      line(x + (dir * 0.42 - 0.26) * p, hy + 0.42 * p, x + (dir * 0.42 + 0.26) * p, hy + 0.42 * p, 0.24 * p, c('#8f8a84'));      // moustache
      line(x + 0.02 * p, neck + 1.0 * p, x + 0.02 * p, y - 2.1 * p - up, 0.16 * p, c('#a5926f'));
    }
    if (!wet) {
      const hx = x + dir * 1.35 * p, hh = y - 2.35 * p, tip = x + dir * (1.75 + (m.phase ? Math.cos(m.phase * 0.5) * 0.7 : 0)) * p, lift = m.phase ? Math.max(0, Math.sin(m.phase * 0.5)) * 0.35 * p : 0;
      line(hx, hh, tip, y - lift, 0.34 * p, c('#5b3a22'));
      line(hx, hh, hx - dir * 0.45 * p, hh - 0.12 * p, 0.4 * p, c('#e4dcc8'));
    }
    g.lineCap = cap;
  }

  /** How much of a bank of mist lies in the open: what stands in front of the road (a roof, a tree) is not covered by it. */
  function openness(i, masks) {
    const k = i + 40;
    if (open[k] >= 0) return open[k];
    if (!masks || !masks.depthU16 || !masks.occMask) return 1;
    const p = way[Math.max(0, Math.min(way.length - 1, i))], dw = masks.depthW, dh = masks.depthH;
    let free = 0, n = 0;
    for (let a = -1; a <= 1; a += 0.5) for (let b = -0.5; b <= 1; b += 0.5) {
      const x = Math.floor((p[0] + a * 0.00125) * dw), y = Math.floor((p[1] + b * 0.0011) * dh), j = y * dw + x;
      n++;
      if (x < 0 || y < 0 || x >= dw || y >= dh || !masks.occMask[j] || masks.depthU16[j] > p[3] - 45) free++;
    }
    return (open[k] = smooth((free / n - 0.3) / 0.65));
  }

  /** Banks of mist that lie on the ground along his way, behind him and in front of him; they breathe, they do not run along with him. */
  function mist(g, m, ctx, s, tSec, front) {
    if (!way) return;
    const masks = ctx.depthMgr && ctx.depthMgr.getMasks ? ctx.depthMgr.getMasks() : null;
    const k = Math.round(Math.max(0, Math.min(1, m.f)) * (way.length - 1)), step = 3, wide = 24;
    for (let i = Math.ceil((k - wide) / step) * step; i <= k + wide; i += step) {
      const p = way[Math.max(0, Math.min(way.length - 1, i))], h = ((i * 7919) % 97 + 97) % 97 / 97, off = i < 0 ? i * 2.4 : i >= way.length ? (i - way.length + 1) * 2.4 : 0;
      const near = smooth((1 - Math.abs(i - k) / (wide + 2)) * 1.5), a = near * openness(i, masks) * (0.8 + 0.2 * Math.sin(tSec * 0.23 + h * 6.28)) * (0.3 + 0.7 * m.mist);
      const x = ctx.toX(p[0]) + (Math.sin(tSec * 0.07 + h * 9) * 6 + off + (h - 0.5) * 16) * s, y = ctx.toY(p[1]) + (front ? 2.5 + h * 6 : -3 - h * 9) * s, r = (26 + h * 20) * s;
      blitGlow(g, x, y, r, MIST, a * (front ? 0.5 : 0.8), r * 0.4);
    }
  }

  function specsFor(clock) {
    const h = hours(clock);
    return [['Home', 'Alte Landstrasse 39 (1954–1955)'], ['Way', `To the churchyard, ${(len / 1000).toFixed(1)} km`], ['Sunset today', hhmm(h.there)]];
  }
  return { lay, hours, isOut, pose, figure, mist, specsFor, story: STORY, get ready() { return !!way; }, get way() { return way; }, get length() { return len; } };
}

/** His portrait on the card. */
export function mannPortrait(g, M, x, y, s) { drawSpot(g, x, y, s * 1.6, 'rgba(8, 12, 22, 0.35)', 0.35); M.figure(g, x, y, s, { phase: 0, facing: 1 }, 'day', false, 1e4, 1e4); }
