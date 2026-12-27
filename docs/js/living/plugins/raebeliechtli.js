/**
 * The Räbeliechtli procession: on the first Thursday of November the smallest pupils carry lanterns cut from turnips through the dark, here from the
 * Stockengut down to the Schulhaus Brunnenmoos, where they sing and there is something warm to eat. Off at 18:30 and there from a quarter to seven,
 * like the real one of the school.
 *
 * On the way they hum the song of the lanterns (../../sound/hum.js), class by class or all together, and chatter in between.
 *
 * Everybody's place is worked out from the time of day: waiting in the farmyard, two by two on the pavements the residents use as well, in a half
 * circle on the school yard, on the way home. Vehicles see them like anybody else and stop.
 */
import { drawStall, drawTable } from '../../render/christmas.js?v=22.7';
import { mulberry32 } from '../../sim/rng.js?v=22.7';
import { BEAT, BEATS, LEAD, STARTS, TAKES } from '../../sound/hum.js?v=22.7';
import { Line, WAY, project } from '../../town/net.js?v=22.7';
import { townOf } from '../../town/town.js?v=22.7';
import { shadeHex } from '../../render/vehicles.js?v=22.7';
import { blitGlow, drawMiniPersonV2 } from '../draw.js?v=22.7';

const OPENS = 18 * 3600, MEET = 65400, OFF = 66600, HOME = 71100, CLOSES = 72300;      // 18:00 stalls, 18:10, 18:30, 19:45, 20:05
const PACE = 0.85, ROW = 1.35;
const YARD = { x: -545, y: 162, z: 108.4 }, GATE = { x: -203, y: -311, z: 86.9 }, SCHOOL = { x: -190.5, y: -315, z: 86.9 };      // metres east, north, above 400 m
export const CLASSES = ['Kindergarten', '1st class', '2nd class', '3rd class'];
const COATS = ['#c2413a', '#2f6fb5', '#e0a130', '#3d8f63', '#8a4f9e', '#d96a8b', '#2f8f9b', '#e07a34', '#4d5fa8', '#7da33a'], GROWN = ['#3a4557', '#5b4637', '#33524a', '#6a3b41', '#494c5e', '#746650'];
const CAPS = ['#e8483f', '#f4c542', '#4aa3df', '#f2f0e8', '#7bbf5a', '#c05fb0'], TROUSERS = ['#2b3444', '#3a332e', '#33405a', '#453a4a'], LIGHTS = ['255,168,88', '255,142,104', '255,198,112', '255,154,136'];

export const isRaebeliechtliDay = (c) => !!c && c.month === 11 && c.dayOfWeek === 4 && c.dayOfMonth <= 7;
/** So many metres to the right in the picture and away from the eye, from the middle of the school yard. */
const onYard = (a, b) => [SCHOOL.x + 0.2079 * a - 0.9781 * b, SCHOOL.y + 0.9781 * a + 0.2079 * b];
const smooth = (x) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };

