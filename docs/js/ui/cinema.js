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
 * `next(world, from)` gives the next shot: { sort, id, subject, place, path, z: [first, last], punch, ms, via }.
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
  const follow = (world, sort, id, subject, z, ms) => { const close = near(world, z * span(0.95, 1.12)), back = rnd() < 0.55; return { sort, id, subject, z: [fit(world, z * span(0.3, 0.45)), close], then: back ? close * span(0.45, 0.62) : Math.min(2, close * span(1.3, 1.6)), punch: true, ms }; };

  /** Something that goes on: right up to it, and along with it if it wanders. */
  function scene(W, l, sort) {
    if (!l.length) return null; const e = pick(l), id = `event:${e.id}`, [w, h] = W.size(); if (e.moves) return follow(W, sort, id, { sort: 'scene', id: e.id }, e.z * 1.15, 15000);
    const z = fit(W, e.z * span(0.95, 1.3)); return { sort, id, place: { at: e.at }, drift: [(rnd() < 0.5 ? -1 : 1) * w * 0.17, h * span(-0.1, 0.1)], z: e.z < 0.3 ? [z * 0.9, z * 1.3] : [z * 0.32, z], punch: e.z >= 0.3, ms: e.special ? 14000 : 11500 };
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
    glide: [2.6, (W) => {                                               // a flight along something
      const id = pick(['shore', 'rail', 'lakeroad', 'oldroad', 'motorway'].filter((q) => !seen(`glide:${q}`, 7))), path = id && W.path(id); if (!path || path.length < 2) return null;
      const z = fit(W, id === 'shore' ? span(0.6, 0.9) : span(0.55, 0.85)), [w, h] = W.size(), ms = span(13000, 18000);
      return { sort: 'glide', id: `glide:${id}`, path: { points: path, from: rnd(), way: rnd() < 0.5 ? -1 : 1, speed: (0.2 * Math.max(w, h * 0.8)) / z, sec: ms / 1000 }, z: [z * 0.86, z * 1.12], ms };
    }],
    place: [4, (W) => {
      const p = pick(freshest(PLACES, 30)), [w, h] = W.size(), way = span(0, 6.28), far = 0.24 * Math.min(w, h), z = fit(W, p.z * span(0.9, 1.35)), how = rnd();
      const base = { sort: 'place', id: p.id, place: p, drift: [Math.cos(way) * far, Math.sin(way) * far * 0.7] };
      if (how < 0.5) return { ...base, z: [z * 0.3, z], punch: true, ms: 9500 };                                   // from far away right up to it
      if (how < 0.78) return { ...base, z: [z * 1.25, z * 0.42], out: true, ms: 10500 };                             // from close by back until the quarter lies there
      return { ...base, z: [z * 0.94, z * 1.12], ms: 8500 };
    }],
    village: [1.5, (W) => { const [w, h] = W.size(), z = Math.max(w / 15000, h / 6800) * span(1, 1.7), a = pick([[0.62, 0.5], [0.42, 0.62], [0.42, 0.4], [0.58, 0.36], [0.5, 0.52]]); return { sort: 'village', id: 'village', place: { at: a }, drift: [(rnd() < 0.5 ? -1 : 1) * w * 0.16, h * span(-0.05, 0.05)], z: rnd() < 0.5 ? [z * 0.92, z * 1.7] : [z * 1.7, z * 0.95], ms: 11000 }; }],
  };
  /** Something that moves within the picture: the camera goes on to it without a cut. */
  function here(W) {
    const l = W.near().filter((e) => !seen(`${e.sort}:${e.id}`, 60)); if (!l.length) return null;
    const alive = l.filter((e) => e.sort === 'animal'), e = pick(alive.length && rnd() < 0.7 ? alive : l);
    return { sort: e.sort, id: `${e.sort}:${e.id}`, subject: { sort: e.sort, id: e.id }, z: [near(W, 1.6), near(W, 1.95)], ms: 11000, via: 'swoop' };
  }

  function choose(W) {
    const last = sorts[sorts.length - 1];
    if (quick > 0) { quick--; const p = SHOTS[pick(['place', 'place', 'village', 'glide'].filter((k) => k !== last))][1](W) || SHOTS.place[1](W); return { ...p, ms: 2700, punch: false, out: false, z: [p.z[1] * 0.92, p.z[1] * 1.14], quick: true }; }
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
      if (!s.via) s.via = rnd() < (s.punch ? 0.18 : 0.3) ? 'zoom' : 'whip';
      return { ...s, n };
    },
  };
}

