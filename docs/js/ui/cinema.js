/**
 * Cinema mode: films the ordinary life of the village as it goes on right now, for as long as nobody stops it.
 *
 *   createDirector   decides what comes next: something that moves and is followed, a flight along a road or the shore, a place, the whole village.
 *                    It alternates near and far, still and moving, and remembers what was shown so that nothing comes back soon.
 *   createCinema     moves the camera within a shot, and from one shot to the next: a whip over the map, a crash through the zoom, or one long move.
 *
 * It never changes the time or the weather, and it does not go to the scenes that visitors are to find on their own (the album).
 * The pictures between two shots are painted by render/lens.js. Places are [u, v] of the map, zooms are points of the screen per pixel of the map.
 */
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x), ease = (x) => { const t = clamp(x, 0, 1); return t * t * t * (t * (6 * t - 15) + 10); };

/** What stands still and is worth a look. `lake`, `green`: where animals are. */
export const PLACES = [
  { id: 'church', at: [0.2924, 0.317], z: 0.95, high: 150 }, { id: 'lindt', at: [0.3787, 0.6544], z: 0.75 }, { id: 'pier', at: [0.5843, 0.5793], z: 0.95, lake: 1 }, { id: 'station', at: [0.5196, 0.5077], z: 0.95 },
  { id: 'seebad', at: [0.4102, 0.7], z: 0.85, lake: 1 }, { id: 'sanatorium', at: [0.6608, 0.2928], z: 0.8, green: 1 }, { id: 'st_elisabeth', at: [0.4065, 0.3417], z: 0.9, high: 90 }, { id: 'meyer', at: [0.3593, 0.4343], z: 1 },
  { id: 'horn', at: [0.8601, 0.3174], z: 0.85, lake: 1 }, { id: 'sulzergut', at: [0.3182, 0.7916], z: 0.95, lake: 1, green: 1 }, { id: 'gemeindehaus', at: [0.5602, 0.3663], z: 0.9 }, { id: 'farm', at: [0.5142, 0.2015], z: 0.95, green: 1 },
  { id: 'hochweid', at: [0.3119, 0.2192], z: 0.7 }, { id: 'broelberg', at: [0.3008, 0.476], z: 0.85, green: 1 }, { id: 'spinnergut', at: [0.1605, 0.3788], z: 0.85 }, { id: 'morfanlage', at: [0.6627, 0.4955], z: 0.95, lake: 1, green: 1 },
  { id: 'viaduct', at: [0.5, 0.5], z: 1.1 }, { id: 'meadow', at: [0.52, 0.18], z: 0.9, green: 1 }, { id: 'school', at: [0.3695, 0.3655], z: 0.8 },
];

/** Days on which something special goes on, and from when to when. The dates stand in the album. `every`: each day; `snow`: when snow lies. */
const TODAY = { minerva: [9.1, 18.4], schwinget: [8.1, 16.9], dorffest: [18, 25.9], lake_crossing: [8.7, 9.6], sprint: [16.9, 19.8], raebeliechtli: [18.1, 19.9], samichlaus: [16.8, 23.9], chlausmarkt: [11, 20], national_day: [21.95, 22.4], new_year: [23.95, 24.4], meyer_lamp: [22.8, 25.2, 'every'], sledding: [9.2, 16.9, 'snow'] };

/** What of it goes on at this moment: [{ id, at, z }]. `clock`: { year, month, dayOfMonth, hours, minutes }. */
export function eventsNow(finds, clock, snow = 0) {
  const out = [], h = clock.hours + clock.minutes / 60, same = (d, back) => { const q = new Date(Date.UTC(clock.year, clock.month - 1, clock.dayOfMonth - back)), n = [q.getUTCMonth() + 1, q.getUTCDate()]; if (typeof d === 'function') d = d(q.getUTCFullYear()); return n[0] === d[0] && (d.length > 2 ? q.getUTCDay() === d[1] && Math.ceil(n[1] / 7) === d[2] : n[1] === d[1]); };
  for (const f of finds) {
    const w = TODAY[f.id]; if (!w || !f.at) continue; const on = (back) => h + back * 24 >= w[0] && h + back * 24 <= w[1] && (w[2] === 'every' || (w[2] === 'snow' ? snow > 0.3 : Array.isArray(f.date) || typeof f.date === 'function' ? same(f.date, back) || (f.or && same(f.or, back)) || (f.id === 'dorffest' && (same(f.date, back - 1) || same(f.date, back - 2))) : false));
    if (on(0) || on(1)) out.push({ id: f.id, at: f.at, z: f.at[2] });
  }
  return out;
}

