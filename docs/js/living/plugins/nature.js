/**
 * The animals of Kilchberg in the picture. Who they are and what they do is decided in docs/js/nature/; this plugin keeps them in step with
 * the clock, the weather, the people and the boats, draws them, tells about them when somebody taps one, and passes on their voices.
 */
import { createLand, KIND, LAKE_Z } from '../../nature/land.js?v=33.7';
import { createWild } from '../../nature/wild.js?v=33.7';
import { heading, project, unproject } from '../../town/net.js?v=33.7';
import { stepTown, townOf } from '../../town/town.js?v=33.7';
import { cat, cow, deer, drawDabbler, drawFowl, drawPose, fox, gull, hedgehog, plumageOf, sheep, songbird, squirrel } from '../../render/animals.js?v=33.7';
import { drawSplash } from '../../render/bathers.js?v=33.7';
import { drawBird } from '../../render/birds.js?v=33.7';
import { drawWaterRipples } from '../draw.js?v=33.7';
import { facing } from '../../render/stamps.js?v=33.7';

const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
const few = (v, n) => Math.round(v * n) / n;                          // a movement in few steps, so that each is painted only once
const WARM = 20, STRETCH = 12;                                         // seconds: as the town does it for frozen moments
const COWS = [[150, 128, 106], [132, 108, 86], [164, 146, 126], [116, 92, 72], [142, 116, 90], [172, 156, 138], [124, 100, 78], [156, 136, 116], [108, 86, 68]];
const CATS = [[[206, 140, 78], [246, 236, 222]], [[52, 48, 52], [236, 232, 226]], [[138, 128, 118], [226, 220, 210]], [[236, 230, 220], [250, 248, 244]], [[104, 84, 66], [198, 178, 152]], [[62, 58, 62], [70, 66, 70]]];
const COUNTS = { swan: 'swans', mallard: 'ducks', coot: 'coots', tufted: 'tuftedDucks', grebe: 'grebes', gull: 'gulls', big_gull: 'gulls', kite: 'redKites', buzzard: 'buzzards', swift: 'swifts', swallow: 'swallows', starling: 'murmuration', pigeon: 'pigeons', crow: 'crows', cow: 'cattle', sheep: 'sheep', deer: 'deer', fox: 'foxes', hedgehog: 'hedgehogs', squirrel: 'squirrels', cat: 'cats' };

const DOES = {
  water: { swim: 'Swimming along the shore', rest: 'Asleep, the bill under a wing', preen: 'Preening', fly: 'Flying to another bay', feed: 'Feeding' },
  feet: { graze: 'Grazing', stand: 'Standing and looking about', walk: 'On its way', flee: 'Running away: somebody came too close', sit: 'Sitting in a good spot', climb: 'Climbing up a tree', stalk: 'Stalking a bird' },
  sky: { soar: 'Circling in rising air', glide: 'Gliding to the next thermal', air: 'On the wing', sit: 'Resting on the water' },
};
/** A cow's bell rings when she moves her head: how hard it does at this moment (0 = not). */
export function ringing(bells, b, now) {
  if (b.key !== 'cow' || (b.st !== 'graze' && b.st !== 'walk') || b.alpha <= 0.5) return 0;
  const at = bells.get(b.id), walks = b.st === 'walk';
  if (at === undefined || now < at - 9) { bells.set(b.id, now + (b.no % 7) * 0.4); return 0; }
  if (now < at) return 0;
  const h = Math.abs(Math.sin(b.no * 12.9 + at * 7.7));
  bells.set(b.id, now + (walks ? 0.55 : 0.9) + h * h * (walks ? 0.5 : 3.4));
  b.rang = now;
  return Math.max(0.01, h);
}

/** The bells of the herd as one sound, a recording: from the middle of those who move, louder the more there are and most of all when they walk. */
export function herdBells(all, bells, now) {
  let w = 0, n = 0, x = 0, y = 0, z = 0;
  for (const b of all) if (b.key === 'cow') {
    ringing(bells, b, now);
    if (b.alpha <= 0.5) continue;
    const m = b.st === 'walk' || b.st === 'flee' ? 1 : b.st === 'graze' ? 0.55 : 0.08;
    n++; w += m; x += b.x * m; y += b.y * m; z += b.z * m;
  }
  return w ? { n, level: Math.min(1.2, Math.sqrt(w / 6)), x: x / w, y: y / w, z: z / w } : { n: 0, level: 0, x: 0, y: 0, z: 0 };
}

