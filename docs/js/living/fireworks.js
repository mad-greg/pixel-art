/**
 * The fireworks of the first of August and of New Year's Eve, let off at three places at once: from the lawn of the Sulzergut, from a raft off the
 * pier of Bendlikon and from the lawn in the Breitloo above the village. Everything is in metres: shells climb more than a hundred, open to balls of
 * a hundred and more across, light up the ground below them and are mirrored by the lake.
 *
 * Each place has up to twelve mortars. What a mortar shows is worked out from the running time alone, so the show can be wound back and forth. The first
 * mortar keeps the same time and fires the same shell at all three places: the volleys answer each other across the village.
 */
import { hashCoords } from '../sim/rng.js?v=33.5';
import { project } from '../town/net.js?v=33.5';
import { RISE } from '../render/solid.js?v=33.5';
import { blitGlow } from './draw.js?v=33.5';

const LAKE = 5.95, CLIMB = 1.7, LANES = 12;                               // metres above 400 m; seconds from the ground to the top
export const LAUNCH_SITES = Object.freeze([
  { id: 'sulzergut', name: 'Sulzergut', x: 679.6, y: -707.7, z: 8.2, high: [112, 150], big: 1, lake: true },
  { id: 'bendlikon', name: 'Hafen Bendlikon', x: 320.5, y: 222.3, z: LAKE, high: [118, 160], big: 1.12, lake: true, raft: true },
  { id: 'breitloo', name: 'Breitloo', x: -745.8, y: 694.3, z: 103.3, high: [84, 110], big: 0.86 },
]);

const COLOURS = {
  aug1: [['255,70,58', '255,236,228'], ['255,244,232', '255,84,70'], ['255,206,92', '255,150,48'], ['255,58,58', '255,214,110'], ['255,250,240', '255,214,120']],
  nye: [['255,214,110', '255,160,60'], ['236,242,255', '150,180,255'], ['92,190,255', '236,246,255'], ['255,92,128', '255,220,190'], ['98,240,170', '255,240,170'], ['206,128,255', '255,190,240']],
};

// ── the stars of a shell: where each flies, as seen by the eye [right, up], and how near the outside of the ball it is ──────────────────────
const ball = (n, r = 1) => Array.from({ length: n }, (_, i) => { const z = 1 - (2 * i + 1) / n, q = Math.sqrt(1 - z * z), a = i * 2.39996; return [Math.cos(a) * q * r, (Math.sin(a) * q * 0.9 + z * 0.43) * r]; });
const line = (pts, n) => { const out = [], L = pts.map((p, i) => Math.hypot(pts[(i + 1) % pts.length][0] - p[0], pts[(i + 1) % pts.length][1] - p[1])), all = L.reduce((a, b) => a + b, 0); for (let i = 0; i < n; i++) { let d = (all * i) / n, k = 0; while (d > L[k]) { d -= L[k]; k++; } const a = pts[k], b = pts[(k + 1) % pts.length], t = d / L[k]; out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } return out; };
const hoop = (n, tilt) => Array.from({ length: n }, (_, i) => { const a = (i / n) * 6.28319, x = Math.cos(a), y = Math.sin(a) * 0.36; return [x * Math.cos(tilt) - y * Math.sin(tilt), x * Math.sin(tilt) + y * Math.cos(tilt)]; });
const A = 0.2, B = 0.62;
const KINDS = {                                                        // stars, colour of each, how they slow down, fall, how long they burn, tail
  peony: { stars: ball(116), slow: 2.5, fall: 2.4, life: 2.5, tail: 2 },
  double: { stars: [...ball(88), ...ball(44, 0.5)], inner: 88, slow: 2.6, fall: 2.2, life: 2.5, tail: 1 },
  chrysanthemum: { stars: ball(96), slow: 2.0, fall: 2.8, life: 2.9, tail: 6 },
  willow: { stars: ball(76, 0.92), slow: 1.35, fall: 5.2, life: 4.3, tail: 9, gold: true },
  palm: { stars: Array.from({ length: 11 }, (_, i) => { const a = (i / 11) * 6.28319 + 0.2; return [Math.cos(a), Math.sin(a) * 0.8 + 0.3]; }), slow: 1.6, fall: 5.4, life: 3.2, tail: 11, fat: 1.7, gold: true },
  ring: { stars: [...hoop(40, 0.35), ...ball(30, 0.42)], inner: 40, slow: 2.6, fall: 2.0, life: 2.4, tail: 1 },
  crackle: { stars: ball(100), slow: 2.3, fall: 2.6, life: 3.0, tail: 2, pops: true },
  cross: { stars: [...line([[-A, B], [A, B], [A, A], [B, A], [B, -A], [A, -A], [A, -B], [-A, -B], [-A, -A], [-B, -A], [-B, A], [-A, A]], 48), ...line([[-0.09, 0.4], [0.09, 0.4], [0.09, -0.4], [-0.09, -0.4]], 14), ...ball(64)], inner: 62, slow: 2.7, fall: 1.6, life: 2.9, tail: 0, badge: true },
  heart: { stars: Array.from({ length: 54 }, (_, i) => { const a = (i / 54) * 6.28319; return [0.055 * 16 * Math.sin(a) ** 3, 0.055 * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) + 0.05]; }), slow: 2.7, fall: 1.8, life: 2.7, tail: 1 },
};
const ORDER = { aug1: ['peony', 'chrysanthemum', 'willow', 'cross', 'double', 'palm', 'crackle', 'ring'], nye: ['chrysanthemum', 'peony', 'willow', 'double', 'heart', 'palm', 'crackle', 'ring'] };