const TIMES = { whip: [0.34, 0.62], zoom: [0.62, 0.95], fade: [0, 0.7] }, LEAST = 0.1, MOST = 3;                      // seconds: away from the old picture, into the new one, streaks in between at least and at most

/**
 * `world` as above, and also where(subject) -> { u, v } or null, dims() -> [width, height] of the map, inside(u, v), ready() (is the new place loaded), ahead(poses) (load this).
 * step(dt) -> { x, y, z, pan, rush } where the camera is (the middle, in pixels of the map); between() tells render/lens.js about a change of shots.
 */
export function createCinema({ world, seed = 1, calm = false, tempo = 1 }) {
  const director = createDirector({ seed });
  let shot = null, next = null, t = 0, pose = null, sub = null, lead = [0, 0], lost = 0, cut = null, from = null, asked = false, shots = 0, still = 0;

  const middle = (s) => { const [W, H] = world.dims(); if (s.subject) { const p = world.where(s.subject); return p && [p.u * W, p.v * H]; } if (s.path) return along(s.path, 0); return [s.place.at[0] * W, s.place.at[1] * H - (s.place.high || 0)]; };
  /** A point on the way, so many pixels of the map after its start; it turns back at the ends. */
  function along(p, far) {
    const [W, H] = world.dims(); if (!p.len) { p.at = [0]; for (let i = 1; i < p.points.length; i++) p.at.push(p.at[i - 1] + Math.hypot((p.points[i][0] - p.points[i - 1][0]) * W, (p.points[i][1] - p.points[i - 1][1]) * H)); p.len = p.at[p.at.length - 1] || 1; const room = Math.max(0, 1 - (p.speed * p.sec) / p.len); p.from = p.way > 0 ? p.from * room : 1 - p.from * room; }
    let d = p.from * p.len + p.way * far; d = ((d % (2 * p.len)) + 2 * p.len) % (2 * p.len); if (d > p.len) d = 2 * p.len - d;
    let a = 0, b = p.at.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (p.at[m] <= d) a = m; else b = m; }
    const f = (d - p.at[a]) / (p.at[b] - p.at[a] || 1); return [(p.points[a][0] + (p.points[b][0] - p.points[a][0]) * f) * W, (p.points[a][1] + (p.points[b][1] - p.points[a][1]) * f) * H];
  }
  function zoomAt(s, sec) {
    const q = clamp(sec / s.sec, 0, 1), e = s.punch ? (s.then ? 0.87 : 0.74) * ease((sec - 0.45) / 1.9) + (s.then ? 0.13 : 0.26) * q : s.out ? ease(q * 1.12 - 0.06) : q;
    const l = Math.log(s.z[0]) + (Math.log(s.z[1]) - Math.log(s.z[0])) * e; return Math.exp(s.then ? l + (Math.log(s.then) - Math.log(s.z[1])) * ease((sec / s.sec - 0.5) / 0.26) : l);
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
    } else if (shot.path) { const p = along(shot.path, shot.path.speed * t); if (!sub || snap) sub = { x: p[0], y: p[1] }; const f = 1 - Math.exp(-dt / 0.8); sub.x += (p[0] - sub.x) * f; sub.y += (p[1] - sub.y) * f; x = sub.x; y = sub.y; } else { const q = t / shot.sec - 0.5; x = m[0] + (shot.drift[0] * q) / z; y = m[1] + (shot.drift[1] * q) / z; }
    pose = { x, y, z }; return true;
  }

  function begin(s) {
    const old = pose; shot = { ...s, sec: (s.ms / 1000) * tempo }; next = null; asked = false; t = 0; sub = null; lead = [0, 0]; lost = 0; still = 0; shots++;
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
    if (next && !asked && next.via !== 'swoop') { asked = true; const m = middle(next); if (m) world.ahead([...next.z, ...(next.then ? [next.then] : [])].map((z) => ({ x: m[0], y: m[1], z }))); }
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
