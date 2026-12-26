/**
 * What there is to tell about somebody, about a house or about the whole town at this moment: plain words and numbers, no HTML. The cards of the page
 * (js/ui/card.js) show it. Everything comes from the day the people really live in folk.js, nothing is made up here.
 */
import { townOfName } from './days.js?v=21.0';
import { isHere } from './residents.js?v=21.0';
import { dayInfo } from './calendar.js?v=21.0';

const DAY = 86400;
export const clockOf = (s) => { const t = (((Math.round(s) % DAY) + DAY) % DAY); return `${String(Math.floor(t / 3600)).padStart(2, '0')}:${String(Math.floor(t / 60) % 60).padStart(2, '0')}`; };
const FLOORS = ['ground floor', '1st floor', '2nd floor', '3rd floor'];
const LIKES = { run: 'running', gym: 'the gym', museum: 'museums', friends: 'seeing friends', ski: 'skiing', yoga: 'yoga', garden: 'the garden', walk: 'long walks', football: 'football', tennis: 'tennis', lake: 'swimming in the lake', swim: 'swimming', hike: 'hiking', bike: 'cycling', sail: 'sailing', choir: 'singing in the choir', cards: 'playing cards', music: 'music', dance: 'dancing', scouts: 'the scouts', theatre: 'the theatre', reading: 'reading', cooking: 'cooking', cinema: 'the cinema', church: 'the church', games: 'games', dining: 'eating out' };
const list = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const isOff = (p) => !!p && p.startsWith('off:');
const WEEKDAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], MONTHS = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const HOLIDAYS = { sport: 'sports holidays', spring: 'spring holidays', summer: 'summer holidays', autumn: 'autumn holidays', christmas: 'Christmas holidays' };
/** The four places a resident can be, in the order of the picture of the day. */
export const PARTS = [['off', 'Out of town'], ['busy', 'Work and school here'], ['out', 'Out and about'], ['home', 'At home']];

