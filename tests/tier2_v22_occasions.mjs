#!/usr/bin/env node
/**
 * The special occasions of the diorama, without a browser: the fireworks from three places, the Räbeliechtli procession and the traffic that
 * meets it, the two families of ducks, the bells of the cows, and that the scene of the roadster names no address.
 *
 *   node tests/tier2_v22_occasions.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), DOCS = path.join(ROOT, 'docs');
const load = (f) => import(path.join(DOCS, 'js', f));
const read = (f) => JSON.parse(fs.readFileSync(path.join(DOCS, 'data', f), 'utf8'));
const VER = /\?v=([\d.]+)/.exec(fs.readFileSync(path.join(DOCS, 'js/town/town.js'), 'utf8'))[0];
const { createTown } = await load(`town/town.js${VER}`), { project, unproject, WAY } = await load(`town/net.js${VER}`);
const { createLand, KIND, LAKE_Z } = await load(`nature/land.js${VER}`), { createWild } = await load(`nature/wild.js${VER}`);
const { LAUNCH_SITES, shellsAt, showAt, createFireworks } = await load(`living/fireworks.js${VER}`);
const { CLASSES, COLUMN, HUMMED, LANTERNS, humming, keepFree, isRaebeliechtliDay, createRaebeliechtliPlugin, layWay, placeOf } = await load(`living/plugins/raebeliechtli.js${VER}`);
const { paradesOf, evalParadePos } = await load(`living/plugins/micro_magic.js${VER}`);
const { herdBells } = await load(`living/plugins/nature.js${VER}`), { evalEasterEggsState } = await load(`living/plugins/easter_eggs_big.js${VER}`);
const { computeDiurnalActivity } = await load(`living/clock.js${VER}`), { openResidents } = await load(`town/residents.js${VER}`);

let failed = 0;
const check = (name, ok, more = '') => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${more !== '' ? `  (${more})` : ''}`); if (!ok) failed++; };
const raw = read('kilchberg_town.json'), land = createLand(read('kilchberg_nature.json')), town = createTown(raw);

console.log('fireworks');
{
  const ids = LAUNCH_SITES.map((q) => q.id).sort().join();
  check('three places: Sulzergut, Bendlikon, Breitloo', ids === 'bendlikon,breitloo,sulzergut', ids);
  const bend = LAUNCH_SITES.find((q) => q.id === 'bendlikon'), P = project(bend.x, bend.y, bend.z, {});
  check('bendlikon fires from the shore lawn (not a raft on the water)', !bend.raft && ![KIND.LAKE, KIND.BAY].includes(land.kindAt(bend.x, bend.y)) && Math.hypot((P.u - 0.5989) * 3077, (P.v - 0.5493) * 2704) < 25, `${P.u.toFixed(4)}, ${P.v.toFixed(4)}`);
  for (const id of ['sulzergut', 'bendlikon', 'breitloo']) { const q = LAUNCH_SITES.find((s) => s.id === id); check(`${id}: let off from the ground`, Math.abs(land.zAt(q.x, q.y) - q.z) < 2.5 && ![KIND.LAKE, KIND.BAY].includes(land.kindAt(q.x, q.y)), `${(land.zAt(q.x, q.y) - q.z).toFixed(1)} m off`); }
  const lit = (month, dayOfMonth, h) => { const f = evalEasterEggsState({ clockMode: 'manual', month, dayOfMonth, zurichSecOfDay: h * 3600, dayOfWeek: 3 }, { condition: 'sunny', season: month === 8 ? 'summer' : 'winter' }).fireworks; return f.august1Active || f.nyeActive; };
  check('only in their hours', lit(8, 1, 22) && lit(12, 31, 23.97) && lit(1, 1, 0.1) && !lit(8, 1, 20) && !lit(8, 2, 22) && !lit(12, 31, 22) && !lit(1, 1, 2) && !showAt(null, 0));
  for (const kind of ['aug1', 'nye']) {
    const show = showAt(kind, kind === 'nye' ? 100 : 83500), names = new Set(), from = new Set(); let most = 0, widest = 0, low = 1e9;
    for (let t = 0; t < 400; t += 0.5) { const l = shellsAt(show, t); most = Math.max(most, l.length); for (const s of l) { names.add(s.name); from.add(s.site.id); if (s.burst) widest = Math.max(widest, s.R); low = Math.min(low, s.high); } }
    check(`${kind}: all three places, many kinds, large`, from.size === 3 && names.size >= 7 && widest > 85 && low > 70 && most >= 9, `${[...names].length} kinds, up to ${most} at once, ${widest.toFixed(0)} m in radius`);
    const same = (t) => JSON.stringify(shellsAt(show, t).map((s) => [s.id, s.t, s.R, s.x])); check(`${kind}: the same moment looks the same twice`, same(77.3) === same(77.3));
  }
  const f = createFireworks(); let up = 0, bangs = 0; const were = new Map();
  for (let t = 0; t < 60; t += 0.1) { f.update(showAt('nye', 100), t); for (const q of f.facts()) { const p = were.get(q.id); if (!q.burst && !(p && p.n === q.n)) up++; if (q.burst && p && p.n === q.n && !p.burst) bangs++; were.set(q.id, q); } }
  check('every shell that goes up is heard to burst', bangs > 30 && Math.abs(up - bangs) < 12, `${up} up, ${bangs} bursts in a minute`);
}

console.log('ducks');
{
  const list = paradesOf(read('kilchberg_animations.json'));
  check('two families, one at the Sulzergut', list.length === 2 && /Sulzergut/.test(list[1].name));
  const q = list[1].way; let dry = 0, far = 0, fast = 0;
  for (let t = 0; t < q.period; t += 1) {
    const a = evalParadePos(q, t), b = evalParadePos(q, t + 1), o = unproject(a.u, a.v, LAKE_Z, {}), n = unproject(b.u, b.v, LAKE_Z, {});
    if (![KIND.LAKE, KIND.BAY].includes(land.kindAt(o.x, o.y))) dry++;
    let shore = 99; for (let i = 0; i < 24; i++) for (const r of [6, 12, 18, 25]) if (r < shore && ![KIND.LAKE, KIND.BAY].includes(land.kindAt(o.x + Math.cos(i * 0.262) * r, o.y + Math.sin(i * 0.262) * r))) shore = r;
    far = Math.max(far, shore); fast = Math.max(fast, Math.hypot(n.x - o.x, n.y - o.y));
  }
  check('always on the water, close to the shore', dry === 0 && far <= 25, `${dry} s ashore, at most ${far} m off`);
  check('no faster than ducklings swim', fast < 1.1 && fast > 0.3, `${fast.toFixed(2)} m/s`);
}

console.log('cows');
{
  const at = (u, v, z) => { const o = {}; for (let i = 0; i < 8; i++) { unproject(u, v, z, o); z = land.zAt(o.x, o.y); } return { x: o.x, y: o.y, z }; };
  const base = { light: 1, dawn: 0, dusk: 0, people: [], shore: [], boats: [], wind: 5, windX: 0.5, windY: 0, wet: 0, snow: 0, bell: false };
  for (const [name, env, want] of [['July', { season: 2, pasture: true, outing: false }, true], ['a dry noon in January', { season: 3, pasture: false, outing: true }, true], ['a snowy day', { season: 3, pasture: false, outing: false }, false]]) {
    const farm = at(0.525, 0.178, 100), wild = createWild(land, { church: at(0.44, 0.44, 90), farm, fold: at(0.33, 0.62, 90),  });
    wild.people(7, { ...base, ...env }); let rings = 0, loud = 0, off = 0, last = -1; const bells = new Map();
    for (let i = 0; i < 400; i++) { wild.run(0.5, { ...base, ...env }); const h = herdBells(wild.all, bells, wild.time), at = Math.max(-1, ...wild.all.map((b) => b.rang || -1)); if (at > last) { rings++; last = at; } loud = Math.max(loud, h.level); if (h.level) off = Math.max(off, Math.hypot(h.x - farm.x, h.y - farm.y)); }
    const cows = wild.all.filter((b) => b.key === 'cow' && b.alpha !== 0 && b.st !== 'gone');
    check(`${name}: ${want ? 'bells ring at the Stockengut' : 'no bell'}`, want ? rings > 60 && cows.every((b) => Math.hypot(b.x - farm.x, b.y - farm.y) < 160) : rings === 0, `${rings} in 200 s`);
    check(`${name}: ${want ? 'the herd is heard as one, from where it stands' : 'no herd is heard'}`, want ? loud > 0.4 && loud <= 1.2 && off < 160 : loud === 0, `level ${loud.toFixed(2)}, ${off.toFixed(0)} m from the farm`);
  }
  const { KINDS, CROWDS } = await load(`sound/kinds.js${VER}`), index = JSON.parse(fs.readFileSync(new URL('../docs/assets/sound/index.json', import.meta.url))); check('the bells are recordings', CROWDS.cowbells === 3 && [0, 1, 2].every((i) => index[`cowbells${i}`].loop) && index.cowbell.at.length >= 4); check('a cowbell is a loud thing', KINDS.cowbell[1] >= 80, `${KINDS.cowbell[1]} dB at 2 m`);
}

console.log('Räbeliechtli');
{
  const day = (y, m, d) => isRaebeliechtliDay({ month: m, dayOfMonth: d, dayOfWeek: new Date(Date.UTC(y, m - 1, d)).getUTCDay() });
  let days = 0; for (let d = 0; d < 365; d++) { const q = new Date(Date.UTC(2026, 0, 1 + d)); if (day(2026, q.getUTCMonth() + 1, q.getUTCDate())) days++; }
  check('one evening a year, the first Thursday of November', days === 1 && day(2026, 11, 5) && day(2025, 11, 6) && day(2027, 11, 4));
  const way = layWay(town), a = way.line.at(0, 0, {}), b = way.line.at(way.len, 0, {}), pa = project(a.x, a.y, a.z, {}), pb = project(b.x, b.y, b.z, {});
  check('from the Stockengut to the Schulhaus Brunnenmoos', Math.hypot((pa.u - 0.5209) * 3077, (pa.v - 0.2095) * 2704) < 25 && Math.hypot((pb.u - 0.3935) * 3077, (pb.v - 0.3855) * 2704) < 25 && way.len > 700 && way.len < 950, `${way.len.toFixed(0)} m`);
  const kids = COLUMN.filter((p) => p.child).length; check('children in the proportion of the town', kids === 88 && LANTERNS >= kids && CLASSES.length === 4, `${kids} children, ${LANTERNS} lanterns`);
  let jump = 0, worst = '', full = 0, sings = 0; const was = new Map();
  for (let sec = 65000; sec < 72400; sec += 0.5) { let n = 0, s = 0; for (const p of COLUMN) { const o = placeOf(p, sec, way), l = was.get(p); if (o) { n++; if (o.sings) s++; if (l) { const d = Math.hypot(o.x - l[0], o.y - l[1]); if (d > jump) { jump = d; worst = `${p.no} at ${sec} ${o.stage}`; } } was.set(p, [o.x, o.y]); } else was.delete(p); } full = Math.max(full, n); if (sec === 68700) sings = s; }
  check('nobody jumps', jump < 1.6, `${jump.toFixed(2)} m in half a second, ${worst}`);
  check('everybody comes along, and all children sing at five past seven', full === COLUMN.length && sings === kids, `${full} people, ${sings} sing`);
  check('before and after nobody is there', COLUMN.every((p) => !placeOf(p, 65000, way) && !placeOf(p, 72301, way)));
  // the evening traffic meets them
  town.citizenSim.setCitizens(openResidents(read('kilchberg_citizens.json')));
  const info = (sec) => ({ patient: true, mode: 'night', weather: { condition: 'cloudy', season: 'autumn', temperatureC: 8, precipitationMm: 0 }, clock: { clockMode: 'manual', zurichSecOfDay: sec, dayOfWeek: 4, dayOfMonth: 5, month: 11, dayOfYear: 309, jumpNonce: 1, season: 'autumn', isTimelapse: false, diurnalActivity: computeDiurnalActivity(sec, 4) } });
  const spots = COLUMN.map((p) => ({ p, o: {}, gone: false, car: -9, tight: -9, aside: -9, look: {} })); let T = 0, hits = 0, stuck = 0, where = '';
  for (let sec = 66590; sec < 67800; sec += 0.1) {
    T += 0.1; const list = [];
    for (const q of spots) { const o = placeOf(q.p, sec, way, q.o); if (o) { q.x = o.x; q.y = o.y; q.z = o.z; q.tx = o.tx; q.ty = o.ty; q.v = o.v; q.on = o.on; list.push(q); } }
    town.setExtras(list); keepFree(way, sec, town.time); town.update(T, info(sec));
    if (Math.round(sec * 10) % 5) continue;
    for (const v of town.roads.all) {
      if (v.state !== 'drive') continue;
      town.roads.body(v); const boxes = v.box2 || [v.box];
      for (const q of list) for (const c of boxes) { const dx = q.x - c.x, dy = q.y - c.y; if (Math.abs(q.z - v.box.z) > 3 && Number.isFinite(v.box.z)) continue; const al = Math.abs(dx * c.tx + dy * c.ty) - c.l, ac = Math.abs(dx * c.ty - dy * c.tx) - c.w; if (al < -0.15 && ac < -0.15 && v.v > 0.1) { hits++; where = `${v.kind} at ${q.x.toFixed(0)},${q.y.toFixed(0)}, ${sec.toFixed(0)} s, on ${q.on}`; } }
      if (v.still > 240) stuck++;
    }
  }
  check('no vehicle touches anybody in the procession', hits === 0, `${hits} ${where}`); check('no vehicle is stuck because of them', stuck === 0, `${stuck}`);
  // the streets they cross are quiet; so a row of children stands on the busiest zebra of the town for a while
  town.setExtras([]); const near = new Map();
  const busy = (sec, step) => { for (let i = 0; i < 900; i++) { T += 0.1; town.update(T, info(sec + i * 0.1)); if (i % 5 === 0) for (const v of town.roads.all) if (v.state === 'drive') step(v, i); } };
  const zebras = town.net.crossings.filter((c) => c.kind === WAY.ZEBRA).map((c) => ({ c, o: c.way.line.at(c.way.len / 2, 0, {}) }));
  busy(63000, (v) => { town.roads.body(v); for (const z of zebras) if (Math.hypot(z.o.x - v.box.x, z.o.y - v.box.y) < 12) near.set(z, (near.get(z) || new Set()).add(v)); });
  const z = [...near].sort((a, b) => b[1].size - a[1].size)[0][0], L = z.c.way.line, row = Array.from({ length: 8 }, (_, i) => ({ ...L.at((z.c.way.len * (i + 0.5)) / 8, 0, {}), v: 0.85, on: true, gone: false, car: -9, tight: -9, aside: -9, look: {} }));
  town.setExtras(row); const stood = new Set(), touched = new Set();
  busy(63090, (v, i) => { town.roads.body(v); const c = v.box; for (const q of row) { const dx = q.x - c.x, dy = q.y - c.y, al = Math.abs(dx * c.tx + dy * c.ty) - c.l, ac = Math.abs(dx * c.ty - dy * c.tx) - c.w; if (i > 60 && al < -0.15 && ac < -0.15 && v.v > 0.1) touched.add(v.id); if (al < 9 && ac < 3 && v.v < 0.1) stood.add(v.id); } });
  check('vehicles wait for a row of children on a busy zebra', stood.size > 0 && touched.size === 0, `${stood.size} wait, ${touched.size} touch somebody`);
  town.setExtras([]); let still = 0; busy(63180, (v, i) => { if (i === 895 && stood.has(v.id) && v.still > 60) still++; }); check('and go on afterwards', still === 0, `${still} still there`);
}

console.log('what the children hum');
{
  const { BEAT, BEATS, LEAD, STARTS, TAKES } = await load(`sound/hum.js${VER}`), { render } = await load(`sound/make.js${VER}`), takes = Array.from({ length: TAKES }, (_, i) => render(`humming${i}`)), parts = takes.flatMap((t) => t.parts), db = takes.flatMap((t) => t.db), RATE = 24000;
  check('four phrases in several takes', parts.length === TAKES * STARTS.length && db.every((v) => v > -20 && v < -8), `${parts.length} parts`);
  // the song in half tones above its keynote, [phrase, beat of the phrase, tone]
  const song = [[0, 0.5, 7], [0, 1.5, 7], [0, 2.5, 4], [0, 3.5, 0], [0, 4.5, 7], [0, 6.5, 4], [0, 7.5, 0], [1, 1, 7], [1, 3, 9], [1, 5, 7], [2, 0.6, 7], [2, 1.5, 12], [2, 3.5, 11], [2, 5.5, 9], [2, 7.5, 7], [3, 0.5, 9], [3, 2.5, 11], [3, 5, 12]];
  let worst = 0;
  for (let take = 0; take < TAKES; take++) for (const [p, beat, tone] of song) {
    const y = parts[take * 4 + p], at = Math.floor((LEAD + beat * BEAT) * RATE) - 1800; let best = 0, heard = 0;
    for (let c = -2; c <= 14; c += 0.1) {                                // which tone between b and high e is the strongest there?
      const f = 293.66 * 2 ** (c / 12); let a = 0, b = 0;
      for (let i = 0; i < 3600; i += 2) { const w = 1 - Math.cos((6.2832 * i) / 3600), v = y[at + i] * w; a += v * Math.cos((6.2832 * f * i) / RATE); b += v * Math.sin((6.2832 * f * i) / RATE); }
      if (a * a + b * b > best) { best = a * a + b * b; heard = c; }
    }
    const off = Math.abs(heard - tone); worst = Math.max(worst, Math.min(off, Math.abs(off - 12)));      // the grown-up hums an octave lower
  }
  // a phone's loudspeaker gives little below 600 Hz: enough has to lie above
  { const y = parts[2], n = 16384; let low = 0, high = 0; for (let f = 100; f < 4000; f += 12) { let a = 0, b = 0; for (let i = 0; i < n; i += 2) { const v = y[20000 + i]; a += v * Math.cos((6.2832 * f * i) / RATE); b += v * Math.sin((6.2832 * f * i) / RATE); } if (f < 650) low += a * a + b * b; else high += a * a + b * b; } check('it also carries on a small loudspeaker', high / (low + high) > 0.1, `${Math.round((100 * high) / (low + high))} % above 650 Hz`); }
  check('every note of the song is there and in tune', worst < 0.75, `at most ${worst.toFixed(2)} half tones off`);
  const verses = []; for (const h of HUMMED) { const v = verses.at(-1); if (v && h.t - v.end < 6.5) { v.end = h.t; v.who.add(h.c); } else verses.push({ from: h.t, end: h.t, who: new Set([h.c]) }); }
  const long = verses.map((v) => Math.round(v.end - v.from)), gaps = verses.slice(1).map((v, i) => Math.round(v.from - verses[i].end));
  check('only on the way and on the yard', HUMMED[0].t > 66600 && HUMMED.at(-1).t + 10 < 71100);
  check('with pauses, never the same rhythm of song and quiet', verses.length > 25 && Math.max(...gaps) < 20 && new Set(gaps).size > 6 && new Set(long).size > 3, `${verses.length} times, pauses ${Math.min(...gaps)} to ${Math.max(...gaps)} s`);
  check('sometimes one class, sometimes all', verses.some((v) => v.who.size === 1) && verses.some((v) => v.who.size === 4));
  // ten minutes of the way as the mixer hears them: every phrase once, and the children who chatter
  const walk = (from, to, dt, pace = 1) => {                             // as the mixer hears it, asked every `dt` seconds
    const s = createRaebeliechtliPlugin(), chatter = [], sung = new Set(), got = { chatter, sung, twice: 0, loops: 0, wrong: 0, most: 0 };
    for (let T = 0; T < to - from; T += dt) {
      const sec = from + T * pace, ctx = { tSec: 5000 + T, shared: { town }, townData: town.raw, clock: { clockMode: 'manual', zurichSecOfDay: Math.floor(sec), month: 11, dayOfMonth: 5, dayOfWeek: 4, speedMultiplier: pace } }; s.update(dt, ctx);
      for (const q of s.getAudioSignals(ctx)) {
        if (q.id === 'raebe:guests' || q.soon) continue;
        if (q.sound === 'children') chatter.push([sec, q.level, q.id]); else if (!q.shot) got.loops++; else { const k = `${q.id}|${q.sound}|${q.variant}|${Math.round((T + q.wait) / 3)}`; if (sung.has(k)) got.twice++; sung.add(k); if (T > 1 && (q.wait < -dt || q.wait > 0.71)) got.wrong++; }
      }
    }
    s.update(0.1, { tSec: 0, shared: { town }, townData: town.raw, clock: {} });
    return got;
  };
  const { chatter, sung, twice, loops, wrong } = walk(66700, 67300, 0.13), want = HUMMED.filter((h) => h.t > 66701 && h.t < 67299).length;
  check('the song never goes round in a loop; every phrase begins once and in time', loops === 0 && twice === 0 && wrong === 0 && Math.abs(sung.size - want) < 9, `${sung.size} of ${want} phrases`);
  const slow = walk(66700, 67300, 1.1), fast = walk(66700, 66900, 0.13, 10);
  check('a device that stutters loses none of them', slow.twice === 0 && slow.wrong === 0 && Math.abs(slow.sung.size - want) < 9, `${slow.sung.size} of ${want}`);
  check('they also sing while time runs ten times as fast', fast.twice === 0 && fast.sung.size > 40, `${fast.sung.size} phrases in 200 s`);
  let sings = 0; for (let t = 66620; t < 71000; t++) if (humming(t)) sings++;
  check('song most of the way', sings / 4380 > 0.65 && sings / 4380 < 0.9, `${Math.round(sings / 43.8)} % of the time`);
  const loud = chatter.map((c) => c[1]), most = Math.max(...loud), least = Math.min(...loud);
  check('each class chatters all together, less of it while it hums', new Set(chatter.map((c) => c[2])).size === CLASSES.length && most < 0.45 && least > 0.1 && most > 1.8 * least, `level ${least.toFixed(2)} to ${most.toFixed(2)}`);
}

console.log('what the procession costs');
{
  const pencil = fs.readFileSync(path.join(DOCS, 'js/living/plugins/raebeliechtli.js'), 'utf8');
  check('walkers are taken from a sheet, strip by strip, and lit one light for three', /placeWalker\(.*part\)\), true, mask\)/.test(pencil) && /p\.no % 3 === 0\) \{/.test(pencil));
}

console.log('the roadster');
{
  const text = fs.readFileSync(path.join(DOCS, 'js/living/plugins/roadster.js'), 'utf8');
  check('its scene names no address but that of the shop', (text.match(/(strasse|weg|gasse|rain|halde)[ _]?\d+/gi) || []).join() === 'strasse 11');
  const own = town.life.ownDrive(351.4, -743.6); check('they start from their place on the map, whose driveway has no name', !!own && raw.drives.some((d) => d[2] === '' && Math.hypot(d[4][0] / 20 - 351, d[4][1] / 20 + 741) < 12), own ? 'found' : '');
}
console.log(failed ? `\n${failed} FAILED` : '\nall passed'); process.exit(failed ? 1 : 0);
