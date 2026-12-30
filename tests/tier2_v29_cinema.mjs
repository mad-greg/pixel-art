#!/usr/bin/env node
/**
 * The cinema mode, without a browser: a whole day of film. It never stands still, seldom repeats itself, moves smoothly, leaves what is gone, and is also worth watching when nobody is about.
 *
 *   node tests/tier2_v29_cinema.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const VER = /\?v=([\d.]+)/.exec(fs.readFileSync(path.join(DOCS, 'js/town/town.js'), 'utf8'))[0], load = (f) => import(path.join(DOCS, 'js', f + VER));
const { createCinema, eventsNow, scenesNow, PLACES } = await load('ui/cinema.js'), { FINDS } = await load('ui/album.js'), { isInsideKilchberg } = await load('camera.js');
let failed = 0; const check = (name, ok, more = '') => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${more !== '' ? `  (${more})` : ''}`); if (!ok) failed++; };

/** A small village: `full` with trains, cars, people and birds, or empty as at three in the night. */
function village(full, size = [1280, 720]) {
  let t = 0; const W = 27971, H = 12293, spin = (i, r, sec) => ({ u: 0.5 + Math.cos(i * 2.4 + t / sec) * r, v: 0.48 + Math.sin(i * 2.4 + t / sec) * r * 1.2 });
  const many = (n, f) => (full ? Array.from({ length: n }, (_, i) => f(i)) : []);
  const w = {
    time: (dt) => { t += dt; }, dims: () => [W, H], size: () => size, grain: () => 2, inside: isInsideKilchberg, ready: () => true, asked: 0, ahead() { w.asked++; },
    trains: () => many(2, (i) => ({ id: `s${i}`, mid: ((t + i * 60) % 120) / 120, hidden: false, stops: true, toGo: 1500 - (((t + i * 60) % 120) / 120) * 3000, su: 0.52, sv: 0.5, ...spin(i, 0.2, 90) })), boats: () => many(4, (i) => ({ id: `b${i}`, big: i === 0, speed: 1, u: 0.6 + i * 0.02, v: 0.6 })),
    cars: () => many(30, (i) => ({ id: `c${i}`, kind: i % 9 ? 'car' : 'bus', speed: 9, ...spin(i, 0.12, 70) })), people: () => many(200, (i) => ({ id: `p${i}`, ...spin(i, 0.1, 600) })),
    animals: () => many(60, (i) => ({ id: `a${i}`, air: i % 2 === 0, soars: i % 10 === 0, speed: 6, large: true, ...spin(i, 0.09, 200) })), scenes: () => (full ? [{ id: 'football', at: [0.313, 0.228], z: 0.95 }, { id: 'bathing', at: [0.409, 0.722], z: 1.1 }] : []), toHour: () => 3600 - (t % 3600), near: () => [...w.animals().map((a) => ({ ...a, sort: 'animal' })), ...w.people().map((a) => ({ ...a, sort: 'walk', crowd: 9 })), ...w.cars().map((a) => ({ ...a, sort: 'car' }))].filter((a) => w.eye && Math.hypot((a.u - w.eye.x / W) * W, (a.v - w.eye.y / H) * H) < 900),
    path: () => [[0.35, 0.5], [0.45, 0.45], [0.55, 0.5], [0.6, 0.45]], where: ({ sort, id }) => ({ train: w.trains, boat: w.boats, car: w.cars, walk: w.people, animal: w.animals })[sort]().find((q) => q.id === id) || null,
  };
  return w;
}
/** Films for so many hours; what was shown and how the camera moved. */
function watch(world, hours, o = {}) {
  const c = createCinema({ world, seed: 7, ...o }), list = [], dt = 1 / 15, r = { list, bad: 0, jump: 0, out: 0, rough: 0, even: 0, idle: 0, longest: 0, kinds: {} }; let was = null, n = 0, since = 0;
  for (let t = 0; t < hours * 3600; t += dt) {
    world.time(dt); world.eye = was; const p = c.step(dt), s = c.state(); since += dt;
    if (s.shots !== n) { n = s.shots; list.push({ sort: s.sort, id: s.id, via: s.via, at: t }); since = 0; was = null; } r.longest = Math.max(r.longest, since);
    if (!p || ![p.x, p.y, p.z].every(Number.isFinite) || p.z <= 0 || p.z > 2.0001) r.bad++;
    if (was && !c.between()) { const far = Math.hypot(p.x - was.x, p.y - was.y) * p.z; r.jump = Math.max(r.jump, far, Math.abs(Math.log(p.z / was.z)) * 300); }
    { const [w, h] = world.size(), [W, H] = world.dims(); if (p.x - w / 2 / p.z < -1 || p.y - h / 2 / p.z < -1 || p.x + w / 2 / p.z > W + 1 || p.y + h / 2 / p.z > H + 1) r.out++; }      // the view reaches beyond the map
    if (p.even && was && was.even && was.z === p.z && !c.between()) { r.even++; const g = 2 / 60 / dt; for (const q of [(p.x - was.x) * p.z * g, (p.y - was.y) * p.z * g]) if (Math.abs(q - Math.round(q)) > 1e-3) r.rough++; }
    if (c.between()) r.kinds[c.between().kind] = 1; was = p;
  }
  return r;
}
const soon = (l, back) => { let n = 0; l.forEach((s, i) => { if (s.id !== 'village' && l.slice(Math.max(0, i - back), i).some((q) => q.id === s.id && s.id !== null)) n++; }); return n / l.length; };