/** What is on at a second of the day: { kind, level }, the level being the number of mortars at work. */
export function showAt(kind, sec, always = false) {
  if (kind === 'aug1') return { kind, level: sec >= 83460 && sec < 83700 ? 11 : 8 };                       // the last four minutes before 23:15
  if (kind === 'nye') return { kind, level: always || sec < 600 ? 11 : sec < 900 ? 5 : sec >= 86340 ? 7 : 3 };     // midnight, and before it only the impatient ones
  return null;
}

/** All shells in the air at a moment of the running time. */
export function shellsAt(show, t) {
  const out = [];
  if (!show) return out;
  const colours = COLOURS[show.kind], order = ORDER[show.kind];
  LAUNCH_SITES.forEach((site, no) => {
    for (let lane = 0; lane < LANES; lane++) {
      const own = hashCoords(no * 17 + lane + 3, 5, 0x3f1e), every = lane ? 6.1 + ((own & 1023) / 1023) * 1.9 : 8, at = t + (lane ? ((own >>> 10) & 1023) / 130 : 0), n = Math.floor(at / every), age = at - n * every, from = t - age;
      if (lane >= show.level + (Math.sin(from * 0.121) > 0.25 ? 1 : 0)) continue;                     // it swells and calms down
      const h = hashCoords(n + 41, lane ? no * 31 + lane : 7, 0x5a17), r = (k) => ((h >>> k) & 255) / 255, name = order[(h >>> 3) % order.length], K = KINDS[name];
      if (age > CLIMB + K.life) continue;
      const high = site.high[0] + (site.high[1] - site.high[0]) * r(8), aside = (r(16) - 0.5) * 42;
      out.push({ id: `${site.id}:${lane}`, n, site, name, K, c: K.gold ? [show.kind === 'nye' && h & 4 ? '226,234,255' : '255,204,104', '255,150,60'] : K.badge ? ['255,250,242', '255,44,44'] : colours[(h >>> 20) % colours.length],
        x: site.x + aside * 0.2079, y: site.y + aside * 0.9781, high, R: (64 + 32 * r(12)) * site.big, age, burst: age >= CLIMB, t: age - CLIMB, seed: h });
    }
  });
  return out;
}

const P = {};
/** How far the stars of a shell are out and down after so many seconds, in metres. */
// Seen from far above the shells are drawn wider than they are, and a star is never smaller than two points of the screen, whatever its resolution.
let wide = 1, dot = 1;
const broad = (s) => s.R * wide;
const out = (s, t) => broad(s) * (1 - Math.exp(-s.K.slow * t));
const down = (s, t) => s.K.fall * t * t * (s.K.tail > 5 ? 0.55 : 0.8);