/** Who takes part, in the order of the column: `back` metres behind the head, `side` metres to the right. */
export const COLUMN = (() => {
  const rnd = mulberry32(0x4a3be), pick = (l) => l[Math.floor(rnd() * l.length)], list = [];
  let back = 0;
  const add = (o) => { const a = rnd() * 6.283, r = 2 + 8 * Math.sqrt(rnd()); list.push({ no: list.length, back, coat: pick(o.child ? COATS : GROWN), cap: pick(CAPS), pants: pick(TROUSERS), hue: pick(LIGHTS), ph: rnd() * 6.283, wait: [Math.cos(a) * r * 1.25, Math.sin(a) * r * 0.8], come: MEET + rnd() * 780, go: HOME + rnd() * 900, ...o }); };
  CLASSES.forEach((name, c) => {
    add({ side: 0, tall: 1, lamp: true, name, first: true }); back += 1.7;
    if (!c) { add({ side: 0, cart: true, tall: 1, come: MEET, go: HOME }); back += 2.4; }
    for (let row = 0; row < 11; row++) {
      for (const side of [-0.42, 0.42]) add({ side: side + (rnd() - 0.5) * 0.14, tall: 0.6 + c * 0.045 + rnd() * 0.05, child: true, lamp: true, c });
      if (row === 5) add({ side: 1.05, tall: 0.96, lamp: rnd() < 0.5 });
      back += ROW;
    }
    add({ side: 0.2, tall: 0.98, lamp: rnd() < 0.5 }); back += 3.4;
  });
  // on the school yard: classes side by side in a half circle, the small ones in front
  const kids = list.filter((p) => p.child), rest = list.filter((p) => !p.child);
  kids.forEach((p, i) => { const row = i % 4, col = Math.floor(i / 4), a = Math.PI * (0.06 + (0.88 * (col + 0.5)) / Math.ceil(kids.length / 4)), r = 5.2 + row * 0.95; p.stand = [Math.cos(a) * r, Math.sin(a) * r * 0.9]; });
  rest.forEach((p, i) => { const a = Math.PI * (0.04 + (0.92 * (i + 0.5)) / rest.length); p.stand = p.cart ? [0, 1.2] : [Math.cos(a) * 9.8, Math.sin(a) * 9]; });
  return list;
})();
const LENGTH = Math.max(...COLUMN.map((p) => p.back));
export const LANTERNS = COLUMN.filter((p) => p.lamp).length;
const GUESTS = (() => { const rnd = mulberry32(0x77a1), pick = (l) => l[Math.floor(rnd() * l.length)]; return Array.from({ length: 16 }, (_, i) => ({ x: -8 + (i % 8) * 2.1 + rnd(), y: i < 8 ? -9.9 - rnd() * 1.8 : 5 + rnd() * 1.6, coat: pick(GROWN), cap: i % 3 ? null : pick(CAPS), pants: pick(TROUSERS), ph: rnd() * 6.283, from: OPENS + rnd() * 2100, to: CLOSES - 60 - rnd() * 700, face: rnd() < 0.5 ? -1 : 1 })); })();
const STALLS = [{ x: -7, y: -13.2, kind: 0 }, { x: -1.6, y: -13.6, kind: 2 }, { x: 3.8, y: -13.4, kind: 3 }], TABLES = [[-5, -10.8], [0.4, -11], [5.4, -10.6]];

/**
 * What is hummed, and when: one, two or three verses, then a pause of 7 to 30 seconds; sometimes all classes together, sometimes only one or two of
 * them. Every phrase of every class is one entry: { t: second of the day at which its recording begins, c: class, part, rate, level }.
 */
export const HUMMED = (() => {
  const r = mulberry32(0x50f1), list = []; let t = OFF + 12, n = 0;
  while (t < HOME - 30) {
    const rate = 0.96 + 0.08 * r(), verses = 1 + Math.floor(r() * 3), lead = Math.floor(r() * 4), many = r();
    for (let v = 0; v < verses; v++, n++) {
      for (let c = 0; c < 4; c++) {
        if (c !== lead && !(many < 0.5 || (many < 0.8 && (c + lead) % 2 === 1 && v > 0))) continue;
        const take = (n + c) % TAKES, late = (r() - 0.5) * 0.09, level = c === lead ? 1 : 0.55 + 0.35 * r();
        STARTS.forEach((b, k) => { if (c === lead || r() > 0.08) list.push({ t: t + (b * BEAT) / rate + late - LEAD / rate, c, part: take * 4 + k, rate, level }); });
      }
      t += (BEATS * BEAT) / rate;
    }
    t += 7 + 23 * r();
  }
  return list.sort((a, b) => a.t - b.t);
})();
const AHEAD = 0.4, CALLS = 26;                                           // seconds that a phrase is announced before it begins; different calls in kids.mp3

/** The way as one smooth line in metres, and where along it a street is crossed. */
export function layWay(town) {
  const a = project(YARD.x, YARD.y, YARD.z, {}), b = project(GATE.x, GATE.y, GATE.z, {}), { pts } = town.trail(a.u, a.v, b.u, b.v);
  if (pts.length < 50) return null;
  let q = pts.map((p) => [p[4], p[5], p[6]]);
  for (let n = 0; n < 3; n++) q = q.map((p, i) => (i && i < q.length - 1 ? p.map((v, k) => (q[i - 1][k] + 2 * v + q[i + 1][k]) / 4) : p));
  const line = new Line(...[0, 1, 2].map((k) => Float32Array.from(q, (p) => p[k])));
  const streets = [];                                                  // each street they cross: from where to where on the way
  pts.forEach((p, i) => { const c = p[7].cross, l = streets[streets.length - 1], s = line.s[i]; if (!c) return; if (l && l.cross === c) l.to = s; else streets.push({ cross: c, from: s, to: s }); });
  return { line, len: line.len, crosses: pts.map((p) => [WAY.ZEBRA, WAY.CROSS, WAY.MOUTH].includes(p[7].kind)), streets };
}

