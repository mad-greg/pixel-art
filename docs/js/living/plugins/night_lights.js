/**
 * Night windows: the lit panes of the night picture follow the evening.
 *
 * About half of the windows are lit in the picture. The list (town_lights.js) knows every pane, its exact shape and whether
 * it is painted lit, so any window can go bright or dark. At dusk they come on one by one; after ten they go
 * dark one by one, until only a few night owls are left; in the morning the early risers switch on again. All the while people
 * are at home: a light goes out and comes back, somebody walks from one room to the next, and late at night a dark window
 * lights up for a minute or two (`roomLight`).
 * A pure function of the clock and the window's number: the same moment always looks the same.
 *
 * From far away the painted street lamps shrink to nothing, so there each one gets a small warm glow, as the lamps of the
 * towns around have (js/render/towns.js); it goes as one comes closer.
 */

import { hashCoords } from '../../sim/rng.js?v=31.0';
import { eachWindow, townLights } from '../town_lights.js?v=31.0';

const LATEST = { winter: 16.6, spring: 19.2, summer: 20.8, autumn: 18.2 }; // about when the first lights come on
const PRESET_HOUR = { night: 21.25, sunset: 19.6 };
const FADE = 0.0001; // share of the windows that changes in about a second: somebody presses a switch

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Share of the evening's windows that are lit at an hour of the day (0..24). */
export function shareLit(hour, dayOfWeek = 1, season = 'spring') {
  const dusk = LATEST[season] ?? LATEST.spring;
  const lateNight = (dayOfWeek === 5 || dayOfWeek === 6) ? 0.9 : 0;
  const h = hour < 12 ? hour + 24 : hour; // the evening runs on past midnight
  if (h < 29) return 0.25 * smooth(dusk - 0.6, dusk, h) + 0.75 * smooth(dusk, dusk + 1.6, h) - 0.95 * smooth(21.8 + lateNight, 24.6 + lateNight, h);
  const morning = 0.05 + 0.4 * smooth(29.3, 30.6, h);
  return morning * (1 - smooth(31.4, 32.6, h));
}

const DAY = 86400;
const part = (h) => (h >>> 0) / 4294967296;
const click = (sec) => Math.min(1, Math.max(0, sec / 0.35)); // how long a lamp takes to come on or go out

/** What two rooms next to each other do in one stretch of the evening: bit 1 the first one is lit, bit 2 the second one. */
function doing(pair, n) {
  const r = part(hashCoords(pair, n, 0x71c3));
  return r < 0.28 ? 3 : r < 0.54 ? 1 : r < 0.8 ? 2 : 0;
}

/**
 * How bright a room is (0..1) at a second of the day while its people are up, and while they sleep.
 * Every stretch lasts a few minutes. The number of stretches in a day is whole, so nothing jumps at midnight.
 */
export function roomLight(room, id, sec, asleep = false) {
  const { pair, side } = room;
  if (asleep) { // somebody gets up: the light is on for half a minute to three minutes
    const k = 90 + (hashCoords(id, 3, 0x2b11) % 60), x = ((sec / DAY) * k + part(hashCoords(id, 5, 0x2b11))) % k, n = Math.floor(x), h = hashCoords(id, n, 0x2b17);
    if (part(h) > 0.2) return 0;
    const long = DAY / k, from = part(hashCoords(id, n, 0x2b1d)) * 0.7 * long, t = (x - n) * long - from, on = 30 + part(hashCoords(id, n, 0x2b23)) * 150;
    return Math.min(click(t), 1 - click(t - on));
  }
  const k = 280 + (hashCoords(pair, 7, 0x71c3) % 260); // about three to five minutes
  const x = ((sec / DAY) * k + part(hashCoords(pair, 9, 0x71c3))) % k, long = DAY / k;
  let n = Math.floor(x), t = (x - n) * long - part(hashCoords(pair, n, 0x71d1)) * 0.6 * long;
  if (t < 0) { n = (n + k - 1) % k; t = long; }
  const lit = (m) => (doing(pair, m) >> side) & 1, now = lit(n), was = lit((n + k - 1) % k);
  if (now === was) return now;
  const later = now ? 1.2 + part(hashCoords(pair, n, 0x71df)) * 2.5 : 0; // the light in the next room comes on when one gets there
  return now ? click(t - later) : 1 - click(t);
}