/** Which scene tells where it is ({ u, v } of its sounds, also when nobody looks), and which of them wander. */
const LIVE = { minerva: 'lake_events', schwinget: 'schwinget', dorffest: 'dorffest', lake_crossing: 'lake_crossing', sprint: 'sprint', raebeliechtli: 'raebeliechtli', samichlaus: 'samichlaus', chlausmarkt: 'christmas', sledding: 'sledding' }, WANDERS = new Set(['minerva', 'raebeliechtli', 'samichlaus', 'rowing']);

/** Everything worth going to at this moment: the special things of the day and what people do anyway. `told(plugin)`: the list of what this scene has to say. [{ id, at, z, special, moves }] */
export function scenesNow(finds, clock, snow, told) {
  const out = [];
  for (const e of eventsNow(finds, clock, snow)) {
    const s = LIVE[e.id] && (told(LIVE[e.id]) || []).find((q) => Number.isFinite(q.u) && Number.isFinite(q.v)); if (LIVE[e.id] && !s) continue;
    out.push({ ...e, at: s && WANDERS.has(e.id) ? [s.u, s.v] : e.at, special: true, moves: WANDERS.has(e.id) });
  }
  const add = (id, s, z, moves = false) => out.push({ id, at: [s.u, s.v], z, special: false, moves });
  for (const s of told('sports') || []) if (s.what === 'pitch') add('football', s, 0.95); else if (s.what === 'court') add(s.id, s, 1.45);
  for (const s of told('seebad') || []) if (s.swimmers > 0) add('bathing', s, 1.15);
  for (const s of told('park_bathing') || []) if (s.swimmers > 0) add(`bathing_${s.id}`, s, 1.4);
  for (const s of told('municipal_events') || []) if (s.id === 'lindt' && s.n > 2) add('visitors', s, 1.35);
  const crew = (told('rowing') || [])[0]; if (crew && Number.isFinite(crew.u)) add('rowing', crew, 1.2, true);
  return out;
}

const MOVING = new Set(['train', 'ship', 'boat', 'bus', 'car', 'walk', 'animal', 'bird']);

/**
 * `world` tells what there is right now: trains(), boats(), cars(), people(), animals(), scenes(), near() (what moves within the view), path(name), night(), size() of the view.
 * `next(world, from)` gives the next shot: { sort, id, subject, place, path, z: [first, last], way, pace, ms, via }.
 */