/** The streets are kept free for them from shortly before the first until the last is over: drivers wait for the whole procession. */
export function keepFree(way, sec, now) {
  const head = (sec - OFF) * PACE, tail = head - LENGTH;
  for (const q of way.streets) if (head > q.from - 5 && tail < q.to + 3) q.cross.wants = now;
}

/** Where somebody of the column is at a second of the day, or null. */
export function placeOf(p, sec, way, o = {}) {
  if (sec < p.come || sec > CLOSES) return null;
  const from = [YARD.x + p.wait[0], YARD.y + p.wait[1]], to = onYard(...p.stand), start = OFF + p.back / PACE, there = start + way.len / PACE;
  o.alpha = smooth((sec - p.come) / 6); o.on = false; o.sings = false; o.stage = 'wait';
  const walk = (x0, y0, z0, x1, y1, z1, f) => { o.x = x0 + (x1 - x0) * f; o.y = y0 + (y1 - y0) * f; o.z = z0 + (z1 - z0) * f; const l = Math.hypot(x1 - x0, y1 - y0) || 1; o.tx = (x1 - x0) / l; o.ty = (y1 - y0) / l; o.v = PACE; return o; };
  const along = (s, side) => { way.line.at(s, side, o); o.on = way.crosses[way.line.find(s)]; o.v = PACE; return o; };
  if (sec < start) {                                                   // first the farmyard, then in line
    along(0, p.side); const x = o.x, y = o.y, z = o.z, d = Math.hypot(x - from[0], y - from[1]), f = 1 - ((start - sec) * PACE) / d;
    if (f > 0) { walk(from[0], from[1], YARD.z, x, y, z, f); o.stage = 'gather'; } else { o.x = from[0]; o.y = from[1]; o.z = YARD.z; o.v = 0; }
    o.on = false;
    return o;
  }
  if (sec < there) { along((sec - start) * PACE, p.side + 0.06 * Math.sin(sec * 0.31 + p.ph)); o.stage = 'walk'; return o; }
  along(way.len, p.side); o.on = false;
  const ex = o.x, ey = o.y, ez = o.z, d = Math.hypot(ex - to[0], ey - to[1]), f = ((sec - there) * PACE) / d;
  if (f < 1) { walk(ex, ey, ez, to[0], to[1], SCHOOL.z, f); o.stage = 'arrive'; return o; }
  const home = (sec - p.go) * 1.1;
  if (home > 0) {                                                      // home with the parents, back along the way they came
    o.stage = 'home';
    if (home < d) return walk(to[0], to[1], SCHOOL.z, ex, ey, ez, home / d);
    const s = home - d; if (s > 60) return null;
    along(way.len - s, p.side); o.tx = -o.tx; o.ty = -o.ty; o.on = false; o.alpha = smooth((60 - s) / 18); o.v = 1.1;
    return o;
  }
  o.x = to[0]; o.y = to[1]; o.z = SCHOOL.z; { const l = Math.hypot(...p.stand) || 1, m = onYard(0, 0); o.tx = (m[0] - to[0]) / l; o.ty = (m[1] - to[1]) / l; } o.v = 0; o.sings = !!p.child; o.stage = 'sing';
  return o;
}

/** A lantern on its stick: a hollowed turnip, purple on top, with a star cut into it. (x, y) are the feet of who carries it. */
function lantern(g, x, y, s, dir, hue, sway, a) {
  const tx = x + dir * 2.3 * s, ty = y - 4.1 * s, lx = tx + sway * 0.7 * s, ly = ty + 1.75 * s, r = 0.72 * s;
  g.strokeStyle = '#5d4630'; g.lineWidth = Math.max(0.6, 0.22 * s); g.beginPath(); g.moveTo(x + dir * 1.1 * s, y - 2.7 * s); g.lineTo(tx, ty); g.lineTo(lx, ly - r); g.stroke();
  blitGlow(g, lx, ly, 3.6 * s, hue, 0.62 * a);
  if (r < 1.2) { const d = Math.max(1.6, r * 2); g.fillStyle = `rgb(${hue})`; g.fillRect(lx - d / 2, ly - d / 2, d, d); return; }
  g.fillStyle = `rgb(${hue})`; g.beginPath(); g.arc(lx, ly, r, 0, 6.2832); g.fill();
  g.fillStyle = '#8c4a7e'; g.beginPath(); g.arc(lx, ly, r, 3.5, 5.92); g.closePath(); g.fill();
  g.fillStyle = '#fff3c4';
  if (r < 3) { g.fillRect(lx - r * 0.35, ly - r * 0.1, r * 0.7, r * 0.7); return; }
  g.beginPath(); for (let i = 0; i < 10; i++) { const b = (i / 10) * 6.2832 - 1.5708, q = r * (i % 2 ? 0.24 : 0.58); g.lineTo(lx + Math.cos(b) * q, ly + r * 0.18 + Math.sin(b) * q); } g.closePath(); g.fill();
}