const day = watch(village(true), 24), kinds = new Set(day.list.map((s) => s.sort));
check('a day long there is always a picture', day.bad === 0, `${day.list.length} shots`);
check('every kind of shot is there', ['train', 'ship', 'boat', 'bus', 'car', 'walk', 'bird', 'animal', 'glide', 'scene', 'place', 'village'].every((k) => kinds.has(k)), [...kinds].join(' '));
check('no shot is longer than 25 seconds', day.longest < 25, day.longest.toFixed(1));
check('the same is seldom shown again within six shots', soon(day.list, 6) < 0.03, soon(day.list, 6).toFixed(3));
{ let take = 0, long = 0, cuts = 0; for (const s of day.list) { if (s.via === 'swoop') take++; else { long = Math.max(long, take); take = 0; cuts++; } } check('long takes: up to four times on to the next without a cut', long === 4 && cuts < day.list.length * 0.8, `${long}, ${day.list.length - cuts} of ${day.list.length} without a cut`);
  check('something new every eight or nine seconds on average', 86400 / day.list.length < 9.5, (86400 / day.list.length).toFixed(1));
  const h = day.list.filter((s) => s.sort === 'bells'); check('at the church when the hour strikes, and never far from it', h.length > 17 && h.every((s) => { const q = s.at % 3600; return q > 3570 || q < 5; }), h.length); check('there when a train comes in', day.list.some((s) => s.sort === 'arrival')); }
check('never twice the same in a row', !day.list.some((s, i) => i && s.id === day.list[i - 1].id));
check('the camera never jumps within a shot', day.jump < 170, `${day.jump.toFixed(0)} points in a fifteenth of a second`);
for (const [name, r] of [['computer', day], ['phone', watch(village(true, [412, 800]), 3)], ['wide screen', watch(village(true, [2560, 1080]), 3)]]) {
  check(`never a look beyond the map: ${name}`, r.out === 0, r.out); check(`pans move by whole pixels, always equally fast: ${name}`, r.even > 9000 && r.rough === 0, `${r.even} pictures, ${r.rough} uneven`); }
