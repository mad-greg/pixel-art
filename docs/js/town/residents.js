/**
 * Opens data/kilchberg_citizens.json: 2,000 invented residents in their households, and the people who come in to work. The file says who somebody is;
 * how they look is made up here from their number and their family, and what they do on a certain day in days.js.
 */
const COATS = ['#1e40af', '#334155', '#0f766e', '#7c2d12', '#4c1d95', '#3f6212', '#9f1239', '#1e293b', '#0369a1', '#475569', '#713f12', '#166534', '#831843', '#1d4ed8', '#374151', '#57534e', '#6d28d9', '#b45309', '#155e75', '#c53030', '#2f855a'];
const KIDS = ['#dc2626', '#2563eb', '#16a34a', '#d97706', '#9333ea', '#0891b2', '#db2777', '#ea580c'];
const PANTS = ['#1e293b', '#334155', '#0f172a', '#374151', '#44403c', '#1e3a5f', '#292524'];
const HAIR = ['#3b2716', '#5c4028', '#1c1917', '#78350f', '#a16207', '#92400e', '#c9a25f'];
const GREY = ['#d6d3d1', '#e5e7eb', '#9ca3af', '#a8a29e', '#cbd5e1'];
const BAGS = ['#78350f', '#1e293b', '#334155', '#92400e', '#44403c', '#0f766e'];
const DOGS = ['#a16207', '#78350f', '#d6d3d1', '#44403c', '#b45309'];

export function hash(a, b = 0) {
  let h = 2166136261 ^ b;
  if (typeof a === 'string') for (let i = 0; i < a.length; i++) h = Math.imul(h ^ a.charCodeAt(i), 16777619); else h = Math.imul(h ^ a, 16777619);
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
  return h >>> 0;
}

const NEAR = { Schwelle: 'schwelle', 'Mönchhof': 'moenchhof', Stocken: 'stocken', 'Im Breitloo': 'im_breitloo', 'Böndler': 'boendler', Schooren: 'schooren', Lebern: 'lebern', Bendlikon: 'bendlikon', Horn: 'horn' };
const WHO = { small: 'Small child', kindergarten: 'Goes to kindergarten', primary: 'Pupil', secondary: 'Pupil', apprentice: 'Apprentice', student: 'Student', retired: 'Retired', home: 'Not in paid work', seeking: 'Looking for work' };
const KIND = { small: 'kindergarten_kid', kindergarten: 'kindergarten_kid', primary: 'primarschule', secondary: 'sekundarschule', apprentice: 'apprentice', student: 'student', retired: 'retiree', home: 'parent_at_home', seeking: 'parent_at_home' };

/** 'Zürich', 'poi_coop_kilchberg', '@Seestrasse 204', '~Horn/7' (somewhere in Horn) or 'rounds': is it in Kilchberg? */
export const isHere = (at) => /^(@|~|poi_|rounds|home)/.test(at || '');
/** Nobody has a house or an address. A household belongs to a part of Kilchberg, and comes and goes at another place of it every day. */
export const homeOf = (h, n) => `~${h.neighborhood || 'Schwelle'}/${hash(h.id, n) % 99991}`;

/** What somebody is, in a few words. */
export function roleOf(c) {
  const j = c.job;
  if (c.does === 'primary') return `Pupil, year ${c.grade}`;
  if (c.does === 'secondary') return c.school.kind === 'gymnasium' ? 'Pupil at a gymnasium in Zürich' : c.school.kind === 'secondary' ? 'Pupil at the secondary school in Rüschlikon' : `Pupil at the international school in ${c.school.at}`;
  if (c.does === 'student') return `Student in ${c.school.at}`;
  if (c.does === 'home' && c.family && c.family.people.some((q) => q.age < 16)) return 'At home with the children';
  if (!j) return c.age > 85 && c.family && c.family.kind === 'care' ? 'Lives in the old people\'s home' : WHO[c.does] || 'Resident';
  return isHere(j.at) || j.at === 'elsewhere' ? j.title : `${j.title} in ${j.at}`;
}

/** What somebody is called on the page. Nobody has a name, an age or a job there: they are invented, and nobody shall look for a neighbour among them. */
export const whoIs = (c) => (c.visitor ? c.role : c.outside ? `Worker from ${c.town === 'elsewhere' ? 'another town' : c.town}` : 'Kilchberg citizen');