export function createDirector({ seed = 1 } = {}) {
  let n = 0, quick = 0, sinceQuick = 0; const shown = [], sorts = [];
  const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let q = Math.imul(seed ^ (seed >>> 15), 1 | seed); q = (q + Math.imul(q ^ (q >>> 7), 61 | q)) ^ q; return ((q ^ (q >>> 14)) >>> 0) / 4294967296; };
  const pick = (list) => list[Math.min(list.length - 1, Math.floor(rnd() * list.length))], span = (a, b) => a + (b - a) * rnd(), seen = (id, back = 24) => shown.slice(-back).includes(id);
  const freshest = (list, back, kind = '') => { const f = list.filter((q) => !seen(kind + q.id, back)); return f.length ? f : list; };
  /** Zoom for this screen: on a phone a little further away, on a large one closer. */
  const fit = (world, z) => { const [w, h] = world.size(); return clamp(z * clamp(Math.sqrt(w * h) / 1000, 0.74, 1.6), 0.02, 2); };
  const near = (world, z) => { const [w, h] = world.size(); return clamp(z * clamp(Math.sqrt(w * h) / 1000, 0.88, 1.6), 0.02, 2); };       // small things stay large enough on a phone
  /** From far away close up to something; then it either comes closer still or the camera goes back and shows where it is on its way. */
  const follow = (world, sort, id, subject, z, ms) => { const close = near(world, z * span(0.95, 1.12)), back = rnd() < 0.55; return { sort, id, subject, z: [fit(world, z * span(0.3, 0.45)), close], then: back ? close * span(0.45, 0.62) : Math.min(2, close * span(1.3, 1.6)), ms }; };

  /** Something that goes on: right up to it, and along with it if it wanders. */
  function scene(W, l, sort) {
    if (!l.length) return null; const e = pick(l), id = `event:${e.id}`, [w, h] = W.size(); if (e.moves) return follow(W, sort, id, { sort: 'scene', id: e.id }, e.z * 1.15, 15000);
    const z = fit(W, e.z * span(0.95, 1.3)); return { sort, id, place: { at: e.at }, way: (rnd() < 0.5 ? 0 : Math.PI) + span(-0.5, 0.5), pace: 0.05, z: e.z < 0.3 ? [z, z] : [z * 0.32, z], ms: e.special ? 14000 : 11500 };
  }

  const SHOTS = {
    train: [3, (W) => { const l = W.trains().filter((t) => !t.hidden && t.mid > 0.08 && t.mid < 0.74); if (!l.length) return null; const t = pick(l); return follow(W, 'train', `train:${t.id}`, { sort: 'train', id: t.id }, 0.95, 17000); }],
    ship: [2.4, (W) => { const l = W.boats().filter((b) => b.big && b.speed > 0); if (!l.length) return null; const b = pick(l); return follow(W, 'ship', `boat:${b.id}`, { sort: 'boat', id: b.id }, 1, 18000); }],
    boat: [1.5, (W) => { const l = W.boats().filter((b) => !b.big && b.speed > 0); if (!l.length) return null; const b = pick(freshest(l, 40, 'boat:')); return follow(W, 'boat', `boat:${b.id}`, { sort: 'boat', id: b.id }, 1.85, 14000); }],
    bus: [2, (W) => { const l = W.cars().filter((c) => c.kind === 'bus' && c.speed > 1); if (!l.length) return null; const c = pick(freshest(l, 40, 'car:')); return follow(W, 'bus', `car:${c.id}`, { sort: 'car', id: c.id }, 1.35, 18000); }],
    car: [2.4, (W) => { const l = W.cars().filter((c) => c.kind !== 'bus' && c.speed > 3); if (!l.length) return null; const c = pick(freshest(l, 40, 'car:')); return follow(W, 'car', `car:${c.id}`, { sort: 'car', id: c.id }, 1.55, 14000); }],
    walk: [3, (W) => {                                                  // where most is going on: of some people the one with the most others around
      const all = W.people(); if (!all.length) return null; let best = null, most = -1;
      for (let i = 0; i < 14; i++) { const a = pick(all); if (seen(`walk:${a.id}`, 60) || (W.behind && W.behind(a))) continue; let k = 0; for (const b of all) if (Math.abs(a.u - b.u) < 0.012 && Math.abs(a.v - b.v) < 0.025) k++; k = Math.min(k, 14) * span(0.5, 1); if (k > most) { most = k; best = a; } }
      return best && follow(W, 'walk', `walk:${best.id}`, { sort: 'walk', id: best.id }, 1.8, 15000);
    }],
    bird: [3, (W) => {                                                  // up with a kite, a gull, the swifts
      const l = W.animals().filter((a) => a.air && a.speed > 2 && !a.swarm && !a.tiny && (a.soars || !(W.behind && W.behind(a)))); if (!l.length) return null; const far = l.filter((a) => a.soars), a = pick(freshest(far.length && rnd() < 0.55 ? far : l, 60, 'animal:')); return follow(W, 'bird', `animal:${a.id}`, { sort: 'animal', id: a.id }, a.soars ? 1.15 : 1.6, a.soars ? 18000 : 13000);
    }],
    animal: [1.7, (W) => { const l = W.animals().filter((a) => !a.air && a.large && !(W.behind && W.behind(a))); if (!l.length) return null; const m = l.filter((a) => a.speed > 0.1), a = pick(freshest(m.length ? m : l, 60, 'animal:')); return follow(W, 'animal', `animal:${a.id}`, { sort: 'animal', id: a.id }, 1.85, 11000); }],
    event: [5, (W) => scene(W, W.scenes().filter((e) => e.special && !seen(`event:${e.id}`, 7)), 'event')],
    scene: [3.2, (W) => scene(W, W.scenes().filter((e) => !e.special && !seen(`event:${e.id}`, 14)), 'scene')],
    glide: [2.6, (W) => {                                               // a flight along something, straight and even: the bends of the road are not followed
      const id = pick(['shore', 'rail', 'lakeroad', 'oldroad', 'motorway'].filter((q) => !seen(`glide:${q}`, 7))), path = id && W.path(id); if (!path || path.length < 2) return null;
      const z = fit(W, id === 'shore' ? span(0.62, 0.95) : span(0.58, 0.9)); return { sort: 'glide', id: `glide:${id}`, path: { points: path, from: rnd(), way: rnd() < 0.5 ? -1 : 1 }, pace: 0.16, z: [z, z], ms: span(12000, 16000) };
    }],
    place: [4, (W) => {
      const p = pick(freshest(PLACES, 30)), z = fit(W, p.z * span(0.9, 1.35)), how = rnd(), base = { sort: 'place', id: p.id, place: p, way: span(0, 6.28), pace: 0.05 };
      if (how < 0.5) return { ...base, z: [z * 0.3, z], ms: 9500 };                                                // from far away right up to it
      if (how < 0.78) return { ...base, z: [z * 1.25, z * 0.42], out: true, ms: 10500 };                             // from close by back until the quarter lies there
      return { ...base, z: [z, z], ms: 8500 };
    }],
    village: [1.5, (W) => { const [w, h] = W.size(), z = Math.max(w / 14000, h / 6400) * span(1, 1.4), a = pick([[0.62, 0.5], [0.42, 0.62], [0.42, 0.4], [0.58, 0.36], [0.5, 0.52]]), how = rnd(); return { sort: 'village', id: 'village', place: { at: a }, way: rnd() < 0.5 ? 0 : Math.PI, pace: 0.05, out: how < 0.3, z: how < 0.3 ? [z * 1.9, z] : how < 0.6 ? [z, z * 1.9] : [z, z], ms: 11000 }; }],
  };
  /** Something that moves within the picture: the camera goes on to it without a cut. */
  function here(W) {
    const l = W.near().filter((e) => !seen(`${e.sort}:${e.id}`, 60)); if (!l.length) return null;
    const alive = l.filter((e) => e.sort === 'animal'), e = pick(alive.length && rnd() < 0.7 ? alive : l);
    return { sort: e.sort, id: `${e.sort}:${e.id}`, subject: { sort: e.sort, id: e.id }, z: [near(W, 1.85), near(W, 1.85)], ms: 11000, via: 'swoop' };
  }

  function choose(W) {
    const last = sorts[sorts.length - 1];
    if (quick > 0) { quick--; const p = SHOTS[pick(['place', 'place', 'village', 'glide'].filter((k) => k !== last))][1](W) || SHOTS.place[1](W); return { ...p, ms: 2700, out: false, z: [p.z[1], p.z[1]], pace: 0.15, quick: true }; }
    if (sinceQuick > 9 && rnd() < 0.3) { sinceQuick = 0; quick = 2; return choose(W); }
    if ((last === 'place' || last === 'glide') && rnd() < 0.4) { const s = here(W); if (s) return s; }
    const moved = MOVING.has(last), pool = Object.entries(SHOTS).filter(([k]) => k !== last && !(moved && MOVING.has(k) && MOVING.has(sorts[sorts.length - 2])) && !(k === 'village' && sorts.slice(-5).includes(k)));
    while (pool.length) {
      let sum = 0; const w = pool.map(([k, [q]]) => { const s = q * (sorts.slice(-4).includes(k) ? 0.3 : 1); sum += s; return s; });
      let r = rnd() * sum, i = 0; while (i < pool.length - 1 && (r -= w[i]) > 0) i++;
      const s = pool[i][1][1](W); if (s) return s; pool.splice(i, 1);
    }
    return SHOTS.place[1](W);
  }
  return {
    next(W) {
      const s = choose(W); n++; sinceQuick++; shown.push(s.id); if (shown.length > 80) shown.shift(); sorts.push(s.sort); if (sorts.length > 12) sorts.shift();
      if (!s.via) s.via = rnd() < 0.22 ? 'zoom' : 'whip';
      return { ...s, n };
    },
  };
}