check('whips and flights over the village both occur', day.kinds.whip && day.kinds.zoom);
const night = watch(village(false), 6);
check('at night, with nobody about, it goes on', night.bad === 0 && night.list.length > 700 && night.longest < 25, `${night.list.length} shots`);
check('and shows many different things', new Set(night.list.slice(0, 60).map((s) => s.id)).size > 14, new Set(night.list.slice(0, 60).map((s) => s.id)).size);
const phone = watch(village(true, [412, 800]), 2); check('also on a phone', phone.bad === 0 && phone.jump < 140, phone.jump.toFixed(0));
const calm = watch(village(true), 1, { calm: true }); check('who wants little movement gets fades only', Object.keys(calm.kinds).join() === 'fade', Object.keys(calm.kinds).join());

{ // something is gone, or stands at the edge of the model
  const w = village(true), c = createCinema({ world: w, seed: 3 }); let t = 0; while (!/train|car|walk|bird/.test(c.state().sort || '') && t < 600) { w.time(0.05); c.step(0.05); t += 0.05; }
  const n = c.state().shots, where = w.where; w.where = () => null; let gone = 0; while (c.state().shots === n && gone < 9) { c.step(0.05); gone += 0.05; } check('what is gone is left within two seconds', gone < 3, gone.toFixed(1));
  w.where = where; const p = { x: 9000, y: 6000, z: 0.7 }; c.resume(p); check('after a hand on the map it goes on from there', c.between() && c.between().from.x === 9000); const m = c.state().shots; for (let i = 0; i < 60; i++) c.step(0.05); c.skip(); c.step(0.05); check('the key N shows the next shot', c.state().shots > m); }

const at = (month, dayOfMonth, hours, minutes = 0, snow = 0, year = 2027) => eventsNow(FINDS, { year, month, dayOfMonth, hours, minutes }, snow).map((e) => e.id);
check('nothing special on an ordinary afternoon', at(5, 14, 14).length === 0, at(5, 14, 14).join());
check('the steamship on its days only', at(6, 20, 12).includes('minerva') && at(7, 19, 12).includes('minerva') && !at(6, 21, 12).includes('minerva') && !at(6, 20, 21).includes('minerva'));
check('Samichlaus in the evening of 6 December', at(12, 6, 19).includes('samichlaus') && !at(12, 7, 19).includes('samichlaus'));
check('fireworks on 1 August, and the first minutes of the new year', at(8, 1, 22, 10).includes('national_day') && at(1, 1, 0, 5).includes('new_year') && at(12, 31, 23, 58).includes('new_year'), [at(8, 1, 22, 10), at(1, 1, 0, 5)].join(' | '));
check('sledding only when snow lies', at(1, 20, 14, 0, 0.8).includes('sledding') && !at(1, 20, 14, 0, 0).includes('sledding'));
{ // where it really is, not where it began; and nothing that is not there
  const c = { year: 2027, month: 12, dayOfMonth: 6, hours: 19, minutes: 10 }, say = (l) => scenesNow(FINDS, c, 0, (p) => l[p]);
  check('Samichlaus is filmed where he walks just now', say({ samichlaus: [{ u: 0.744, v: 0.357 }] })[0].at[0] === 0.744); check('and not at all when he is not to be seen', say({}).length === 0);
  const l = say({ sports: [{ what: 'pitch', id: 'x', u: 0.3, v: 0.2 }], seebad: [{ u: 0.4, v: 0.7, swimmers: 0 }] }); check('football when it is played, no bathing without bathers', l.length === 1 && l[0].id === 'football'); }
check('all places lie within Kilchberg', PLACES.every((p) => isInsideKilchberg(...p.at)), PLACES.filter((p) => !isInsideKilchberg(...p.at)).map((p) => p.id).join());

const code = fs.readFileSync(path.join(DOCS, 'js/ui/cinema.js'), 'utf8'), app = fs.readFileSync(path.join(DOCS, 'app.js'), 'utf8');
check('it never touches the time or the weather', !/setTime|setWeather|setDate|timeMode|Date\.now/.test(code)); check('nothing gets a stamp while it runs', /timelapseCtrl\.isRunning\(\) \|\| film\) return;/.test(app));
console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED'); process.exit(failed ? 1 : 0);