/** The cart of the Kindergarten: a wooden handcart with a hill of lanterns, somebody pulling it. */
function cart(g, x, y, s, dir, t) {
  const bx = x - dir * 5.2 * s;
  blitGlow(g, bx, y, 13 * s, LIGHTS[0], 0.42, 6 * s);
  g.strokeStyle = '#6b4c30'; g.lineWidth = Math.max(0.7, 0.3 * s); g.beginPath(); g.moveTo(x - dir * 0.9 * s, y - 2.4 * s); g.lineTo(bx + dir * 2.6 * s, y - 1.8 * s); g.stroke();
  g.fillStyle = '#7a5636'; g.fillRect(bx - 2.7 * s, y - 2.6 * s, 5.4 * s, 1.1 * s); g.fillStyle = '#533a24'; g.fillRect(bx - 2.7 * s, y - 1.6 * s, 5.4 * s, 0.35 * s);
  for (const d of [-1.7, 1.7]) { g.fillStyle = '#2c2522'; g.beginPath(); g.arc(bx + d * s, y - 0.95 * s, 0.95 * s, 0, 6.2832); g.fill(); g.fillStyle = '#8a6a48'; g.beginPath(); g.arc(bx + d * s, y - 0.95 * s, 0.4 * s, 0, 6.2832); g.fill(); }
  [5, 4, 3, 1].forEach((n, row) => { for (let i = 0; i < n; i++) { const lx = bx + (i - (n - 1) / 2) * 1.12 * s, ly = y - (3.15 + row * 1.02) * s, h = LIGHTS[(i + row) % 4], r = 0.6 * s; blitGlow(g, lx, ly, 2.2 * s, h, 0.5 + 0.1 * Math.sin(t * 5 + i * 2 + row)); g.fillStyle = `rgb(${h})`; g.beginPath(); g.arc(lx, ly, r, 0, 6.2832); g.fill(); g.fillStyle = '#8c4a7e'; g.fillRect(lx - r * 0.7, ly - r, r * 1.4, r * 0.45); g.fillStyle = '#fff3c4'; g.fillRect(lx - r * 0.35, ly - r * 0.15, r * 0.7, r * 0.7); } });
}