function doing(b, now) {
  if (b.key === 'cow' && (b.st === 'graze' || b.st === 'walk')) return b.st === 'graze' ? 'Grazing' : 'Walking';
  if (b.kind === 'bird') return b.st === 'fly' ? 'Flying to another place' : b.st === 'ground' ? 'Looking for food on the ground' : b.st === 'roost' ? 'Going to sleep' : b.sings ? 'Singing' : 'Sitting and watching';
  if (b.kind === 'water') {
    if (b.chick) return 'Swimming behind its mother';
    if (b.under > 0) return 'Diving';
    if (b.st === 'feed') return b.sp.feed === 'dive' ? 'Diving for food' : 'Dabbling for water plants';
    if (b.st === 'swim' && b.begs > now) return 'Looking for bread';
    if (b.hurry && b.st === 'swim') return 'Getting out of the way';
  }
  if (b.kind === 'sky') { if (b.follows > now - 3) return 'Following the ship'; if (b.mobbed > now) return 'Chased by a crow'; if (b.sp.low) return b.sp.swarm ? 'Flying in a big flock' : 'Hunting insects'; }
  return (DOES[b.kind] || {})[b.st] || 'On its way';
}

export function createNaturePlugin() {
  let land = null, wild = null, raw = null, ready = false, lastT = null, lastKey = '', clockSec = null, veil = 0, warm = 0, nonce = null;
  let counts = {}, cards = [];
  const boatsWere = new Map(), P = {}, Q = {}, H = {};

  function setUp(ctx) {
    const town = townOf(ctx);
    if (!town || !ctx.natureData) return null;
    if (raw === ctx.natureData && wild) return town;
    raw = ctx.natureData;
    land = createLand(raw);
    const at = (u, v, z) => { for (let i = 0; i < 5; i++) { unproject(u, v, z, Q); z = land.zAt(Q.x, Q.y); } return { x: Q.x, y: Q.y }; };
    const vig = (ctx.animData && ctx.animData.ambient && ctx.animData.ambient.vignettes) || {};
    const spire = (vig.reformierte_kirche && vig.reformierte_kirche.clock) || [0.29038, 0.31779];
    const c = at(spire[0], spire[1] + 0.008, 95), near = land.seatsNear(c.x, c.y, 60, (s) => !s.tree, []).sort((a, b) => b.high - a.high)[0];
    wild = createWild(land, { church: near || { ...c, z: land.zAt(c.x, c.y) + 12 }, farm: at(0.525, 0.178, 100), fold: at(0.33, 0.62, 90),
      home: { fox: { ...at(0.519, 0.206, 100), r: 32 }, hedgehog: { ...at(0.4406, 0.3821, 85), r: 12 }, owl: { x: 99, y: 501, r: 40, seats: [[105.9, 499.6, 11.3], [105.9, 501, 9.9], [103.4, 503.4, 11.4]].map(([x, y, high]) => ({ x, y, high, z: land.zAt(x, y) + high, tree: true })) } },      // Stockengut, Dorfplatz, Morfanlage: the riddles of the album lead there
      bays: [[0.598, 0.593], [0.440, 0.728], [0.516, 0.654], [0.638, 0.565], [0.452, 0.668], [0.690, 0.512], [0.346, 0.802], [0.770, 0.470]].map(([u, v]) => { unproject(u, v, LAKE_Z, Q); return { x: Q.x, y: Q.y }; }) });
    ready = false; lastKey = '';
    ctx.shared.wild = wild; ctx.shared.land = land;
    return town;
  }

  function around(ctx, town, dt) {
    const c = ctx.clock, w = ctx.weather || {}, live = c && (c.clockMode === 'live' || c.clockMode === 'manual');
    const season = (w.season || (c && c.season)) || 'summer', s = Math.max(0, SEASONS.indexOf(season));
    const byHand = live && c.autoPreset && c.effectivePreset && c.autoPreset !== c.effectivePreset;
    let light = ctx.isNight ? 0 : ctx.isSunset ? 0.38 : 1, dawn = 0, dusk = ctx.isSunset ? 1 : 0;
    if (live && !byHand && Number.isFinite(c.solarElevationDeg)) {
      const e = c.solarElevationDeg, low = Math.max(0, 1 - Math.abs(e - 2) / 11), am = c.zurichSecOfDay < 45000;
      light = Math.max(0, Math.min(1, (e + 6) / 14)); dawn = am ? low : 0; dusk = am ? 0 : low;
    } else if (!ctx.isSunset && !ctx.isNight) dawn = 0.3;
    const people = [], shore = [];
    for (const p of town.walkers.all) {
      if (p.gone || p.hidden) continue;
      people.push({ x: p.x, y: p.y, dog: !!(p.look && p.look.hasDog) });
      if (p.state !== 'stay' || shore.length > 30) continue;
      if (p.shoreFrom !== p.x + p.y) {                                 // does this person stand at the water?
        p.shoreFrom = p.x + p.y; p.shoreAt = null;
        for (let i = 0; i < 24 && !p.shoreAt; i++) { const a = i * 0.7854, d = 6 + (i >> 3) * 6, x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d; if (land.isWater(x, y)) p.shoreAt = { x: p.x, y: p.y, wx: x, wy: y }; }
      }
      if (p.shoreAt) shore.push(p.shoreAt);
    }
    const boats = [], sim = ctx.shared.vesselSim, list = sim && sim.getVessels ? sim.getVessels() : [], more = sim && sim.getGuests ? sim.getGuests() : [];
    for (const v of more.length ? [...list, ...more] : list) {
      if (!v || !v.visible) continue;
      unproject(v.u, v.v, LAKE_Z, Q);
      const was = boatsWere.get(v.id) || { x: Q.x, y: Q.y, a: 0, v: 0, t: ctx.tSec }, d = Math.hypot(Q.x - was.x, Q.y - was.y), since = ctx.tSec - was.t;
      if (since > 0.4) { const fast = d / since; was.v = fast > 25 ? 0 : fast; if (d > 0.05) was.a = Math.atan2(Q.y - was.y, Q.x - was.x); was.x = Q.x; was.y = Q.y; was.t = ctx.tSec; } else if (since < 0) { was.t = ctx.tSec; was.x = Q.x; was.y = Q.y; }
      boatsWere.set(v.id, was);
      boats.push({ x: Q.x, y: Q.y, r: v.hullRadiusM || 3, v: was.v, a: was.a, big: v.kind === 'zsg_steamer' });
    }
    const month = c && live && Number.isFinite(c.month) ? c.month : null, cond = w.condition;
    const wind = Number.isFinite(w.windSpeedKmh) ? w.windSpeedKmh : 8, wa = ctx.wind || { dx: 0.7, dy: -0.3 };
    return {
      season: s, light, dawn, dusk, people, shore, boats, wind, windX: (wa.dx || 0) * wind * 0.1, windY: -(wa.dy || 0) * wind * 0.1,
      wet: cond === 'rain' ? (w.precipitationMm > 3 ? 2 : 1) : cond === 'snow' ? 1 : 0, snow: w.snowCover || (cond === 'snow' ? 0.5 : 0),
      pasture: s !== 3 && cond !== 'snow' && !(w.snowCover > 0.15) && (month === null || (month >= 5 && month <= 10)),
      // from November to April the herd lives in the barn and is let out for some hours around noon, on dry days without snow
      outing: month !== null && (month < 5 || month > 10) && cond !== 'snow' && cond !== 'rain' && !(w.snowCover > 0.15) && c.zurichSecOfDay > 37800 && c.zurichSecOfDay < 55800, bell: !!(ctx.bell && ctx.bell.ringing),
    };
  }

  function update(_dt, ctx) {
    const town = setUp(ctx);
    if (!town || ctx.shared.warming) return;
    stepTown(town, ctx);
    const t = ctx.tSec, c = ctx.clock, live = c && (c.clockMode === 'live' || c.clockMode === 'manual'), season = (ctx.weather && ctx.weather.season) || (c && c.season) || 'summer';
    const e = around(ctx, town, 0);
    if (!live) {
      const key = `${ctx.mode}|${season}|${(ctx.weather && ctx.weather.condition) || ''}`;
      if (ready && key === lastKey && t === lastT) return;
      if (!ready || key !== lastKey || t < lastT || t - lastT > 2.5) {
        const from = Math.floor(t / STRETCH) * STRETCH;
        let h = 7; for (const q of `${key}|${from}`) h = Math.imul(h ^ q.charCodeAt(0), 16777619);
        wild.people(h >>> 0, e);
        for (let i = 0; i < WARM; i++) wild.run(1, e);
        wild.run(Math.max(0, t - from), e);
      } else wild.run(t - lastT, e);
      ready = true; veil = 1; lastKey = key; lastT = t;
      return;
    }
    if (!town.ready) { veil = 0; return; }
    const dt = lastT === null ? 0 : t - lastT, sec = c.zurichSecOfDay;
    const moved = clockSec === null ? 1e9 : Math.abs(((sec - clockSec + 129600) % 86400) - 43200), jumped = !c.isTimelapse && (moved > 900 || (c.jumpNonce !== nonce && moved > 120));
    lastT = t; clockSec = sec; nonce = c.jumpNonce;
    if (!ready || jumped || dt < -1 || lastKey !== `live|${season}`) {
      wild.people(((c.dayOfYear || 1) * 1440 + Math.floor(sec / 60)) >>> 0, e);
      ready = true; lastKey = `live|${season}`; warm = 40; veil = 0;
      return;
    }
    if (warm > 0) { wild.run(2, e); warm -= 10; return; }               // a little life before they are shown, in slices
    if (dt > 0) wild.run(Math.min(dt, 0.5), e);
    veil = Math.min(1, veil + Math.max(0, dt) * 1.5);
  }

  function getDrawables(cam, ctx) {
    counts = { ducklings: 0, songbirds: 0 }; cards = [];
    for (const k of Object.values(COUNTS)) counts[k] = 0;
    if (!ready || !wild || veil <= 0) return [];
    const { worldW, worldH, s, mode, isNight, isSunset, wScale, depthMgr, tSec } = ctx, out = [], env = wild.env, swarm = [];
    const k = 4 * s, dpr = cam && cam.dpr > 0 ? cam.dpr : 1, zoom = cam && cam.scale > 0 ? cam.scale / dpr : 1, looking = (!(cam && cam.moving && !cam.tapping) && zoom >= 0.2) || !!(ctx.shared && ctx.shared.followedId);
    const seen = (much, least) => Math.min(k * 2.4, Math.max(k * much, least * dpr)), kb = seen(1.55, 6), ks = seen(1.9, 8), kw = seen(1.3, 5);      // birds stay large enough to be seen; small ones a little more so
    const wet = (u, v) => !depthMgr || !depthMgr.isWaterUV || depthMgr.isWaterUV(u, v);
    const behind = (wx, wy, d) => !!(depthMgr && depthMgr.isOccludedAt && depthMgr.isOccludedAt(wx, wy, d, worldW, worldH));
    const mu = (30 * s) / Math.max(1e-6, worldW * (cam ? cam.scale : 1)), mv = (30 * s) / Math.max(1e-6, worldH * (cam ? cam.scale : 1));
    const now = wild.now();
    for (const b of wild.all) {
      const p = wild.pose(b, P), a = p.alpha * veil;
      const name = b.kind === 'bird' && !COUNTS[b.key] ? 'songbirds' : b.chick ? 'ducklings' : COUNTS[b.key];
      if (a > 0.3 && b.st !== 'roost') counts[name]++;
      if (a < 0.03 || b.under > 0) continue;
      project(p.x, p.y, p.z, Q);
      const u = Q.u, v = Q.v, d16 = Q.d16;
      if (u < ctx.visU0 - mu || u > ctx.visU1 + mu || v < ctx.visV0 - mv || v > ctx.visV1 + mv) continue;
      heading(Math.cos(p.a), Math.sin(p.a), H);
      const dx = H.tx, dy = H.ty, wx = u * worldW, wy = v * worldH, sx = ctx.toX(u), sy = ctx.toY(v), flying = b.st === 'fly' || (b.kind === 'sky' && b.st !== 'sit');
      const put = (layer, draw, more = null) => out.push({ layer, sortY: wy, draw: a > 0.98 ? draw : (g) => { const was = g.globalAlpha; g.globalAlpha = was * a; try { draw(g); } finally { g.globalAlpha = was; } }, ...more });
      const card = (r) => { if (looking && a > 0.5) cards.push({ kind: 'wildlife', id: b.id, wx, wy, radiusCss: r, title: `${b.sp.de} (${b.sp.name})`, sub: doing(b, now), specs: about(b) }); };

      if (flying) {
        const up = p.z - (land.isWater(p.x, p.y) ? LAKE_Z : land.zAt(p.x, p.y));
        if (up < 26 && behind(wx, wy, d16)) continue;
        const wing = b.sp.wing || b.sp.fly || 'small', big = b.sp.big || (b.kind === 'bird' && wing === 'small' ? b.sp.size : 1);
        if (b.sp.swarm) { swarm.push([sx, sy, dx, dy, b.no, a]); continue; }
        if (wing === 'small' && k < 2.4) continue;
        const o = { shadow: up < 14 && !isNight && k > 3 ? up / Math.max(0.4, big) : 0, glide: b.kind === 'sky' && b.sp.v < 11 && !b.sp.low && Math.sin(b.no * 1.7 + tSec * 0.5) > 0.1, least: wing === 'small' ? 1.6 : 2.4 };
        if (wing === 'small') { o.colour = plumageOf(b.sp.look, mode, b.slot % 2 || b.no % 2); if (Math.sin(tSec * 9 + b.no) > 0.55) o.glide = true; } else if (b.key === 'jackdaw') o.colour = '#2c2c36';
        put('air', (g) => drawBird(g, wing, sx, sy, dx, dy, wing === 'small' ? (ks / 4) * big : s * big, tSec, b.no * 1.9, mode, o));
        if (k * big > 2) card(b.sp.soar ? 14 : 11);
        continue;
      }
      if (b.kind === 'water' || b.kind === 'sky') {                     // afloat
        if (!wet(u, v)) continue;
        const wake = Math.max(0, Math.min(1, b.v / 0.5)), bob = Math.sin(tSec * 1.7 + b.no) * 0.02 * k;
        if (b.kind === 'sky') put('water', (g) => { drawPose(g, `gull|${b.sp.big ? 1 : 0}${env.season > 1 ? 1 : 0}`, () => gull({ big: !!b.sp.big, winter: env.season > 1 }), sx, sy + bob, dx, dy, k > 2 ? kb : 3.4, mode, [0.3, 0.3]); });
        else if (b.key === 'mallard' && b.down && !b.chick) put('water', (g) => { drawWaterRipples(g, sx, sy, 0.6 * s, tSec * 0.8 + b.no, { count: 1, speed: 0.8, minR: 0.8, maxR: 2.6, isNight, isSunset, alpha: 0.4 }); drawDabbler(g, b.slot ? 'hen' : 'drake', sx, sy, k > 2 ? kb : k, mode); });
        else {
          const kind = b.chick ? (b.key === 'swan' ? 'cygnet' : 'duckling') : b.key === 'swan' ? 'swan' : b.key === 'mallard' ? (b.slot ? 'hen' : 'drake') : b.key === 'tufted' ? (b.no % 2 ? 'tuftedHen' : 'tuftedDrake') : b.key;
          const o = { wake, dip: b.key === 'swan' && b.down, sleep: b.st === 'rest' && b.key !== 'grebe', ruff: env.season <= 1, nod: b.st === 'swim' && b.key === 'coot' ? Math.sin(tSec * 9 + b.no) * 0.02 : b.st === 'preen' ? Math.sin(tSec * 5 + b.no) * 0.03 - 0.05 : 0 };
          put('water', (g) => drawFowl(g, kind, sx, sy + bob, dx, dy, (k > 2 ? (b.key === 'swan' ? kw : kb) : k) * (b.chick && env.season === 1 ? 1.25 : 1), mode, o));
        }
        if (!b.chick) card(b.key === 'swan' ? 11 : 9);
        continue;
      }
      if (b.kind === 'bird') {
        if (k * b.sp.size < 3.2 || behind(wx, wy, d16)) continue;
        const sing = now - (b.voiceAt || -9) < 1.4 && b.st === 'perch' ? 0.5 + 0.5 * Math.sin(tSec * 24) : 0, peck = b.st === 'ground' && now - (b.peck || -9) < 0.5 ? 1 : 0, hop = b.hop > 0 && b.st === 'ground' && b.sp.size <= 1 ? Math.abs(Math.sin(tSec * 13)) * 0.08 * k : 0;
        const o = { sing: few(sing, 3), peck, size: b.sp.size, hen: !!(b.slot % 2 || (!b.sp.group && b.no % 2)) };
        put(b.st === 'ground' ? 'ground_y' : 'air', (g) => drawPose(g, `bird|${b.sp.look}|${o.sing}|${peck}|${o.size}|${o.hen ? 1 : 0}|${b.st === 'ground' ? 1 : 0}`, () => songbird(b.sp.look, o), sx, sy - hop, dx, dy, b.sp.size > 1 ? kb : ks, mode, b.st === 'ground' ? [0.2 * b.sp.size, 0.16 * b.sp.size] : null));
        card(8);
        continue;
      }
      // on four feet: masked by what stands in front of them
      if (k < (b.sp.size > 0.8 ? 1.4 : 2.2)) continue;
      const size = b.sp.size, moving = b.v > 0.05, step = moving ? 0.26 * Math.min(1, size + 0.2) : 0, phase = step ? (facing(((b.stride || 0) * 6.28) / (size * 1.5), 12) / 12) * 6.283185307 : 0;
      const graze = b.st === 'graze' ? 0.94 + 0.06 * few(Math.sin(tSec * 2.4 + b.no), 2) : 0, flick = Math.sin(tSec * 3.1 + b.no * 2.4) > 0.72 ? few(Math.sin(tSec * 14 + b.no), 3) * 0.22 : 0;
      const rang = now - (b.rang || -9), ring = b.key === 'cow' && rang >= 0 && rang < 1 ? few(Math.sin(rang * 17) * (1 - rang), 2) : 0;
      const lamb = b.key === 'sheep' && env.season === 0 && b.slot > 7, small = b.key === 'deer' && env.season <= 1 && b.slot === 2 ? 0.7 : 1;
      const kk = Math.max(k, size > 0.8 ? 1.8 : 3.4) * small, sway = few(Math.sin(tSec * (b.key === 'cat' ? 1.6 : 4) + b.no), 3), coat = b.key === 'cow' ? b.no % COWS.length : b.key === 'cat' ? b.no % CATS.length : b.no % 5 === 0 ? 1 : 0;
      const posture = `${b.key}|${coat}|${graze}|${flick}|${ring}|${phase}|${step}|${lamb ? 1 : 0}${small < 1 ? 1 : 0}${b.v > 3 ? 1 : 0}${b.st === 'sit' ? 1 : 0}|${b.key === 'cat' || b.key === 'squirrel' ? sway : 0}|${env.season > 1 ? 1 : 0}`;
      const g0 = (g, make, shadow) => drawPose(g, posture, make, sx, sy, dx, dy, kk, mode, shadow);
      const draw = b.key === 'cow' ? (g) => g0(g, () => cow({ coat: COWS[b.no % COWS.length], graze, tail: flick, ring, phase, step }), [0.95, 0.75])
        : b.key === 'sheep' ? (g) => g0(g, () => sheep({ dark: b.no % 5 === 0, graze, phase, step, lamb }), [0.5, 0.5])
          : b.key === 'deer' ? (g) => g0(g, () => deer({ winter: env.season > 1, graze: graze > 0, buck: b.slot === 0, fawn: small < 1 && !isNight, phase, step: moving ? (b.v > 3 ? 0.34 : 0.2) : 0 }), [0.55, 0.42])
            : b.key === 'fox' ? (g) => g0(g, () => fox({ phase, step: moving ? 0.12 : 0 }), [0.5, 0.3])
              : b.key === 'hedgehog' ? (g) => g0(g, () => hedgehog(), [0.16, 0.2])
                : b.key === 'squirrel' ? (g) => g0(g, () => squirrel({ up: b.st === 'sit', tail: sway * 0.03 }), [0.14, 0.18])
                  : (g) => g0(g, () => cat({ coat: CATS[coat][0], belly: CATS[coat][1], tail: sway * 0.12 }), [0.24, 0.24]);
      put('ground_y', draw, { depthMasked: true, wx, wy, d16, extraVertPx: 1.4 * size + 0.6, bounds: { ex: (5 * size + 2.5) * wScale, eyUp: (5 * size + 2) * wScale, eyDn: (2.6 * size + 1.4) * wScale } });
      card(9);
    }
    if (swarm.length) out.push({ layer: 'air', sortY: 0, draw: (g) => { for (const [x, y, dx, dy, no, a] of swarm) { g.globalAlpha = a; drawBird(g, 'starling', x, y, dx, dy, s, tSec, no * 1.9, mode, { least: 1.5 }); } g.globalAlpha = 1; } });
    for (const m of wild.marks) {
      const age = now - m.at; if (age < 0 || age > 2.4) continue;
      project(m.x, m.y, LAKE_Z, Q);
      if (Q.u < ctx.visU0 || Q.u > ctx.visU1 || Q.v < ctx.visV0 || Q.v > ctx.visV1 || !wet(Q.u, Q.v)) continue;
      const x = ctx.toX(Q.u), y = ctx.toY(Q.v);
      out.push({ layer: 'water', sortY: Q.v * worldH - 0.5, draw: (g) => { if (m.kind === 'splash' && age < 1.3) drawSplash(g, x, y, Math.max(k, 3) * 0.32 * m.size, Math.min(0.99, age / 1.3), { mode }); else drawWaterRipples(g, x, y, 0.8 * s * m.size, age / 2.4, { count: 2, speed: 1, minR: 0.8, maxR: 5, isNight, isSunset, alpha: 0.5 * (1 - age / 2.4) }); } });
    }
    ctx.shared.natureTelemetry = { ...counts, season: SEASONS[env.season] };
    return out;
  }
  function about(b) {
    const list = [['Species', b.sp.latin]], n = b.mates.length;
    if (b.young) list.push([b.key === 'swan' ? 'Cygnets' : 'Young', String(b.young)]);
    if (n > 1) list.push([b.kind === 'feet' ? 'Herd' : 'Group', n === 2 ? 'a pair' : `${n} together`]);
    if (b.kind === 'sky' && b.st !== 'sit') list.push(['Height', `${Math.max(1, Math.round(b.z - (land.isWater(b.x, b.y) ? LAKE_Z : land.zAt(b.x, b.y))))} m`]);
    if (b.v > 0.1) list.push(['Speed', b.v < 3 ? `${b.v.toFixed(1)} m/s` : `${Math.round(b.v * 3.6)} km/h`]);
    return list;
  }

  const SINGERS = new Set(['blackbird', 'robin', 'great_tit', 'blue_tit', 'chaffinch', 'goldfinch', 'sparrow', 'wren', 'redstart', 'collared_dove', 'wood_pigeon', 'jackdaw', 'pigeon']);
  const inView = (ctx, q) => q.u > ctx.visU0 && q.u < ctx.visU1 && q.v > ctx.visV0 && q.v < ctx.visV1;

  /** Every call comes from the animal that makes it; meadows chirp and woods rustle where they are. */
  const bells = new Map(), herd = { level: 0, at: -99, x: 0, y: 0, z: 0 }, HUSH = [2.4, 3.2, 5, 7];                   // seconds a village in daylight may be without a bird, by season
  const near = new Set(); let sung = -99, asked = -99, turn = 0;
  function getAudioSignals(ctx) {
    if (!ready || !wild) return [];
    const out = [], now = wild.time, e = wild.env;
    while (wild.voices.length) {
      const v = wild.voices.shift();
      if (now - v.at > 1) continue;
      project(v.x, v.y, v.z, Q);
      out.push({ id: v.id, sound: v.sound, shot: true, u: Q.u, v: Q.v, x: v.x, y: v.y, z: v.z, level: v.level });
      if (SINGERS.has(v.sound) && inView(ctx, Q)) sung = now;
    }
    if (e.light > 0.35 && (now < asked || now > asked + 1.5)) {         // the recordings of all who live in view are fetched before they sing
      asked = now; near.clear();
      for (const b of wild.all) if (b.sp && b.sp.sounds && near.size < 8 && !near.has(b.sp.sounds[0]) && SINGERS.has(b.sp.sounds[0])) { project(b.x, b.y, b.z, Q); if (inView(ctx, Q)) near.add(b.sp.sounds[0]); }
    }
    for (const sound of near) out.push({ id: 'soon', sound, soon: true });
    if (now < sung) sung = now;                                        // another hour was chosen
    if (e.light > 0.45 && !e.wet && now - sung > HUSH[e.season]) {      // it is never quite still where birds live: one of those in view sings
      const here = wild.all.filter((b) => b.sp && b.sp.song && b.sp.song[e.season] > 0.1 && !b.sp.night && SINGERS.has(b.sp.sounds[0]) && b.alpha > 0.5 && (project(b.x, b.y, b.z, Q), inView(ctx, Q)));
      sung = now;
      if (here.length) { const b = here[(turn++ * 7 + Math.floor(now)) % here.length]; project(b.x, b.y, b.z, Q); out.push({ id: b.id, sound: b.sp.sounds[0], shot: true, u: Q.u, v: Q.v, x: b.x, y: b.y, z: b.z, level: 0.75 }); }
    }
    unproject((ctx.visU0 + ctx.visU1) / 2, (ctx.visV0 + ctx.visV1) / 2, 60, Q);
    const x = Q.x, y = Q.y, bed = (kinds, n, apart, sound, level, more = {}) => { if (level > 0.02) for (const p of land.placesNear(kinds, x, y, n, apart)) { project(p.x, p.y, p.z, Q); out.push({ id: `${sound}:${p.id}`, sound, u: Q.u, v: Q.v, level: level * (0.6 + 0.4 * p.share), ...more }); } };
    const warm = e.season === 1 ? 1 : e.season === 2 ? 0.45 : 0, dry = e.wet ? 0 : 1;
    bed([KIND.MEADOW, KIND.LAWN], 4, 90, 'crickets', warm * dry * Math.max(0, 1 - e.light * 1.6), { rate: 1 });
    bed([KIND.MEADOW], 2, 140, 'crickets_far', warm * dry * (e.light > 0.5 ? 0.3 : 1.1 - e.light));
    bed([KIND.MEADOW], 1, 70, 'bumblebee', (e.season === 1 || e.season === 0 ? 0.8 : 0) * dry * (e.light > 0.6 ? 1 : 0));
    const leaf = e.season === 3 ? 0.35 : 1;
    bed([KIND.WOOD], 3, 110, 'leaves', leaf * Math.min(1, 0.18 + e.wind / 45));
    const h = herdBells(wild.all, bells, now);
    herd.level = Math.abs(now - herd.at) < 20 && now >= herd.at ? herd.level + (h.level - herd.level) * (1 - Math.exp((herd.at - now) / 1.5)) : h.level; herd.at = now;
    if (herd.level > 0.02 && h.n) { herd.x = h.x; herd.y = h.y; herd.z = h.z; }
    if (herd.level > 0.02) { project(herd.x, herd.y, herd.z, Q); out.push({ id: 'herd', sound: 'cowbells', u: Q.u, v: Q.v, x: herd.x, y: herd.y, z: herd.z, level: herd.level }); }
    return out;
  }

  return {
    id: 'nature', name: 'Animals of Kilchberg', category: 'nature', layers: ['water', 'ground_y', 'air'], priority: 32, enabledByDefault: true,
    init() { ready = false; raw = null; lastT = null; cards = []; counts = {}; },
    /** Every animal that can be seen just now, wherever it is: for the camera of the cinema mode. */
    getAnimals: (id = null) => { const out = []; if (!ready || !wild) return out; for (const b of wild.all) { if ((id && b.id !== id) || b.st === 'roost' || b.under > 0) continue; const p = wild.pose(b, P); if (p.alpha < 0.6) continue; project(p.x, p.y, p.z, Q); out.push({ id: b.id, key: b.key, u: Q.u, v: Q.v, d16: Q.d16, speed: b.v || 0, air: b.st === 'fly' || (b.kind === 'sky' && b.st !== 'sit'), soars: !!b.sp.soar, swarm: !!b.sp.swarm, tiny: b.kind === 'bird' && !(b.sp.size > 1.3), large: b.kind === 'feet' || b.key === 'swan' || !!b.sp.soar }); } return out; },
    update, getDrawables, getInspectables: () => cards, getLivingCounts: () => ({ ...counts }), getAudioSignals,
  };
}
