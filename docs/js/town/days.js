/**
 * One day in the life of everybody. From who somebody is (residents.js) and the date (calendar.js) follows what they do: work and home office, turns and
 * part time, lessons and lunch at home, who brings the small ones and who fetches them, shopping when the shops are open, the dog, clubs, church, friends,
 * an evening in Zürich, a day in the mountains, two weeks at the sea. A family is planned together, so its members go together and nobody is asked for at
 * two places at once. The same date always gives the same day.
 *
 * The result is a list of ways per person: { t, to, act, by, ... } in seconds of the day; life.js lets them walk, ride and drive.
 */
import { dayInfo } from './calendar.js?v=33.10';
import { DOORS as FEST } from '../sim/dorffest.js?v=33.10';
import { DOORS as RACE } from '../sim/sprint_day.js?v=33.10';
import { hash, homeOf, isHere } from './residents.js?v=33.10';

// minutes from door to door: public transport, car, bicycle; and by which end of the town one leaves
const TOWNS = {
  Zürich: [36, 28, 30, 'n'], Adliswil: [28, 11, 17, 'w'], Rüschlikon: [17, 8, 12, 's'], Thalwil: [20, 13, 20, 's'], Zug: [48, 34, 0, 's'], Baar: [46, 30, 0, 's'], Kloten: [54, 36, 0, 'n'], Opfikon: [50, 33, 0, 'n'], Freienbach: [40, 26, 0, 's'],
  Horgen: [26, 17, 35, 's'], Oberrieden: [22, 15, 28, 's'], Wädenswil: [32, 21, 0, 's'], Richterswil: [36, 24, 0, 's'], Luzern: [70, 52, 0, 's'], Schlieren: [44, 28, 45, 'n'], Wallisellen: [46, 30, 0, 'n'], Cham: [58, 38, 0, 's'], Risch: [66, 42, 0, 's'],
  Basel: [92, 78, 0, 'n'], Bern: [92, 88, 0, 'n'], Küsnacht: [48, 32, 45, 'n'], Wollerau: [44, 26, 0, 's'], Dübendorf: [46, 32, 0, 'n'], Winterthur: [54, 42, 0, 'n'], Zollikon: [44, 28, 40, 'n'], Baden: [56, 40, 0, 'n'], Dietikon: [46, 30, 0, 'n'],
  'Langnau am Albis': [42, 15, 25, 'w'], 'Affoltern am Albis': [58, 28, 0, 'w'], 'Hausen am Albis': [62, 30, 0, 'w'], 'St. Gallen': [104, 82, 0, 'n'], elsewhere: [75, 48, 0, 'n'], mountains: [105, 75, 0, 's'], Albis: [50, 20, 25, 'w'],
};
const SOUTH = new Set(['Steinhausen', 'Hünenberg', 'Feusisberg', 'Lachen', 'Altendorf', 'Schübelbach', 'Reichenburg', 'Wangen SZ', 'Einsiedeln', 'Glarus Nord', 'Rapperswil-Jona', 'Uznach']);
const WEST = new Set(['Wettswil am Albis', 'Birmensdorf', 'Stallikon', 'Mettmenstetten', 'Obfelden', 'Bonstetten', 'Hedingen', 'Aesch', 'Berikon', 'Bremgarten', 'Wohlen']);
export const townOfName = (t) => TOWNS[t] || (SOUTH.has(t) ? [62, 38, 0, 's'] : WEST.has(t) ? [60, 30, 0, 'w'] : [58, 38, 0, 'n']);

export const OPEN = { poi_coop_kilchberg: [420, 1200, 6], poi_post_kilchberg: [420, 1200, 6], poi_bakery_dorf: [390, 1080, 7], poi_cafe_chez_fritz: [720, 1380, 7], poi_hallenbad_hochweid: [420, 1260, 7], poi_stockengut: [540, 1080, 6], poi_cf_meyer_haus: [600, 1020, 7] };      // from, to, last day of the week
// Which errands in Kilchberg a household with a car drives to, when it is not just round the corner. Canton of Zürich 2021 (statistik.info 2023/05): a little more
// than four stages a day for everybody, a good quarter of them by car, and most of all for shopping (70 % of the distance) and in leisure time.
const DRIVES = { shop_coop: 0.8, farm_shop: 0.75, appointment: 0.7, post: 0.5, office_visit: 0.45, gym: 0.7, swim: 0.7, yoga: 0.6, tennis: 0.7, football: 0.65, dance: 0.65, music: 0.5, sailing: 0.7, bathing: 0.4, friends: 0.6, dining: 0.5, lunch: 0.4, cafe: 0.3, bakery: 0.4, church: 0.45, choir: 0.55, cards: 0.45, play: 0.12 };
const SPORT = '@Hochweidstrasse 13', TABLES = ['poi_cafe_chez_fritz', '@Alte Landstrasse 98', '@Alte Landstrasse 140', '@Seestrasse 30', '@Bahnhofstrasse 15'];
const LAKE = ['poi_morfanlage', 'poi_navillepark', 'poi_sulzergut', 'poi_bendlikon_pier', 'poi_seebad'], PLAY = ['poi_schulhaus_brunnenmoos', 'poi_schulhaus_dorf', 'poi_morfanlage', 'poi_navillepark', 'poi_sulzergut', 'poi_fountain_kirche'];
const CARE = /^(nursery|school|holiday_club|after_school)$/, ALONG = /^(shop_coop|shop_out|sports|bakery|promenade_walk|dog_walk|evening_walk|short_walk|play|church|post|farm_shop|appointment|office_visit|friends|lunch|cafe|museum|city|bathing|relatives|hike|ski|swim|bring|fetch|school_run|school_fetch|football|music|dance|tennis)$/;
const HANDS_ON = /Medical|Dentist|Physio|Hairdresser|Optician|Osteopath|Pharmacist|Insurance|Fiduciary|Vet/;

const mix = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const unit = (a, b) => (hash(a, b) % 100003) / 100003;
/** At the weekend the Seebad is full, and some go to one of the two parks by the lake instead. */
const bathingPlace = (D, who) => { const f = D.weekend ? unit(who, D.n + 77) : 1; return f < 0.11 ? 'poi_sulzergut' : f < 0.24 ? 'poi_navillepark' : 'poi_seebad'; };