export function createRaebeliechtliPlugin() {
  let town = null, way = null, on = false, sec = 0, sec0 = 0, t0 = 0, cards = [], told = false, heardAt = 0, deck = [], last = -1;
  const rnd = mulberry32(0x5eed1);
  const spots = COLUMN.map((p) => ({ p, at: null, o: {}, x: 0, y: 0, z: 0, tx: 1, ty: 0, v: 0, on: false, gone: false, car: -9, tight: -9, aside: -9, look: {} })), P = {};

  function update(_dt, ctx) {
    const c = ctx.clock || {};
    on = c.clockMode !== 'deterministic' && isRaebeliechtliDay(c) && c.zurichSecOfDay >= OPENS - 60 && c.zurichSecOfDay < CLOSES;
    const now = townOf(ctx);
    if (now !== town) { town = now; way = null; told = false; }
    if (on && town && !way) way = layWay(town);
    if (!on || !way) { if (told) { town.setExtras([]); told = false; } return; }
    if (Math.abs(c.zurichSecOfDay - sec0 - (ctx.tSec - t0)) > 1.2) { sec0 = c.zurichSecOfDay; t0 = ctx.tSec; }      // between two seconds of the clock they keep walking
    sec = sec0 + ctx.tSec - t0;
    const out = [];
    for (const q of spots) { q.at = placeOf(q.p, sec, way, q.o); if (q.at) { q.x = q.at.x; q.y = q.at.y; q.z = q.at.z; q.tx = q.at.tx; q.ty = q.at.ty; q.v = q.at.v; q.on = q.at.on; out.push(q); } }
    town.setExtras(out); keepFree(way, sec, town.time); told = true;
  }

  function getDrawables(cam, ctx) {
    cards = [];
    if (!on || !way) return [];
    const { depthMgr, worldW, worldH, wScale, mode, tSec, s } = ctx, k = 4 * wScale * cam.scale, m = 4 * wScale, list = [], isNight = mode === 'night', far = k < 1.25, dots = [];
    const put = (x, y, z, r, up, draw) => {
      project(x, y, z, P);
      const { u, v, d16 } = P, sx = ctx.toX(u), sy = ctx.toY(v);
      if (!ctx.inView(sx, sy, (r + up) * k)) return;
      list.push({ layer: 'ground_y', sortY: v * worldH, depthMasked: !!depthMgr, wx: u * worldW, wy: v * worldH, bounds: { ex: r * m, eyUp: up * m, eyDn: r * 0.6 * m }, d16, extraVertPx: 2, draw: (g) => draw(g, sx, sy) });
    };
    let head = null;
    for (const q of spots) {
      const o = q.at, p = q.p;
      if (!o) continue;
      if (!head) { project(o.x, o.y, o.z, P); head = { u: P.u, v: P.v, stage: o.stage }; }
      if (far) { if (p.lamp || p.cart) { project(o.x, o.y, o.z, P); dots.push([P.u, P.v, P.d16, p.hue, p.cart ? 2 : 1, o.alpha]); } continue; }
      const right = o.tx * 0.2079 + o.ty * 0.9781, dir = right < -0.05 ? -1 : 1, walking = o.v > 0.05, phase = walking ? sec * (p.child ? 6.4 : 4.6) + p.ph : 0, sz = s * p.tall * 0.95, sway = Math.sin(sec * 2.3 + p.ph) * (walking ? 0.8 : 0.25), a = o.alpha, hop = o.sings ? Math.max(0, Math.sin(sec * 1.9 + p.ph * 0.15)) * 0.25 * s : 0;
      put(o.x, o.y, o.z, p.cart ? 4.2 : 1.9, p.cart ? 3 : 2.4, (g, x, y) => {
        const was = g.globalAlpha; g.globalAlpha = was * a;
        if (p.lamp) blitGlow(g, x + dir * 2 * s, y, 6.5 * s, p.hue, 0.3 * a, 3.2 * s);      // light on the ground
        if (p.cart) cart(g, x, y, s, dir, tSec);
        drawMiniPersonV2(g, x, y - hop, sz, { coatCol: shadeHex(p.coat, 1, mode), pantsCol: p.pants, hatCol: p.child || p.no % 3 ? p.cap : null, hairCol: '#4a3426', scarfCol: p.no % 2 ? CAPS[p.no % 6] : null, facing: dir, isNight, phase, canvasW: cam.width, canvasH: cam.height });
        if (p.lamp) lantern(g, x, y - hop, sz * 1.12, dir, p.hue, sway, a);
        g.globalAlpha = was;
      });
    }
    if (far && dots.length) list.push({ layer: 'overlay', sortY: 2, draw(g) {      // from high above a chain of small lights
      const z = Math.max(1.6, 1.1 * k);
      for (const [u, v, d16, hue, big, a] of dots) { const x = ctx.toX(u), y = ctx.toY(v) - 0.8 * k; if (!ctx.inView(x, y, 10) || (depthMgr && depthMgr.isOccludedAt && depthMgr.isOccludedAt(u * worldW, v * worldH, d16, worldW, worldH))) continue; blitGlow(g, x, y, (3 + 3 * k) * big, hue, 0.45 * a); g.fillStyle = `rgba(${hue},${a.toFixed(2)})`; g.fillRect(x - (z * big) / 2, y - (z * big) / 2, z * big, z * big); }
    } });
    if (!far && sec >= OPENS) {
      const S = SCHOOL;
      for (const q of STALLS) { const [x, y] = onYard(q.x, -q.y); put(x, y, S.z, 3.4, 4.6, (g, sx, sy) => drawStall(g, sx, sy, k, q.kind, 0, mode, false, tSec, isNight ? 1 : 0.8)); }
      for (const [a, b] of TABLES) { const [x, y] = onYard(a, -b); put(x, y, S.z, 1, 1.8, (g, sx, sy) => drawTable(g, sx, sy, k, mode, 1)); }
      for (const q of GUESTS) if (sec > q.from && sec < q.to) { const [x, y] = onYard(q.x, -q.y), a = Math.min(smooth((sec - q.from) / 5), smooth((q.to - sec) / 5)); put(x, y, S.z, 0.9, 2.2, (g, sx, sy) => { const was = g.globalAlpha; g.globalAlpha = was * a; drawMiniPersonV2(g, sx, sy, s * 0.93, { coatCol: shadeHex(q.coat, 1, mode), pantsCol: q.pants, hatCol: q.cap, hairCol: '#4a3426', facing: q.face, isNight, isChatting: true, phase: tSec * 1.2 + q.ph, canvasW: cam.width, canvasH: cam.height }); g.globalAlpha = was; }); }
    }
    const w = head || project(SCHOOL.x, SCHOOL.y, SCHOOL.z, {}), stage = head ? head.stage : 'none';
    cards.push({
      kind: 'municipal_event', id: 'event:raebeliechtli', wx: w.u * worldW, wy: w.v * worldH, radiusCss: 24, title: 'Räbeliechtliumzug',
      sub: { wait: 'Meeting in the yard of the Stockengut', gather: 'Lining up', walk: 'On the way through the dark, two by two', arrive: 'Arriving on the school yard', sing: 'Singing on the school yard', home: 'On the way home', none: 'The stalls at the school are opening' }[stage],
      specs: [['Way', `Stockengut to Schulhaus Brunnenmoos, ${Math.round(way.len / 10) * 10} m`], ['Off at', '18:30, singing until 19:45'], ['Lanterns', `${LANTERNS}, each cut from a turnip`], ['When', 'First Thursday of November']],
    });
    return list;
  }

  function getAudioSignals({ clock } = {}) {
    if (!on || !way) return [];
    const out = [];
    const pace = (clock && clock.speedMultiplier) || 1, step = sec - heardAt, runs = step > 0 && step < 1.5 && pace > 0.9 && pace < 1.1; heardAt = sec;
    const groups = CLASSES.map((_, c) => spots.filter((q) => q.p.c === c && q.at)), put = (q, o) => { project(q.x, q.y, q.z, P); out.push({ u: P.u, v: P.v, x: q.x, y: q.y, z: q.z + 1, ...o }); };
    groups.forEach((g, c) => { if (g.length > 9) put(g[g.length >> 1], { id: `raebe:${c}`, sound: 'humming', soon: true }); });      // where each class is; also for what it is humming
    if (!runs) return out;
    for (const h of HUMMED) {                                            // whoever hums begins on the beat, however often one asks
      if (h.t < sec || h.t >= sec + AHEAD || h.t < sec - step + AHEAD) continue;
      const g = groups[h.c]; if (g.length > 9) put(g[g.length >> 1], { id: `raebe:${h.c}`, follow: `raebe:${h.c}`, sound: 'humming', shot: true, exact: true, wait: h.t - sec, variant: h.part, rate: h.rate, level: h.level });
    }
    groups.forEach((g, c) => {                                           // and in between somebody calls, giggles, tells something: never the same one twice in a row
      if (g.length < 5 || rnd() > Math.min(1, step) * (HUMMED.some((h) => h.c === c && sec > h.t && sec < h.t + 6) ? 0.03 : 0.085)) return;
      const q = g[Math.floor(rnd() * g.length)]; if (!deck.length) deck = Array.from({ length: CALLS }, (_, i) => [rnd() + (i === last ? 1 : 0), i]).sort((a, b) => a[0] - b[0]).map((d) => d[1]).reverse();
      put(q, { id: `raebe:${c}:${q.p.no}`, sound: 'kids', shot: true, exact: true, variant: (last = deck.pop()), rate: 0.9 + 0.24 * rnd(), level: 0.22 + 0.6 * rnd() * rnd() });
    });
    if (sec >= OPENS) { project(SCHOOL.x, SCHOOL.y, SCHOOL.z, P); out.push({ id: 'raebe:guests', sound: 'people', u: P.u, v: P.v, level: 0.7, rate: 1 }); }
    return out;
  }

  return {
    id: 'raebeliechtli', name: 'Räbeliechtliumzug', category: 'events', layers: ['ground_y', 'overlay'], priority: 37, enabledByDefault: true,
    init() { town = null; way = null; cards = []; }, update, getDrawables, getInspectables: () => cards, getAudioSignals,
    getLivingCounts: () => ({ lanternChildren: on && way ? spots.filter((q) => q.at && q.p.child).length : 0 }),
    getFollowTarget: (kind) => { const q = kind === 'raebeliechtli' && on && spots.find((p) => p.at); if (!q) return null; project(q.x, q.y, q.z, P); return { wx: P.u * 27971, wy: P.v * 12293 }; },
  };
}