/** Days on which the scenes of the sports grounds may pick somebody, in the form the scenes read. */
function habits(c) {
  const like = new Set(c.likes), work = c.job ? [c.job.start || 480, c.job.end || 1020] : [540, 720], out = [{ startMin: 0, endMin: work[0], activity: 'home', targetPoi: c.home.poiId }], end = [];
  out.push({ startMin: work[0], endMin: work[1], activity: c.job ? 'work' : c.school ? 'school' : 'home', targetPoi: c.job && c.job.at.startsWith('poi_') ? c.job.at : c.home.poiId });
  const go = (list, a, b, poi, activity = 'sports') => list.push({ startMin: a, endMin: b, activity, targetPoi: poi, transport: 'walk', indoor: false });
  if (like.has('football')) { go(out, 1110, 1200, 'poi_sportplatz_hochweid'); go(end, 840, 960, 'poi_sportplatz_hochweid'); }
  if (like.has('tennis')) { go(out, 1110, 1200, 'poi_tc_kilchberg'); go(end, 600, 720, 'poi_tc_kilchberg'); }
  if (like.has('lake')) go(end, 840, 960, 'poi_seebad');
  if (like.has('run')) go(end, 540, 620, 'poi_morfanlage');
  if (like.has('walk')) go(end, 960, 1050, 'poi_navillepark', 'promenade_walk');
  const last = out[out.length - 1].endMin;
  out.push({ startMin: last, endMin: 1439, activity: 'home', targetPoi: c.home.poiId });
  end.sort((a, b) => a.startMin - b.startMin);
  end.unshift({ startMin: 0, endMin: end.length ? end[0].startMin : 1439, activity: 'home', targetPoi: c.home.poiId });
  return [out, end];
}

/** From the file to people as the rest of the app knows them. A list that is one already stays as it is. */
export function openResidents(data) {
  if (!data || Array.isArray(data) || !Array.isArray(data.households)) return { citizens: Array.isArray(data) ? data : (data && data.citizens) || [], workers: [], households: [], scale: 1, note: '' };
  if (data.opened) return data.opened;
  // the people stay out of copies and JSON: each of them knows the household in turn
  const households = data.households.map((h) => Object.defineProperty({ ...h }, 'people', { value: [] }));
  const dress = (c, fam) => {
    const h = hash(c.id), f = hash(fam || c.id, 7), kid = c.age < 13, grey = c.age > 66 || (c.age > 52 && h % 5 < 2);
    c.ageGroup = c.age < 13 ? 'child' : c.age < 20 ? 'teen' : c.age < 65 ? 'adult' : 'senior';
    c.appearance = { coat: kid ? KIDS[h % 8] : COATS[h % COATS.length], pants: PANTS[(h >>> 5) % 7], hair: grey ? GREY[(h >>> 8) % 5] : HAIR[(kid ? f : h >>> 8) % 7], bag: c.does === 'primary' || c.does === 'secondary' ? KIDS[(h >>> 11) % 8] : c.job && h % 3 ? BAGS[(h >>> 11) % 6] : null, hat: null, dog: null, uniform: null };
    c.likes = c.likes || [];
    return c;
  };
  const citizens = data.citizens.map((p) => {
    const family = households[p.household], c = dress({ ...p }, family.id), quarter = NEAR[family.neighborhood];
    c.family = family; family.people.push(c);
    c.householdId = family.id;
    c.home = { neighborhood: family.neighborhood, poiId: quarter ? `poi_res_${quarter}` : 'poi_res_schwelle' };
    if (family.dog) c.appearance.dog = DOGS[hash(family.id, 3) % 5];
    c.mobility = { hasCar: family.cars > 0 && c.age >= 18, hasBike: family.bikes > 0, transitPass: c.pass || null };
    c.role = roleOf(c);
    c.archetype = c.job && c.does !== 'apprentice' ? (isHere(c.job.at) ? (c.job.way === 'home' ? 'remote_worker' : 'local_worker') : { train: 'rail_commuter', bus: 'bus_commuter', car: 'car_commuter' }[c.job.by] || 'commuter') : KIND[c.does];
    c.workplace = c.job ? { poiId: c.job.at.startsWith('poi_') ? c.job.at : null, label: c.job.at, offmap: !isHere(c.job.at) } : null;
    [c.routine, c.weekendRoutine] = habits(c);
    return c;
  });
  const workers = (data.workers || []).map((p) => {
    const c = dress({ ...p });
    c.role = c.job.title; c.outside = true; c.archetype = 'worker_from_outside';
    c.home = { neighborhood: c.town === 'elsewhere' ? 'another town' : c.town, poiId: null };
    return c;
  });
  const opened = { citizens, workers, households, scale: data.scale ? data.scale.oneFor : 1, note: data.note || '' };
  Object.defineProperty(data, 'opened', { value: opened, enumerable: false });
  return opened;
}
