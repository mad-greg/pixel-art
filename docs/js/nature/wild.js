/**
 * The animals of Kilchberg, each with a home of its own. They get hungry, rest, preen, sing for their patch, follow their group and
 * look out for what comes near: people, dogs, cats, birds of prey, boats and the church bells.
 *
 * It decides five times a second; what is drawn lies smoothly in between. Everything random comes from one seeded source, so a frozen
 * moment always looks the same.
 */
import { KIND, LAKE_Z } from './land.js?v=33.10';
import { FEET, LAND, SKY, WATER } from './species.js?v=33.10';

export const DT = 0.2;
const seeded = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const wrap = (a) => (a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** `places`: { church: {x, y, z}, farm: {x, y}, fold: {x, y}, home: { fox: {x, y}, … } } in metres. The first animal of a kind in `home` comes back to that place every day (a bird to its `seats`): the album sends people there. */
export function createWild(land, places) {
  let rnd = seeded(1), time = 0, steps = 0, w = 1, acc = 0, serial = 0;
  const all = [], voices = [], marks = [];                            // voices: calls to be heard; marks: rings and splashes on the water
  let env = null, bellWas = false;
  const between = (a, b) => a + (b - a) * rnd();
  const pick = (list) => list[Math.min(list.length - 1, Math.floor(rnd() * list.length))];

  // ---- what they notice ------------------------------------------------------------------------------------------------------------
  const G = 12, scare = new Map();
  const cellOf = (x, y) => Math.floor(x / G) * 8192 + Math.floor(y / G);
  function notice() {
    scare.clear();
    const put = (x, y, r, who) => { const k = cellOf(x, y); let l = scare.get(k); if (!l) scare.set(k, l = []); l.push({ x, y, r, who }); };
    for (const p of env.people) put(p.x, p.y, p.dog ? 1.7 : 1, null);
    for (const b of all) if (b.kind === 'feet' && b.alpha > 0.5 && (b.key === 'cat' || b.key === 'fox')) put(b.x, b.y, b.st === 'stalk' ? 0.45 : 1.2, b);
  }
  /** What stands within `shy` metres (a dog counts from farther away). */
  function threat(b, shy) {
    if (!shy) return null;
    const reach = shy * 1.7, a = Math.floor(b.x / G), c = Math.floor(b.y / G), n = Math.ceil(reach / G);
    for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
      for (const t of scare.get((a + i) * 8192 + c + j) || []) if (t.who !== b && Math.hypot(t.x - b.x, t.y - b.y) < shy * t.r) return t;
    }
    return null;
  }

  function say(b, sound, level = 1) {
    if (b.alpha < 0.3 && b.st !== 'roost' && !b.hush) return;
    voices.push({ id: b.id, sound, level, x: b.x, y: b.y, z: b.z, at: time });
    b.voiceAt = time;
    if (voices.length > 80) voices.shift();
  }
  const mark = (kind, x, y, size) => { marks.push({ kind, x, y, size, at: time }); if (marks.length > 60) marks.shift(); };

  // ---- on the water ----------------------------------------------------------------------------------------------------------------
  const wet = (x, y, lake = 3) => { const k = land.kindAt(x, y); return k >= 1 && k <= lake; };
  function waterSpot(b, x, y, r) {
    for (let i = 0; i < 12; i++) {
      const a = rnd() * 6.2832, d = Math.sqrt(rnd()) * r, px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
      if (b.sp.home.includes(land.kindAt(px, py))) return { x: px, y: py };
    }
    return { x: b.home.x, y: b.home.y };
  }
  function steer(b, tx, ty, speed, turn, dt) {
    const want = Math.atan2(ty - b.y, tx - b.x), off = wrap(want - b.a);
    b.a = wrap(b.a + clamp(off, -turn * dt, turn * dt));
    b.v += clamp(speed - b.v, -1.6 * dt, 0.9 * dt);
    return Math.abs(off);
  }
  function onWater(b, dt) {
    const sp = b.sp, night = env.light < 0.12;
    b.t -= dt;
    if (b.st === 'fly') { fly(b, dt); return; }
    if (b.parent) {                                                    // the young swim in line behind their mother
      const p = b.parent, back = 0.9 * sp.size + 0.55 + b.slot * 0.62, tx = p.x - Math.cos(p.a) * back + Math.sin(b.slot * 2.4 + time * 0.4) * 0.16, ty = p.y - Math.sin(p.a) * back + Math.cos(b.slot * 1.7 + time * 0.3) * 0.16;
      const d = Math.hypot(tx - b.x, ty - b.y);
      if (d > 14) { b.x = b.x0 = tx; b.y = b.y0 = ty; }
      steer(b, tx, ty, Math.min(1.5, d * 0.9), 4, dt);
      b.x += Math.cos(b.a) * b.v * dt; b.y += Math.sin(b.a) * b.v * dt;
      b.alpha = p.alpha; b.st = p.st === 'rest' ? 'rest' : 'swim';
      return;
    }
    // whatever comes too near: boats first
    let away = null, near = 1e9;
    for (const s of env.boats) {
      const d = Math.hypot(b.x - s.x, b.y - s.y) - s.r;
      if (d < 16 + (s.v || 0) * 2 && d < near) { near = d; away = s; }
    }
    if (!away && sp.shy) { const t = threat(b, sp.shy); if (t) { away = t; near = 5; } }
    if (away) {
      if (sp.fly && near < 7 && (away.v || 0) > 2.5 && rnd() < 0.5) { lift(b, waterSpot(b, b.home.x, b.home.y, 160)); return; }
      const a = Math.atan2(b.y - away.y, b.x - away.x);
      b.st = 'swim'; b.t = 3; b.goal = { x: b.x + Math.cos(a) * 14, y: b.y + Math.sin(a) * 14 }; b.hurry = 2.4;
      if (b.under) b.under = 0;
    }
    if (b.t <= 0) {
      const lead = b.lead, r = rnd();
      b.hurry = 0;
      if (night) { b.st = 'rest'; b.t = between(20, 60); } else if (b.st === 'swim' && r < 0.42) { b.st = 'feed'; b.t = sp.feed === 'dive' ? between(16, 50) : between(8, 24); b.next = between(0.5, 2); } else if (b.st === 'swim' && r < 0.55) { b.st = 'preen'; b.t = between(6, 16); } else if (b.st === 'swim' && r < 0.66 && !b.young) { b.st = 'rest'; b.t = between(12, 40); } else if (sp.fly && !b.young && r > 0.985 - 0.01 * (sp.call ? 1 : 0)) {
        lift(b, waterSpot(b, pick([b.home, b]).x, b.home.y, 260));
        return;
      } else {
        b.st = 'swim'; b.t = between(9, 26);
        const fed = sp.bold && env.shore.length && rnd() < sp.bold * 0.75 ? env.shore.reduce((q, p) => (!q || Math.hypot(p.x - b.x, p.y - b.y) < Math.hypot(q.x - b.x, q.y - b.y) ? p : q), null) : null;
        if (fed && Math.hypot(fed.x - b.x, fed.y - b.y) < 70) { b.goal = { x: fed.wx + between(-4, 4), y: fed.wy + between(-4, 4) }; b.hurry = 1.5; b.begs = time + 25; } else b.goal = lead && lead.st !== 'fly' ? { x: lead.x + between(-6, 6), y: lead.y + between(-6, 6) } : waterSpot(b, b.home.x, b.home.y, 55);
      }
      if (sp.call && b.st === 'swim' && rnd() < (b.begs > time ? 0.9 : 0.35)) say(b, sp.call, b.begs > time ? 1 : 0.8);
    }
    if (b.lead && b.lead.st === 'fly' && b.lead.fresh > time - 1.5 && b.st !== 'fly' && sp.fly) { lift(b, { x: b.lead.to.x + between(-7, 7), y: b.lead.to.y + between(-7, 7) }); return; }
    let speed = 0;
    if (b.st === 'swim') {
      const d = Math.hypot(b.goal.x - b.x, b.goal.y - b.y);
      speed = d < 1.2 ? 0 : sp.v * (b.hurry || 1) * (b.lead && d > 12 ? 1.4 : 1);
      if (d < 1.2 && !b.hurry) b.t = Math.min(b.t, 1);
      steer(b, b.goal.x, b.goal.y, speed, b.hurry ? 2.4 : 0.9, dt);
    } else if (b.st === 'feed') {
      b.next -= dt;
      if (sp.feed === 'dive') {
        if (b.under > 0) { b.under -= dt; b.v = 0.9; if (b.under <= 0) { b.under = 0; b.next = between(5, 13); b.v = 0.2; mark('ring', b.x, b.y, 0.9); } } else {
          b.v *= 0.9;
          if (b.next <= 0) { b.under = between(0.5, 1.1) * sp.under; mark('splash', b.x, b.y, 0.5); say(b, 'plop', 0.5); b.a = wrap(b.a + between(-1.4, 1.4)); }
        }
      } else {
        b.v = 0.12;
        if (b.next <= 0) { b.down = b.down ? 0 : 1; b.next = b.down ? between(2, 5) : between(1.5, 4); if (b.down) mark('ring', b.x, b.y, 0.7); b.a = wrap(b.a + between(-0.6, 0.6)); }
      }
    } else { b.v *= 0.86; if (rnd() < 0.02) b.a = wrap(b.a + between(-0.5, 0.5)); }
    if (b.st !== 'feed') { b.down = 0; b.under = 0; }
    if (sp.bold > 0.9 || b.key === 'coot') { if (rnd() < (night ? 0.0002 : 0.0012)) say(b, sp.call, 0.7); }
    // room for each other
    for (const o of b.mates) {
      if (o === b || o.st === 'fly' || o.under) continue;
      const dx = b.x - o.x, dy = b.y - o.y, d = Math.hypot(dx, dy) || 0.01, room = (sp.size + o.sp.size) * 1.1;
      if (d < room) { b.x += (dx / d) * (room - d) * 0.3; b.y += (dy / d) * (room - d) * 0.3; }
    }
    const nx = b.x + Math.cos(b.a) * b.v * dt, ny = b.y + Math.sin(b.a) * b.v * dt;
    if (wet(nx, ny, b.key === 'tufted' || b.key === 'grebe' ? 3 : 2) || !wet(b.x, b.y, 4)) { b.x = nx; b.y = ny; } else { b.goal = { x: b.home.x, y: b.home.y }; b.a = wrap(b.a + 1.1 * (b.bend || (b.bend = rnd() < 0.5 ? 1 : -1))); b.v *= 0.5; b.hurry = 0; }
    b.z = LAKE_Z;
  }

  // ---- a flight from one place to another --------------------------------------------------------------------------------------------
  /** Takes off for a place {x, y, z}; the way is a shallow bow, higher the farther it goes. */
  function lift(b, to, speed = 0, then = null) {
    const z = to.z !== undefined ? to.z : LAKE_Z, d = Math.hypot(to.x - b.x, to.y - b.y, z - b.z);
    const v = speed || (b.kind === 'water' ? 11 : 6.5 + 2.5 * Math.min(2, b.sp.size || 1));
    b.from = { x: b.x, y: b.y, z: b.z }; b.to = { x: to.x, y: to.y, z, seat: to.seat || null };
    b.way = 0; b.took = Math.max(0.6, d / v + 0.7); b.bow = between(-0.16, 0.16) * Math.min(d, 60); b.rise = Math.min(b.kind === 'water' ? 9 : 7, 0.6 + d * 0.11);
    b.st = 'fly'; b.fresh = time; b.then = then; b.under = 0; b.down = 0;
    if (b.sp.size >= 1.2 || b.kind === 'water') say(b, 'wings', 0.5);
    if (b.kind === 'water') mark('splash', b.x, b.y, 0.8);
  }
  function fly(b, dt) {
    b.way = Math.min(1, b.way + dt / b.took);
    const q = b.way, k = 0.16, f = q < k ? (q * q) / (2 * k * (1 - k)) : q > 1 - k ? 1 - ((1 - q) * (1 - q)) / (2 * k * (1 - k)) : (q - k / 2) / (1 - k);      // sets off and lands slowly
    const { from, to } = b, dx = to.x - from.x, dy = to.y - from.y, l = Math.hypot(dx, dy) || 1, s = Math.sin(Math.PI * f);
    const x = from.x + dx * f - (dy / l) * b.bow * s, y = from.y + dy * f + (dx / l) * b.bow * s;
    if (Math.hypot(x - b.x, y - b.y) > 0.01) b.a = Math.atan2(y - b.y, x - b.x);
    b.v = Math.hypot(x - b.x, y - b.y) / dt;
    b.x = x; b.y = y; b.z = from.z + (to.z - from.z) * f + b.rise * s;
    if (q < 1) return;
    b.x = to.x; b.y = to.y; b.z = to.z;
    if (b.kind === 'water') { b.st = 'swim'; b.t = between(3, 9); b.goal = waterSpot(b, b.x, b.y, 20); b.home = { x: b.x, y: b.y }; b.v = 1.2; mark('splash', b.x, b.y, 1); say(b, 'splash', 0.5); return; }
    b.v = 0;
    if (b.then) { const f2 = b.then; b.then = null; f2(b); } else { b.st = to.seat ? 'perch' : 'ground'; b.t = to.seat ? between(5, 18) : between(8, 26); b.next = between(0.3, 1); b.sings = false; }
  }

  // ---- tree, roof and lawn -------------------------------------------------------------------------------------------------------------
  const seatFor = (b, x, y, r) => {
    if (b.seats) return pick(b.seats);
    const ok = b.key === 'woodpecker' || b.key === 'owl' ? (s) => s.tree && s.high > 9 : b.sp.roofs ? (s) => !s.tree || s.high < 9 : (s) => s.tree || b.sp.size > 1;
    const list = land.seatsNear(x, y, r, ok, []);
    return list.length ? pick(list) : null;
  };
  const onSeat = (s, b) => ({ x: s.x + (s.tree ? between(-0.7, 0.7) : between(-2.2, 2.2)), y: s.y + (s.tree ? between(-0.7, 0.7) : between(-1, 1)), z: s.z - (s.tree ? between(0.2, 0.9) : 0), seat: s });
  function lawnFor(b, x, y, r) {
    for (let i = 0; i < 10; i++) {
      const a = rnd() * 6.2832, d = Math.sqrt(rnd()) * r, px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
      if (b.sp.ground.includes(land.kindAt(px, py))) { const p = { x: px, y: py, z: land.zAt(px, py) }; if (!threat({ x: px, y: py }, b.sp.shy * 1.5)) return p; }
    }
    return null;
  }
  const awake = (b) => (b.sp.night ? env.light < 0.1 : env.light > 0.1 + b.lazy * 0.12);
  /** How ready it is to sing just now. */
  function mood(b) {
    const sp = b.sp, s = sp.song[env.season] || 0;
    if (sp.night) return s;
    const day = 0.42 + 0.58 * Math.max(sp.dawn * env.dawn, sp.dusk * env.dusk);
    return s * day * (env.wet > 1 ? 0.15 : env.wet ? 0.5 : 1) * (env.wind > 35 ? 0.4 : 1);
  }
  function onLand(b, dt) {
    const sp = b.sp;
    b.t -= dt;
    if (b.st === 'fly') { fly(b, dt); return; }
    if (b.st === 'roost') {
      b.alpha = Math.max(0, b.alpha - dt * 1.5);
      if (b.t <= 0) { b.t = between(2, 8); if (awake(b)) { b.st = 'perch'; b.t = between(1, 6); b.sings = rnd() < mood(b) * 1.3; b.next = between(0.4, 3); } }
      return;
    }
    b.alpha = Math.min(1, b.alpha + dt * 1.5);
    const lead = b.lead;
    if (lead && lead.st === 'fly' && lead.fresh > b.fresh && time - lead.fresh > b.slot * 0.16 && time - lead.fresh < 4) {      // the flock leaves together
      const to = lead.to.seat ? onSeat(seatFor(b, lead.to.x, lead.to.y, 14) || lead.to.seat, b) : { x: lead.to.x + between(-3.5, 3.5), y: lead.to.y + between(-3.5, 3.5) };
      if (to.z === undefined) to.z = land.zAt(to.x, to.y);
      if (!lead.to.seat || to.seat) { lift(b, to, 0, lead.then ? settle : null); return; }
    }
    if (b.st === 'ground') {
      const t = threat(b, sp.shy);
      if (t) {
        const s = seatFor(b, b.x, b.y, 45) || seatFor(b, b.home.x, b.home.y, b.near || sp.range);
        if (s) { if (b.key === 'blackbird' || (sp.size > 1.2 && rnd() < 0.3)) say(b, b.key === 'blackbird' ? 'blackbird_alarm' : sp.sounds[0], 0.9); lift(b, onSeat(s, b), 11); if (sp.group && rnd() < 0.7) for (const m of b.mates) if (m !== b && m.st === 'ground' && Math.hypot(m.x - b.x, m.y - b.y) < 12) m.t = Math.min(m.t, 0.1); return; }
      }
      b.next -= dt;
      if (b.hop > 0) { b.hop -= dt; const v = sp.size > 1 ? 0.55 : 1.0, nx = b.x + Math.cos(b.a) * v * dt, ny = b.y + Math.sin(b.a) * v * dt; if (sp.ground.includes(land.kindAt(nx, ny))) { b.x = nx; b.y = ny; b.z = land.zAt(nx, ny); b.v = v; } else { b.a = wrap(b.a + 2.4); b.v = 0; } } else b.v = 0;
      if (b.next <= 0) { const r = rnd(); b.peck = r < 0.5 ? time : b.peck; if (r > 0.42) { b.a = wrap(b.a + between(-1.3, 1.3)); b.hop = between(0.3, sp.size > 1 ? 2.4 : 0.9); } b.next = between(0.5, 1.9); }
    } else if (b.st === 'perch') {
      b.next -= dt;
      if (b.next <= 0) {
        if (b.sings) { say(b, sp.sounds[0], 1); b.next = between(sp.gap[0], sp.gap[1]) * (1.25 - 0.5 * env.dawn); if (rnd() < 0.08) b.sings = false; } else { b.next = between(1.5, 5); b.a = wrap(b.a + between(-2, 2)); if (sp.call && rnd() < 0.05 * sp.call[env.season]) say(b, sp.sounds[1] || sp.sounds[0], 0.6); }
      }
    }
    if (b.t > 0) return;
    if (!awake(b)) { const s = b.st === 'perch' ? null : seatFor(b, b.home.x, b.home.y, 60); if (s) lift(b, onSeat(s, b), 0, settle); else settle(b); return; }
    if (lead && Math.hypot(lead.x - b.x, lead.y - b.y) < 16 && lead.st !== 'roost') { b.t = between(4, 12); b.sings = rnd() < mood(b) * 0.4; return; }
    const at = lead && lead.st !== 'fly' ? lead : b.home, reach = lead ? 10 : b.near || sp.range;
    if (rnd() < sp.lawn * (env.snow > 0.4 ? 0.5 : 1)) { const p = lawnFor(b, at.x, at.y, reach); if (p) { lift(b, p); return; } }
    const s = seatFor(b, at.x, at.y, lead ? 16 : b.near || sp.range);
    if (s) lift(b, onSeat(s, b), 0, sings); else b.t = between(4, 10);
  }
  const settle = (b) => { b.st = 'roost'; b.t = between(5, 30); };
  function sings(b) { b.st = 'perch'; b.sings = rnd() < Math.min(0.95, mood(b) * 1.25); b.t = b.sings ? between(25, 80) : between(5, 22); b.next = between(0.6, 2.5); }

  // ---- in the air ----------------------------------------------------------------------------------------------------------------------
  function turnTo(b, tx, ty, tz, speed, turn, dt) {
    const off = wrap(Math.atan2(ty - b.y, tx - b.x) - b.a), bend = clamp(off, -turn * dt, turn * dt);
    b.a = wrap(b.a + bend); b.bank = (b.bank || 0) * 0.7 + (bend / dt) * 0.3;
    b.v += clamp(speed - b.v, -4 * dt, 4 * dt);
    b.x += Math.cos(b.a) * b.v * dt; b.y += Math.sin(b.a) * b.v * dt;
    b.z += clamp(tz - b.z, -2.6 * dt, 1.8 * dt);
  }
  function inSky(b, dt) {
    const sp = b.sp;
    b.t -= dt;
    const out = env.light > 0.14 && env.wet < 2 && !(sp.low && env.wet) && !(sp.swarm && (env.dusk < 0.12 && env.light > 0.55));
    b.alpha = clamp(b.alpha + (out || b.st === 'sit' ? dt : -dt) * 0.7, 0, 1);
    if (b.alpha <= 0) { b.v = sp.v; return; }
    if (sp.gap && out && !b.lead) { b.speak -= dt; if (b.speak <= 0) { b.speak = between(sp.gap[0], sp.gap[1]); if (b.st !== 'sit' || rnd() < 0.3) say(b, sp.call, 1); } }
    if (sp.soar) {
      const mob = b.mobbed > time;
      if (b.st === 'glide') {
        turnTo(b, b.c.x, b.c.y, Math.max(land.zAt(b.x, b.y) + sp.soar[0] * 0.7, b.z - 1), sp.v * 1.35, 0.5, dt);
        if (Math.hypot(b.c.x - b.x, b.c.y - b.y) < b.r * 1.3 || b.t < -60) { b.st = 'soar'; b.t = between(35, 90); }
      } else {                                                         // round and round in rising air
        const a = Math.atan2(b.y - b.c.y, b.x - b.c.x) + b.spin * 0.7, r = b.r * (1 + 0.15 * Math.sin(time * 0.1 + b.no));
        turnTo(b, b.c.x + Math.cos(a) * r, b.c.y + Math.sin(a) * r, Math.min(land.zAt(b.c.x, b.c.y) + sp.soar[1], b.z + 1), sp.v * (mob ? 1.4 : 1), mob ? 2 : 0.8, dt);
        b.c.x += env.windX * 0.25 * dt; b.c.y += env.windY * 0.25 * dt;
        if (b.t <= 0) { const p = pick(b.beat); b.c = { x: p.x + between(-60, 60), y: p.y + between(-60, 60) }; b.r = between(16, 34); b.spin = rnd() < 0.5 ? 1 : -1; b.st = 'glide'; b.t = 20; }
      }
      return;
    }
    if (sp.low) {
      const l = b.lead;
      if (!l) {
        if (b.t <= 0 || Math.hypot(b.goal.x - b.x, b.goal.y - b.y) < 12) {
          b.t = between(4, 11);
          const a = rnd() * 6.2832, d = between(0.3, 1) * b.roam;
          b.goal = { x: b.home.x + Math.cos(a) * d, y: b.home.y + Math.sin(a) * d, up: between(sp.low[0], sp.low[1]) };
          for (const m of b.mates) if (m !== b) m.cue = time + m.slot * 0.03;
        }
        turnTo(b, b.goal.x, b.goal.y, land.zAt(b.x, b.y) + b.goal.up, sp.v, sp.swarm ? 0.75 : 1.5, dt);
        return;
      }
      // the flock: towards the leader's way, along with the neighbours, never into one another
      const n = b.mates.length; let ax = 0, ay = 0, cx = 0, cy = 0, sx = 0, sy = 0, sz = 0, cz = 0;
      for (let i = 1; i <= 6; i++) {
        const o = b.mates[(b.slot + i * i) % n]; if (o === b) continue;
        ax += Math.cos(o.a); ay += Math.sin(o.a); cx += o.x - b.x; cy += o.y - b.y; cz += o.z - b.z;
        const d = Math.hypot(o.x - b.x, o.y - b.y, o.z - b.z) || 0.1;
        if (d < 3.4) { sx -= (o.x - b.x) / d; sy -= (o.y - b.y) / d; sz -= (o.z - b.z) / d; }
      }
      const dl = Math.hypot(l.x - b.x, l.y - b.y), pull = sp.swarm ? clamp((dl - 14) / 30, 0, 2.2) : clamp((dl - 5) / 14, 0.1, 2.4), wob = time * 0.8 + b.no * 2.1;
      const gx = ax * 0.5 + cx * 0.05 + sx * 1.7 + ((l.x - b.x) / (dl || 1)) * pull * 3 + Math.cos(wob) * 0.8, gy = ay * 0.5 + cy * 0.05 + sy * 1.7 + ((l.y - b.y) / (dl || 1)) * pull * 3 + Math.sin(wob * 1.3) * 0.8;
      const floor = land.zAt(b.x, b.y) + sp.low[0] * 0.8, tz = Math.max(floor, l.z + Math.sin(b.no * 3.7 + time * 0.35) * (sp.swarm ? 9 : 3) + sz * 2 + cz * 0.05);
      turnTo(b, b.x + gx * 10, b.y + gy * 10, tz, sp.v * (dl > 30 ? 1.25 : 0.97 + 0.06 * Math.sin(b.no)), sp.swarm ? 1.9 : 2.8, dt);
      if (sp.gap && out) { b.speak -= dt; if (b.speak <= 0) { b.speak = between(sp.gap[0], sp.gap[1]) * 3; if (b.slot < 4) say(b, sp.call, 0.9); } }
      return;
    }
    // gulls: over the lake, behind the ship, to people who throw bread, and down on the water for a rest
    if (b.st === 'sit') {
      b.v *= 0.9; b.x += Math.cos(b.a) * b.v * dt; b.y += Math.sin(b.a) * b.v * dt; b.z = LAKE_Z;
      let near = false; for (const s of env.boats) if (Math.hypot(s.x - b.x, s.y - b.y) < s.r + 10) near = true;
      if (near || (b.t <= 0 && out)) { b.st = 'air'; b.t = between(20, 80); b.goal = null; b.v = 3; if (near) say(b, sp.call, 1); }
      return;
    }
    const ship = env.boats.find((s) => s.big && s.v > 1.5 && Math.hypot(s.x - b.x, s.y - b.y) < 260 && b.no % 3 !== 0);
    if (ship) {
      const lag = 9 + (b.no % 7) * 3.2, side = Math.sin(time * 0.33 + b.no * 1.9) * (6 + (b.no % 4) * 2.4);
      b.follows = time;
      turnTo(b, ship.x - Math.cos(ship.a) * lag - Math.sin(ship.a) * side, ship.y - Math.sin(ship.a) * lag + Math.cos(ship.a) * side, LAKE_Z + 5 + (b.no % 5) * 1.5 + 1.4 * Math.sin(time * 0.7 + b.no), Math.max(5, ship.v + 3 + clamp(Math.hypot(ship.x - b.x, ship.y - b.y) / 20, 0, 6)), 1.8, dt);
      return;
    }
    if (!b.goal || b.t <= 0 || Math.hypot(b.goal.x - b.x, b.goal.y - b.y) < 9) {
      if (b.t <= 0 && wet(b.x, b.y, 4)) {
        if (b.z < LAKE_Z + 1.2) { b.st = 'sit'; b.t = between(25, 110); b.z = LAKE_Z; mark('ring', b.x, b.y, 0.8); return; }
        b.goal = { x: b.x + Math.cos(b.a) * 30, y: b.y + Math.sin(b.a) * 30, z: LAKE_Z + 0.4 };
      } else {
        const fed = env.shore.length && rnd() < 0.5 ? pick(env.shore) : null, a = rnd() * 6.2832, d = between(20, 130);
        b.goal = fed && Math.hypot(fed.x - b.x, fed.y - b.y) < 260 ? { x: fed.wx + between(-9, 9), y: fed.wy + between(-9, 9), z: LAKE_Z + between(3, 9) } : { x: b.home.x + Math.cos(a) * d, y: b.home.y + Math.sin(a) * d, z: LAKE_Z + between(6, 26) };
        if (b.t <= 0) b.t = between(15, 60);
      }
    }
    turnTo(b, b.goal.x, b.goal.y, b.goal.z, b.goal.z < LAKE_Z + 1 ? sp.v * 0.55 : sp.v, 1.25, dt);
  }

  // ---- on four feet --------------------------------------------------------------------------------------------------------------------
  const allowed = (b, x, y) => b.sp.home.includes(land.kindAt(x, y));
  function groundSpot(b, x, y, r) {
    for (let i = 0; i < 12; i++) { const a = rnd() * 6.2832, d = Math.sqrt(rnd()) * r, px = x + Math.cos(a) * d, py = y + Math.sin(a) * d; if (allowed(b, px, py)) return { x: px, y: py }; }
    return { x: b.x, y: b.y };
  }
  function onFeet(b, dt) {
    const sp = b.sp, k = b.key;
    b.t -= dt;
    const out = k === 'cow' || k === 'sheep' ? env.light > 0.12 && (env.pasture || (k === 'cow' && env.outing)) : sp.night ? env.light < 0.1 : sp.dusk ? env.wet < 2 : k === 'cat' ? env.wet < 1 && env.snow < 0.5 && (env.light > 0.05 || b.no % 2) : env.light > 0.15 && env.wet < 2;
    b.alpha = clamp(b.alpha + (out && !b.hidden ? dt : -dt), 0, 1);
    if (!out && b.alpha <= 0) return;
    if (sp.gap && out) { b.speak -= dt; if (b.speak <= 0) { b.speak = between(sp.gap[0], sp.gap[1]); say(b, sp.call, 1); } }
    if (b.hidden) { if (b.t <= 0) { b.hidden = false; b.st = 'stand'; b.t = 2; const s = b.tree; if (s) { b.x = b.x0 = s.x + 0.5; b.y = b.y0 = s.y; b.z = b.z0 = s.ground; } else if (b.back) { b.x = b.x0 = b.back.x; b.y = b.y0 = b.back.y; b.z = b.z0 = land.zAt(b.x, b.y); } } return; }
    const run = sp.run || sp.v;
    if (b.st === 'climb') { b.z += 1.9 * dt; b.v = 1.9; if (b.z > b.tree.ground + Math.min(b.tree.high * 0.55, 6)) { b.hidden = true; b.t = between(8, 40); } return; }
    const t = b.st !== 'flee' && steps % 2 === b.no % 2 ? threat(b, sp.shy) : null;
    if (t) {
      b.st = 'flee'; b.t = sp.climbs ? 8 : 6;
      if (sp.climbs) { const s = land.seatsNear(b.x, b.y, 40, (q) => q.tree, []).sort((p, q) => Math.hypot(p.x - b.x, p.y - b.y) - Math.hypot(q.x - b.x, q.y - b.y))[0]; b.tree = s || null; b.goal = s ? { x: s.x, y: s.y } : groundSpot(b, b.home.x, b.home.y, 30); } else {
        const a = Math.atan2(b.y - t.y, b.x - t.x); b.goal = groundSpot(b, b.x + Math.cos(a) * 60, b.y + Math.sin(a) * 60, 30);
        for (const m of b.mates) if (m !== b && m.st !== 'flee') { m.st = 'flee'; m.t = 6; m.goal = { x: b.goal.x + between(-5, 5), y: b.goal.y + between(-5, 5) }; }
      }
    }
    if (b.t <= 0) {
      const r = rnd();
      if (b.st === 'flee' && k === 'deer') { b.hidden = true; b.back = { x: b.home.x, y: b.home.y }; b.t = between(30, 80); return; }
      if (k === 'cow' || k === 'sheep') {
        const far = b.lead && Math.hypot(b.lead.x - b.x, b.lead.y - b.y) > 15;
        if (far || r < 0.22) { b.st = 'walk'; b.goal = b.lead ? { x: b.lead.x + between(-9, 9), y: b.lead.y + between(-9, 9) } : groundSpot(b, b.home.x, b.home.y, 38); b.t = between(8, 20); } else { b.st = r < 0.86 ? 'graze' : 'stand'; b.t = between(12, 45); }
      } else if (k === 'cat') {
        const prey = env.light > 0.1 && r < 0.5 ? all.find((o) => o.kind === 'bird' && o.st === 'ground' && o.sp.size <= 1.1 && Math.hypot(o.x - b.x, o.y - b.y) < 16) : null;
        if (prey) { b.st = 'stalk'; b.prey = prey; b.t = 14; } else if (r < 0.3) { b.st = 'walk'; b.goal = groundSpot(b, b.home.x, b.home.y, 22); b.t = between(6, 18); } else { b.st = 'sit'; b.t = between(18, 70); }
      } else if (k === 'squirrel') {
        if (r < 0.3) { b.tree = land.seatsNear(b.home.x, b.home.y, 40, (q) => q.tree, [])[Math.floor(rnd() * 5)] || null; if (b.tree) { b.st = 'flee'; b.goal = { x: b.tree.x, y: b.tree.y }; b.t = 12; } else b.t = 2; } else if (r < 0.65) { b.st = 'walk'; b.goal = groundSpot(b, b.home.x, b.home.y, 16); b.t = between(2, 6); } else { b.st = 'sit'; b.t = between(3, 10); }
      } else if (r < 0.62) { b.st = 'walk'; b.goal = b.lead ? { x: b.lead.x + between(-5, 5), y: b.lead.y + between(-5, 5) } : groundSpot(b, b.home.x, b.home.y, b.near ? b.near : k === 'fox' ? 90 : k === 'hedgehog' ? 14 : 24); b.t = between(8, 26); } else { b.st = k === 'deer' ? 'graze' : 'stand'; b.t = between(4, k === 'deer' ? 26 : 9); }
    }
    let speed = 0;
    if (b.st === 'stalk') {
      const p = b.prey, d = Math.hypot(p.x - b.x, p.y - b.y);
      if (p.st !== 'ground' || d > 22) { b.st = 'sit'; b.t = between(5, 15); } else { b.goal = { x: p.x, y: p.y }; speed = d < 2.6 ? run : 0.32; }
    } else if (b.st === 'flee') speed = run; else if (b.st === 'walk') speed = sp.v; else if (b.st === 'graze' && rnd() < 0.03) { b.x += Math.cos(b.a) * 0.12; b.y += Math.sin(b.a) * 0.12; b.a = wrap(b.a + between(-0.12, 0.12)); }
    if (speed) {
      const d = Math.hypot(b.goal.x - b.x, b.goal.y - b.y);
      if (d < 0.7 + speed * dt) {
        if (b.st === 'flee' && sp.climbs && b.tree) { b.st = 'climb'; b.x = b.tree.x; b.y = b.tree.y + 0.3; } else { b.t = Math.min(b.t, 0); b.v = 0; }
        return;
      }
      const off = wrap(Math.atan2(b.goal.y - b.y, b.goal.x - b.x) - b.a); b.a = wrap(b.a + clamp(off, -4 * dt, 4 * dt));
      b.v += clamp(speed - b.v, -6 * dt, 6 * dt);
      const v = b.v * Math.max(0.15, Math.cos(off)), nx = b.x + Math.cos(b.a) * v * dt, ny = b.y + Math.sin(b.a) * v * dt;
      if (allowed(b, nx, ny) || !allowed(b, b.x, b.y) || (sp.climbs && b.st === 'flee')) { b.x = nx; b.y = ny; b.z = land.zAt(nx, ny); b.stride = (b.stride || 0) + v * dt; } else { b.t = 0; b.v = 0; if (b.st === 'flee' && k !== 'deer') b.st = 'stand'; }
      for (const m of b.mates) if (m !== b) { const dx = b.x - m.x, dy = b.y - m.y, q = Math.hypot(dx, dy) || 0.01, room = sp.size * 2.4; if (q < room) { b.x += (dx / q) * (room - q) * 0.2; b.y += (dy / q) * (room - q) * 0.2; } }
    } else b.v = 0;
  }

  // ---- life starts ---------------------------------------------------------------------------------------------------------------------
  function add(kind, key, sp, x, y, z, o = {}) {
    const b = { id: `${key}:${o.no}`, no: serial++, kind, key, sp, x, y, z, x0: x, y0: y, z0: z, a: between(-3.1, 3.1), v: 0, st: 'swim', t: between(0, 12), home: { x, y }, lead: null, mates: [], slot: 0, alpha: 1, fresh: -9, speak: between(1, 30), lazy: rnd(), next: between(0, 3), stride: rnd() * 5, ...o };
    b.a0 = b.a; b.alpha0 = b.alpha; b.mates.push(b);
    all.push(b);
    return b;
  }
  const cellAt = (kinds, i, n) => { const l = kinds.flatMap((k) => land.cells[k].length ? [land.cells[k]] : []), c = l[i % l.length], j = Math.min(c.length / 2 - 1, Math.floor(((i + between(0.15, 0.85)) / n) * (c.length / 2))); return { x: c[j * 2] + between(-3, 3), y: c[j * 2 + 1] + between(-3, 3) }; };
  /** Fills Kilchberg with animals for this season. */
  function people(seed, e) {
    env = e; rnd = seeded(seed); all.length = 0; voices.length = 0; marks.length = 0; serial = 0; steps = 0; acc = 0; w = 1; bellWas = !!e.bell;
    const s = e.season, young = s <= 1;
    const herd = (kind, key, sp, n, group, place) => {
      for (let i = 0, g = 0; i < n; g++) {
        const c = place(g, Math.ceil(n / group)), mates = [];
        for (let m = 0; m < group && i < n; m++, i++) { const b = add(kind, key, sp, c.x + (m ? between(-3, 3) : 0), c.y + (m ? between(-3, 3) : 0), c.z || 0, { no: i, slot: m, lead: m ? mates[0] : null, mates, group: g, ...(c.o || {}) }); b.home = { x: c.x, y: c.y }; b.goal = { x: b.x, y: b.y }; }
      }
    };
    for (const [key, sp] of Object.entries(WATER)) {
      herd('water', key, sp, sp.n[s], sp.group, (g, n) => {              // most of them where people stand at the water: landing stage, lido, parks
        const h = g % 5 < 3 && !(key === 'tufted' || key === 'grebe') && places.bays ? places.bays[Math.floor((g * 5) / 3 + g) % places.bays.length] : null;
        let c = null;
        for (let i = 0; h && i < 30 && !c; i++) { const x = h.x + between(-45, 45), y = h.y + between(-45, 45); if (sp.home.includes(land.kindAt(x, y))) c = { x, y }; }
        return { ...(c || cellAt(sp.home, g, n)), z: LAKE_Z };
      });
      if (!sp.family || !young) continue;
      const mothers = all.filter((b) => b.key === key && b.slot === 1 && b.group % 2 === 0).slice(0, key === 'mallard' ? 6 : 3);
      for (const m of mothers) { const n = Math.round(between(Math.max(1, sp.family[0]), sp.family[1])); m.young = n; for (let i = 0; i < n; i++) add('water', key, sp, m.x - i * 0.5, m.y, LAKE_Z, { no: `${m.id.split(':')[1]}y${i}`, slot: i, parent: m, chick: true }); }
    }
    const church = places.church, seats = land.seats;
    for (const [key, sp] of Object.entries(LAND)) {
      const ok = sp.roofs ? seats.filter((q) => !q.tree) : seats.filter((q) => q.tree && (sp.size < 1.4 || q.high > 8));
      herd('bird', key, sp, sp.n[s], sp.group || 1, (g, n) => {
        const h = g === 0 && places.home && places.home[key]; if (h) return { x: h.x, y: h.y, z: land.zAt(h.x, h.y) + 10, o: { near: h.r, seats: h.seats } };
        const q = sp.at && g === 0 && church ? church : ok[Math.min(ok.length - 1, Math.floor(((g + between(0.1, 0.9)) / n) * ok.length))];
        return { x: q.x, y: q.y, z: q.z };
      });
    }
    for (const b of all) if (b.kind === 'bird') {
      const seat = seatFor(b, b.home.x, b.home.y, Math.min(40, b.near || b.sp.range)); b.st = 'perch'; b.t = between(0, 20);
      if (seat) { const p = onSeat(seat, b); b.x = b.x0 = p.x; b.y = b.y0 = p.y; b.z = b.z0 = p.z; }
      b.sings = rnd() < mood(b);
      if (!awake(b)) { b.st = 'roost'; b.alpha = b.alpha0 = 0; }
    }
    const beat = Array.from({ length: 9 }, (_, i) => cellAt([KIND.MEADOW], i, 9)), roof = seats.filter((q) => !q.tree);
    for (const [key, sp] of Object.entries(SKY)) {
      herd('sky', key, sp, sp.n[s], sp.group, (g, n) => {
        const c = sp.soar ? cellAt([KIND.MEADOW, KIND.LAWN], g, n) : key === 'swift' ? (g === 0 && church) || roof[Math.floor(((g + 0.5) / n) * roof.length)] : key === 'swallow' ? cellAt([KIND.MEADOW, KIND.BAY], g, n) : key === 'starling' ? cellAt([KIND.BAY], 5, 12) : cellAt([KIND.BAY, KIND.LAKE], g, n);
        const x = c.x, y = c.y, z = sp.soar ? land.zAt(x, y) + between(...sp.soar) : sp.low ? land.zAt(x, y) + sp.low[0] : LAKE_Z + between(5, 20);
        return { x, y, z, o: { st: sp.soar ? 'soar' : 'air', v: sp.v, c: { x, y }, r: between(16, 34), spin: rnd() < 0.5 ? 1 : -1, beat, roam: sp.swarm ? 150 : 95, alpha: 0 } };
      });
    }
    for (const b of all) if (b.kind === 'sky' && !b.sp.soar && !b.sp.low && rnd() < 0.35 && wet(b.x, b.y, 4)) { b.st = 'sit'; b.z = b.z0 = LAKE_Z; b.v = 0; b.t = between(5, 70); }
    const edge = []; for (let i = 0; i < land.cells[KIND.MEADOW].length; i += 2) { const x = land.cells[KIND.MEADOW][i], y = land.cells[KIND.MEADOW][i + 1]; if (land.kindAt(x + 24, y) === KIND.WOOD || land.kindAt(x - 24, y) === KIND.WOOD || land.kindAt(x, y + 24) === KIND.WOOD || land.kindAt(x, y - 24) === KIND.WOOD) edge.push({ x, y }); }
    const meadowBy = (p) => { let best = null, d = 1e9; const c = land.cells[KIND.MEADOW]; for (let i = 0; i < c.length; i += 2) { const q = Math.hypot(c[i] - p.x, c[i + 1] - p.y); if (q < d && land.kindAt(c[i] + 24, c[i + 1]) === KIND.MEADOW && land.kindAt(c[i] - 24, c[i + 1]) === KIND.MEADOW && land.kindAt(c[i], c[i + 1] + 24) === KIND.MEADOW && land.kindAt(c[i], c[i + 1] - 24) === KIND.MEADOW) { d = q; best = { x: c[i], y: c[i + 1] }; } } return best || p; };
    for (const [key, sp] of Object.entries(FEET)) {
      herd('feet', key, sp, sp.n[s], sp.group, (g, n) => {
        const h = g === 0 && places.home && places.home[key]; if (h) return { x: h.x, y: h.y, z: land.zAt(h.x, h.y), o: { st: 'stand', alpha: 0, near: h.r } };
        const c = key === 'cow' ? meadowBy(places.farm) : key === 'sheep' ? meadowBy(places.fold) : sp.edge && edge.length ? edge[Math.floor(((g + between(0.2, 0.8)) / n) * edge.length)] : cellAt(sp.home, g, n);
        return { x: c.x, y: c.y, z: land.zAt(c.x, c.y), o: { st: 'stand', alpha: 0 } };
      });
    }
    for (const b of all) if (b.kind === 'feet') { if (b.slot) { const p = groundSpot(b, b.home.x, b.home.y, b.sp.group > 5 ? 22 : 7); b.x = b.x0 = p.x; b.y = b.y0 = p.y; } b.z = b.z0 = land.zAt(b.x, b.y); b.goal = { x: b.x, y: b.y }; }
    for (const b of all) { b.a0 = b.a; b.alpha0 = b.alpha; }
  }

  function one() {
    time += DT; steps++;
    if (steps % 2 === 1) notice();
    for (const b of all) {
      b.x0 = b.x; b.y0 = b.y; b.z0 = b.z; b.a0 = b.a; b.alpha0 = b.alpha;
      if (b.kind === 'water') onWater(b, DT); else if (b.kind === 'bird') onLand(b, DT); else if (b.kind === 'sky') inSky(b, DT); else onFeet(b, DT);
    }
    // the bells begin: everything that sits on the church goes up at once
    if (env.bell && !bellWas && places.church) for (const b of all) if (b.kind === 'bird' && b.st === 'perch' && Math.hypot(b.x - places.church.x, b.y - places.church.y) < 45) { const s = seatFor(b, places.church.x, places.church.y, 120); if (s) lift(b, onSeat(s, b), 9); }
    bellWas = !!env.bell;
    // crows do not let a bird of prey pass
    if (steps % 25 === 0) for (const r of all) if (r.sp.soar && r.alpha > 0.5) for (const c of all) if (c.key === 'crow' && c.st === 'perch' && !c.lead && Math.hypot(c.x - r.x, c.y - r.y) < 70 && rnd() < 0.3) { say(c, 'crow', 1); r.mobbed = time + 8; const s = seatFor(c, r.x, r.y, 60); if (s) lift(c, onSeat(s, c), 9); c.rise = Math.max(c.rise, (r.z - c.z) * 0.7); break; }
  }
  function run(dt, e) {
    env = e; acc += dt; let n = 0;
    while (acc >= DT - 1e-9 && n < 30) { acc -= DT; n++; one(); }
    if (n === 30) acc = 0;
    w = clamp(acc / DT, 0, 1);
  }
  const P = {};
  /** Where an animal is at this very moment. */
  function pose(b, out = P) {
    out.x = b.x0 + (b.x - b.x0) * w; out.y = b.y0 + (b.y - b.y0) * w; out.z = b.z0 + (b.z - b.z0) * w;
    out.a = b.a0 + wrap(b.a - b.a0) * w; out.alpha = b.alpha0 + (b.alpha - b.alpha0) * w;
    return out;
  }
  const now = () => time - DT + w * DT;
  return { all, voices, marks, people, run, pose, now, get time() { return time; }, get env() { return env; } };
}
