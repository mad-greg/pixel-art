/**
 * On the lake: rowing crews that train early in the morning, an eight with its trainer in a motorboat, and people on paddle boards on warm days.
 * Where everybody is follows from the time alone (../../sim/rowing.js); the pictures are in ../../render/rowing.js.
 */
import { HULLS, OPEN, SHUT, boardAt, coachAt, crewAt, crewsOf, guestsAt, isRough, paddlersAt, wish } from '../../sim/rowing.js?v=33.13';
import { atEdge, uOf, vOf } from '../../sim/lake_events.js?v=33.13';
import { boarder, drawBoarder, drawCoach, drawCrew } from '../../render/rowing.js?v=33.13';
import { frameOf, indexOf } from '../../render/solid.js?v=33.13';

const STORY = 'The rowing clubs of Zurich are at the Mythenquai, right beside Wollishofen. The oldest of them, the Seeclub, was founded in 1863.', ENGINE = { u: 0, v: 0 };
const WHAT = { up: 'Training, on the way to Thalwil', down: 'On the way back to Zurich', rests: 'Listening to the trainer', glides: 'Nobody rows, the boat glides' };

export function createRowingPlugin() {
  let sec = 0, sec0 = 0, t0 = 0, pace = 1, pace0 = 1, calm = 1, seen = -1, heard = 0, crews = [], boards = [], cards = [], sim = null, told = false;
  const shown = new Map(), out = [], O = new Map();
  const slot = (id) => { let o = O.get(id); if (!o) { if (O.size > 160) O.clear(); o = {}; O.set(id, o); } return o; };

  function update(_dt, ctx) {
    const c = ctx.clock || {}, live = c.clockMode !== 'deterministic' && Number.isFinite(c.zurichSecOfDay), t = live ? c.zurichSecOfDay : 15 * 3600 + ctx.tSec, fresh = seen < 0 || Math.abs(ctx.tSec - seen) > 3, dt = fresh ? 1e3 : Math.max(0, ctx.tSec - seen); seen = ctx.tSec;
    pace = live && Number.isFinite(c.speedMultiplier) ? c.speedMultiplier : 1;
    if (!live) { sec0 = t; t0 = ctx.tSec; } else if (pace !== pace0 || Math.abs(t - sec0 - (ctx.tSec - t0) * pace) > 1.2 * Math.max(1, Math.abs(pace))) { pace0 = pace; sec0 = t; t0 = ctx.tSec; }
    sec = sec0 + (ctx.tSec - t0) * pace;
    // the crews; when the weather turns bad they are gone within some seconds
    const early = live && sec >= OPEN && sec < SHUT, rough = isRough(ctx.weather); calm = Math.max(0, Math.min(1, calm + (rough ? -0.25 : 0.25) * dt)); crews = early && calm > 0 ? crewsOf(c) : []; out.length = 0;
    for (const p of crews) { const q = crewAt(p, sec, slot(p.id)); if (!q) continue; q.edge = atEdge(q.x, q.y); if (p.coach) { q.boat = coachAt(p, sec, slot(`${p.id}:boat`)); if (q.boat) { q.boat.edge = atEdge(q.boat.x, q.boat.y); if (!q.boat.edge) q.boat = null; } } if (q.edge || q.boat) out.push(q); }
    // the boards; whoever would not have gone out in this weather leaves the picture softly
    boards = []; const here = new Set();
    if (ctx.mode !== 'night') paddlersAt(live ? c : null, sec, (b, g, u, T, o) => {
      const id = `${b.i}|${g}|${o.seed}`, want = o.need < wish(live ? c : null, ctx.weather, o.begins) ? 1 : 0; let a = shown.get(id); a = a === undefined || fresh ? want : Math.max(0, Math.min(1, a + (want ? 0.3 : -0.3) * dt)); shown.set(id, a); here.add(id); if (a <= 0) return;
      const many = o.party === 'two' ? 2 : 1;
      for (let i = 0; i < many; i++) { const q = boardAt(b, u, T, many > 1 ? (i ? 1.7 : -1.7) : 0, slot(`${id}|${i}`)); q.id = `board:${b.i}:${g}:${o.seed % 9973}:${i}`; q.a = a * q.alpha * atEdge(q.x, q.y, 14); q.n = (o.seed + i * 7919) % 100003; q.party = o.party; q.u = u; q.T = T; if (q.a > 0) boards.push(q); }
    });
    for (const id of shown.keys()) if (!here.has(id)) shown.delete(id);
    const s = ctx.shared && ctx.shared.vesselSim, any = crews.length > 0 || boards.length > 0;                      // the other boats keep clear
    if (s && s.setGuests && (s !== sim || any !== told)) { s.setGuests(any ? guestsAt(() => crews, () => boards) : null, 'rowing'); sim = s; told = any; }
  }
  const faded = (g, a, draw) => { if (a >= 0.999) { draw(); return; } const was = g.globalAlpha; g.globalAlpha = was * a; draw(); g.globalAlpha = was; };

  function getDrawables(cam, ctx) {
    cards = []; if (!out.length && !boards.length) return [];
    const { worldW, worldH, wScale, mode, tSec } = ctx, k = 4 * wScale * cam.scale, dpr = cam.dpr > 0 ? cam.dpr : 1, grow = Math.max(1, Math.min(1.7, 0.13 / Math.max(1e-4, cam.scale / dpr))), list = [], dark = mode === 'night' || (ctx.clock && sec < 6.6 * 3600 && mode === 'sunset' && ctx.clock.month !== 6);
    const card = (id, q, r, title, sub, more) => cards.push({ kind: 'boat', id: `rowing:${id}`, moves: true, radiusCss: Math.max(10, Math.min(38, (r * k) / dpr)), title, sub, ...more, wx: uOf(q.x) * worldW, wy: vOf(q.y) * worldH });
    const place = (q) => { const idx = indexOf(q.dx, q.dy), wx = uOf(q.x) * worldW, wy = vOf(q.y) * worldH; return [idx, frameOf(cam, wx, wy, idx, wScale, grow), wy]; };
    for (const q of out) {
      const p = q.crew, H = HULLS[p.kind], [idx, f, wy] = place(q), egg = p.coach ? 'rowing' : undefined, rate = q.stage === 'rests' || q.stage === 'glides' ? 'none just now' : `${Math.round(q.rate)} a minute`;
      card(p.id, q, H.L / 3, p.coach ? 'Rowing eight' : H.name, WHAT[q.stage], { egg, specs: [['From', 'Mythenquai, Zurich'], ['Crew', H.cox ? '8 rowers and a cox' : `${H.crew} ${H.crew > 1 ? 'rowers' : 'rower'}`], ['Strokes', rate], ['Speed', `${(q.v * 3.6).toFixed(0)} km/h`]], story: STORY });
      if (ctx.inView(f.ox, f.oy, (H.L / 2 + 16) * f.k)) list.push({ layer: 'water', sortY: wy, draw: (g) => faded(g, calm * q.edge, () => drawCrew(g, f, q, idx, tSec, mode, false, dark)) });
      const b = q.boat; if (!b) continue; const [i2, f2, y2] = place(b);
      card(`${p.id}:boat`, b, 2.6, 'Motorboat of the trainer', b.call ? 'The trainer speaks through the megaphone' : 'Driving beside the eight', { egg, specs: [['On board', 'Trainer and driver'], ['Megaphone', 'only towards the lake']], story: 'The megaphone may only be used towards the open lake, so that people on the shore can sleep. This is why the motorboat drives between the crew and the shore.' });
      if (ctx.inView(f2.ox, f2.oy, 22 * f2.k)) list.push({ layer: 'water', sortY: y2, draw: (g) => faded(g, calm * b.edge, () => drawCoach(g, f2, b, i2, tSec, mode, false, dark)) });
    }
    for (const q of boards) {
      const [idx, f, wy] = place(q), look = boarder(q.n), rest = q.v < 0.3, pose = q.party === 'kneels' || q.ashore > 0.4 ? 'kneels' : q.party === 'sits' || (rest && q.n % 3 === 0) ? 'sits' : 'stands', rides = q.party === 'dog' || q.party === 'child' ? q.party : null;
      card(q.id, q, 1.8, 'Stand-up paddler', q.ashore > 0.4 ? (q.u < q.T / 2 ? 'Just setting out' : 'Coming ashore') : rest ? 'Taking a rest' : q.party === 'dog' ? 'Out with the dog' : q.party === 'child' ? 'Out with a child' : q.party === 'two' ? 'Out with a friend' : 'Going round the bay', {});
      if (ctx.inView(f.ox, f.oy, 8 * f.k)) list.push({ layer: 'water', sortY: wy, draw: (g) => faded(g, q.a, () => drawBoarder(g, cam, f, q, idx, tSec, mode, look, pose, rides)) });
    }
    return list;
  }

  function getAudioSignals() {
    const list = [], step = sec - heard, quick = step <= 0 || step > 2 || pace > 2.5, from = heard; heard = sec; if (!out.length && !boards.length) return list;
    const put = (id, sound, q, o) => list.push({ id: `rowing:${id}`, sound, u: uOf(q.x), v: vOf(q.y), moves: true, ...o });
    for (const q of out) {
      const p = q.crew, b = q.boat; if (b && calm > 0.5) put(`${p.id}:motor`, 'boat_motor', b, { level: (0.05 + 0.2 * b.r) * b.edge, rate: 0.82 + 0.3 * b.r });
      if (quick || calm < 0.5) continue;
      const u0 = from - p.t0, u1 = sec - p.t0; if (u0 < 0 || u1 > p.out.T) continue;
      if (q.effort > 0.5 && Math.floor(p.out.phase(u1)) !== Math.floor(p.out.phase(u0))) { const n = Math.floor(p.out.phase(u1)); put(`${p.id}:oar${n % 3}`, 'oar', q, { shot: true, level: p.kind === 'eight' ? 1 : p.kind === 'single' ? 0.3 : 0.5, rate: 0.94 + 0.03 * ((n * 5) % 5), variant: n }); }
      if (b && b.call) { const was = coachAt(p, from, ENGINE).call; if (b.call.at >= 0 && (!was || was.at < 0)) { const n = b.call.n; put(`${p.id}:voice${n % 2}`, 'megaphone', b, { shot: true, exact: true, level: 0.85 + 0.15 * ((n * 7) % 3) / 2, rate: 0.93 + 0.035 * ((n * 11) % 5), variant: (n * 5 + (n >> 2)) % 7 }); } }
    }
    if (!quick && boards.length) { const n = Math.floor(sec / 1.1); if (n !== Math.floor(from / 1.1)) { const q = boards[(Math.imul(n, 2654435761) >>> 9) % boards.length]; if (q.v > 0.5) put(`board${n % 4}`, 'oar', q, { shot: true, level: 0.16, rate: 1.2 + 0.05 * (n % 5), variant: n }); } }
    return list;
  }
  return {
    id: 'rowing', name: 'Rowing crews and paddle boards', category: 'boats', layers: ['water'], priority: 39, enabledByDefault: true,
    init() { sim = null; told = false; seen = -1; shown.clear(); O.clear(); }, update, getDrawables, getInspectables: () => cards, getAudioSignals,
    getLivingCounts: () => ({ rowingBoats: out.length, paddlers: boards.length }),
  };
}
