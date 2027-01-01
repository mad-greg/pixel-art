/**
 * Two scenes on the lake.
 *   - Every 20 June the Minerva, the first steamship here, launched on that day in 1835: she comes from Zurich, lies far out off Bendlikon, and flat rowing
 *     boats bring her passengers out from the harbour and fetch those who arrive. Passengers of 1835 walk to the landing stage, people of today look on.
 *   - On Tuesday and Thursday mornings the work boat of the lake station: from the Navillegut to three places, where two people take samples of the water.
 * Where everybody is follows from the time alone (../../sim/lake_events.js); the pictures are in ../../render/lake_events.js.
 */
import { BEAT, BELLS, CALLS, DONE, GATE, LAKE, OPEN, POINTS, READY, SHUT, TRAVELLERS, WATCHERS, deckOf, depthOf, guestsAt, isMinervaDay, isResearchDay, isStorm, onShip, planOf, researchAt, run, shipAt, smooth, travellerAt, uOf, vOf, weidlingAt, whenAt } from '../../sim/lake_events.js?v=33.13';
import { BRIDGE, deckHeight, drawCrew, drawMinerva, drawTackle, drawTub, drawWeidling, forget } from '../../render/lake_events.js?v=33.13';
import { BOATMEN, CAPTAIN, SAILOR, crew, drawFigure, onlooker, passenger } from '../../render/lake_figures.js?v=33.13';
import { RISE, frameOf, indexOf } from '../../render/solid.js?v=33.13';

const clockName = (t) => `${String(Math.floor(t / 3600)).padStart(2, '0')}:${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}`;
/** Who stays on board: metres ahead, side (1: towards the viewer), sitting or not. */
const ABOARD = [[-11.4, 1.1, 1], [-10.5, 1.15, 1], [-9.0, 1.1, 1], [-6.6, 1.1, 1], [-5.7, 1.15, 1], [-10.9, -1.1, 1], [-9.8, -1.1, 1], [-7.4, -1.15, 1], [-6.3, -1.1, 1], [-4.8, -1.1, 0], [5.0, 1.5, 0], [7.5, 1.45, 0], [9.6, 1.1, 0], [10.4, 0.7, 0], [7.9, -1.4, 0], [6.2, -1.5, 0], [10.6, -0.7, 0], [4.4, -1.4, 0]].map(([l, w, sit], i) => ({ l, w, sit: !!sit, look: passenger(i * 13 + 5), ph: i * 2.4, wave: !sit && i % 3 !== 1 }));
const LOOKS = TRAVELLERS.map((q) => passenger(q.look)), TODAY = WATCHERS.map((q) => onlooker(q.look, false));
const TIMETABLE = CALLS.map((d) => d.name).join(' · ');
const STEPS = { drop: 'Arrived at a measuring point', disc: 'Lowering a white disc into the water', down: 'Lowering a white disc into the water', look: 'Looking how deep the white disc can be seen', up: 'Lowering a white disc into the water', down2: 'Lowering a white disc into the water', raise: 'Pulling up the white disc', note: 'Writing down the result', fetch: 'Getting the water bottle ready', carry: 'Getting the water bottle ready', hook: 'Hanging the water bottle on the line', wait: 'Closing the bottle under water', take: 'Taking the full bottle on board', back: 'Taking the full bottle on board', fill: 'Filling small bottles with lake water' };