const TIMES = { whip: [0.34, 0.62], zoom: [0.62, 0.95], fade: [0, 0.7] }, LEAST = 0.1, MOST = 3;                      // seconds: away from the old picture, into the new one, streaks in between at least and at most

/**
 * `world` as above, and also where(subject) -> { u, v } or null, dims() -> [width, height] of the map, inside(u, v), grain() (pixels of the screen per point), ready() (is the new place loaded), ahead(poses) (load this).
 * step(dt) -> { x, y, z, pan, rush } where the camera is (the middle, in pixels of the map); between() tells render/lens.js about a change of shots.
 */
export function createCinema({ world, seed = 1, calm = false, tempo = 1 }) {
  const director = createDirector({ seed });
  let shot = null, next = null, t = 0, pose = null, sub = null, lead = [0, 0], lost = 0, cut = null, from = null, asked = false, shots = 0, still = 0, soon = 1;

  /** The zoom at which the map just fills the view: never further away than that. */
  const least = () => { const [W, H] = world.dims(), [w, h] = world.size(); return Math.max(w / W, h / H) * 1.03; };
  /** Keeps the view on the map; towards the edge the camera slows down instead of stopping dead. */
  function hold(x, y, z) {
    const [W, H] = world.dims(), [w, h] = world.size();
    const one = (c, all, half) => { const lo = half, hi = all - half; if (hi <= lo) return all / 2; const m = Math.min(half * 0.25, (hi - lo) / 4), soft = (d) => (d >= m ? d : d <= -m ? 0 : (d + m) ** 2 / (4 * m)); return c < all / 2 ? lo + soft(c - lo) : hi - soft(hi - c); };
    return [one(x, W, w / 2 / z), one(y, H, h / 2 / z)];
  }
  const middle = (s) => { const [W, H] = world.dims(); if (s.subject) { const p = world.where(s.subject); return p && [p.u * W, p.v * H]; } return line(s).from; };

  /**
   * A shot that follows nobody moves in a straight line at an even speed: whole pixels of the screen with every sixtieth of a second, so that the picture
   * stays equally sharp and never trembles. The line is laid so that the view stays on the map from its beginning to its end.
   */
  function line(s) {
    if (s.line) return s.line; const [W, H] = world.dims(), [w, h] = world.size(), g = world.grain(), sec = (s.ms / 1000) * tempo, wide = Math.max(w, h * 0.8); let at, way = s.way;
    let far = 0; for (let t = 0; t < sec; t += 0.05) far += 0.05 / zoomAt({ ...s, sec }, t);                         // pixels of the map for one point of the screen per second
    if (s.path) {
      const p = s.path.points, sum = [0]; for (let i = 1; i < p.length; i++) sum.push(sum[i - 1] + Math.hypot((p[i][0] - p[i - 1][0]) * W, (p[i][1] - p[i - 1][1]) * H));
      const all = sum[sum.length - 1], long = Math.min(all, s.pace * wide * far), d0 = s.path.from * (all - long), on = (d) => { let i = 1; while (i < p.length - 1 && sum[i] < d) i++; const f = (d - sum[i - 1]) / (sum[i] - sum[i - 1] || 1); return [(p[i - 1][0] + (p[i][0] - p[i - 1][0]) * f) * W, (p[i - 1][1] + (p[i][1] - p[i - 1][1]) * f) * H]; };
      const a = on(d0), b = on(d0 + long), c = on(d0 + long / 2); at = [(a[0] + b[0] + 2 * c[0]) / 4, (a[1] + b[1] + 2 * c[1]) / 4]; way = Math.atan2(b[1] - a[1], b[0] - a[0]) + (s.path.way < 0 ? Math.PI : 0);
    } else at = [s.place.at[0] * W, s.place.at[1] * H - (s.place.high || 0)];
    const fast = (s.pace * wide * g) / 60, want = [Math.cos(way) * fast, Math.sin(way) * fast]; let k = [1, 0], off = 1e9;
    for (let i = -14; i <= 14; i++) for (let j = -14; j <= 14; j++) if (i || j) { const d = Math.hypot(i - want[0], j - want[1]); if (d < off) { off = d; k = [i, j]; } }
    const v = [(k[0] * 60) / g, (k[1] * 60) / g], z = zoomAt({ ...s, sec }, sec), from = [0, 0];
    for (const i of [0, 1]) {
      const all = i ? H : W, rim = ((i ? h : w) / z) * 0.63, room = all - 2 * rim; let way1 = v[i] * far; if (Math.abs(way1) > room) { v[i] = 0; way1 = 0; }
      from[i] = clamp(at[i] - way1 / 2, rim + Math.max(0, -way1), all - rim - Math.max(0, way1)); if (room < 0) from[i] = all / 2;
    }
    return (s.line = { from, v });
  }
  /** The zoom moves quickly and then rests; a zoom that creeps on would make the picture sharper and softer all the time. */
  function zoomAt(s, sec) {
    const go = (from, to, t0, long) => { const e = ease((sec - t0) / long); return e > 0.9998 ? to : Math.exp(Math.log(from) + (Math.log(to) - Math.log(from)) * e); }, low = least(), [a, b] = [Math.max(low, s.z[0]), Math.max(low, s.z[1])];
    if (s.then && sec > s.sec * 0.5) return go(b, Math.max(low, s.then), s.sec * 0.5, 3.6);
    return a === b ? b : s.out ? go(a, b, Math.min(2, s.sec * 0.2), 4) : go(a, b, 0.35, 2.3);
  }

  /** The camera within the shot; `snap`: at once at its place. */
  function film(dt, snap) {
    const z = zoomAt(shot, t), m = middle(shot); let x, y;
    if (shot.subject) {
      if (!m) { lost += dt; if (!sub) return false; } else {
        lost = 0; const was = sub && sub.at, jump = was ? Math.hypot(m[0] - was[0], m[1] - was[1]) : 0; if (was && jump > 500 && !snap) { lost = 9; return true; }           // another one of the same name, somewhere else
        const v = was && dt > 0 && !snap ? [(m[0] - was[0]) / dt, (m[1] - was[1]) / dt] : [0, 0], k = snap ? 1 : 1 - Math.exp(-dt / 0.9);
        if (!sub || snap) sub = { at: m, x: m[0], y: m[1], v: [0, 0] }; sub.at = m; sub.v = [sub.v[0] + (v[0] - sub.v[0]) * k, sub.v[1] + (v[1] - sub.v[1]) * k];
        const f = 1 - Math.exp(-dt / 0.22); sub.x += (m[0] - sub.x) * f; sub.y += (m[1] - sub.y) * f; still = Math.hypot(...sub.v) < 4 ? still + dt : 0;
      }
      const [w, h] = world.size(), sp = Math.hypot(...sub.v) || 1, much = Math.min(1, sp / 60), want = [(sub.v[0] / sp) * much * 0.14 * w / z + sub.v[0] * 0.22, (sub.v[1] / sp) * much * 0.12 * h / z + sub.v[1] * 0.22], g = 1 - Math.exp(-dt / 1.4);     // more room in front than behind
      lead = [lead[0] + (want[0] - lead[0]) * g, lead[1] + (want[1] - lead[1]) * g]; x = sub.x + lead[0]; y = sub.y + lead[1];
    } else { const l = line(shot); if (!sub || snap) sub = { x: l.from[0], y: l.from[1] }; else { sub.x += (l.v[0] / z) * dt; sub.y += (l.v[1] / z) * dt; } x = sub.x; y = sub.y; }
    [x, y] = hold(x, y, z);
    pose = { x, y, z, even: !shot.subject && z === zoomAt(shot, t - dt) && z === zoomAt(shot, t + 0.05) }; return true;
  }

  function begin(s) {
    const old = pose; shot = { ...s, sec: (s.ms / 1000) * tempo, line: null }; next = null; asked = false; t = 0; sub = null; lead = [0, 0]; lost = 0; still = 0; shots++;
    if (!film(0, true)) { shot = null; return false; }
    if (!old || calm) { cut = old && calm ? { kind: 'fade', phase: 'in', at: 0, run: 0, from: old, OUT: 0, IN: TIMES.fade[1] } : null; from = null; return true; }
    if (s.via === 'swoop') { from = { ...old, at: 0 }; pose = { ...old }; cut = null; return true; }
    from = null; const dx = pose.x - old.x, dy = pose.y - old.y, d = Math.hypot(dx, dy); const [W] = world.dims(), [w] = world.size(), kind = s.via === 'zoom' || w / Math.min(old.z, pose.z) > 0.24 * W ? 'zoom' : 'whip';        // from a wide view a whip would run out over the edge of the map
    cut = { kind, OUT: TIMES[kind][0], IN: TIMES[kind][1], phase: 'out', at: 0, run: 0, from: old, dir: d > 1 ? [dx / d, dy / d] : [1, 0], fresh: true };
    return true;
  }

  function step(dt) {
    if (!shot) { for (let i = 0; i < 5 && !shot; i++) begin(director.next(world)); if (!shot) return pose; }
    if (cut) {
      cut.at += dt; cut.run += dt;
      if (cut.phase === 'out' && cut.at >= cut.OUT) { cut.phase = 'on'; cut.at = 0; } else if (cut.phase === 'on' && cut.at >= LEAST && (cut.at >= MOST || world.ready())) { cut.phase = 'in'; cut.at = 0; } else if (cut.phase === 'in' && cut.at >= cut.IN) cut = null;
    }
    if (!cut || cut.phase === 'in') t += dt;
    const was = pose; film(dt, !!cut && cut.phase !== 'in');
    if (from) { from.at += dt; const e = ease(from.at / 1.7), z = Math.exp(Math.log(from.z) + (Math.log(pose.z) - Math.log(from.z)) * e); if (e >= 1) from = null; else pose = { x: from.x + (pose.x - from.x) * e, y: from.y + (pose.y - from.y) * e, z }; }
    const rush = !cut && dt > 0 && was ? Math.log(pose.z / was.z) / dt : 0;
    if (!next && t > shot.sec - 4) next = director.next(world);
    if (next && !asked && next.via !== 'swoop') { asked = true; delete next.line; const m = middle(next); if (m) world.ahead([...next.z, ...(next.then ? [next.then] : [])].map((z) => ({ x: m[0], y: m[1], z }))); }
    if (!cut && (soon -= dt) <= 0) { soon = 1; const v = shot.subject ? sub && [sub.v[0], sub.v[1]] : line(shot).v.map((q) => q / pose.z); if (v) world.ahead([{ x: pose.x + v[0] * 2.5, y: pose.y + v[1] * 2.5, z: zoomAt(shot, t + 2.5) }]); }      // what comes into view next
    const [W, H] = world.dims(), over = t >= shot.sec || lost > 1.1 || (t > 6 && still > 7) || (shot.subject && t > 3 && !world.inside(pose.x / W, pose.y / H));
    if (over && !cut) { const s = next || director.next(world); if (!begin(s)) { next = null; shot = null; pose = was; } }
    return { ...pose, rush };
  }
  return {
    step, between: () => cut,
    /** Goes on from where somebody has moved the map to. */
    resume(p) { pose = p; const s = director.next(world); if (s.via === 'swoop') s.via = 'whip'; if (!begin(s)) shot = null; },
    skip() { if (shot && !cut) t = shot.sec; }, state: () => ({ shots, sort: shot && shot.sort, id: shot && shot.id, t, sec: shot && shot.sec, phase: cut && cut.phase, kind: cut && cut.kind, z: shot && shot.z, via: shot && shot.via }),
  };
}