export function createFireworks() {
  let shells = [], show = null;
  const spots = LAUNCH_SITES.map((s) => { project(s.x, s.y, s.z, P); return { u: P.u, v: P.v }; });

  /** The stars of an open shell around (x, y): `sign` -1 up in the sky, 1 mirrored in the lake, where they become flat dashes on the water. */
  function stars(g, s, x, y, k, sign, wet) {
    const K = s.K, t = s.t, a = Math.min(1, 1.3 * (1 - (t / K.life) ** 2)), water = sign > 0;
    if (a <= 0.02) return;
    const W = g.canvas ? g.canvas.width : 1e5, H = g.canvas ? g.canvas.height : 1e5, base = Math.max(1.9 * dot, k * 1.5) * (K.fat || 1) * (1 - 0.35 * (t / K.life)), n = K.stars.length, two = K.inner || n;
    const mix = g.globalCompositeOperation; g.globalCompositeOperation = 'source-over';                  // pure colours; only the glow adds up
    const main = `rgb(${s.c[0]})`, second = `rgb(${s.c[1]})`, gutter = t > K.life * 0.82 ? 2 : t > K.life * 0.62 ? 1 : 0;
    if (!water && K.tail) {                                            // the glowing tails, piece by piece, thinner and darker towards their end
      const step = 0.055, parts = Math.min(K.tail, Math.ceil(t / step));
      g.strokeStyle = second; g.lineCap = 'butt';
      for (let j = parts; j > 0; j--) {
        const q0 = Math.max(0, t - j * step), q1 = Math.max(0, t - (j - 1) * step), R0 = out(s, q0) * k, R1 = out(s, q1) * k, f0 = down(s, q0) * RISE * k, f1 = down(s, q1) * RISE * k, near = 1 - (j - 1) / K.tail;
        g.globalAlpha = a * 0.7 * near; g.lineWidth = Math.max(1, base * (0.3 + 0.5 * near)); g.beginPath();
        for (let i = 0; i < n; i++) { const d = K.stars[i]; g.moveTo(x + d[0] * R0, y - d[1] * R0 + f0); g.lineTo(x + d[0] * R1, y - d[1] * R1 + f1); }
        g.stroke();
      }
    }
    const R = out(s, t) * k, fall = down(s, t) * RISE * k, put = (from, to, colour, size) => {
      g.fillStyle = colour; g.beginPath();
      for (let i = from; i < to; i++) {
        if (gutter && (hashCoords(i, Math.floor(t * 13), s.seed) & 3) < gutter) continue;                      // they gutter out
        const d = K.stars[i], px = x + d[0] * R, py = y + sign * (d[1] * R - fall);
        if (px < -4 || py < -4 || px > W + 4 || py > H + 4) continue;
        if (water) { const w = px + Math.sin(t * 7 + i * 1.7) * 1.1 * k; if (wet(w, py)) g.rect(Math.round(w - size), Math.round(py), Math.max(2, Math.round(size * 2.4)), Math.max(1, Math.round(size * 0.55))); } else g.rect(Math.round(px - size / 2), Math.round(py - size / 2), Math.max(1, Math.round(size)), Math.max(1, Math.round(size)));
      }
      g.fill();
    };
    g.globalAlpha = a * (water ? 0.62 : 1);
    put(0, two, main, base); if (two < n) put(two, n, second, base);
    if (!water) {                                                      // a white-hot heart in each, and glitter
      if (base > 3.2) { g.globalAlpha = a * (t < 0.5 ? 0.9 : 0.5); put(0, n, '#fffbea', base * 0.4); }
      if (t < 0.16) { g.globalAlpha = 1 - t / 0.16; put(0, n, '#ffffff', base); }
      if (K.pops && t > 1) { g.globalAlpha = 1; g.fillStyle = '#ffffff'; for (let i = 0; i < n; i++) { const h = hashCoords(i, Math.floor(t * 16), s.seed ^ 7); if (h & 7) continue; const d = K.stars[i], z = Math.max(2.5, base * 1.9), px = x + d[0] * R + ((h >> 4 & 15) - 7) * k, py = y - d[1] * R + fall + ((h >> 8 & 15) - 7) * k; g.fillRect(Math.round(px - z / 2), Math.round(py - 0.5), Math.round(z), 1.5); g.fillRect(Math.round(px - 0.5), Math.round(py - z / 2), 1.5, Math.round(z)); } }
    }
    g.globalAlpha = 1; g.globalCompositeOperation = mix;
  }

  return {
    get shells() { return shells; },
    update(what, t) { show = what; shells = shellsAt(show, t); },

    getDrawables(ctx, cam, worldW, worldH, wScale, depthMgr) {
      if (!show) return [];
      const k = 4 * wScale * cam.scale, list = [], W = cam.width || 1e4, H = cam.height || 1e4;       // canvas points per metre
      dot = Math.max(1, Math.min(3, W / (globalThis.innerWidth || W))); wide = 1 + 1.3 * Math.max(0, 1 - k / dot / 1.3);
      const ready = depthMgr && depthMgr.isWaterMaskReady && depthMgr.isWaterMaskReady() && depthMgr.isWaterUV;
      const toU = (x) => (x - cam.offsetX) / (worldW * cam.scale), toV = (y) => (y - cam.offsetY) / (worldH * cam.scale), wet = (x, y) => { const u = toU(x), v = toV(y); return u > 0 && u < 1 && v > 0 && v < 1 && !!depthMgr.isWaterUV(u, v); };
      const seen = [];
      for (const s of shells) {
        project(s.x, s.y, s.site.z, P);
        const x = ctx.toX(P.u), ground = ctx.toY(P.v), up = ground - s.high * RISE * k, r = (broad(s) + 45) * k;
        project(s.x, s.y, LAKE, P);
        const low = ctx.toY(P.v), under = low + (s.site.z + s.high - LAKE) * RISE * k;
        seen.push({ s, x, ground, up, under, sky: x > -r && x < W + r && ground > -r && up < H + r, sea: s.site.lake && ready && s.burst && x > -r && x < W + r && under > -r && under < H + r });
      }
      const raft = LAUNCH_SITES[1], ru = ctx.toX(spots[1].u), rv = ctx.toY(spots[1].v);
      if (k > 0.7 && ru > -20 * k && ru < W + 20 * k && rv > -20 * k && rv < H + 20 * k) {
        list.push({ layer: 'water', sortY: spots[1].v * worldH, draw(g) {
          const at = (a, b, z) => { project(raft.x + a, raft.y + b, raft.z + z, P); return [ctx.toX(P.u), ctx.toY(P.v)]; };
          const face = (pts, c) => { g.fillStyle = c; g.beginPath(); pts.forEach((p, i) => { const q = at(...p); if (i) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); }); g.closePath(); g.fill(); };
          face([[-4.5, -3, 0], [4.5, -3, 0], [4.5, 3, 0], [-4.5, 3, 0], [-4.5, -3, 0]], 'rgba(4,8,16,0.55)');
          face([[-4.2, -2.7, 0.5], [4.2, -2.7, 0.5], [4.2, 2.7, 0.5], [-4.2, 2.7, 0.5]], '#4a3d31');
          for (let i = 0; i < 6; i++) { const [x, y] = at(-3 + i * 1.2, i % 2 ? 1 : -1, 0.5), w = Math.max(1, 0.5 * k); g.fillStyle = '#1b1c22'; g.fillRect(Math.round(x - w / 2), Math.round(y - 1.1 * k), Math.round(w), Math.max(1, Math.round(1.1 * k))); }
        } });
      }
      if (seen.some((q) => q.sea)) {
        list.push({ layer: 'water_fx', sortY: 0, draw(g) {
          for (const { s, x, under, sea } of seen) if (sea) {
            const f = Math.exp(-s.t * 1.1);
            if (wet(x, Math.min(under, H - 2))) blitGlow(g, x, under, (30 + broad(s)) * k, s.c[0], 0.55 * f, (34 + broad(s)) * 0.6 * k);
            stars(g, s, x, under, k, 1, wet);
          }
        } });
      }
      if (seen.some((q) => q.sky)) {
        list.push({ layer: 'air', sortY: 0, draw(g) {
          g.save(); g.globalCompositeOperation = 'lighter';
          for (const { s, x, ground } of seen) if (s.burst) { const f = Math.exp(-s.t * 1.3); if (f > 0.04) blitGlow(g, x, ground, 230 * wide * k, s.c[0], 0.26 * f, 125 * wide * k); }      // the village lights up below
          for (const { s, x, ground, up, sky } of seen) {
            if (!sky) continue;
            if (!s.burst) {                                              // the comet that carries it up
              const at = (q) => { const e = 1 - (1 - Math.max(0, q)) ** 2; return [x + Math.sin(q * 9 + s.seed) * 0.8 * k * q, ground + (up - ground) * e]; }, q = s.age / CLIMB, size = Math.max(1.4 * dot, 1.2 * k);
              if (q < 0.16) blitGlow(g, x, ground, 11 * k, '255,190,110', 0.75 * (1 - q / 0.16));
              for (let j = 12; j > 0; j--) { const [x0, y0] = at(q - j * 0.026), [x1, y1] = at(q - (j - 1) * 0.026); g.strokeStyle = `rgba(255,${216 - j * 9},${150 - j * 9},${(1 - j * 0.075).toFixed(2)})`; g.lineWidth = size * (1.1 - j * 0.06); g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); }
              { const [hx, hy] = at(q); blitGlow(g, hx, hy, 7 * k + 3, '255,220,150', 0.8); g.fillStyle = '#fffbea'; g.fillRect(Math.round(hx - size / 2), Math.round(hy - size / 2), Math.max(2, Math.round(size)), Math.max(2, Math.round(size))); }
              continue;
            }
            const t = s.t, open = out(s, t) * k;
            if (t < 0.42) blitGlow(g, x, up, (16 + broad(s) * 0.7) * k, '255,250,235', 0.7 * (1 - t / 0.42));
            blitGlow(g, x, up + down(s, t) * RISE * k * 0.5, Math.max(16, open * 1.6), s.c[0], 0.5 * Math.max(0, 1 - t / s.K.life));
            stars(g, s, x, up, k, -1);
          }
          g.restore();
        } });
      }
      return list;
    },

    /** For the ear: each shell where it opens in the air. */
    facts() {
      return shells.map((s) => { const z = s.site.z + s.high; project(s.x, s.y, z, P); return { what: 'shell', id: `shell:${s.id}`, u: P.u, v: P.v, x: s.x, y: s.y, z, n: s.n, burst: s.burst, big: s.R / 95 }; });
    },
  };
}