export function createLakeEventsPlugin() {
  let minerva = false, research = false, sec = 0, sec0 = 0, t0 = 0, pace = 1, pace0 = 1, cards = [], sim = null, told = '', calm = 1, seen = -1, heard = 0;
  let ship = null, tub = null;
  const S = {}, B = [{}, {}, {}], R = {}, T = TRAVELLERS.map(() => ({})), A = [], D = [], boats = [null, null, null];

  function tell(ctx) {                                                   // the other boats keep clear of ours
    const s = ctx.shared && ctx.shared.vesselSim, key = `${+minerva}${+research}`; if (!s || !s.setGuests || (s === sim && key === told)) return;
    if (minerva || research) s.setGuests(guestsAt(minerva, research)); else if (told !== '' && told !== '00') { s.setGuests(null); forget(); }
    sim = s; told = key;
  }
  function update(_dt, ctx) {
    const c = ctx.clock || {}, t = c.zurichSecOfDay, live = c.clockMode !== 'deterministic';
    minerva = live && isMinervaDay(c) && t >= OPEN && t < SHUT;
    const works = live && isResearchDay(c) && t >= READY && t < DONE, rough = works && isStorm(ctx.weather);
    if (!works) { research = false; seen = -1; } else {                  // when a storm comes up she is gone within some seconds
      if (seen < 0) calm = rough ? 0 : 1; else calm = Math.max(0, Math.min(1, calm + (rough ? -0.25 : 0.25) * Math.max(0, Math.min(1, ctx.tSec - seen))));
      seen = ctx.tSec; research = calm > 0;
    }
    tell(ctx);
    if (!minerva && !research) { ship = null; tub = null; boats[0] = boats[1] = boats[2] = null; return; }
    pace = Number.isFinite(c.speedMultiplier) ? c.speedMultiplier : 1;
    if (pace !== pace0 || Math.abs(t - sec0 - (ctx.tSec - t0) * pace) > 1.2 * Math.max(1, Math.abs(pace))) { pace0 = pace; sec0 = t; t0 = ctx.tSec; }
    sec = sec0 + (ctx.tSec - t0) * pace;
    ship = minerva ? shipAt(sec, S) : null; for (let i = 0; i < 3; i++) boats[i] = minerva ? weidlingAt(i, sec, B[i]) : null;
    tub = research ? researchAt(sec, R) : null;
  }

  const faded = (g, a, draw) => { if (a >= 0.999) { draw(); return; } const was = g.globalAlpha; g.globalAlpha = was * a; draw(); g.globalAlpha = was; };
  const waving = (t, ph, up = 1.6) => [[0.3 + 0.12 * Math.sin(t * 7 + ph), up], null];
  /** The place at her side where somebody is just getting in or out: there a sailor lends a hand. */
  const helpsAt = (q) => { if (q.stage !== 'lies') return null; for (let i = 0; i < 3; i++) { const p = planOf(q.c, i); if (sec > p.here && sec < p.off && TRAVELLERS.some((o) => o.p === p && sec > o.climb - 3 && sec < o.climb + 9)) return p; } return null; };

  /** The Minerva, her rowing boats and her passengers are ghosts: one sees through them, now a little more, now a little less. */
  const ghost = (t, ph = 0) => 0.6 + 0.07 * Math.sin(t * 0.8 + ph) + 0.04 * Math.sin(t * 1.9 + ph * 2);

  /** The pale mist she comes in: three soft clouds that drift a little. */
  const mist = (g, x, y, k, t) => {
    for (const [dx, dy, r, ph] of [[0, -2.6, 21, 0], [-9, 0.4, 14, 2], [10, -0.6, 13, 4]]) {
      g.save(); g.translate(x + (dx + 1.2 * Math.sin(t * 0.23 + ph)) * k, y + dy * k); g.scale(1, 0.5);
      const c = g.createRadialGradient(0, 0, 0, 0, 0, r * k); c.addColorStop(0, 'rgba(206,228,240,0.42)'); c.addColorStop(0.5, 'rgba(196,222,238,0.2)'); c.addColorStop(1, 'rgba(190,218,236,0)');
      g.fillStyle = c; g.fillRect(-r * k, -r * k, 2 * r * k, 2 * r * k); g.restore();
    }
  };

  function getDrawables(cam, ctx) {
    cards = [];
    if (!minerva && !research) return [];
    const { depthMgr, worldW, worldH, wScale, mode, tSec } = ctx, k = 4 * wScale * cam.scale, m = 4 * wScale, dpr = cam.dpr > 0 ? cam.dpr : 1, list = [], grow = Math.max(1, Math.min(2, 0.13 / Math.max(1e-4, cam.scale / dpr)));
    const X = (x) => ctx.toX(uOf(x)), Y = (y) => ctx.toY(vOf(y)), masks = !!(depthMgr && depthMgr.evalWalkerD16), landD16 = (wx, wy) => (masks ? depthMgr.evalWalkerD16(wx, wy, null, worldW, worldH, false) : 0);
    const card = (o, x, y) => { o.wx = uOf(x) * worldW; o.wy = vOf(y) * worldH; cards.push(o); };
    const ashore = (x, y, draw, hides = true) => { const wx = uOf(x) * worldW, wy = vOf(y) * worldH; list.push({ layer: 'ground_y', sortY: wy, depthMasked: masks && hides, wx, wy, d16: landD16(wx, wy), extraVertPx: 3, bounds: { ex: 0.9 * m, eyUp: 2.3 * m, eyDn: 0.5 * m }, draw }); };

    if (minerva) {
      if (ship) {
        const q = ship, idx = indexOf(q.dx, q.dy), f = frameOf(cam, uOf(q.x) * worldW, vOf(q.y) * worldH, idx, wScale), near = q.near;
        q.sAt = (t) => run(q.c, sec + t - tSec); q.steam = 0.8 * (1 - q.r);
        if (ctx.inView(f.ox, f.oy, 84 * k)) {
          const far = [], close = [], person = (l, w, z, look, pose) => (w * near > 0 ? close : far).push([f.s * l + f.c * w, l, w, z, look, pose]), forward = f.c > 0 ? 1 : -1;
          if (k > 2.4) {
            for (const p of ABOARD) person(p.l, p.w * near, deckHeight(p.l) + (p.sit ? 0.42 : 0), p.look, { face: Math.sin(tSec * 0.07 + p.ph) > 0 ? 1 : -1, sit: p.sit, bare: true, hands: p.wave && q.stage !== 'comes' && Math.sin(tSec * 0.23 + p.ph) > 0.55 ? waving(tSec, p.ph) : undefined });
            TRAVELLERS.forEach((p, i) => { if (p.c !== q.c) return; const o = travellerAt(p, sec, T[i]); if (!o || (o.where !== 'deck' && !(o.where === 'over' && o.f > 0.8))) return; const [l, w] = deckOf(p, near); person(l, w, deckHeight(l), LOOKS[i], { face: p.back < 0.5 ? 1 : -1, bare: true, hands: p.back > 0.7 && o.where === 'deck' && q.stage === 'goes' ? waving(tSec, i) : undefined }); });
            const busy = helpsAt(q); if (busy) person(busy.l + 0.9, near * 1.35, deckHeight(busy.l), SAILOR, { face: -forward, lean: 0.35, bare: true, hands: [[0.55, 0.95], null] }); else person(3.9, near * 1.2, deckHeight(4), SAILOR, { face: forward, bare: true });
          }
          const paint = (g, who, bob) => { who.sort((a, b) => a[0] - b[0]); for (const [, l, w, z, look, pose] of who) { const p = f.at(l, w, z); drawFigure(g, p[0], p[1] + bob, k, look, pose, mode); } }, points = q.stage === 'slows' || (q.stage === 'goes' && q.s < 60);
          list.push({ layer: 'water', sortY: vOf(q.y) * worldH, draw: (g) => faded(g, q.alpha * ghost(tSec), () => { mist(g, f.ox, f.oy, k, tSec); drawMinerva(g, f, q, idx, tSec, mode, false, {
            whenAt: (s) => tSec - (sec - whenAt(q.c, s)), view: [cam.width, cam.height], far: (c, bob) => paint(c, far, bob),
            close: (c, bob) => {
              if (k > 2.4) {
                const a = f.at(0.05, near * 1.2, BRIDGE), b = f.at(-13.35, 0, deckHeight(-13.35)), h = 0.16 * Math.sin(tSec * 0.9);
                drawFigure(c, b[0], b[1] + bob, k, SAILOR, { face: forward, bare: true, lean: 0.1, hands: [[0.42, 0.95 + h], [0.4, 0.75 - h]] }, mode); drawFigure(c, a[0], a[1] + bob, k, CAPTAIN, { face: forward, bare: true, hands: points ? [[0.55, 1.25], null] : undefined }, mode);
              }
              paint(c, close, bob);
            },
          }); }) });
        }
        const c = q.c, to = c.way > 0 ? 'Rapperswil' : 'Zurich';
        card({ kind: 'boat', id: 'event:minerva', moves: true, egg: 'minerva', radiusCss: Math.max(20, Math.min(60, (9 * k) / dpr)), title: 'The ghost of the Minerva', sub: { comes: `Coming from ${c.way > 0 ? 'Zurich' : 'Rapperswil'}`, slows: 'Slowing down to stop off Bendlikon', lies: 'Stopped off Bendlikon to change passengers', goes: `On her way to ${to}` }[q.stage],
          specs: [['Launched', '20 June 1835, Stadelhofen'], ['First trip', '19 July 1835'], ['Built in', 'England, first named “Vulkan”'], ['Route', 'Zurich – Rapperswil'], ['Off Bendlikon', TIMETABLE]],
          story: 'The Minerva was the first steamship on Lake Zurich. She was launched on 20 June 1835 and made her first trip on 19 July 1835. Every year on these two days her ghost sails here again, with her passengers. The villages had no landing stages then, so rowing boats bring the passengers to her.' }, q.x, q.y);
      }
      // ---- who travels: in the boats, over the side, on the shore
      const riders = [[], [], []], over = [];
      TRAVELLERS.forEach((p, i) => {
        if (Math.abs(sec - p.c.at) > 2400) return;
        const o = travellerAt(p, sec, T[i]), b = boats[p.i]; if (!o) return;
        let x, y, sub;
        if (o.where === 'boat' && b) { riders[p.i].push([o, i]); [x, y] = onShip(b, o.l, o.w, A); sub = p.aboard ? 'On the way to the Minerva' : 'On the way to the harbour'; } else if (o.where === 'over' && b && ship) {
          const [l, w] = deckOf(p, ship.near), d = onShip(ship, l, w, D), s = onShip(b, p.seat[0], p.seat[1], A), v = smooth(o.f), z = 0.25 + (deckHeight(l) - 0.25) * v + 0.62 * Math.sin(Math.PI * v);
          x = s[0] + (d[0] - s[0]) * v; y = s[1] + (d[1] - s[1]) * v; sub = p.aboard ? 'Climbing on board the Minerva' : 'Climbing into the rowing boat'; if (o.f <= 0.8) over.push([x, y, z, i, d[0] - s[0], o.f, p.i]);
        } else if (o.where === 'shore') {
          x = o.x; y = o.y; sub = p.aboard ? 'Waiting for the boat to the Minerva' : 'Just arrived with the Minerva'; const sx = X(x), sy = Y(y) - o.lift * RISE * k;
          if (k > 2 && ctx.inView(sx, sy, 3 * k)) {
            const face = o.walk ? (o.dx < 0 ? -1 : 1) : p.back < 0.6 ? 1 : -1, wave = !o.walk && !!ship && ship.stage !== 'comes' && Math.sin(tSec * 0.3 + i * 1.9) > 0.7, a = o.alpha;
            ashore(x, y, (g) => faded(g, a * ghost(tSec, i), () => drawFigure(g, sx, sy, k, LOOKS[i], { face, walk: o.walk ? tSec * 6.2 + i : undefined, bare: o.lift < 0, hands: wave ? waving(tSec, i) : undefined }, mode)), y < GATE[1] + 1);
          }
        } else return;
        card({ kind: 'boat', id: `minerva:guest:${p.id}`, moves: true, egg: 'minerva', radiusCss: 9, title: 'Ghost of a passenger', sub, specs: [['Dressed as in', '1835'], ['Ship', `Minerva, ${p.c.name}`], ['Going to', p.aboard ? (p.c.way > 0 ? 'Rapperswil' : 'Zurich') : 'Bendlikon']] }, x, y);
      });
      // ---- the Weidlinge
      for (let i = 0; i < 3; i++) {
        const q = boats[i]; if (!q) continue;
        const idx = indexOf(q.dx, q.dy), wx = uOf(q.x) * worldW, wy = vOf(q.y) * worldH, f = frameOf(cam, wx, wy, idx, wScale, grow), next = q.stage === 'harbour' ? CALLS.find((c) => planOf(c, i).leave > sec) : null, full = riders[i].length;
        if (ctx.inView(f.ox, f.oy, 18 * f.k)) {
          let sortY = wy;                                                // beside the long ship her side decides, not the middle
          if (ship) { const rx = q.x - ship.x, ry = q.y - ship.y, w = rx * LAKE[0] + ry * LAKE[1], sy = vOf(ship.y) * worldH; if (Math.abs(rx * ship.dx + ry * ship.dy) < 26) sortY = w > 0 ? Math.max(sortY, sy + 1 + w) : Math.min(sortY, sy - 1 + w); }
          const forward = f.c > 0 ? 1 : -1;
          const people = (g, bob) => {
            if (f.k < 2.4) return;
            for (const [, o, n] of riders[i].map(([o, n]) => [f.s * o.l + f.c * o.w, o, n]).sort((a, b) => a[0] - b[0])) { const p = f.at(o.l, o.w, 0.36); drawFigure(g, p[0], p[1] + bob, f.k, LOOKS[n], { face: n % 5 === 0 ? -forward : forward, sit: true, bare: true, hands: q.stage === 'back' && Math.sin(tSec * 0.25 + n * 2.1) > 0.8 ? waving(tSec, n, 1.15) : undefined }, mode); }
          };
          const man = (g, o) => {
            if (f.k < 2.4) return;
            const rest = q.stage === 'harbour' && i !== 1, at = f.at(-3.1 - (o.rows ? o.sweep * 0.16 : 0), 0, rest ? 0.45 : 0.1), kk = f.k * BOATMEN[i].tall, to = (w) => { const p = f.at(-2.72 - o.sweep * 0.3, w, 1.22 - o.lift * 0.2); return [((p[0] - at[0]) / kk) * forward, (at[1] - p[1]) / kk]; };
            drawFigure(g, at[0], at[1], f.k, BOATMEN[i], rest ? { face: forward, sit: true, bare: true } : { face: forward, bare: true, lean: o.rows ? 0.22 - 0.2 * o.sweep : 0.05, hands: [to(0.2), to(-0.2)] }, mode);
          };
          list.push({ layer: 'water', sortY, draw: (g) => faded(g, q.alpha * ghost(tSec, i + 1), () => drawWeidling(g, f, q, idx, tSec, mode, false, { people, man })) });
          for (const [x, y, z, n, dx, u, b] of over) if (b === i && k > 2.4) { const sx = X(x), sy = Y(y) - z * RISE * k; list.push({ layer: 'water', sortY: sortY + 0.5, draw: (g) => faded(g, ghost(tSec, n), () => drawFigure(g, sx, sy, k, LOOKS[n], { face: dx < 0 ? -1 : 1, bare: true, walk: u * 9, hands: [[0.42, 1.2], null] }, mode)) }); }
        }
        const load = full ? ` with ${full} passenger${full > 1 ? 's' : ''}` : '';
        card({ kind: 'boat', id: `weidling:${i}`, moves: true, egg: 'minerva', radiusCss: Math.max(11, Math.min(30, (3.6 * k) / dpr)), title: 'Weidling', sub: { harbour: next ? `Waiting, rows out to the Minerva at ${clockName(planOf(next, i).leave)}` : 'Back from the last trip of the day', out: `Rowing out to the Minerva${load}`, ship: 'Beside the Minerva', back: `Rowing back to the harbour${load}` }[q.stage], specs: [['What', 'Small flat rowing boat'], ['Goes from', 'Harbour of Bendlikon'], ['Minerva stops at', TIMETABLE]], story: 'There were no landing stages for the first steamship in 1835. Rowing boats like this one took the passengers out to her.' }, q.x, q.y);
      }
      // ---- people of today who look on
      if (k >= 2) WATCHERS.forEach((p, i) => {
        if (sec < p.from || sec > p.to) return;
        const sx = X(p.x), sy = Y(p.y); if (!ctx.inView(sx, sy, 3 * k)) return;
        const a = Math.min(smooth((sec - p.from) / 5), smooth((p.to - sec) / 5)), here = !!ship && Math.abs(ship.s) < 420, films = here && p.film, face = ship ? (ship.x > p.x ? 1 : -1) : Math.sin(tSec * 0.1 + p.ph) > 0 ? 1 : -1, hands = films ? [[0.36, 1.32], [0.3, 1.28]] : here && p.wave && Math.sin(tSec * 0.28 + p.ph) > 0.35 ? waving(tSec, p.ph) : undefined;
        ashore(p.x, p.y, (g) => faded(g, a, () => { drawFigure(g, sx, sy, k, TODAY[i], { face, hands }, mode); if (films && k > 5) { g.fillStyle = '#23262e'; g.fillRect(sx + face * 0.36 * k - 0.09 * k, sy - 1.42 * k, 0.18 * k, 0.11 * k); } }));
        card({ kind: 'boat', id: `minerva:watcher:${p.id}`, egg: 'minerva', radiusCss: 8, title: 'Watching the Minerva', sub: here ? 'She is out on the lake now' : 'Waiting for the steamship', specs: [['Off Bendlikon', TIMETABLE]] }, p.x, p.y);
      });
    }

    if (tub) {
      const q = tub, idx = indexOf(q.dx, q.dy), wx = uOf(q.x) * worldW, wy = vOf(q.y) * worldH, f = frameOf(cam, wx, wy, idx, wScale, grow), w = ctx.weather || {}, snow = q.kind === 'quay' && !!w.snowCover, wet = (w.precipitationMm || 0) > 0.05 || ['rain', 'drizzle'].includes(w.condition), cold = ['winter', 'late_autumn'].includes(w.season) || (Number.isFinite(w.temperatureC) && w.temperatureC < 9), looks = crew(cold, wet), deep = depthOf(q);
      if (ctx.inView(f.ox, f.oy, 34 * f.k)) list.push({ layer: 'water', sortY: wy, draw: (g) => faded(g, q.alpha * calm, () => drawTub(g, f, q, idx, tSec, mode, false, snow, { people: (c) => { if (f.k > 2.4) drawCrew(c, f, q, tSec, looks, mode); }, tackle: (c, bob) => drawTackle(c, f, q, tSec, mode, deep, bob) })) });
      const s = q.step, d = s && s.depth !== undefined ? (s.depth ? `${s.depth} m deep` : 'the surface') : null;
      const sub = s ? { lower: `Lowering a bottle to take water from ${d}`, haul: `Pulling up water from ${d}` }[s.what] || STEPS[s.what] : q.kind === 'way' ? (q.q.leg > 2 ? 'On the way back' : `On the way to measuring point ${q.q.leg + 1}`) : q.q.home ? 'Back at the Navillegut' : 'Getting ready at the Navillegut, leaves at 08:30';
      card({ kind: 'boat', id: 'event:research_boat', moves: true, egg: 'research_boat', radiusCss: Math.max(14, Math.min(34, (3.4 * k) / dpr)), title: 'Research boat', sub, specs: [['From', 'Limnological Station, University of Zurich'], ...(s ? [['Measuring point', `${q.q.i + 1} of ${POINTS.length}`]] : []), ...(d ? [['Water from', d]] : []), ['Goes out', 'Tuesday and Thursday mornings']], story: 'The Limnological Station has been in Kilchberg since 1977, in the Navillegut at the lake. Two people take water samples and check how clear the lake is.' }, q.x, q.y);
    }
    return list;
  }

  function getAudioSignals() {
    if (!minerva && !research) return [];
    const out = [], put = (id, sound, x, y, o) => out.push({ id, sound, u: uOf(x), v: vOf(y), moves: true, ...o }), step = sec - heard, quick = step <= 0 || step > 3 || pace > 2.5, from = heard; heard = sec;
    if (ship) {
      const q = ship, e = q.alpha;
      if (q.r > 0.02) put('minerva:paddle', 'paddle_beat', q.x, q.y, { level: e * (0.25 + 0.75 * q.r), rate: 0.45 + 0.55 * q.r });
      put('minerva:steam', 'ship_steam', q.x, q.y, { level: e * (0.45 + 0.4 * q.r), rate: 1 });
      if (q.stage === 'lies') put('minerva:people', 'people', q.x, q.y, { level: 0.5, rate: 1 });
      if (!quick) for (const b of BELLS) if (b > from + 0.4 && b <= sec + 0.4) put('minerva:bell', 'ship_bell', q.x, q.y, { shot: true, exact: true, wait: b - sec, level: 1, rate: 1 });
    }
    for (let i = 0; i < 3; i++) {                                        // each stroke of the oars in time with the picture
      const q = boats[i]; if (!q || quick || q.r < 0.15) continue;
      const start = q.stage === 'out' ? q.p.leave : q.p.off, n = Math.floor((sec - start) / BEAT); if (n !== Math.floor((from - start) / BEAT)) put(`weidling:${i}`, 'oar', q.x, q.y, { shot: true, exact: true, variant: (n * 5 + i) % 3, level: 0.5 + 0.5 * q.r, rate: 0.94 + 0.04 * ((n * 7 + i) % 4) });
    }
    if (tub && calm > 0.5) {
      const q = tub, s = q.step; if (q.kind === 'way') put('research:motor', 'boat_motor', q.x, q.y, { level: 0.1 + 0.3 * q.r, rate: 0.7 + 0.35 * q.r });
      if (s && !quick && (s.what === 'lower' || s.what === 'haul')) { const at = s.what === 'lower' ? s.from + 2.4 : s.to - 2.4; if (from < at && sec >= at) put('research:plop', 'plop', q.x, q.y, { shot: true, level: 0.9, rate: 0.7 }); }
    }
    return out;
  }

  return {
    id: 'lake_events', name: 'Minerva & research boat', category: 'events', layers: ['water', 'ground_y'], priority: 38, enabledByDefault: true,
    init() { sim = null; told = ''; cards = []; seen = -1; }, update, getDrawables, getInspectables: () => cards, getAudioSignals,
    getLivingCounts: () => ({ minerva: ship ? 1 : 0, weidlinge: minerva ? 3 : 0, researchBoat: tub ? 1 : 0 }),
  };
}