export function createStory({ folk, life, net, clock, placeName, ACT, uvOf }) {
  const nameOf = (me, place) => folk.nameOf(me, place);
  const live = (w) => !!w && !w.gone;
  const legOf = (me) => me.legs[me.leg] || me.now;
  const townName = (t) => (t === 'elsewhere' ? 'another town' : t === 'mountains' ? 'the mountains' : t === 'holidays' ? 'their holidays' : t === 'Albis' ? 'the Albis hills' : t);
  /** Where a stay is, in a few words; empty when the activity says it already. */
  function whereabouts(me, leg) {
    const to = leg.to;
    if (to === 'home') return '';
    if (isOff(to)) return to === 'off:holidays' ? '' : townName(to.slice(4));
    return to[0] === '@' ? to.slice(1) : placeName(to);
  }
  /** What somebody on foot is about: "At the post office" while they are still walking reads "On the way to the post office". */
  const AHEAD = { shop_coop: 'to Coop', bakery: 'to the bakery', visit_work: 'to a customer', friends: 'to friends', relatives: 'to relatives', tennis: 'to tennis', football: 'to football', swim: 'to the indoor pool', yoga: 'to a yoga class', dance: 'to a dance class', music: 'to a music lesson', scouts: 'to the scouts', choir: 'to choir practice', cards: 'to a game of cards', sailing: 'to the boat', visit: 'to a visit', city: 'to the city', city_evening: 'to an evening in the city', dining: 'to a meal', holidays: 'on holiday', commute_home: 'home', home: 'home', asleep: 'home', ill: 'home', bring: 'with the children', fetch: 'to fetch the children' };
  const heading = (act) => { const w = AHEAD[act] || (/^At /.test(ACT[act] || '') ? `to ${ACT[act].slice(3)}` : ''); return w === 'on holiday' ? 'Off on holiday' : w ? `On the way ${w}` : ''; };
  const BUSY = new Set(['work', 'visit_work', 'school', 'nursery', 'holiday_club', 'after_school', 'home_office', 'study']);

  // ---- somebody -------------------------------------------------------------------------------------------------------------------------------------
  /** Where somebody is and what they do: { text, state, away, part }. */
  function now(me) {
    const c = me.c, leg = legOf(me), sec = clock().sec, w = live(me.walker) ? me.walker : null;
    if (me.state === 'with' && me.with) { const n = now(me.with), pram = c.age < 3 && live(me.with.walker); return { ...n, text: `${pram ? 'In the pram' : 'Together'} with ${me.with.c.name.split(' ')[0]}: ${n.text.charAt(0).toLowerCase()}${n.text.slice(1)}` }; }
    if (me.ride) return { state: 'bus', part: 'out', text: `On bus ${me.ride.look && me.ride.look.line ? me.ride.look.line.spec.line : leg && leg.ride ? leg.ride.line : ''}${leg ? ` ${going(me, leg)}` : ''}`.replace('  ', ' ') };
    if (me.waits && leg && leg.ride) return { state: leg.ride.kind, part: 'off', text: `${leg.ride.kind === 'bus' ? `On bus ${leg.ride.line}` : `On the ${leg.ride.line}`}${leg.town ? ` from ${townName(leg.town)}` : ''}, here at ${clockOf(leg.ride.at)}` };
    if (me.state === 'driving' || (me.vehicle && me.vehicle.state !== 'gone')) { const bike = leg && leg.by === 'bike'; return { state: bike ? 'bike' : 'car', part: 'out', text: `${bike ? 'By bicycle' : 'By car'} ${leg ? going(me, leg) : ''}`.trim() }; }
    if (w) {
      const there = leg && me.place === leg.to && !isOff(leg.to), plain = (leg && ACT[leg.act]) || 'Out and about', label = !there && leg && (!w.label || w.label === plain) ? heading(leg.act) || plain : w.state === 'stay' ? (w.label || plain).replace(/^To (the )?(?=bus|S\d|IC|IR|RE)/, 'Waiting for $1') : w.label || plain;
      const to = w.to && !label.toLowerCase().includes(w.to.toLowerCase()) && w.to !== 'Kilchberg' && !/^To |^Waiting|^On the way (home|to (the (post office|bakery|town hall|caf|farm shop|indoor pool|Seebad|gym|boat)|church|Coop))/.test(label) ? w.to : '';
      return { state: w.state === 'stay' ? 'there' : 'walk', part: there && BUSY.has(leg.act) ? 'busy' : 'out', text: there ? `${label}${to && !/^(Car|Bus stop)/.test(to) ? `, ${to}` : ''}` : `${label}${to && !/home$/.test(label) ? `, ${/^On the way .*to /.test(label) ? '' : 'to '}${to}` : ''}` };
    }
    if (isOff(me.place)) {
      if (me.place === 'off:holidays') return { state: 'away', part: 'off', text: 'Away on holiday' };
      if (c.outside && !(leg && isOff(leg.to) && leg.act !== 'commute_home')) return { state: 'away', part: 'off', text: `In ${townName(c.town)}` };
      const act = leg && leg.to === me.place && leg.act !== 'home' ? ACT[leg.act] : null;
      return { state: 'away', part: 'off', text: act ? `${act}, ${townName(me.place.slice(4))}` : `In ${townName(me.place.slice(4))}` };
    }
    if (me.place !== 'home') { const act = leg && leg.to === me.place ? leg.act : 'work'; const at = whereabouts(me, { to: me.place }); return { state: 'inside', part: BUSY.has(act) ? 'busy' : 'out', text: `${ACT[act] || 'Indoors'}${at && !(ACT[act] || '').includes(at) ? `, ${at}` : ''}` }; }
    if (me.note === 'ill') return { state: 'home', part: 'home', text: 'Ill in bed at home' };
    if ((me.desk || []).some(([a, b]) => sec >= a * 60 && sec < b * 60)) return { state: 'home', part: 'home', text: 'Working from home' };
    const next = me.legs.find((l) => l.at > sec), bed = (c.age < 7 ? 19.7 : c.age < 13 ? 20.7 : c.age > 75 ? 22 : 22.6 + (me.h % 90) / 60) * 3600, up = Math.min(next ? next.at - 2400 : DAY, (c.age < 13 ? 6.8 : 6.6 + (me.h % 80) / 60) * 3600);
    return { state: 'home', part: 'home', text: sec > bed || sec < up ? 'Asleep at home' : 'At home' };
  }
  const going = (me, leg) => (leg.to === 'home' ? 'on the way home' : `to ${nameOf(me, leg.to)}`);

  /** How a way is made, with the train or bus it is planned for. */
  function how(me, leg) {
    if (leg.act === 'holidays') return leg.by === 'car' ? 'by car' : 'by train';
    if (leg.hop && !(leg.ride && leg.ride.kind === 'bus')) return `bus ${leg.hop.line} at ${clockOf(leg.hop.at)}${leg.ride ? `, ${leg.ride.line} at ${clockOf(leg.ride.at)}` : ''}`;
    if (leg.ride) return `${leg.ride.kind === 'bus' ? 'bus ' : ''}${leg.ride.line} ${isOff(leg.to) ? 'at' : 'here at'} ${clockOf(leg.ride.at)}`;
    return { walk: 'on foot', run: 'running', bike: 'by bicycle', car: 'by car', bus: 'by bus', train: 'by train' }[leg.by] || '';
  }
  /** The day as a list: { at, what, where, how, state: 'past' | 'now' | 'next', skipped }. */
  function plan(me) {
    const sec = clock().sec, rows = [];
    if (me.start && me.start !== 'home' && !me.c.visitor && !me.c.outside) rows.push({ s: 0, what: me.start === 'off:holidays' ? 'Away on holiday' : 'At work through the night', where: isOff(me.start) && me.start !== 'off:holidays' ? townName(me.start.slice(4)) : '', how: '', state: me.leg < 0 ? 'now' : 'past' });
    me.legs.forEach((leg, i) => {
      const state = i < me.leg ? 'past' : i === me.leg ? 'now' : 'next', inside = state !== 'past' && !(state === 'now' && me.place === leg.to) && folk.staysIn(me, leg), partner = leg.group ? folk.all.filter((q) => q !== me && q.c.family === me.c.family && q.legs.some((l) => l.group === leg.group)).map((q) => q.c.name.split(' ')[0]) : [];
      rows.push({ s: leg.at, what: leg.to === 'home' ? 'Home' : me.c.outside && leg.act === 'commute_home' ? `Back to ${townName(leg.to.slice(4))}` : ACT[leg.act] || 'Out and about', where: leg.act === 'commute_home' ? '' : whereabouts(me, leg), how: how(me, leg), company: partner.length && partner.length < 7 ? `with ${list(partner)}` : '', state, skipped: inside ? (leg.warm ? 'only if it gets warm' : 'only if the weather is kind') : '' });
    });
    for (const [a, b] of me.desk || []) rows.push({ s: a * 60, until: b * 60, what: 'Working from home', where: '', how: '', state: sec >= b * 60 ? 'past' : sec >= a * 60 ? 'now' : 'next' });
    rows.sort((a, b) => a.s - b.s);
    if (rows.some((r) => r.state === 'now' && r.until)) for (const r of rows) if (r.state === 'now' && !r.until) r.state = 'past';
    for (const r of rows) { r.at = r.s <= 0 ? '' : clockOf(r.s); r.until = r.until ? clockOf(r.until) : ''; r.where = r.where && r.what.includes(r.where) ? '' : r.where; }
    return rows;
  }

  function relation(c, o) {
    const h = c.family, f = o.sex === 'f', d = o.age - c.age;
    if (h.kind === 'flat share') return 'flatmate';
    if (h.kind === 'care') return 'neighbour';
    const grown = h.people.filter((q) => q.age >= 18), old = Math.max(...h.people.map((q) => q.age)), parent = (q) => q.age >= old - 16 && q.age >= 18 && (h.kind !== 'single parent' || q.age === old);
    if (parent(c) && parent(o) && grown.length > 1) return 'partner';
    if (parent(c) && !parent(o)) return f ? 'daughter' : 'son';
    if (!parent(c) && parent(o)) return f ? 'mother' : 'father';
    return Math.abs(d) < 25 ? (f ? 'sister' : 'brother') : 'family';
  }
  const kindOf = (h) => {
    const n = h.people.length, kids = h.people.filter((q) => q.age < 18).length;
    if (h.kind === 'care') return 'Room in the old people\'s home';
    if (n === 1) return 'Lives alone';
    if (h.kind === 'flat share') return `${n} flatmates`;
    if (!kids && n === 2 && h.kind === 'couple') return 'Couple';
    if (h.kind === 'single parent') return `Single parent${kids ? `, ${kids} child${kids > 1 ? 'ren' : ''}` : ''}`;
    return kids ? `Family, ${kids} child${kids > 1 ? 'ren' : ''}` : `Family of ${n}`;
  };

  function person(id) {
    const me = typeof id === 'object' ? id : folk.byId.get(String(id));
    if (!me) return null;
    const c = me.c, h = c.family, n = now(me), where = uvOf(me), first = c.name.split(' ')[0], facts = [];
    if (h) {
      const flat = h.kind === 'care' ? '' : `, ${FLOORS[h.floor] || `${h.floor}th floor`}${h.rooms < 10 ? `, ${h.rooms} room${h.rooms === 1 ? '' : 's'}` : ''}`;
      facts.push(['Home', `${h.addr}${flat}`]);
      if (c.job) facts.push(['Work', `${c.job.title}, ${c.job.at === 'home' ? 'at home' : c.job.at === 'rounds' ? 'from house to house' : c.job.at[0] === '@' ? c.job.at.slice(1) : isHere(c.job.at) ? placeName(c.job.at) : townName(c.job.at)}${c.job.load && c.job.load < 100 ? `, ${c.job.load} %` : ''}`]);
      else if (c.school && c.school.at) facts.push([c.does === 'small' ? 'Nursery' : 'School', isHere(c.school.at) ? (c.school.at[0] === '@' ? c.school.at.slice(1) : placeName(c.school.at)) : townName(c.school.at)]);
      const has = [...(h.cars ? [h.cars > 1 ? `${h.cars} cars` : 'a car'] : []), ...(h.bikes ? [h.bikes > 1 ? `${h.bikes} bicycles` : 'a bicycle'] : []), ...(h.dog ? ['a dog'] : [])];
      if (has.length) facts.push([h.people.length > 1 ? 'They have' : 'Has', list(has)]);
      if (c.pass) facts.push(['Travelcard', { ga: 'GA, all of Switzerland', regional: 'ZVV, the Zürich region', half: 'Half-fare card' }[c.pass]]);
      const likes = c.likes.map((l) => LIKES[l]).filter(Boolean).slice(0, 4);
      if (likes.length) facts.push(['Likes', list(likes)]);
    } else if (c.outside) facts.push(['Lives in', cap(townName(c.town))], ['Works at', c.job.at === 'rounds' ? 'house to house' : c.job.at[0] === '@' ? c.job.at.slice(1) : placeName(c.job.at)]);
    else if (c.visitor) facts.push(['Comes from', cap(townName(c.town))]);
    return {
      kind: 'person', id: c.id, title: c.visitor ? c.role : c.name, first, sub: c.visitor ? 'Here for the day' : `${c.age} · ${c.outside ? c.job.title : c.role}`, now: n.text, state: n.state, facts, plan: plan(me), note: me.note, look: c.appearance, age: c.age, inTown: !isOff(me.place) || me.state === 'driving' || live(me.walker) || !!me.ride,
      family: h && h.kind !== 'care' ? h.people.filter((q) => q.id !== c.id).sort((a, b) => b.age - a.age).map((q) => { const m = folk.byId.get(q.id); return { id: q.id, name: q.name, age: q.age, rel: relation(c, q), now: m ? now(m).text : '' }; }) : [],
      house: h ? h.addr : null, u: where.u, v: where.v,
    };
  }

  // ---- a house ------------------------------------------------------------------------------------------------------------------------------------------------
  let homes = null, homesOf = null, shops = null;
  function indexHomes() {
    if (homesOf === folk.pop) return;
    homesOf = folk.pop; homes = new Map(); shops = new Map();
    for (const h of folk.pop.households) { if (!homes.has(h.addr)) homes.set(h.addr, []); homes.get(h.addr).push(h); }
    for (const [poi, p] of Object.entries(net.places)) if (!poi.startsWith('poi_res_')) for (const k of (p.doors || []).slice(0, 2)) { const name = net.doors[k] && net.doors[k].name; if (name) { if (!shops.has(name)) shops.set(name, []); shops.get(name).push(poi); } }
  }
  function house(addr, more = {}) {
    indexHomes();
    const all = [addr, ...(more.also || [])], flats = all.flatMap((a) => homes.get(a) || []), pois = [...new Set(all.flatMap((a) => shops.get(a) || []))], at = new Set([`@${addr}`, ...all.map((a) => `@${a}`), ...pois]), crew = [], guests = [];
    for (const me of folk.all) {
      const j = me.c.job, lives = me.c.family && all.includes(me.c.family.addr), works = j && !lives && at.has(j.at), here = me.state === 'indoor' && at.has(me.place);
      if (works) crew.push({ id: me.c.id, name: me.c.name, title: j.title, here });
      else if (here && !lives) guests.push({ id: me.c.id, name: me.c.visitor ? me.c.role : me.c.name, now: now(me).text });
    }
    crew.sort((a, b) => (b.here ? 1 : 0) - (a.here ? 1 : 0));
    const people = flats.reduce((s, h) => s + h.people.length, 0), inside = flats.reduce((s, h) => s + h.people.filter((c) => { const m = folk.byId.get(c.id); return m && m.place === 'home' && !live(m.walker) && m.state === 'indoor'; }).length, 0);
    return {
      kind: 'house', id: addr, title: pois.length ? placeName(pois[0]) : addr || 'House', sub: [pois.length ? addr : '', all.length > 1 ? `also ${list(all.slice(1, 4).map((a) => a.replace(/^.* /, '')))}${all.length > 4 ? ' and others' : ''}` : '', more.nb || (flats[0] && flats[0].neighborhood) || ''].filter(Boolean).join(' · '),
      now: people ? `${inside ? (inside === people ? (people === 1 ? 'Somebody is' : 'Everybody is') : `${inside} of ${people} are`) : 'Nobody is'} at home` : crew.length ? `${crew.filter((q) => q.here).length || 'Nobody'} at work here now${guests.length ? `, ${guests.length} ${guests.length === 1 ? 'guest' : 'guests'}` : ''}` : guests.length ? `${guests.length} ${guests.length === 1 ? 'person' : 'people'} inside` : '',
      flats: flats.map((h) => ({ what: kindOf(h), door: all.length > 1 ? h.addr : '', floor: FLOORS[h.floor] || `${h.floor}th floor`, rooms: h.rooms, people: h.people.map((c) => { const m = folk.byId.get(c.id); return { id: c.id, name: c.name, age: c.age, now: m ? now(m).text : '' }; }) })),
      crew, guests, empty: !people && !crew.length && !guests.length, facts: more.facts || [],
    };
  }

  // ---- the whole town ------------------------------------------------------------------------------------------------------------------------------------------------
  /** How many residents are where, every ten minutes of the day, by their plans. */
  let day = null, dayOf = NaN, dayPop = null;
  function course() {
    if (dayOf === folk.today && dayPop === folk.pop && day) return day;
    dayOf = folk.today; dayPop = folk.pop;
    const N = 144, sum = { off: new Uint16Array(N + 1), busy: new Uint16Array(N + 1), out: new Uint16Array(N + 1), home: new Uint16Array(N + 1) };
    for (const me of folk.residents) {
      let place = me.start || 'home', act = place === 'home' ? 'home' : 'work', i = -1;
      for (let k = 0; k <= N; k++) {
        const s = k * 600;
        while (i + 1 < me.legs.length && me.legs[i + 1].at <= s) { i++; place = me.legs[i].to; act = me.legs[i].act; }
        sum[place === 'home' ? 'home' : isOff(place) ? 'off' : BUSY.has(act) ? 'busy' : 'out'][k]++;
      }
    }
    return (day = sum);
  }
  function town() {
    const { sec, n } = clock(), D = dayInfo(n), parts = { off: 0, busy: 0, out: 0, home: 0 }, by = { walk: 0, bike: 0, car: 0, bus: 0, train: 0 }, abroad = new Map();
    let ill = 0, away = 0, asleep = 0, desk = 0, staff = 0, guests = 0, dogs = 0;
    for (const me of folk.residents) {
      const q = now(me);
      parts[q.part]++; if (by[q.state] !== undefined) by[q.state]++;
      if (me.note === 'ill') ill++; if (me.place === 'off:holidays') away++; if (q.text === 'Asleep at home') asleep++; if (q.text === 'Working from home') desk++;
      if (q.part === 'off' && isOff(me.place) && me.place !== 'off:holidays') { const t = me.place.slice(4); abroad.set(t, (abroad.get(t) || 0) + 1); }
      if (live(me.walker) && me.look.hasDog) dogs++;
    }
    const there = (me) => !isOff(me.place) || live(me.walker) || (me.vehicle && me.vehicle.box) || !!me.ride;
    for (const me of folk.staff) if (there(me)) staff++;
    for (const me of folk.visitors) if (there(me)) guests++;
    const total = folk.residents.length, here = total - parts.off + staff + guests, facts = [];
    const top = [...abroad].filter(([t]) => t !== 'elsewhere').sort((a, b) => b[1] - a[1]).slice(0, 3);
    if (top.length) facts.push(['Out of town', list(top.map(([t, k]) => `${k} in ${townName(t)}`))]);
    const ways = [['walk', 'on foot'], ['bike', 'by bicycle'], ['car', 'by car'], ['bus', 'by bus'], ['train', 'by train']].filter(([k]) => by[k]).map(([k, t]) => `${by[k]} ${t}`);
    if (ways.length) facts.push(['On the way', list(ways)]);
    if (staff) facts.push(['Commuters', `${staff} here from other towns`]);
    if (guests) facts.push(['Visitors', String(guests)]);
    const quiet = [...(asleep ? [`${asleep} asleep`] : []), ...(desk ? [`${desk} working from home`] : []), ...(ill ? [`${ill} ill`] : []), ...(away ? [`${away} on holiday`] : []), ...(dogs ? [`${dogs} walking the dog`] : [])];
    if (quiet.length) facts.push(['Also', list(quiet)]);
    const label = D.holiday || (D.schoolHoliday && HOLIDAYS[D.schoolHoliday.name]) || '';
    return { kind: 'town', id: 'town', title: 'Kilchberg now', sub: `${WEEKDAYS[D.dow]}, ${D.d} ${MONTHS[D.m]}${label ? ` · ${label}` : ''}`, total, here, scale: folk.pop.scale || 1, parts, sec, course: course(), facts };
  }

  function find(q, most = 12) {
    const s = String(q || '').trim().toLowerCase(), out = [];
    if (!s) return out;
    const score = (c) => { const n = c.name.toLowerCase(); return n.startsWith(s) ? 0 : n.split(' ').some((x) => x.startsWith(s)) ? 1 : n.includes(s) ? 2 : c.home && c.home.addr && c.home.addr.toLowerCase().includes(s) ? 3 : (c.role || '').toLowerCase().includes(s) ? 4 : 9; };
    for (const me of folk.all) { if (me.c.visitor) continue; const k = score(me.c); if (k < 9) out.push([k, me]); }
    out.sort((a, b) => a[0] - b[0] || (a[1].c.name < b[1].c.name ? -1 : 1));
    return out.slice(0, most).map(([, me]) => ({ id: me.c.id, name: me.c.name, age: me.c.age, sub: me.c.outside ? `${me.c.job.title}, from ${townName(me.c.town)}` : me.c.role, now: now(me).text }));
  }
  /** Who sits in a bus. */
  function aboard(v) {
    if (!v) return [];
    const { sec } = clock(), line = v.look.line.spec.line, out = folk.riding.filter((me) => me.ride === v).map((me) => { const leg = legOf(me); return { id: me.c.id, name: me.c.visitor ? me.c.role : me.c.name, now: me.off ? `gets off at ${me.off.name}` : leg && isOff(leg.to) ? `to ${townName(leg.to.slice(4))}` : '' }; });
    for (const me of folk.all) {                                        // those who come from another town and are not here yet
      const leg = me.waits ? legOf(me) : me.legs[me.leg + 1], r = leg && leg.ride;
      if (!r || r.kind !== 'bus' || r.line !== line || !(me.state === 'offmap' || me.waits) || isOff(leg.to) || r.at < sec - 400 || r.at > sec + 1500) continue;
      if (v.halts.some((h) => h.st === r.st && Math.abs((((h.due || h.start || 0) % DAY) + DAY) % DAY - r.at) < 90)) out.push({ id: me.c.id, name: me.c.visitor ? me.c.role : me.c.name, now: `from ${townName(leg.town || me.place.slice(4))}, gets off at ${r.st.name}` });
    }
    return out;
  }

  return { now, person, house, town, find, aboard, plan, isHome: (addr) => { indexHomes(); return homes.has(addr) || shops.has(addr); } };
}