export function createNightLightsPlugin() {
  const nearFrom = 0.72; // pixels of the screen for one of the picture: closer than this every window is painted on its own
  let share = 1;
  let second = 0; // of the day
  let late = false; // after bedtime a dark window can light up again
  let rushing = false; // the clock runs so fast that single lights would only flicker
  let before = null;
  const lights = { of: null, level: null, up: null }; // of every room, for this picture
  function roomNow(L, r, stamp) {
    if (lights.of !== L) { lights.of = L; lights.level = new Float32Array(L.rooms.length); lights.up = new Int32Array(L.rooms.length); }
    if (lights.up[r] === stamp) return lights.level[r];
    lights.up[r] = stamp;
    const awake = Math.min(1, Math.max(0, (share - L.turn[r]) / FADE));
    let a = awake;
    if (!rushing) { if (awake > 0) a = awake * roomLight(L.rooms[r], r, second); if (late && awake < 1) a = Math.max(a, roomLight(L.rooms[r], r, second, true)); }
    return (lights.level[r] = a);
  }
  let stamp = 0;
  let counts = { lit: 0, out: 0 };

  // colours of the panes as the pictures have them
  const DARK = { night: '#16203c', sunset: '#3b4257' };
  const LAMP = ['#ffd592', '#ffc97c', '#ffe0a8'];
  const TV = '#8fb8f0';
  const paintedLit = (w, sunset) => (sunset ? w[6] === 2 : w[6] > 0);

  /** A pane is a parallelogram: its sides stand upright, its upper and lower edge follow the wall. `out` makes it larger on every side. */
  function trace(g, x, y, w, h, skew, out) {
    const d = (skew / w) * out;
    g.moveTo(x - out, y - out - d); g.lineTo(x + w + out, y + skew - out + d); g.lineTo(x + w + out, y + skew + h + out + d); g.lineTo(x - out, y + h + out - d); g.closePath();
  }

  const drawable = {
    layer: 'ground_y',
    sortY: -1e6 + 1, // on the walls, behind everything that moves in front of them
    draw(g, cam, ctx) {
      const L = townLights();
      if (!L) return;
      const sunset = ctx.mode === 'sunset';
      const fade = 1;
      const kx = (ctx.toX(1) - ctx.toX(0)) / L.W;
      const ky = (ctx.toY(1) - ctx.toY(0)) / L.H;
      const ox = ctx.toX(0);
      const oy = ctx.toY(0);
      const pad = 20;
      const hidden = (ctx.shared && ctx.shared.coveredWindows) || []; // roofs of a festival that stand in front of a house: [u0, v0, u1, v1]
      const t = ctx.tSec || 0;
      const steady = new Map(); // colour -> panes that are fully dark or fully lit: painted together
      const put = (colour, q) => { const l = steady.get(colour); if (l) l.push(q); else steady.set(colour, [q]); };
      const halo = Math.max(1, 3.2 * kx);
      const paint = (colour, list, alpha) => {
        const lamp = colour !== DARK.night && colour !== DARK.sunset;
        const shape = (out, a) => { g.globalAlpha = a * alpha; g.beginPath(); for (const q of list) trace(g, q[0], q[1], q[2], q[3], q[4], out); g.fill(); };
        g.fillStyle = lamp ? colour : sunset ? '#8b90b4' : '#5f7bd0';
        if (lamp) { shape(halo * 1.7, 0.09); shape(halo * 0.8, 0.16); } // the light on the wall around it
        else { g.globalCompositeOperation = 'multiply'; shape(halo * 0.9, 0.35); shape(Math.max(0.8, 1.3 * kx), 1); g.globalCompositeOperation = 'source-over'; g.fillStyle = colour; } // that light is gone, and the frame no longer glows
        shape(0, 1);
      };
      let lit = 0;
      let out = 0;
      stamp++;
      g.save();
      eachWindow(L, ctx.visU0 ?? 0, ctx.visV0 ?? 0, ctx.visU1 ?? 1, ctx.visV1 ?? 1, (w, i) => {
        const x = ox + w[0] * kx;
        const y = oy + w[1] * ky;
        const ww = w[2] * kx;
        const hh = w[3] * ky;
        if (x + ww < -pad || y + hh < -pad || x > cam.width + pad || y > cam.height + pad) return;
        for (const q of hidden) if (w[0] + w[2] > q[0] * L.W && w[0] < q[2] * L.W && w[1] + w[3] > q[1] * L.H && w[1] < q[3] * L.H) return;
        const r = L.room[i];
        const on = roomNow(L, r, stamp);
        const h = hashCoords(w[4], r, 0x5a17);
        if (on > 0.5) lit++; else out++;
        const was = paintedLit(w, sunset);
        const q = [x, y, ww, hh, w[5] * ky];
        if (on > 0 && (h >>> 16) % 23 === 0 ) { // television: a restless blue light in a dark room
          const f = 0.5 + 0.28 * Math.sin(t * 5.3 + r) + 0.22 * Math.sin(t * 13.1 + r * 2.7);
          paint(DARK[sunset ? 'sunset' : 'night'], [q], fade);
          paint(TV, [q], (0.4 + 0.4 * f) * on * fade);
          return;
        }
        if (was ? on >= 1 : on <= 0) return; // as the picture has it
        const colour = was ? DARK[sunset ? 'sunset' : 'night'] : LAMP[(h >>> 18) % 3];
        const much = was ? 1 - on : on;
        if (much >= 1) put(colour, q); else paint(colour, [q], much * fade);
      });
      for (const [colour, list] of steady) paint(colour, list, fade);
      g.restore();
      counts = { lit, out };
    },
  };
  const list = [drawable];

  // From further away there are thousands of windows in view. They are painted into pieces of 1024 pixels of the picture, at
  // about the size needed, and a piece is painted anew only when a light in it has changed.
  const PIECE = 1024;
  const pieces = { of: null, key: '', map: new Map(), turn: 0 };
  let rooms = null; // the windows of every piece
  function piecesOf(L) {
    const cols = Math.ceil(L.W / PIECE), all = new Map();
    L.windows.forEach((w, i) => { const k = Math.floor((w[1] + w[3] / 2) / PIECE) * cols + Math.floor((w[0] + w[2] / 2) / PIECE); const l = all.get(k); if (l) l.push(i); else all.set(k, [i]); });
    return { cols, all };
  }
  /** Paints a piece if it has changed. Returns whether it had to. */
  function refresh(L, piece, sunset, level) {
    let sign = 0;
    for (const i of piece.list) if (roomNow(L, L.room[i], stamp) > 0.5) sign = (Math.imul(sign, 31) + i + 1) | 0;
    if (piece.c && piece.sign === sign && piece.level === level) return false;
    piece.sign = sign;
    const pad = 24;
    if (!piece.c || piece.level !== level) { piece.level = level; piece.c = document.createElement('canvas'); piece.c.width = piece.c.height = Math.ceil((PIECE + 2 * pad) * level); piece.g = piece.c.getContext('2d'); }
    const g = piece.g, dark = [], lamp = [[], [], []];
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, piece.c.width, piece.c.height); g.setTransform(level, 0, 0, level, (pad - piece.x) * level, (pad - piece.y) * level);
    for (const i of piece.list) {
      const w = L.windows[i], on = lights.level[L.room[i]] > 0.5;
      if (on !== paintedLit(w, sunset)) (on ? lamp[(hashCoords(w[4], L.room[i], 0x5a17) >>> 18) % 3] : dark).push(w);
    }
    const shape = (l, colour, out, a) => { if (!l.length) return; g.globalAlpha = a; g.fillStyle = colour; g.beginPath(); for (const w of l) trace(g, w[0], w[1], w[2], w[3], w[5], out); g.fill(); };
    shape(dark, DARK[sunset ? 'sunset' : 'night'], 3, 0.3); shape(dark, DARK[sunset ? 'sunset' : 'night'], 0.9, 1);
    lamp.forEach((l, n) => { shape(l, LAMP[n], 3.4, 0.2); shape(l, LAMP[n], 0, 1); });
    return true;
  }
  const farAway = {
    layer: 'ground_y',
    sortY: -1e6,
    draw(g, cam, ctx) {
      const L = townLights();
      if (!L) return;
      const P = pieces, sunset = ctx.mode === 'sunset', ox = ctx.toX(0), oy = ctx.toY(0), kx = (ctx.toX(1) - ox) / L.W, ky = (ctx.toY(1) - oy) / L.H, need = kx;
      const level = need > 0.55 ? 0.75 : need > 0.36 ? 0.5 : need > 0.18 ? 0.25 : 0.125, key = String(sunset);
      if (P.of !== L) { P.of = L; rooms = piecesOf(L); P.map.clear(); }
      if (P.key !== key) { P.key = key; P.map.clear(); }
      stamp++;
      const now = performance.now(), c0 = Math.max(0, Math.floor(-ox / kx / PIECE)), c1 = Math.min(rooms.cols - 1, Math.floor((cam.width - ox) / kx / PIECE)), r0 = Math.max(0, Math.floor(-oy / ky / PIECE)), r1 = Math.floor((cam.height - oy) / ky / PIECE);
      const hidden = (ctx.shared && ctx.shared.coveredWindows) || [], smoothly = g.imageSmoothingEnabled; g.imageSmoothingEnabled = true;
      for (let row = r0; row <= r1; row++) for (let col = c0; col <= c1; col++) {
        const k = row * rooms.cols + col; let list = rooms.all.get(k); if (!list) continue;
        let q = P.map.get(k);
        if (!q) { if (hidden.length) list = list.filter((i) => { const w = L.windows[i]; return !hidden.some((h) => w[0] + w[2] > h[0] * L.W && w[0] < h[2] * L.W && w[1] + w[3] > h[1] * L.H && w[1] < h[3] * L.H); }); q = { list, x: col * PIECE, y: row * PIECE, c: null, sign: 0, at: 0, seen: 0 }; P.map.set(k, q); }
        q.seen = now;
        if ((!q.c || q.level !== level || now - q.at > 1100 + (k % 7) * 130) && performance.now() - now < 3) { refresh(L, q, sunset, level); q.at = now; }      // a few milliseconds for each picture, no more
        if (q.c) g.drawImage(q.c, ox + (q.x - 24) * kx, oy + (q.y - 24) * ky, (q.c.width / q.level) * kx, (q.c.height / q.level) * ky);
      }
      g.imageSmoothingEnabled = smoothly;
      if (++P.turn % 120 === 0) for (const [k, q] of P.map) if (now - q.seen > 4000) P.map.delete(k);
      counts = { lit: Math.round(share * L.windows.length * 0.54), out: 0 }; counts.out = L.windows.length - counts.lit;
    },
  };

  let glow = null; // { key, c, x, y }: the light of one lamp as a small picture, for the current size
  function lampGlow(k, dot) {
    const key = `${k.toFixed(4)}|${dot}`;
    if (glow && glow.key === key) return glow;
    const c = document.createElement('canvas');
    c.width = Math.ceil(300 * k) + 2;
    c.height = Math.ceil(156 * k) + Math.ceil(48 * k) + 2;
    const x = c.width / 2;
    const y = c.height - 78 * k - 1;
    const q = c.getContext('2d');
    for (const [r, a] of [[150, 0.05], [84, 0.09], [40, 0.20]]) {
      q.fillStyle = `rgba(255,196,112,${a})`;
      q.beginPath();
      q.ellipse(x, y, r * k, r * 0.52 * k, 0, 0, 6.2832);
      q.fill();
    }
    q.fillStyle = '#ffe0a4';
    q.fillRect(Math.round(x - dot / 2), Math.round(y - 48 * k - dot / 2), dot, dot);
    glow = { key, c, x, y };
    return glow;
  }
  const far = (s) => 1 - smooth(0.2, 0.42, s);
  const distant = [{
    layer: 'overlay',
    sortY: 1e6 - 1,
    draw(g, cam, ctx) {
      const L = townLights();
      if (!L) return;
      const ox = ctx.toX(0);
      const oy = ctx.toY(0);
      const kx = (ctx.toX(1) - ox) / L.W;
      const ky = (ctx.toY(1) - oy) / L.H;
      const m = g.getTransform();
      const s = lampGlow(kx * m.a, Math.max(1, Math.round(9 * kx * m.a)));      // drawn in pixels of the screen, so it stays crisp
      g.save();
      g.globalAlpha = far(ctx.s);
      g.globalCompositeOperation = 'lighter';
      g.setTransform(1, 0, 0, 1, 0, 0);
      const w = cam.width * m.a;
      const h = cam.height * m.d;
      for (const lamp of L.lamps) {
        const x = Math.round((ox + lamp[0] * kx) * m.a + m.e - s.x);
        const y = Math.round((oy + lamp[4] * ky) * m.d + m.f - s.y);
        if (x > w || y > h || x + s.c.width < 0 || y + s.c.height < 0) continue;
        g.drawImage(s.c, x, y);
      }
      g.restore();
    },
  }];

  return {
    id: 'night_lights',
    name: 'Night Window Lights',
    category: 'atmosphere',
    layers: ['ground_y', 'overlay'],
    priority: 45,
    enabledByDefault: true,

    init() {},
    update() {},

    getDrawables(cam, ctx) {
      if (!ctx || ctx.mode === 'day' || !Number.isFinite(ctx.s)) {
        counts = { lit: 0, out: 0 };
        if (ctx && ctx.shared) ctx.shared.nightLightsTelemetry = { litWindows: 0, darkWindows: 0, share: 0, mode: 'day' };
        return [];
      }
      const c = ctx.clock || {};
      let hour = Number.isFinite(c.zurichSecOfDay) ? c.zurichSecOfDay / 3600 : PRESET_HOUR[ctx.mode];
      // night chosen by hand while the sun is up: show the evening
      if (Number.isFinite(c.solarElevationDeg) ? c.solarElevationDeg > 2 : hour > 8.5 && hour < 16) hour = PRESET_HOUR[ctx.mode];
      share = shareLit(hour, c.dayOfWeek ?? 1, c.season || (ctx.weather && ctx.weather.season) || 'spring');
      if (ctx.mode === 'night') share = Math.max(share, 0.04);
      second = Number.isFinite(c.zurichSecOfDay) ? c.zurichSecOfDay : hour * 3600 + (ctx.tSec || 0);
      late = ctx.mode === 'night' && (hour > 21.8 || hour < 6);
      const real = typeof performance !== 'undefined' ? performance.now() / 1000 : 0;
      if (before && real - before.real > 0.25) { let d = Math.abs(second - before.second); if (d > DAY / 2) d = DAY - d; rushing = d / (real - before.real) > 40 && real - before.real < 2; before = { real, second }; } else if (!before) before = { real, second };
      if (ctx.shared) ctx.shared.nightLightsTelemetry = { litWindows: counts.lit, darkWindows: counts.out, share, mode: ctx.mode };
      const width = ctx.toX(1) - ctx.toX(0);
      const all = [width / 27971 > nearFrom ? list[0] : farAway];
      if (ctx.mode === 'night' && far(ctx.s) > 0) all.push(...distant);
      return all;
    },

    getLivingCounts() {
      return { nightLitWindows: counts.lit, nightDarkWindows: counts.out };
    },

    destroy() {},
  };
}