/** `where(place)` gives { x, y } in metres, or null for a place that is not in the diorama. `pop` is what residents.js opened, `corners` what net.strolls() found. */
export function createDays(pop, where, corners) {
  const { households, workers } = pop, spots = new Map();
  const at = (p) => { let q = spots.get(p); if (q === undefined) { if (spots.size > 20000) spots.clear(); spots.set(p, q = where(p)); } return q; };
  const metres = (a, b) => { const p = at(a), q = at(b); return p && q ? Math.hypot(p.x - q.x, p.y - q.y) * 1.32 : 700; };
  const offices = [...new Set([...workers, ...pop.citizens].filter((c) => c.job && c.job.at[0] === '~' && HANDS_ON.test(c.job.title)).map((c) => c.job.at))];
  const nurseries = [...new Set(pop.citizens.filter((c) => c.does === 'small' && c.school).map((c) => c.school.at))];
  /** Brothers and sisters go to the same nursery, the others to the nearest. */
  const nurseryOf = (h) => { const q = h.people.find((c) => c.does === 'small' && c.school); return q ? q.school.at : [...nurseries].sort((a, b) => metres(homeOf(h, 0), a) - metres(homeOf(h, 0), b))[0] || homeOf(h, 0); };
  corners = corners || [];
  /** Where one sits down for a while on a walk. */
  const rests = [...LAKE, 'poi_fountain_kirche', 'poi_fountain_cf_meyer', 'poi_stockengut', ...corners.filter((q) => q.seat).map((q) => q.place)];
  /** How many others are to be at a place outdoors at about that time. */
  const meeting = () => { const m = new Map(), key = (p, t) => `${p}|${Math.floor(t / 12)}`; return { add(p, t) { const k = key(p, t); m.set(k, (m.get(k) || 0) + 1); }, count: (p, t) => (m.get(key(p, t)) || 0) + 0.6 * ((m.get(key(p, t - 12)) || 0) + (m.get(key(p, t + 12)) || 0)) }; };
  const doorsteps = households.map((h) => homeOf(h, 0));
  const seats = households.filter((h) => h.kind !== 'care');
  /** Three families one sees often: of a like age, with children when one has some. */
  function friendsOf(h) {
    if (h.friends) return h.friends;
    const age = (q) => Math.max(...q.people.map((c) => c.age)), kids = (q) => q.people.some((c) => c.age < 13), mine = age(h);
    return (h.friends = seats.filter((q) => q !== h).map((q) => [Math.abs(age(q) - mine) + (kids(q) !== kids(h) ? 12 : 0) + 9 * unit(h.id, hash(q.id)), q]).sort((a, b) => a[0] - b[0]).slice(0, 4).map((x) => x[1]));
  }

  // ---- away from home for days ------------------------------------------------------------------------------------------------------------------
  /** The journey a household is on: { from, to, by, place }, or null. With school children only in the school holidays. */
  function journey(h, n) {
    if (h.kind === 'care') return null;
    const D = dayInfo(n), school = h.people.some((c) => c.does === 'primary' || c.does === 'kindergarten' || (c.does === 'secondary' && c.age < 18)), old = h.people.every((c) => c.age > 78);
    let a, z, id, chance, most, least;
    if (school) {
      const H = D.schoolHoliday;
      if (!H) return null;
      ({ from: a, to: z, id } = H);
      [chance, least, most] = { sports: [0.5, 6, 8], spring: [0.4, 5, 10], summer: [0.8, 9, 21], autumn: [0.45, 5, 9], christmas: [0.34, 4, 9] }[H.name];
    } else {
      const k = Math.floor((n + (hash(h.id, 5) % 14)) / 14);
      a = k * 14 - (hash(h.id, 5) % 14); z = a + 13; id = `free${k}`;
      [chance, least, most] = [(D.m === 7 || D.m === 8 ? 0.26 : 0.13) * (old ? 0.35 : 1), 3, 13];
    }
    if (unit(h.id, hash(id)) >= chance) return null;
    const len = Math.min(z - a + 1, least + Math.floor(unit(h.id, hash(id, 1)) * (most - least + 1))), start = a + Math.floor(unit(h.id, hash(id, 2)) * (z - a + 2 - len));
    if (n < start || n >= start + len) return null;
    return { from: start, to: start + len - 1, by: h.cars && unit(h.id, hash(id, 3)) < 0.6 ? 'car' : 'train', town: 'holidays' };
  }

  // ---- work ------------------------------------------------------------------------------------------------------------------------------------------
  const teaches = (j) => j.way === 'teach' && !/lecturer|Researcher|Librarian/.test(j.title);
  /** The turn somebody works on a day: { s, e, home }, minutes of that day, e beyond 1440 for a night. Null on a free day. */
  function turn(c, n) {
    const j = c.job, D = dayInfo(n);
    if (!j) return null;
    const r = unit(c.id, n * 3 + 1), week = D.week, late = (k) => Math.round((unit(c.id, n * 7 + k) - 0.4) * 22);
    if (c.outside && c.job.way !== 'shift' && unit(c.id, hash('holidays', Math.floor((n + hash(c.id) % 14) / 14))) < (D.m === 7 || D.m === 8 ? 0.2 : 0.09)) return null;      // on holiday
    if (r < 0.022 + (D.season === 'winter' ? 0.012 : 0)) return { ill: true };
    if (j.way === 'shift' || j.way === 'host' || j.way === 'shop7') {
      const days = Math.max(1, j.days | 0), first = hash(c.id, week) % 7;
      let on = false;
      for (let k = 0; k < days; k++) if ((first + Math.floor((k * 7) / days + (days === 5 ? k * 0 : 0))) % 7 === D.dow - 1) on = true;
      if (!on || (j.way !== 'shift' && D.holiday && D.d === 25 && D.m === 12)) return null;
      if (j.way === 'shop7') return { s: 555 + (hash(c.id) % 3) * 15, e: 1110 };
      if (j.way === 'host') return hash(c.id, week) % 3 ? { s: 1005 + (hash(c.id) % 3) * 15, e: 1400 } : { s: 570, e: 1050 };
      const turns = /nurse|doctor|care assistant|midwife|radiographer|train driver|flight|pilot/i.test(j.title) ? 5 : 4;      // who works at night
      const which = (hash(c.id) + week) % turns;                            // early, late, day, night turn, week about
      return which < 2 ? { s: 420, e: 945 } : which === 2 ? { s: 870, e: 1385 } : which === 3 ? { s: 495, e: 1020 } : { s: 1365, e: 1860 };
    }
    if (D.holiday || !String(j.days).includes(D.dow)) return null;
    if (c.does === 'apprentice' && String(j.school || '').includes(D.dow) && !D.schoolHoliday) return { s: 465, e: 1010, school: true };
    if (j.way === 'shift2') return (hash(c.id) + week) % 2 ? { s: 360, e: 855 } : { s: 840, e: 1335 };
    if (j.way === 'shop') return (hash(c.id, n) % 2 ? { s: 410, e: 940 } : { s: 660, e: 1215 });
    if (j.way === 'nursery') return hash(c.id, n) % 2 ? { s: 405, e: 930 } : { s: 540, e: 1095 };
    if (teaches(j)) { if (!D.lessons) return null; return { s: j.start, e: D.dow === 3 || D.dow === 5 ? Math.min(j.end, 760 + (hash(c.id, D.dow) % 5) * 20) : j.end }; }
    const s = j.start + late(1), e = j.end + late(2) - (D.dow === 5 ? 35 : 0);
    if (String(j.homeDays || '').includes(D.dow)) return { s, e, home: true };
    if (j.way === 'office' && !isHere(j.at) && r > 0.985) return { s: 540, e: 1200, trip: true };
    return { s, e };
  }

  // ---- a household -------------------------------------------------------------------------------------------------------------------------------------
  function family(h, D, done) {
    const r = mix(hash(h.id, D.n)), HOME = homeOf(h, D.n), trip = journey(h, D.n), P = h.people.map((c) => ({ c, B: [], from: 'home', note: null, cars: null }));
    const cars = Array.from({ length: h.cars }, () => []);
    const one = (list) => list[Math.floor(r() * list.length) % list.length];
    const near = (list, from = HOME) => { let b = list[0], bd = 1e9; for (const p of list) { const d = metres(from, p) * (0.6 + 0.9 * r()); if (d < bd) { bd = d; b = p; } } return b; };
    const foot = (a, b, p) => Math.max(2, metres(a, b) / (p && p.c.age > 78 ? 48 : p && p.c.age < 7 ? 62 : 76) + 1);
    const free = (p, a, z) => p.B.every((b) => b.e + (b.back || 0) <= a || b.s - (b.out || 0) >= z);
    /** One of several places: the nearer the likelier, everybody has their favourites, and where others go at that hour one goes less often. */
    /** The more are there at that hour already, the fewer still choose the place; when it is full, hardly anybody does. */
    const room = (n) => (n > 4 ? 0.02 : 1) / (1 + 2.5 * n);
    const choose = (list, t, from = HOME, far = 520) => {
      const w = list.map((p) => Math.exp(-metres(from, p) / far) * (0.25 + 1.5 * unit(h.id, hash(p))) * (LAKE.includes(p) ? 2 : 1) * room(done.meet.count(p, t)));
      let s = r() * w.reduce((a, b) => a + b, 0);
      for (let i = 0; i < list.length; i++) if ((s -= w[i]) < 0) return list[i];
      return list[0];
    };
    /** The hour at which somebody likes to do something: more often than not their usual one, else any. */
    const usual = (p, act, a, z) => a + (z - a) * (r() < 0.62 ? Math.max(0, Math.min(1, unit(p.c.id, hash(act)) + (r() - 0.5) * 0.24)) : r());
    /** A beginning between from and to at which all of them have time, near `wish` if there is one, or -1. */
    const slot = (who, from, to, len, out = 8, back = out, wish = null) => {
      const list = [];
      for (let s = Math.ceil(from / 5) * 5; s <= to - len; s += 5) if (who.every((p) => free(p, s - out - 4, s + len + back + 4))) list.push(s);
      if (!list.length) return -1;
      if (wish !== null) { const d = (s) => Math.abs(s - wish); list.sort((a, b) => d(a) - d(b) || a - b); if (d(list[0]) > 100) return -1; list.length = Math.min(list.length, 4); }
      return one(list) + Math.floor(r() * 5);                            // nobody leaves by the full five minutes
    };
    const shut = (D.m === 12 && D.d === 25) || (D.m === 1 && D.d === 1), closed = (p) => (OPEN[p] && D.dow > OPEN[p][2]) || (D.holiday && /coop|post|stockengut/.test(p)) || (shut && (/bakery|chez_fritz|hallenbad/.test(p) || TABLES.includes(p) || p === SPORT));
    const put = (who, b) => { for (const p of who) p.B.push(b); return b; };
    /** Something in Kilchberg: on foot unless it says otherwise. */
    const stay = (who, place, act, from, to, len, more = {}) => {
      if (closed(place) || who.some((p) => p.c.job && p.c.job.at === place && jobs.has(p))) return null;      // who works in the shop buys there after work
      if (OPEN[place] && !more.open && !/walk$/.test(act)) { from = Math.max(from, OPEN[place][0]); to = Math.min(to, OPEN[place][1]); }
      const out = Math.max(...who.map((p) => foot(HOME, place, p))), s = slot(who, from, to, len, out, out, more.wish ?? null);
      if (s < 0) return null;
      if (more.open) done.meet.add(place, s);
      return put(who, { s, e: s + len, at: place, act, by: 'walk', out, back: out, ...more });
    };
    /** Out on foot for some `min` minutes: past a few corners of the town and home by another way, `rest` minutes of it on a bench somewhere. No two walks are the same. */
    const round = (who, act, from, to, min, { rest = 0, wish = usual(who[0], act, from, Math.max(from, to - min)), by = 'walk', pram = false } = {}) => {
      if (!who.length || !corners.length) return null;
      const v = by === 'run' ? 160 : Math.min(...who.map((p) => (p.c.age > 78 ? 48 : p.c.age < 7 ? 62 : 76))), want = min * v;
      const seat = rest ? choose(rests, wish + min / 3, HOME, Math.max(180, want / 4.5)) : null, O = at(HOME), S = seat && { place: seat, ...at(seat) }, near_ = [];
      if (!O) return null;
      const gap = (p, q) => Math.hypot(p.x - q.x, p.y - q.y) * 1.32;
      for (const q of corners) { const d = gap(O, q); if (d > want * 0.1 && d < want * 0.52) near_.push(q); }
      if (!near_.length) return null;
      let via = null, best = 1e9, way = 0;
      for (let k = 0; k < 30; k++) {
        const list = [];
        for (let i = (want > 2600 ? 3 : want > 1100 ? 2 : 1) - (S ? 1 : 0) + (r() < 0.35 ? 1 : 0); i > 0; i--) list.push(one(near_));
        if (S) list.splice(Math.floor(r() * (list.length + 1)), 0, S);
        if (list.some((q, i) => list.findIndex((o) => o.place === q.place) < i)) continue;
        let l = gap(O, list[0]), cost = 0;
        for (let i = 1; i <= list.length; i++) { const d = gap(list[i - 1], list[i] || O); l += d; if (i < list.length && d < want * 0.12) cost += 0.2; }
        cost += Math.abs(l - want) / want;
        if (cost < best) cost += 0.12 * list.reduce((n, q) => n + done.meet.count(q.place, wish + min / 2), 0);
        if (cost < best) { best = cost; via = list; way = l; }
      }
      if (!via) return null;
      via = via.map((q) => q.place);
      const len = Math.round(way / v) + rest + 2, s = slot(who, from, to, len, 1, 3, wish);
      if (s < 0) return null;
      let t = s, cur = HOME;
      for (const p of via) { t += metres(cur, p) / v + (p === seat ? rest : 0); done.meet.add(p, t); cur = p; }
      return put(who, { s, e: s + len, at: 'round', via, rest: via.map((p) => (p === seat ? rest : 0)), act, by, out: 0, back: 0, open: true, pram });
    };
    /** Something out of the town; s and e are the time there. */
    const away = (who, town, act, s, e, by, more = {}) => {
      const T = townOfName(town), out = town === 'holidays' ? 0 : by === 'car' ? T[1] : by === 'bike' ? T[2] || T[1] : by === 'walk' ? T[2] * 2.2 : T[0];
      const b = { s, e, at: `off:${town}`, town, act, by, out, back: out, ...more };
      if (by === 'car') { const k = cars.findIndex((c) => c.every((q) => q.e + q.back + 5 <= s - out || q.s - q.out - 5 >= e + out)); if (k < 0) { b.by = 'train'; b.out = b.back = T[0]; } else { b.car = k; cars[k].push(b); } }
      return put(who, b);
    };
    const pt = (p) => { const by = p.c.job && p.c.job.by; return by === 'train' || by === 'bus' ? by : unit(h.id, 11) < 0.62 ? 'train' : 'bus'; };
    const adults = P.filter((p) => p.c.age >= 18), kids = P.filter((p) => p.c.age < 13), teens = P.filter((p) => p.c.age >= 13 && p.c.age < 18), small = P.filter((p) => p.c.age < 7);

    // ---- a journey: the whole family is away ----
    if (trip) {
      const s = trip.from === D.n ? 430 + Math.round(r() * 300) : 0, e = trip.to === D.n ? 840 + Math.round(r() * 360) : 1440;
      if (trip.by === 'car') cars[0].push({ s, e, out: 0, back: 0 });
      for (const p of P) { if (trip.from !== D.n) p.from = 'off:holidays'; p.B.push({ s, e, at: 'off:holidays', town: 'holidays', act: 'holidays', by: trip.by, car: trip.by === 'car' ? 0 : undefined, out: 0, back: trip.to === D.n ? 30 : 0 }); p.note = 'on holiday'; }
      if (trip.to !== D.n) { for (const p of P) finish(p); done.set(h.id, P); return; }
    }

    // ---- where the night ended: night work and long evenings ----
    for (const p of trip ? [] : adults) {
      const y = turn(p.c, D.n - 1);
      if (y && y.e > 1440) { p.B.push({ s: 0, e: y.e - 1440, at: placeOfWork(p.c), town: townOfWork(p.c), act: 'work', by: p.c.job.by, out: 0, back: isHere(p.c.job.at) ? foot(HOME, placeOfWork(p.c)) : townOfName(p.c.job.at)[0], night: true }); p.from = placeOfWork(p.c); p.B.push({ s: y.e - 1440 + 60, e: 840, at: 'home', act: 'asleep', out: 0, back: 0 }); }
    }

    // ---- work ----
    const jobs = new Map();
    for (const p of trip ? [] : adults.concat(teens)) {
      const c = p.c, w = turn(c, D.n);
      if (!w || !c.job) continue;
      if (w.ill) { p.note = 'ill'; p.B.push({ s: 0, e: 1440, at: 'home', act: 'ill', out: 0, back: 0 }); continue; }
      if (!free(p, w.s - 60, Math.min(1440, w.e))) continue;
      const place = placeOfWork(c), here = isHere(c.job.at) && !w.school;
      if (w.home || c.job.way === 'home' || place === HOME) { const noon = Math.max(w.s + 5, 700 + Math.floor(r() * 65)), on = noon + 40 + Math.floor(r() * 40); p.B.push({ s: w.s, e: noon, at: 'home', act: 'home_office', out: 0, back: 0 }, { s: on, e: Math.max(on + 10, w.e), at: 'home', act: 'home_office', out: 0, back: 0 }); p.atDesk = [noon, on]; continue; }
      if (c.job.at === 'rounds') { rounds(p, w); continue; }
      if (here) {
        const by = c.job.by, out = foot(HOME, place, p) * (by === 'bike' ? 0.45 : by === 'car' ? 0.5 : 1) + (by === 'car' ? 3 : 0), b = { s: w.s, e: Math.min(1440, w.e), at: place, act: 'work', by: by === 'bus' ? 'walk' : by, out, back: out };
        if (by === 'car') { const k = cars.findIndex((q) => q.every((x) => x.e + x.back + 5 <= b.s || x.s - x.out - 5 >= b.e)); if (k < 0) b.by = 'walk'; else { b.car = k; cars[k].push(b); } }
        if (w.e - w.s > 400 && w.s < 640 && w.e > 840 && b.by !== 'car') {                      // lunch: home when it is near, else something in the village
          const f = r(), noon = 700 + Math.round(r() * 60);
          if (out < 11 && f < 0.45) { put([p], { ...b, e: noon }); put([p], { ...b, s: noon + 65 }); jobs.set(p, [w.s, w.e, out]); continue; }
          if (f > 0.55) { const t = lunchAt(place, r, D); put([p], { ...b, e: noon }); put([p], { s: noon + foot(place, t), e: noon + 32, at: t, act: 'lunch', by: 'walk', out: 0, back: 0 }); put([p], { ...b, s: noon + 48 }); jobs.set(p, [w.s, w.e, out]); continue; }
        }
        put([p], b); jobs.set(p, [w.s, w.e, out]);
        continue;
      }
      const town = w.school ? 'Zürich' : w.trip ? one(['Basel', 'Bern', 'Luzern']) : c.job.at, by = w.trip || w.school ? 'train' : c.job.by, b = away([p], town, w.school ? 'school' : 'work', w.s, Math.min(1440, w.e), by === 'none' ? 'train' : by);
      jobs.set(p, [b.s - b.out, b.e + b.back, b.out]);
    }

    // ---- school ----
    const needs = [];                                                    // who has to be brought or fetched: { kid, t, place, there }
    for (const p of trip ? [] : P) {
      const c = p.c, S = c.school, z = unit(c.id, D.n);
      if (!S || p.B.some((b) => b.act === 'ill' || b.act === 'holidays')) continue;
      if (c.age < 19 && z < (D.season === 'winter' ? 0.045 : 0.022)) { p.note = 'ill'; p.B.push({ s: 0, e: 1440, at: 'home', act: 'ill', out: 0, back: 0 }); continue; }
      if (c.does === 'small') {
        if (!S.days.includes(D.dow) || D.holiday || (D.schoolHoliday && D.schoolHoliday.name === 'christmas')) continue;
        const s = 435 + Math.round(unit(c.id, 21) * 70), e = 1000 + Math.round(unit(c.id, 22) * 75);
        needs.push({ kid: p, s, e, at: S.at, act: 'nursery', bring: true, fetch: true });
      } else if (c.does === 'kindergarten' || c.does === 'primary') {
        const kg = c.does === 'kindergarten';
        if (S.kind === 'international') { if (D.lessons) needs.push({ kid: p, s: 505, e: 940, town: S.at, act: 'school', bring: true, fetch: true }); continue; }
        if (!D.lessons) {                                                // the holiday club for those who have nobody at home
          if (D.dow < 6 && !D.holiday && !D.off && !(D.schoolHoliday && D.schoolHoliday.name === 'christmas') && !adults.some((a) => !jobs.has(a)) && z > 0.35) needs.push({ kid: p, s: 480 + Math.round(z * 45), e: 1000 + Math.round(z * 50), at: '@Brunnenmoosstrasse 15', act: 'holiday_club', bring: c.age < 8, fetch: c.age < 8 });
          continue;
        }
        const care = (S.care || (kg && unit(c.id, 31) < 0.5 ? '124' : '')).includes(D.dow), pm = !kg && (D.dow === 1 || D.dow === 2 || D.dow === 4 || (D.dow === 5 && c.grade > 3)), long = !kg && c.grade > 4 ? 1005 : 905;
        const early = care && adults.every((a) => jobs.has(a) && jobs.get(a)[0] < 470), s = early ? 425 : 474 + Math.round(unit(c.id, D.n + 3) * 10) + (kg ? 14 : 0), last = care ? Math.max(pm ? long : 720, 960 + Math.round(unit(c.id, 32) * 9) * 12) : pm ? long : 721;
        const alone = c.age >= 8 || (c.age >= 6 && unit(c.id, 33) < 0.6);
        if (pm && !care) { needs.push({ kid: p, s, e: 721, at: S.at, act: 'school', bring: !alone, fetch: !alone }); needs.push({ kid: p, s: 806, e: long, at: S.at, act: 'school', bring: !alone, fetch: !alone }); } else needs.push({ kid: p, s, e: last, at: S.at, act: 'school', bring: !alone, fetch: !alone });
      } else if (c.does === 'secondary') {
        if (!D.lessons || (S.kind === 'gymnasium' && D.schoolHoliday)) continue;
        const half = S.kind === 'secondary' ? D.dow === 3 : hash(c.id, D.dow) % 5 === 0, by = S.kind === 'secondary' ? (h.bikes && unit(c.id, 41) < 0.55 && D.season !== 'winter' ? 'bike' : unit(c.id, 42) < 0.75 ? 'bus' : 'walk') : S.kind === 'international' ? 'bus' : metres(HOME, 'poi_bahnhof') < 900 + 500 * unit(c.id, 43) ? 'train' : 'bus';
        away([p], S.at, 'school', S.kind === 'secondary' ? 460 : 468, half ? 725 : 940 + (hash(c.id, D.dow + 9) % 4) * 20, by);
      } else if (c.does === 'student' && S.days.includes(D.dow) && !D.holiday && ((D.m >= 9 && D.n < dayInfo(D.n).n + 1 && !(D.m === 9 && D.d < 14) && !(D.m === 12 && D.d > 19)) || (D.m >= 2 && D.m < 6 && !(D.m === 2 && D.d < 20)))) {
        const s = 495 + Math.floor(z * 5) * 60;
        away([p], S.at, 'study', s, Math.min(1140, s + 240 + Math.round(unit(c.id, D.n + 5) * 260)), pt(p));
      }
    }
    escort(needs);

    /** Brings and fetches children: with somebody who has time, best on the way to work; brothers and sisters of one place together. */
    function escort(list) {
      const groups = new Map();
      for (const q of list) {
        const key = `${q.at || q.town}|${q.act === 'nursery' ? 'n' : Math.round(q.s / 25)}|${q.bring}`, g = groups.get(key);
        if (g) { g.push(q); g.forEach((x) => { x.s = Math.min(x.s, q.s); }); } else groups.set(key, [q]);
      }
      for (const g of groups.values()) {
        const q = g[0], who = g.map((x) => x.kid), place = q.at, far = !place;
        const s = Math.min(...g.map((x) => x.s)), out = far ? 0 : foot(HOME, place, who[0]);
        if (far) {                                                       // the international school: by car with a parent, else by bus
          const b = away(who, q.town, 'school', s, q.e, h.cars && adults.some((a) => free(a, s - 25, s + 25)) ? 'car' : 'bus');
          const a = b.by === 'car' && adults.find((x) => free(x, s - 25, s + 28)), a2 = b.by === 'car' && adults.find((x) => free(x, q.e - 25, q.e + 25));
          if (b.by === 'car') { cars[b.car].splice(cars[b.car].indexOf(b), 1); delete b.car; b.by = a ? 'car' : 'bus'; b.lift = !!a; b.bus = !a2; }
          if (a) away([a], q.town, 'school_run', s, s + 5, 'car');
          if (a2) away([a2], q.town, 'school_fetch', q.e - 6, q.e, 'car');
          continue;
        }
        for (const x of g) put([x.kid], { s, e: x.e, at: place, act: x.act, by: 'walk', out, back: out });
        const bringer = q.bring && pick(s - out - 2, s + 6, place, true), last = Math.max(...g.map((x) => x.e));
        if (bringer) lead(bringer, { s, e: s + 5, at: place, act: 'bring', by: 'walk', out, back: out });
        if (q.fetch) { const f = pick(last - out - 8, last + out, place, false); if (f) lead(f, { s: last - 4, e: last, at: place, act: 'fetch', by: 'walk', out, back: out }); }
      }
    }
    /** Who can go: somebody with time first, else the one whose work may begin a little later or end a little earlier. */
    function pick(a, z, place, morning) {
      const list = adults.filter((p) => !p.B.some((b) => b.act === 'ill'));
      const idle = list.filter((p) => free(p, a, z));
      if (idle.length) return idle.sort((p, q) => (jobs.has(p) ? 1 : 0) - (jobs.has(q) ? 1 : 0) || hash(p.c.id, D.n) - hash(q.c.id, D.n))[0];
      const bend = list.filter((p) => p.B.every((b) => (b.e + b.back <= a || b.s - b.out >= z) || (b.act === 'work' && !b.night && (morning ? b.s - b.out > a - 75 && b.s < z + 90 : b.e + b.back < z + 110 && b.e > a - 120)) || b.act === 'home_office'));
      return bend.sort((p, q) => hash(p.c.id, D.n) - hash(q.c.id, D.n))[0] || null;
    }
    function lead(p, b) {
      for (const w of p.B) if (w.act === 'work' && !(w.e + w.back <= b.s - b.out || w.s - w.out >= b.e + b.back)) { if (Math.abs(w.s - b.s) < Math.abs(w.e - b.s)) { p.B[p.B.indexOf(w)] = { ...w, s: Math.max(w.s, b.e + w.out + 3) }; } else p.B[p.B.indexOf(w)] = { ...w, e: Math.min(w.e, b.s - w.back - 3) }; }
      p.B = p.B.filter((w) => w.e > w.s);
      p.B.push(b);
    }
    /** Cleaners, gardeners, nurses: from house to house. */
    function rounds(p, w) {
      const c = p.c, many = /nurse/.test(c.job.title) ? 7 : /Cleaner|carer/.test(c.job.title) ? 3 : 4, len = Math.max(20, (w.e - w.s - many * 12) / many);
      let s = w.s, last = c.outside ? null : HOME;
      const base = hash(c.id, c.job.title === 'Community nurse' ? 1 : D.dow);
      for (let k = 0; k < many; k++) {
        const place = doorsteps[hash(base, k) % doorsteps.length], b = { s: Math.round(s), e: Math.round(s + len), at: place, act: 'visit_work', by: c.job.by === 'car' ? 'car' : c.job.by === 'bike' ? 'bike' : 'walk', out: 8, back: 8 };
        if (c.job.by === 'car' && h.cars) b.car = 0;
        put([p], b); s += len + 12; last = place;
      }
      jobs.set(p, [w.s, w.e, 8]);
      return last;
    }

    // ---- everything else, for those who are here ----
    if (!trip || trip.to === D.n) {
      const here = P.filter((p) => !p.note || p.note === 'on holiday'), big = here.filter((p) => p.c.age >= 18), lazy = (p) => !jobs.has(p) && !p.atDesk;
      const from = trip ? P[0].B[0].e + 30 : 0, wake = (p) => Math.max(from, D.weekend ? 510 : p.c.age > 64 ? 450 : 400);
      const plays = D.season === 'winter' ? Math.min(1000, D.dusk + 15) : Math.min(1175, D.dusk), couple = big.filter((p) => p.c.age >= 25).slice(0, 2), together = couple.length === 2;

      // a day out: mountains, snow, the Albis, relatives
      let gone = false;
      if (D.weekend && !trip && big.length && here.length === P.length) {
        const like = (x) => couple.some((p) => p.c.likes.includes(x)), snow = D.season === 'winter' && (D.m < 3 ? 1 : D.d > 18), chance = (like('ski') && snow ? 0.16 : 0) + (like('hike') && !snow ? 0.15 : 0.03) + 0.07;
        const who = P.filter((p) => p.c.age < 16 || (p.c.age >= 18 && couple.includes(p)));
        if (r() < chance && who.length && who.every((p) => free(p, 420, 1140))) {
          const s = 500 + Math.round(r() * 130) + (snow ? 0 : 25), e = 900 + Math.round(r() * 120), up = r(), f = who.some((p) => p.c.age > 82) ? 0.9 : up;
          away(who, f < 0.62 ? 'mountains' : f < 0.8 ? 'Albis' : 'elsewhere', snow && f < 0.62 && like('ski') ? 'ski' : f < 0.8 ? 'hike' : 'relatives', s + 40, e, h.cars && r() < 0.68 ? 'car' : 'train', { bag: 'rucksack' });
          gone = true;
        }
      }

      // the Schnällschte Chilchberger: children who race, with parents, brothers and sisters; from half past four, most until the medals
      if (D.race && !gone) {
        const kids = here.filter((p) => p.c.age >= 5 && p.c.age < 16); let went = false;
        if (kids.length && unit(h.id, D.n + 41) < 0.2) { const who = [...here.filter((p) => p.c.age > 1 && p.c.age < 16), ...couple], begins = 991 + Math.round(r() * 45), door = r() < 0.6 ? RACE[1] : RACE[0]; for (const [list, len] of [[who, 190], [who, 140], [[...kids, ...couple.slice(0, 1)], 170], [kids.filter((p) => p.c.age > 7), 170]]) if (list.length && stay(list, door, 'race', 990, 1228, len - Math.round(r() * 30), { wish: begins })) { went = true; break; } }
        if (!went) for (const p of here) if (r() < (p.c.age > 60 ? 0.035 : p.c.age > 8 && p.c.age < 16 ? 0.12 : 0.012)) stay([p], RACE[0], 'race', 1010, 1215, 60 + Math.round(r() * 50), { wish: 1030 + r() * 60 });
      }

      // the Dorffest: families in the afternoon, the young late, couples in the evening
      if (D.fest >= 0 && D.fest < 3 && !gone) {
        const go = [0.09, 0.14, 0.27][D.fest], door = [...FEST].sort((a, b) => metres(HOME, a) - metres(HOME, b))[0], begins = [1080, 1020, 780][D.fest], last = 1412;
        const visit = (who, a, z, len, wish) => { const list = who.filter((p) => p && p.c.age > 0); if (!list.length) return null; for (const l of [len, len * 0.6]) { const b = stay(list, door, 'festival', Math.max(a, begins + 4), z, Math.round(l), { wish: Math.max(wish, begins + 6) }); if (b) return b; } return null; };
        const young = here.filter((p) => p.c.age < 13), fest = new Set();
        if (young.length && r() < go * 1.5) { const who = [...young, ...couple.slice(0, r() < 0.6 ? 2 : 1)]; if (visit(who, 780, 1330, 100 + r() * 90, D.fest === 2 ? 800 + r() * 330 : 1080 + r() * 60)) who.forEach((p) => fest.add(p)); }
        else if (!young.length && couple.length && r() < go * (h.people.some((p) => p.age > 74) ? 0.55 : 1.1)) { if (visit(couple, 780, last, 90 + r() * 120, D.fest === 2 && r() < 0.35 ? 830 + r() * 160 : 1070 + r() * 170)) couple.forEach((p) => fest.add(p)); }
        for (const p of here) if (!fest.has(p) && p.c.age > 12 && p.c.age < 82 && r() < go * (p.c.age < 30 ? 1.9 : 0.3)) visit([p], 780, last, 110 + r() * 130, p.c.age < 30 ? 1130 + r() * 160 : 1050 + r() * 190);
      }

      // church, Sunday's bread
      if (D.off && !trip) for (const p of here) if (p.c.church && r() < 0.42) stay([p, ...here.filter((q) => q !== p && q.c.age < 12 && r() < 0.5 && small.length && adults[0] === p)], p.c.church, 'church', 570, 665, 64 + Math.floor(r() * 16));      // the service begins at ten; some come early, some with the last bell
      if (D.weekend && r() < 0.22) { const p = one(here.filter((q) => q.c.age > 8)); if (p) stay([p], 'poi_bakery_dorf', 'bakery', Math.max(from, 470), 640, 6); }

      // the dog: morning, noon when somebody is here, evening
      if (h.dog && !trip) {
        const list = here.filter((p) => p.c.age > 11 && p.c.age < 86), go = (k, a, z, len) => {      // every dog has its hours
          const wish = a + (z - a - len) * Math.max(0, Math.min(1, unit(h.id, 50 + k) + (r() - 0.5) * 0.3));
          for (const p of [...list].sort((x, y) => hash(x.c.id, D.n + a) - hash(y.c.id, D.n + a))) if (round([p], 'dog_walk', a, z, len, { rest: len > 32 && r() < 0.4 ? 5 : 0, wish })) return true;
          return false;
        };
        go(1, 360, 580, 15 + Math.round(r() * 20)) || go(1, 390, 640, 13); go(2, 680, 1000, 20 + Math.round(r() * r() * 55)); go(3, 1010, 1345, 14 + Math.round(r() * 18));
      }

      // children after school: play, clubs, friends
      for (const p of here.filter((q) => q.c.age >= 5 && q.c.age < 18)) {
        const c = p.c, like = (x) => c.likes.includes(x), day = (k, days) => days[hash(c.id, k) % days.length] === D.dow, alone = c.age > 8, mum = alone ? [] : [big.find((q) => free(q, 900, 1080))].filter(Boolean), who = [p, ...mum];
        if (like('football') && D.lessons && D.season !== 'winter' && (day(1, [2]) || day(2, [4]))) stay(who, 'poi_sportplatz_hochweid', 'football', 1030, 1150, 88);
        if (like('football') && D.dow === 6 && D.season !== 'winter' && r() < 0.6) stay(who, 'poi_sportplatz_hochweid', 'football', 560, 820, 100);
        if (like('tennis') && D.dow < 6 && D.m >= 4 && D.m <= 10 && day(3, [1, 2, 3, 4, 5])) stay(who, 'poi_tc_kilchberg', 'tennis', 960, 1130, 58);
        if (like('swim') && (day(4, [1, 3, 5, 6]))) stay(who, 'poi_hallenbad_hochweid', 'swim', 900, 1120, 60);
        if (like('music') && D.lessons && day(5, [1, 2, 3, 4, 5])) stay(alone ? [p] : who, c.age < 10 ? 'poi_schulhaus_dorf' : 'poi_schulhaus_alte_landstr', 'music', 910, 1090, 35);
        if (like('dance') && D.lessons && day(6, [2, 3, 4])) stay(who, SPORT, 'dance', 930, 1110, 55);
        if (like('scouts') && D.dow === 6 && !D.schoolHoliday && r() < 0.8) stay([p], 'poi_stockengut', 'scouts', 820, 1030, 172 + Math.floor(r() * 16), { open: true });
        if (c.age < 13 && !gone) {                                       // out to play, where the others are too
          const half = D.dow === 3 || D.weekend || !D.lessons, whole = D.weekend || !D.lessons, a = whole ? Math.max(from, 560) : half ? 800 : 925, z = Math.max(plays, 960), wish = whole && r() < 0.36 ? 575 + r() * 100 : usual(p, 'play', half ? 800 : 925, z - 40);
          if (r() < (half ? 0.62 : 0.42)) stay(who.length > 1 ? [...who, ...here.filter((q) => q.c.age < 5 && q !== p)] : who, choose(PLAY, wish, HOME, 380), 'play', a, z, Math.min(30 + Math.round(r() * 75), Math.max(30, plays - 930)), { open: true, wish });
          if (r() < 0.14) { const f = friendsOf(h).find((q) => q.people.some((k) => k.age < 13)); if (f) stay(alone ? [p] : who, homeOf(f, D.n), 'friends', 840, 1110, 80 + Math.round(r() * 40)); }
        } else if (c.age >= 13) {
          if (r() < (D.dow === 5 || D.dow === 6 ? 0.3 : 0.1)) { const free_ = D.weekend || !D.lessons, wish = usual(p, 'friends', free_ ? 840 : 990, 1230); stay([p], r() < 0.35 ? homeOf(one(friendsOf(h)), D.n) : choose([...LAKE, 'poi_fountain_kirche', 'poi_fountain_bahnhof', 'poi_schulhaus_brunnenmoos', 'poi_fountain_cf_meyer'], wish, HOME, 700), 'friends', free_ ? 840 : 990, 1310, 45 + Math.round(r() * 95), { open: true, wish }); }
          if (D.dow === 6 && r() < 0.28 && slot([p], 780, 1140, 180, 40) >= 0) away([p], 'Zürich', 'city', slot([p], 780, 1140, 180, 40), slot([p], 780, 1140, 180, 40) + 180, pt(p));
        }
      }
      // with the very small ones: out in the morning and in the afternoon
      const babies = here.filter((p) => p.c.age < 5);
      if (babies.length && !gone) for (const [a, z, q] of [[530, 720, 0.5], [840, Math.max(plays, 1000), 0.55]]) {
        const wish = usual(big[0] || babies[0], `out${a}`, a, z - 60), p = big.filter((x) => lazy(x) || a > 800 || D.weekend).find((x) => free(x, wish - 15, wish + 75)), kids2 = babies.filter((k) => free(k, wish - 15, wish + 75)), pram = kids2.some((k) => k.c.age < 3);
        if (!p || !kids2.length || r() >= q) continue;
        if (r() < (pram ? 0.6 : 0.2)) round([p, ...kids2], 'promenade_walk', a, z, 25 + Math.round(r() * 35), { rest: r() < 0.4 ? 8 : 0, wish, pram });
        else stay([p, ...kids2], choose(PLAY.concat('poi_seebad', 'poi_bendlikon_pier'), wish, HOME, 380), 'play', a, z, 35 + Math.round(r() * 45), { open: true, wish, pram });
      }

      // shopping for the whole house; the station and the supermarket are neighbours, so it is often done on the way home
      if (big.length && r() < (D.dow === 6 ? 0.62 : D.off ? 0 : 0.4) && !D.holiday) {
        const list = [...big].sort((a, b) => (lazy(b) ? 1 : 0) - (lazy(a) ? 1 : 0) || hash(a.c.id, D.n) - hash(b.c.id, D.n)), p = list[0], w = p.B.find((b) => b.act === 'work' && b.town && b.by !== 'car' && b.e + b.back > 960 && b.e + b.back < 1170);
        const byCar = h.cars && metres(HOME, 'poi_coop_kilchberg') > 900 && r() < 0.45 && D.dow === 6;
        if (w && !lazy(p) && r() < 0.6) put([p], { s: w.e + w.back - 4, e: w.e + w.back + 12, at: 'poi_coop_kilchberg', act: 'shop_coop', by: 'walk', out: 0, back: 14, bag: 'shopping' });
        else {
          const b = stay(D.dow === 6 && together && r() < 0.35 ? [p, couple.find((q) => q !== p) || p].filter((q, i, l) => l.indexOf(q) === i) : [p], 'poi_coop_kilchberg', 'shop_coop', Math.max(from, D.dow === 6 ? 500 : lazy(p) ? 510 : 1020), 1190, 20 + Math.round(r() * 14), { bag: 'shopping' });
          if (b && byCar) { const k = cars.findIndex((c) => c.every((x) => x.e + x.back + 5 <= b.s - b.out || x.s - x.out - 5 >= b.e + b.back)); if (k >= 0) { b.by = 'car'; b.car = k; cars[k].push(b); } }
        }
      }

      const out_ = (q) => q.B.some((b) => b.at !== 'home');              // one in six stays in all day
      for (const p of big) {
        const c = p.c, old = c.age > 64, like = (x) => c.likes.includes(x), off = lazy(p), care = h.kind === 'care', day = (k, days) => days[hash(c.id, k) % days.length] === D.dow;
        if (care) {                                                      // the old people's home: a short round when they feel like it, tea with others
          if (r() < 0.42) { if (r() < 0.6) stay([p], '@Stockenstrasse 122a', 'short_walk', 560, 1030, 15 + Math.round(r() * 30), { open: true }); else round([p], 'short_walk', 560, 1040, 12 + Math.round(r() * 14), { rest: r() < 0.5 ? 6 : 0 }); }
          continue;
        }
        if (gone && p.B.some((b) => b.town && b.s < 700 && b.e > 840)) continue;
        if (off && (!D.weekend || (D.off && D.dow === 6)) && !out_(p) && unit(c.id, D.n * 13 + 7) < (old ? 0.3 : 0.24)) continue;      // a day at home
        // sport and clubs
        if (like('run') && (day(11, D.weekend ? [6, 7] : [1, 2, 3, 4, 5]) || day(12, [1, 2, 3, 4, 5, 6, 7]))) { if (D.weekend || off || r() < 0.5) run(p, wake(p) - 25, D.weekend || off ? 660 : 470); else run(p, 1020, 1270); }
        if (like('gym') && (day(13, [1, 2, 3, 4, 5]) || day(14, [1, 3, 5, 6, 7]))) stay([p], SPORT, 'gym', off ? 540 : D.weekend ? 560 : 1020, off || D.weekend ? 760 : 1290, 65);
        if (like('swim') && day(15, [1, 2, 3, 4, 5, 6, 7])) stay([p], 'poi_hallenbad_hochweid', 'swim', off || D.weekend ? 480 : 1030, off || D.weekend ? 690 : 1255, 50);
        if (like('tennis') && D.m >= 4 && D.m <= 10 && day(16, [1, 2, 3, 4, 6, 7])) stay([p], 'poi_tc_kilchberg', 'tennis', off || D.weekend ? 540 : 1050, off || D.weekend ? 1080 : 1255, 75);
        if (like('football') && D.season !== 'winter' && (D.dow === 2 || D.dow === 4) && r() < 0.6) stay([p], 'poi_sportplatz_hochweid', 'football', 1150, 1290, 92);
        if (like('yoga') && day(17, [1, 2, 3, 4])) stay([p], SPORT, 'yoga', old || off ? 540 : 1075, old || off ? 700 : 1270, 62);
        if (like('dance') && D.dow === 4 && r() < 0.5) stay([p], SPORT, 'dance', 1130, 1290, 80);
        if (like('choir') && D.dow === 3 && !D.schoolHoliday) stay([p], 'poi_kirche', 'choir', 1180, 1300, 100);
        if (like('cards') && (D.dow === 2 || D.dow === 4) && old) stay([p], one(['poi_cafe_chez_fritz', '@Stockenstrasse 124']), 'cards', 835, 1010, 140);
        if (like('bike') && D.weekend && D.season !== 'winter' && r() < 0.35) { const s = slot([p], 470, 800, 110, 26); if (s > 0) away([p], 'Albis', 'bike_tour', s, s + 100, 'bike'); }
        if (like('lake') && D.m >= 6 && D.m <= 8) { if (r() < (D.weekend || off ? 0.42 : 0.25)) stay(D.weekend && kids.length && p === couple[0] ? [p, ...here.filter((q) => q.c.age < 13 && free(q, 780, 1080))] : [p], bathingPlace(D, p.c.id), 'bathing', D.weekend || off ? 600 : 1030, D.weekend || off ? 1190 : 1240, D.weekend || off ? 60 + Math.round(r() * 130) : 40 + Math.round(r() * 60), { open: true, warm: true }); }
        if (like('sail') && D.weekend && D.m > 4 && D.m < 10 && r() < 0.22) stay([p], 'poi_bendlikon_pier', 'sailing', 660, 1080, 210);

        // errands, the doctor, the hairdresser
        if (!D.off && off) {
          if (r() < (old ? 0.2 : 0.14) && offices.length) stay([p], offices[hash(c.id, Math.floor(r() * 5)) % offices.length], 'appointment', 510, 1040, 40);
          if (r() < 0.16) stay([p], 'poi_post_kilchberg', 'post', 540, 1080, 8);
          if (r() < 0.1) stay([p], 'poi_stockengut', 'farm_shop', 560, 1060, 12, { bag: 'shopping' });
          if (r() < 0.05) stay([p], 'poi_gemeindehaus', 'office_visit', 510, 690, 18);
        }
        // coffee, a meal, a walk
        if (off && r() < (old ? 0.2 : 0.13)) stay(together && old ? couple.filter((q) => free(q, 540, 680)) : [p], 'poi_bakery_dorf', 'cafe', Math.max(from, 540), 700, 45);
        if (old && r() < 0.05) stay(together ? couple.filter((q) => free(q, 700, 830)) : [p], near(TABLES), 'lunch', 705, 830, 70);
        // Some walk before breakfast, some after lunch, some when it gets dark; twenty minutes around the corner or two hours through half the town.
        const walks = like('walk') ? 0.5 : 0.18, first = !together || p === couple[0];
        if (first && r() < (off ? walks + 0.12 : D.weekend ? walks : walks * 0.35)) {
          const day_ = off || D.weekend, a = day_ ? (old ? 490 : D.weekend ? 540 : 510) : 1050, z = !day_ ? 1265 : r() < 0.16 ? 1300 : Math.max(1010, Math.min(1230, D.dusk + 35)), min = day_ ? 26 + Math.round(r() * (0.4 + 0.6 * r()) * (old ? 70 : 105)) : 18 + Math.round(r() * 30);
          const wish = usual(p, 'walk', a, z - min), can = (q) => free(q, wish - 10, wish + min + 15), who = !can(p) ? [p] : D.weekend && r() < 0.7 ? here.filter((q) => can(q) && (couple.includes(q) || q.c.age < 11)) : together && old ? couple.filter(can) : [p];
          const goal = r(), sunny = D.m > 4 && D.m < 10;                     // in the warm months one sits by the lake for an hour or two
          if (goal < (sunny ? 0.5 : 0.3)) stay(who, choose(sunny && r() < 0.7 ? LAKE : LAKE.concat('poi_fountain_kirche', 'poi_stockengut', 'poi_fountain_cf_meyer'), wish, HOME, 800), 'promenade_walk', a, z, 15 + Math.round(r() * (sunny && day_ ? 105 : 45)), { open: true, wish });      // to a place one likes and back
          else round(who, 'promenade_walk', a, z, min, { rest: min > 34 && goal < 0.62 ? 6 + Math.round(r() * 22) : 0, wish });
        }
        if (Array.isArray(p.atDesk) && r() < 0.4) round([p], 'promenade_walk', p.atDesk[0], p.atDesk[1], 14 + Math.round(r() * Math.max(0, Math.min(22, p.atDesk[1] - p.atDesk[0] - 26))));
        // to Zürich on a free day
        if (D.weekend && D.dow === 6 && first && r() < 0.22) { const who = together && r() < 0.7 ? couple : [p], s = slot(who, 640, 1130, 170, 38); if (s > 0) away(who, 'Zürich', 'city', s, s + 170, pt(p)); }
        if ((off || D.weekend) && like('museum') && r() < 0.06) { const s = slot([p], 640, 1080, 140, 38); if (s > 0) away([p], 'Zürich', 'museum', s, s + 140, pt(p)); }
        // the evening
        const last = D.dow === 5 || D.dow === 6 || (D.holiday && D.dow < 5), young = c.age < 35;
        if (first && r() < (last ? 0.14 : 0.045) * (like('dining') ? 1.5 : 0.8)) {
          const who = together ? couple.filter((q) => free(q, 1130, 1330)) : [p];
          if (who.length && (!small.length || r() < 0.3)) stay(who, near(TABLES), 'dining', 1105, 1370, 95 + Math.round(r() * 40));
        }
        if (first && r() < (last ? 0.1 : 0.045) && like('friends')) {
          const f = friendsOf(h).find((q) => done.has(q.id) && done.get(q.id).some((x) => x.c.age > 17 && x.B.every((b) => b.s - b.out > 1370 || b.e + b.back < 1120)));
          const who = small.length ? [p] : couple.length ? couple.filter((q) => free(q, 1130, 1380)) : [p];
          if (f && who.length) stay(who, homeOf(f, D.n), 'friends', 1120, 1410, 130 + Math.round(r() * 50));
        }
        if (r() < (last ? (young ? 0.24 : 0.08) : young ? 0.07 : 0.03) + (like('theatre') ? 0.05 : 0)) {
          const w = p.B.find((b) => b.at === 'off:Zürich' && b.e > 960 && b.act === 'work'), s = 1130 + Math.round(r() * 60), e = Math.min(1395, s + 110 + Math.round(r() * (last ? 150 : 90)));
          if (w && free({ B: p.B.filter((b) => b !== w) }, w.e, 1430)) { w.after = [like('theatre') && r() < 0.5 ? 'theatre' : 'city_evening', w.e]; w.e = e; } else if (free(p, s - 45, 1440)) away([p], 'Zürich', like('theatre') && r() < 0.5 ? 'theatre' : 'city_evening', s, e, pt(p));
        }
        if (D.season === 'summer' && first && !last && r() < 0.12) { const who = together ? couple.filter((q) => free(q, 1150, 1330)) : [p]; if (r() < 0.3) stay(who.length ? who : [p], choose(LAKE, 1230), 'evening_walk', 1110, 1330, 20 + Math.round(r() * 25), { open: true }); else round(who.length ? who : [p], 'evening_walk', 1090, 1335, 18 + Math.round(r() * 28), { rest: r() < 0.4 ? 10 : 0 }); }
      }

      // the car: the big shop, relatives, sport and the doctor in the towns around; and errands here that are not just round the corner
      const drivers = big.filter((p) => p.c.age < 85);
      if (h.cars && h.kind !== 'care' && drivers.length && !gone) {
        const idle = (s, e, out) => cars.findIndex((c) => c.every((x) => x.e + x.back + 5 <= s - out || x.s - x.out - 5 >= e + out));
        const drive = (who, towns, act, a, z, len, more = {}) => { const town = one(towns), out = townOfName(town)[1], s = who.length ? slot(who, Math.max(a, from + out), z, len, out) : -1; if (s >= 0 && idle(s, s + len, out) >= 0) away(who, town, act, s, s + len, 'car', more); };
        const p = [...drivers].sort((a, b) => (out_(b) ? 1 : 0) - (out_(a) ? 1 : 0) || (lazy(b) ? 1 : 0) - (lazy(a) ? 1 : 0) || hash(a.c.id, D.n + 5) - hash(b.c.id, D.n + 5))[0], day = lazy(p) || D.weekend, keen = (q) => (out_(q) ? 1.15 : 0.3);
        if (!D.off && r() < (D.dow === 6 ? 0.28 : 0.25) * keen(p)) drive([p], ['Adliswil', 'Adliswil', 'Thalwil', 'Zürich', 'Horgen'], 'shop_out', day ? 520 : 1050, D.dow === 6 ? 1120 : 1195, 35 + Math.round(r() * 40), { bag: 'shopping' });
        if (r() < (D.off ? 0.2 : D.dow === 6 ? 0.16 : 0.14) * keen(p)) {
          const all = D.weekend || D.off, who = all ? here.filter((q) => couple.includes(q) || q === p || q.c.age < 13) : [p];
          drive(who, ['Thalwil', 'Horgen', 'Adliswil', 'Zollikon', 'Küsnacht', 'Wädenswil', 'Zürich', 'elsewhere'], 'relatives', all ? 620 : day ? 820 : 1110, all ? 1230 : 1370, 100 + Math.round(r() * 80));
        }
        for (const q of drivers) {
          if (!D.off && lazy(q) && r() < 0.07 * keen(q)) drive([q], ['Zürich', 'Horgen', 'Thalwil', 'Adliswil'], 'appointment', 500, 1060, 45 + Math.round(r() * 30));
          if (r() < (D.off ? 0.03 : D.dow === 6 ? 0.05 : 0.09) * keen(q)) drive([q], ['Adliswil', 'Thalwil', 'Horgen', 'Zürich'], 'sports', lazy(q) || D.weekend ? 540 : 1070, lazy(q) || D.weekend ? 1080 : 1330, 75 + Math.round(r() * 30));
        }
        for (const b of new Set(here.flatMap((q) => q.B))) {
          if (b.by === 'run' || b.by === 'car' || b.by === 'bike' || b.after || !here.some((q) => drivers.includes(q) && q.B.includes(b))) continue;
          const wish = unit(h.id, hash(b.act, D.n * 1440 + Math.round(b.s)));
          if (/^(city_evening|theatre|museum|city)$/.test(b.act) && b.town === 'Zürich') {
            const out = townOfName(b.town)[1], k = idle(b.s, b.e, out);
            if (wish < (b.s > 1080 ? 0.4 : 0.25) && k >= 0) { b.by = 'car'; b.car = k; b.out = b.back = out; cars[k].push(b); }
          } else if (DRIVES[b.act] && b.by === 'walk' && b.out && !b.town) {
            const m = metres(HOME, b.at), k = m < 450 ? -1 : idle(b.s, b.e, Math.max(8, b.out));
            if (k >= 0 && wish < DRIVES[b.act] * (m < 800 ? 0.65 : m < 1200 ? 0.95 : 1.2)) { b.by = 'car'; b.car = k; cars[k].push(b); }
          }
        }
      }
    }

    /** Three to eight kilometres through the town, another way every time. */
    function run(p, a, z) { const min = 18 + Math.round(r() * (0.4 + 0.6 * r()) * 34); round([p], 'run', a, Math.max(z, a + min + 12), min, { by: 'run' }); }
    for (const p of P) finish(p);
    together_();
    if (small.length && (!trip || trip.to === D.n)) mind();

    function finish(p) { p.legs = ways(p, h, D, P); }
    /** A small one sets out with whoever goes the same way, not five minutes before. */
    function together_() {
      for (const p of small) p.legs.forEach((l, i) => {
        let best = null, bd = 2700;
        for (const q of P) if (q.c.age >= 13) for (const m of q.legs) if (m.from === l.from && m.to === l.to && Math.abs(m.t - l.t) < bd - (q.c.age < 18 ? 600 : 0)) { bd = Math.abs(m.t - l.t); best = m; }
        l.with = !!best;
        if (best && l.set === i) for (let k = i, by = best.t - l.t; k < p.legs.length; k++) { p.legs[k].t += by; if (p.legs[k].set !== i) break; }      // the whole round, not only its beginning
        if (best) { const a = i ? p.legs[i - 1].t + 1 : 0, z = i + 1 < p.legs.length ? p.legs[i + 1].t - 1 : 86399; l.t = Math.max(a, Math.min(z, best.t)); if (l.t !== best.t) l.with = false; }
      });
    }
    done.set(h.id, P);

    /** Nobody under seven stays at home alone, and nobody under five anywhere: they come along, or the outing is dropped, or work and care are arranged. */
    function mind() {
      const big = P.filter((p) => p.c.age >= 13), sick = (p) => p.B.some((b) => b.act === 'ill');
      const at = (p, m) => { let q = p.from; for (const l of p.legs) if (l.t <= m * 60) q = l.to; else break; return q; };
      const cared = (p, m) => p.B.some((b) => CARE.test(b.act) && m >= b.s - b.out - 6 && m <= b.e + b.back + 6);
      /** The first time a small one is on their own, as { kid, a, z, home }. */
      const alone = () => {
        for (const kid of small) {
          let a = -1;
          for (let m = 0; m <= 1440; m += 5) {
            const q = m < 1440 ? at(kid, m) : '', lost = m < 1440 && !cared(kid, m) && (q === 'home' || kid.c.age < 5) && !big.some((g) => at(g, m) === q);
            if (lost && a < 0) a = m;
            if (!lost && a >= 0) { if (m - a >= 15) return { kid, a, z: m, home: at(kid, a) === 'home' }; a = -1; }
          }
        }
        return null;
      };
      const drop = (b) => { for (const p of P) p.B = p.B.filter((x) => x !== b); for (const c of cars) if (c.includes(b)) c.splice(c.indexOf(b), 1); };
      const tried = new Set();
      /** A very small one on the way without anybody: somebody brings or fetches them, else they stay at home. */
      const strays = () => {
        for (const kid of small) if (kid.c.age < 5) for (const l of kid.legs) if (!l.with) {
          const going = l.to !== 'home', b = kid.B.find((x) => (going ? x.at === l.to && Math.abs(x.s * 60 - l.t) < 5400 : x.at === l.from && Math.abs(x.e * 60 - l.t) < 5400));
          if (!b) continue;
          const key = `${kid.c.id}${b.at}${going}${b.act}`, q = adults.find((x) => !sick(x) && (going ? free(x, b.s - b.out - 8, b.s) : free(x, b.e, b.e + b.back + 4))) || adults.find((x) => !sick(x) && jobs.has(x));
          if (CARE.test(b.act) && q && !b.town && !tried.has(key)) { tried.add(key); lead(q, going ? { s: b.s, e: b.s + 5, at: b.at, act: 'bring', by: 'walk', out: b.out, back: b.out } : { s: b.e - 4, e: b.e, at: b.at, act: 'fetch', by: 'walk', out: b.out, back: b.out }); } else kid.B = kid.B.filter((x) => x !== b);
          return true;
        }
        return false;
      };
      for (let k = 0; k < 40; k++) {
        const w = alone();
        if (!w) { if (k < 34 && strays()) { for (const p of P) { p.B = p.B.filter((b) => b.e > b.s); finish(p); } together_(); continue; } return; }
        const { kid, a, z, home } = w;
        if (!home) { const q = at(kid, a), b = kid.B.find((x) => x.at === q && x.s - x.out < z + 5 && x.e + x.back > a - 5) || kid.B.find((x) => x.s - x.out < z && x.e + x.back > a); if (b) kid.B = kid.B.filter((x) => x !== b); else break; finish(kid); together_(); continue; }
        const grown = adults.filter((p) => !sick(p)), busy = (p) => p.B.filter((b) => b.at !== 'home' && b.s - b.out < z && b.e + b.back > a), duty = (b) => /work|study|school$/.test(b.act) || (b.act === 'lunch' && !b.out);
        const easy = (grown.length ? grown : big).map((p) => [p, busy(p)]).filter(([, l]) => l.length && !l.some(duty)).sort((x, y) => x[1].length - y[1].length)[0];
        if (easy && k < 32) {                                            // an outing: take the small one along, or stay in
          for (const b of easy[1]) {
            if (ALONG.test(b.act) && b.e < 1250 && free(kid, b.s - b.out, b.e + b.back) && k < 22) { for (const q of small) if (q === kid || (free(q, b.s - b.out, b.e + b.back) && q.c.age < 7)) if (!q.B.includes(b)) q.B.push(b); } else drop(b);
          }
        } else {
          const p = [...grown].sort((x, y) => (jobs.has(x) ? 1 : 0) - (jobs.has(y) ? 1 : 0) || (x.c.job ? x.c.job.load : 0) - (y.c.job ? y.c.job.load : 0))[0];
          if (!p) break;
          const desk = p.c.job && p.c.job.way === 'office' && unit(h.id, D.n + 77) < 0.4 && k < 18, S = kid.c.school, place = S && S.kind !== 'international' && isHere(S.at) ? S.at : nurseryOf(h), act = kid.c.does === 'small' ? 'nursery' : D.lessons ? 'after_school' : 'holiday_club', out = foot(HOME, place, kid), open_ = D.dow < 6 && !D.holiday && a > 380 && z < 1165;
          if (desk || !open_ || k > 17) {                                 // works from home, or takes the day off
            const mine = p.B.filter((b) => duty(b) || (k > 28 && b.at !== 'home'));
            for (const b of mine) drop(b);
            if (desk && mine.length) { p.B.push({ s: mine[0].s, e: 725, at: 'home', act: 'home_office', out: 0, back: 0 }, { s: 790, e: 1010, at: 'home', act: 'home_office', out: 0, back: 0 }); p.atDesk = true; }
            p.B = p.B.filter((b) => !/bring|fetch/.test(b.act) || !big.some((q) => q !== p && q.B.includes(b)));
            if (!mine.length && k > 32) break;
          } else {                                                       // the nursery, or longer there
            const near_ = kid.B.find((b) => CARE.test(b.act) && !b.town && Math.abs(b.s - z) < 70), prev = kid.B.find((b) => CARE.test(b.act) && !b.town && Math.abs(b.e - a) < 70);
            const s = prev ? prev.s : a - 2, e = near_ ? near_.s : z + out + 4;
            if (prev) { for (const q of P) for (const b of q.B) if (b.act === 'fetch' && b.at === prev.at && Math.abs(b.e - prev.e) < 15) q.B = q.B.filter((x) => x !== b); kid.B = kid.B.filter((b) => b !== prev); kid.B.push({ ...prev, e: near_ ? near_.s - 8 : e }); } else {
              kid.B = kid.B.filter((b) => b === near_ || b.e + b.back <= s - out || b.s - b.out >= e + out);
              kid.B.push({ s, e: near_ ? near_.s - 8 : e, at: place, act, by: 'walk', out, back: out });
              const q = grown.find((x) => free(x, s - out - 8, s - out)) || p;
              lead(q, { s, e: s + 5, at: place, act: 'bring', by: 'walk', out, back: out });
            }
            if (!near_) { const at_ = prev ? prev.at : place, o = foot(HOME, at_, kid), q = grown.map((x) => [x, Math.max(0, ...x.B.filter((b) => duty(b) && b.s < e).map((b) => b.e + b.back))]).sort((x, y) => x[1] - y[1])[0][0]; lead(q, { s: e - 4, e, at: at_, act: 'fetch', by: 'walk', out: o, back: o }); }
          }
        }
        for (const p of P) { p.B = p.B.filter((b) => b.e > b.s); finish(p); }
        together_();
      }
      // no way to arrange it: the small ones have a day at home, and one of the parents with them
      const p = [...adults].sort((x, y) => (sick(y) ? 1 : 0) - (sick(x) ? 1 : 0) || (jobs.has(x) ? 1 : 0) - (jobs.has(y) ? 1 : 0) || (x.c.job ? x.c.job.load : 0) - (y.c.job ? y.c.job.load : 0))[0];
      if (!p || !alone()) return;
      const theirs = new Set(small.flatMap((q) => q.B).filter((b) => CARE.test(b.act)).map((b) => b.at));
      for (const q of [p, ...small]) { for (const b of q.B.filter((b) => b.at !== 'home')) if (q === p) drop(b); q.B = q.B.filter((b) => b.at === 'home'); }
      for (const q of P) { q.B = q.B.filter((b) => !(/^(bring|fetch|school_run|school_fetch)$/.test(b.act) && theirs.has(b.at)) && b.e > b.s); finish(q); }
      together_();
    }
  }

  function placeOfWork(c) { const a = c.job.at; return a === 'home' ? (c.outside ? `off:${c.town}` : homeOf(c.family, 0)) : isHere(a) ? a : `off:${a}`; }
  const townOfWork = (c) => (isHere(c.job.at) ? null : c.job.at);
  const lunchAt = (from, r, D) => { const list = ['poi_bakery_dorf', ...(D.dow < 7 && !D.holiday ? ['poi_coop_kilchberg'] : []), ...TABLES]; let b = list[0], bd = 1e9; for (const p of list) { const d = metres(from, p) * (0.7 + 0.8 * r()); if (d < bd) { bd = d; b = p; } } return b; };

  // ---- those who come in to work ------------------------------------------------------------------------------------------------------------------------------------
  function worker(c, D) {
    const w = turn(c, D.n), y = turn(c, D.n - 1), p = { c, B: [], from: `off:${c.town}`, note: null, outside: true }, by = c.job.by === 'none' ? 'train' : c.job.by, r = mix(hash(c.id, D.n));
    if (c.job.homeDays && String(c.job.homeDays).includes(D.dow)) { p.legs = []; return p; }
    if (y && !y.ill && y.e > 1440) { p.from = placeOfWork(c); p.B.push({ s: 0, e: y.e - 1440, at: p.from, act: 'work', by, out: 0, back: 0 }); }
    if (w && !w.ill) {
      const base = { town: c.town, by };
      if (c.job.at === 'rounds') {
        const many = /nurse/.test(c.job.title) ? 7 : /Cleaner|carer/.test(c.job.title) ? 3 : 4, len = Math.max(20, (w.e - w.s - many * 12) / many), key = hash(c.id, D.dow);
        for (let k = 0, s = w.s; k < many; k++, s += len + 12) p.B.push({ ...base, s: Math.round(s), e: Math.round(s + len), at: doorsteps[hash(key, k) % doorsteps.length], act: 'visit_work' });
      } else {
        const place = placeOfWork(c), b = { ...base, s: w.s, e: Math.min(1440, w.e), at: place, act: 'work' };
        if (w.e - w.s > 400 && w.s < 640 && w.e > 840 && r() < 0.4) {      // something to eat in the village, or a few steps in the sun
          const noon = 692 + Math.round(r() * 78), far = /Seestrasse 204|lindt/.test(place), sun = far && r() < (D.season === 'winter' ? 0.3 : 0.62), list = sun ? ['poi_seebad', 'poi_navillepark', 'poi_sulzergut', ...corners.filter((q) => metres(place, q.place) < 620).map((q) => q.place)] : noon > 716 ? ['@Seestrasse 30', 'poi_cafe_chez_fritz'] : ['@Seestrasse 30'];
          const t = far ? list[Math.floor((sun ? r() ** 1.8 : r()) * list.length)] : lunchAt(place, r, D), walk = metres(place, t) / 76 + 1, len = sun ? 6 + Math.round(r() * 16) : 20 + Math.round(r() * 18);
          p.B.push({ ...b, e: noon }, { s: noon + walk, e: noon + walk + len, at: t, act: 'lunch', by: 'walk', open: sun }, { ...b, s: noon + 2 * walk + len + 2 });
        } else p.B.push(b);
      }
      for (const b of p.B) { b.out = b.out ?? 0; b.back = b.back ?? 0; }
    }
    p.legs = ways(p, null, D);
    return p;
  }

  // ---- visitors of the day ---------------------------------------------------------------------------------------------------------------------------------------------
  const FROM = ['Zürich', 'Zürich', 'Zürich', 'Luzern', 'Bern', 'Basel', 'Winterthur', 'St. Gallen', 'Zug', 'Thalwil', 'elsewhere', 'elsewhere'], NEXT = ['Zürich', 'Zürich', 'Rüschlikon', 'Rüschlikon', 'Adliswil', 'Thalwil'];
  const LOOK = { coat: ['#0369a1', '#b91c1c', '#4d7c0f', '#7e22ce', '#0f766e', '#c2410c', '#334155', '#a16207', '#be185d', '#1d4ed8'], pants: ['#1e293b', '#334155', '#1e3a5f', '#44403c', '#292524'], hair: ['#3b2716', '#5c4028', '#1c1917', '#78350f', '#a16207', '#c9a25f', '#d6d3d1'] };
  /** 850,000 people a year come to the Lindt Home of Chocolate, some 490 a day at the scale of the town; and some come to see friends, a doctor or the lake. */
  function visitors(n) {
    const D = dayInfo(n), r = mix(hash('visitors', n)), out = [], one = (l) => l[Math.floor(r() * l.length) % l.length];
    let no = 0;
    const shut = (D.m === 12 && D.d === 25) || (D.m === 1 && D.d === 1), warm = D.m >= 6 && D.m <= 8;
    const party = (size, town, by, act, blocks) => {
      const key = `vis_${n}_${++no}`, group = [];
      for (let i = 0; i < size; i++) {
        const age = i > 1 ? 5 + Math.floor(r() * 12) : 24 + Math.floor(r() * 50), id = `${key}_${i}`, h = hash(id);
        const c = { id, visitor: true, name: 'Visitor', sex: h & 1 ? 'f' : 'm', age, ageGroup: age < 13 ? 'child' : age < 20 ? 'teen' : age < 65 ? 'adult' : 'senior', town, does: 'visitor', role: `Visitor from ${town === 'elsewhere' ? 'another town' : town}`, likes: [], home: { addr: null, neighborhood: town === 'elsewhere' ? 'another town' : town, uv: null, poiId: null },
          appearance: { coat: LOOK.coat[h % 10], pants: LOOK.pants[(h >>> 4) % 5], hair: age > 64 ? '#d6d3d1' : LOOK.hair[(h >>> 8) % 7], bag: h % 4 === 0 ? '#1e293b' : null, hat: null, dog: null } };
        const p = { c, B: blocks.map((b) => ({ out: 0, back: 0, by, act, town, ...b })), from: `off:${town}`, outside: true, key, by, note: null, car: by === 'car' && i === 0 };
        p.legs = ways(p, null, D);
        for (const l of p.legs) if (size > 1) { l.group = `${key}|${l.slot}`; l.lead = `${key}_0`; }
        group.push(p); out.push(p);
      }
      return group;
    };
    const size = () => { const f = r(); return f < 0.16 ? 1 : f < 0.62 ? 2 : f < 0.82 ? 3 : 4; }, way = (t, b, c) => { const f = r() * (t + b + c); return f < t ? 'train' : f < t + b ? 'bus' : 'car'; };
    if (!shut) {                                                         // chocolate; those who come by coach are not among them
      const most = 850000 / 365 / pop.scale * 0.86 * (D.weekend ? 1.5 : 0.8) * (D.m === 7 || D.m === 8 || D.m === 12 ? 1.18 : 0.94);
      for (let k = 0; k < most;) {
        const m = size(), s = 602 + Math.round((r() + r()) * 0.5 * 375), e = Math.min(1085, s + 65 + Math.round(r() * 60)), by = way(0.46, 0.17, 0.37), blocks = [{ s, e, at: 'poi_lindt_plaza' }];
        if (r() < 0.16 && e < 1030) { const at_ = one(['poi_seebad', 'poi_seebad', 'poi_navillepark', 'poi_sulzergut', 'poi_bendlikon_pier']), w = metres('poi_lindt_plaza', at_) / 70; blocks.push({ s: e + w, e: e + w + 12 + Math.round(r() * 25), at: at_, act: 'promenade_walk', by: 'walk', open: true }); }
        party(m, one(FROM), by, 'lindt', blocks); k += m;
      }
    }
    const home = households.filter((h) => h.kind !== 'care' && !journey(h, n)), family = Math.round(home.length * (D.holiday && (D.m === 12 || D.m === 4) ? 0.12 : D.weekend ? 0.05 : D.dow === 5 ? 0.02 : 0.009));
    for (let k = 0; k < family; k++) {
      const h = one(home), f = r(), [s, e] = D.weekend ? (f < 0.35 ? [705 + r() * 40, 880 + r() * 90] : f < 0.75 ? [840 + r() * 60, 1000 + r() * 80] : [1105 + r() * 50, 1310 + r() * 60]) : [1110 + r() * 45, 1300 + r() * 60];
      party(size(), one(FROM), way(0.28, 0.1, 0.62), 'visit', [{ s: Math.round(s), e: Math.round(e), at: homeOf(h, D.n) }]);
    }
    if (D.dow < 6 && !D.holiday) for (let k = 0; k < 24; k++) { const s = 490 + Math.round(r() * 500); party(1, one(NEXT), way(0.25, 0.3, 0.45), 'appointment', [{ s, e: s + 45, at: offices.length ? one(offices) : 'poi_gemeindehaus' }]); }
    for (let k = 0; k < (D.weekend ? 16 : 7); k++) { const s = 800 + Math.round(r() * 190); party(r() < 0.6 ? 1 : 2, one(NEXT), way(0.2, 0.45, 0.35), 'visit', [{ s, e: s + 70, at: r() < 0.7 ? 'poi_sanatorium' : '@Stockenstrasse 124' }]); }
    if (warm) for (let k = 0; k < (D.weekend ? 26 : 9); k++) { const s = 690 + Math.round(r() * 260); party(1 + Math.floor(r() * 3), one(NEXT), r() < 0.45 ? 'bike' : way(0.35, 0.5, 0.15), 'bathing', [{ s, e: s + 150, at: bathingPlace(D, `guests${k}`), open: true, warm: true }]); }
    if (D.race) for (let k = 0; k < 9; k++) { const s = 995 + Math.round(r() * 60); party(2 + Math.floor(r() * 3), one(NEXT), way(0.35, 0.4, 0.25), 'race', [{ s, e: s + 110 + Math.round(r() * 60), at: one(RACE) }]); }
    if (D.fest >= 0 && D.fest < 3) for (let k = 0; k < [12, 26, 48][D.fest]; k++) { const from = [1090, 1035, 795][D.fest], s = from + Math.round((D.fest === 2 && r() < 0.5 ? 0.4 : 1) * r() * (1290 - from)); party(size(), one(NEXT), way(0.35, 0.4, 0.25), 'festival', [{ s, e: Math.min(1405, s + 90 + Math.round(r() * 120)), at: one(FEST) }]); }
    if (D.weekend) for (let k = 0; k < 14; k++) { const s = 620 + Math.round(r() * Math.max(60, Math.min(420, D.dusk - 700))); const m = r() < 0.3 ? 1 : 2, a = one(rests), z = one(corners).place, k1 = s + 8 + Math.round(r() * 30), k2 = k1 + metres(a, z) / 72; party(m, one(NEXT), r() < 0.4 ? 'walk' : way(0.5, 0.4, 0.1), 'promenade_walk', a === z ? [{ s, e: k1, at: a, open: true }] : [{ s, e: k1, at: a, open: true }, { s: k2, e: k2 + 3 + Math.round(r() * 12), at: z, by: 'walk', open: true }]); }
    return out;
  }

  // ---- from what somebody has in mind to the ways they go --------------------------------------------------------------------------------------------------------------
  /** Minutes on foot, by bicycle or by car between two places of the town. */
  const ride = (a, b, by, c) => { const m = metres(a, b); return by === 'run' ? m / 160 + 1 : by === 'bike' ? m / 210 + 2 : by === 'car' ? m / 330 + 3 : m / (c.age > 78 ? 48 : c.age < 7 ? 62 : 76) + 1; };
  function ways(p, h, D, P = []) {
    const little = (b) => P.some((q) => q.c.age < 7 && q !== p && q.B.includes(b));
    /** Who goes together goes at the pace of the smallest. */
    const pace = (b) => P.reduce((m, q) => (q.c.age < 7 && q.c.age < m.age && q.B.includes(b) ? q.c : m), c);
    const c = p.c, HOME = p.outside ? null : homeOf(h, D.n), legs = [];
    const mine = c.visitor ? p.by : c.job ? (c.job.by === 'none' ? 'train' : c.job.by) : 'walk', who = h ? h.id : p.key || c.id;
    const real = (q) => (q === 'home' ? HOME : q), out = p.outside ? `off:${c.town}` : 'home';
    let cur = p.from, end = 0, car = null, last = null;
    const add = (t, to, act, by, b, more = {}) => {
      const a = b && b.open && !/^off/.test(to);
      const key = hash(`${who}|${to}|${by}`, Math.round(t / 6)), sec = Math.max(30, Math.min(86340, Math.round(t * 60 + (key % 50))));
      legs.push({ begin: b && to !== 'home' && act !== 'commute_home' ? Math.round(b.s * 60) : null, t: legs.length ? Math.max(sec, legs[legs.length - 1].t + 1) : sec, to, from: cur, act, by, end: Math.min(86400, Math.round((b ? b.e : 1440) * 60)), indoor: !a, open: !!(b && b.open), warm: !!(b && b.warm), roam: /walk$/.test(act), car: by === 'car' ? (b && b.car !== undefined ? b.car : car && car.k) ?? null : null, town: b && b.town ? b.town : null, slot: legs.length, bag: (b && b.bag) || null, pram: !!(b && b.pram), lift: !!(b && b.lift), set: null, after: (b && b.after) || null, ...more });
      cur = to;
    };
    /** Out of the town again, or home. */
    const leave = (b) => {
      if (cur === out) return;
      const off = cur.startsWith('off:');
      let by = last ? last.by : 'walk';
      if (p.outside) by = mine;
      else if (car) by = 'car'; else if (!off && by === 'car') by = 'walk';
      if (last && last.lift) by = last.bus ? 'bus' : 'car';
      const t = off ? end + (last && last.back ? Math.max(0, last.back - (by === 'car' || by === 'bike' ? 4 : by === 'walk' ? 14 : 9)) : 0) : end;
      add(t, out, p.outside ? 'commute_home' : 'home', by, b && !p.outside ? { e: b.s } : null, { town: p.outside ? c.town : off ? cur.slice(4) : null, k: car && car.k, lift: !!(last && last.lift && !last.bus) });
      end = t + (off ? 12 : ride(real(cur === out && legs.length ? legs[legs.length - 1].from : cur), HOME || 'poi_bahnhof', by, c)); car = null; last = null;
    };
    p.B.sort((a, b) => a.s - b.s || a.e - b.e);
    for (const b of p.B) {
      if (b.at === 'home') {                                             // the desk at home waits while one takes the children to school
        const q = p.B.find((x) => x.at !== 'home' && x.s >= b.s && x.s - (x.out || 0) < b.e);
        if (cur !== 'home') leave(b); end = Math.max(end, q ? Math.min(b.e, q.s - (q.out || 0)) : b.e); continue;
      }
      const off = b.at.startsWith('off:');
      if (b.at === cur && last && last.act !== b.act && /walk$/.test(b.act)) continue;      // the walk was there already
      if (b.at === cur && (p.outside || b.s - end <= (off ? 30 + 2 * (b.out || 0) : 40))) { end = Math.max(end, b.e); if (legs.length) { const l = legs[legs.length - 1]; l.end = Math.min(86400, end * 60); if (c.age < 13 && CARE.test(b.act)) l.act = b.act; } last = b.by === 'walk' && last ? { ...last, back: b.back } : b; continue; }
      if (b.via) {                                                       // a round, on foot or at a trot: one goes on a little before one is there, so nobody stops at the corners
        if (cur !== out) leave(b);
        const set = legs.length, say = hash(who, Math.round(b.s)), go = b.act === 'run' ? 160 : pace(b).age > 78 ? 48 : pace(b).age < 7 ? 62 : 76;
        let t = Math.max(b.s, end), from = HOME;
        b.via.forEach((q, k) => { add(t, q, b.act, b.by, b, { set, say }); t += (metres(from, q) / go) * 0.85 + b.rest[k]; from = q; });
        add(t, 'home', 'home', b.by, null, { dog: b.act === 'dog_walk' });
        end = Math.max(b.e, t + metres(from, HOME) / go); last = null;
        continue;
      }
      let by = b.by;
      const start = p.outside && cur.startsWith('off:');
      const need = () => (start ? (by === 'car' || by === 'bike' ? 4 : 9) + (at(b.at) ? 0 : 0) + (by === 'train' ? ride('poi_bahnhof', b.at, 'walk', c) : by === 'walk' ? 9 : 2) : off || (cur === out && b.out && by !== 'car') ? b.out || 0 : ride(real(cur), b.at, by, pace(b)));
      if (cur !== out && !p.outside && last && p.c.age > 12 && (little(b) || b.act === 'bring') !== (little(last) || last.act === 'fetch')) leave(b);      // the little ones are fetched at home, and brought back there
      if (cur !== out && c.age < 7 && last && CARE.test(last.act) && !P.some((q) => q.c.age > 12 && q.B.includes(b) && q.B.some((x) => x.act === 'fetch' && x.at === cur))) leave(b);      // with whoever fetched them
      if (cur.startsWith('off:') && !p.outside && last && last.at === cur && (last.act === 'holidays' || (c.age < 18 && (last.by === 'car' || last.lift)))) leave(b);      // from a journey, and from a parent's car, home first
      if (cur !== out && !p.outside) {                                   // straight on, or home first?
        const gap = b.s - need() - end, wants = by === 'car' && !(car && car.k === b.car);
        if (gap > 35 || wants) leave(b);
        else if (car) by = 'car'; else if (cur.startsWith('off:') && last) by = last.by === 'car' ? 'car' : 'walk';
      } else if (cur !== out && p.outside && by !== 'car' && b.act !== 'commute') by = mine === 'bike' && b.by === 'bike' ? 'bike' : 'walk';
      const from = cur, wasOff = from.startsWith('off:') && last, t = wasOff ? Math.max(end + Math.max(0, (last.back || 0) - 9), 0) : Math.max(b.s - need(), end);
      if (by === 'car' && b.car !== undefined && !car) car = { k: b.car };
      const lost = wasOff ? last.town : null, via = wasOff ? last.by : null;
      add(t, b.at, b.act, by, b, { ...(start ? { town: c.town } : {}), ...(lost ? { town: lost, back: via } : {}) });
      end = b.act === 'school_fetch' ? b.e : Math.max(b.e, t + (off ? b.out || 0 : 2)); legs[legs.length - 1].end = Math.min(86400, end * 60); last = b;
    }
    if (cur !== out && end < 1440) leave(null);
    return legs;
  }

  // ---- the whole town ---------------------------------------------------------------------------------------------------------------------------------------------------------
  const cache = new Map();
  /** All days of one date, in slices: a Map from the id of a person to { c, legs, from, note }. */
  function* build(n) {
    if (cache.has(n)) return cache.get(n);
    const D = dayInfo(n), done = Object.assign(new Map(), { meet: meeting() }), out = new Map();
    let k = 0;
    for (const h of households) { family(h, D, done); if (++k % 40 === 0) yield; }
    for (const h of households) {
      const P = done.get(h.id) || [];
      for (const p of P) out.set(p.c.id, p);
      if (P.length > 1) {                                                // who sets out at the same time to the same place goes together
        const same = new Map(), grown = P.filter((p) => p.c.age > 17), young = P.filter((p) => p.c.age < 18);
        for (const p of young) p.legs.forEach((l, i) => {                // in the car with whoever drives, at that moment
          if (l.by !== 'car' || l.lift) return;
          const m = grown.flatMap((q) => q.legs).filter((x) => x.by === 'car' && x.from === l.from && x.to === l.to).sort((a, b) => Math.abs(a.t - l.t) - Math.abs(b.t - l.t))[0];
          if (m && Math.abs(m.t - l.t) < 2700 && m.t > (i ? p.legs[i - 1].t : -1) && m.t < (i + 1 < p.legs.length ? p.legs[i + 1].t : 86400)) l.t = m.t;
        });
        for (const p of P) for (const l of p.legs) { const key = `${l.t}|${l.from}|${l.to}`; if (same.has(key)) same.get(key).push([p, l]); else same.set(key, [[p, l]]); }
        for (const [key, g] of same) if (g.length > 1) { g.sort((a, b) => b[0].c.age - a[0].c.age); const by = g[0][1].by; for (const [, l] of g) { l.group = `${h.id}|${key}`; l.lead = g[0][0].c.id; l.by = by; l.car = g[0][1].car; } }
        for (const p of young) for (const l of p.legs) if (l.by === 'car' && !l.group && !l.lift) { l.by = l.town || /^off:/.test(l.to + l.from) ? 'bus' : 'walk'; l.car = null; }      // the driver has other ways to go
      }
    }
    for (const c of workers) { out.set(c.id, worker(c, D)); if (++k % 120 === 0) yield; }
    if (cache.size > 2) cache.delete(cache.keys().next().value);
    cache.set(n, out);
    return out;
  }
  function plan(n) { const g = build(n); let q; do q = g.next(); while (!q.done); return q.value; }

  return { build, plan, visitors, forget: () => cache.clear(), journey, turn, friendsOf, metres };
}
