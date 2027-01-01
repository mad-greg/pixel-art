/**
 * Voices. Every object that makes a sound has its own: a loop that follows it, or a single call that starts where it is. There are only so many at a
 * time; the ones that would be heard best get them.
 *
 * A source is { id, sound, u, v, level, rate, loop | shot, wide }, on the ground there or, with { x, y, z } in metres, in the air; `shot` plays once, `wide` fills the whole room (rain, wind). The mixer works on any
 * audio context, also on one that only computes: that is how the mix is measured.
 *
 * Crowds (CROWDS in kinds.js) are two recordings at once, each from another place in it and a little faster or slower, louder and softer by turns; every
 * ten seconds or so one of them is replaced by a third. So nobody hears the same voices come round again.
 */
import { earOf, hear, placeOf } from './ear.js?v=33.13';
import { CROWDS, KINDS, strength } from './kinds.js?v=33.13';
import { echo } from './make.js?v=33.13';

const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822519); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
const LAYER = 0.71;                                                    // two that play at once are as loud as one
const LATE = { depart: 1, station_chime: 2, ship_horn: 3, bell: 1.2, train_door: 1.5, thunder: 4, cheer: 2, humming0: 4, humming1: 4, humming2: 4, humming3: 4, alphorn: 4 };      // seconds these may wait for their file

export function createMixer(ctx, bank, { most = 26, room = true } = {}) {
  const out = ctx.createGain(), stop = ctx.createDynamicsCompressor(), end = ctx.createGain(), sum = ctx.createGain(), wet = room ? ctx.createConvolver() : null;
  sum.gain.value = 1; sum.connect(out); out.connect(stop); stop.connect(end);      // nothing evens out the loudness; the limiter only catches what would distort
  stop.threshold.value = -4; stop.knee.value = 2; stop.ratio.value = 20; stop.attack.value = 0.002; stop.release.value = 0.12; end.gain.value = 0.78;
  if (wet) { wet.buffer = echo(ctx); wet.connect(sum); }
  const loops = new Map(), shots = [], waiting = [], pos = new Map(), crowds = new Map(), told = {}, calls = {}, o = {}, spot = {};
  let ear = null, ground = null, serial = 0;

  function voice(it, sound, id, rate, variant) {
    const src = ctx.createBufferSource(), low = ctx.createBiquadFilter(), gain = ctx.createGain(), pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null, send = wet ? ctx.createGain() : null;
    const [from, len] = it.at[variant % it.at.length];
    src.buffer = it.buffer; src.playbackRate.value = rate;
    low.type = 'lowpass'; low.Q.value = 0.4; gain.gain.value = 0;
    src.connect(low); low.connect(gain);
    if (pan) { gain.connect(pan); pan.connect(sum); } else gain.connect(sum);
    if (send) { (pan || gain).connect(send); send.connect(wet); }        // the echo stays on the side the sound comes from
    const db = it.db ? it.db[variant % it.at.length] : -20;
    const v = { fix: 10 ** (-db / 20), src, low, gain, pan, send, sound, id, from, len, ended: false };
    src.onended = () => { v.ended = true; for (const n of [src, low, gain, pan, send]) if (n) n.disconnect(); };
    return v;
  }
  /** Moves a voice to what is heard now; `t`: how quickly. */
  function set(v, h, g, rate, now, t) {
    if (t) {
      v.gain.gain.setTargetAtTime(g * v.fix, now, t); v.low.frequency.setTargetAtTime(h.cut, now, t); v.src.playbackRate.setTargetAtTime(rate, now, t);
      if (v.pan) v.pan.pan.setTargetAtTime(h.pan, now, t); if (v.send) v.send.gain.setTargetAtTime(h.room, now, t);
    } else {
      v.gain.gain.setValueAtTime(g * v.fix, now); v.low.frequency.setValueAtTime(h.cut, now); v.src.playbackRate.setValueAtTime(rate, now);
      if (v.pan) v.pan.pan.setValueAtTime(h.pan, now); if (v.send) v.send.gain.setValueAtTime(h.room, now);
    }
    v.g = g;
  }
  const quiet = (v, now, t = 0.12) => { v.gain.gain.cancelScheduledValues(now); v.gain.gain.setTargetAtTime(0, now, t); try { v.src.stop(now + t * 6); } catch { /* has ended */ } };

  /** Where a source is heard from (in `o`), and how strongly. */
  const listen = (s) => { if (s.wide) { o.way = o.loss = 0; o.pan = s.pan || 0; o.room = 0; o.cut = s.cut || 17000; } else hear(ear, s.z === undefined ? placeOf(s.u, s.v, ground, spot) : s, s.u, o); return o; };
  const power = (s, k, h, level = 1) => (level > 0 ? strength((s.loud || k[1]) + 20 * Math.log10(level) - h.loss + (s.wide ? 0 : ear.lift)) : 0);

  /** A crowd becomes the two recordings that play for it just now. */
  function both(s, now, list) {
    const id = `${s.sound}|${s.id}`, n = CROWDS[s.sound], pick = (salt, not) => { let v = Math.floor(hash(`${id}|${salt}|${serial++}|${now}`) * n); while (not.includes(v)) v = (v + 1) % n; return v; };
    let c = crowds.get(id);
    if (!c) { const a = pick(0, []), b = pick(1, [a]), more = pick(2, [a, b]); crowds.set(id, c = { next: more, turn: 0, till: now + 4 + 6 * hash(`${id}${now}`), at: [a, b].map((v, i) => ({ v, no: i, rate: 0.95 + 0.1 * hash(`${id}${i}${now}`) })) }); }
    if (now >= c.till && bank.get(`${s.sound}${c.next}`)) {
      const old = c.at[c.turn], other = c.at[1 - c.turn]; c.at[c.turn] = { v: c.next, no: serial, rate: 0.95 + 0.1 * hash(`${id}${serial}${now}`), born: now };
      c.next = pick(3, n > 3 ? [c.next, other.v, old.v] : [c.next, other.v]); c.turn = 1 - c.turn; c.till = now + 5 + 6 * hash(`${id}|${serial}`);
    }
    c.seen = now;
    c.at.forEach((q, i) => list.push({ ...s, of: id, key: `${id}~${q.no}`, file: `${s.sound}${q.v}`, born: q.born, whole: 1 / LAYER, rate: (s.rate || 1) * q.rate, level: (s.level === undefined ? 1 : s.level) * LAYER * (1 + 0.24 * Math.sin(now * (0.37 + 0.12 * i) + q.v * 1.7 + 2 * i)) }));
  }

  /**
   * The next moment. `view`: [u0, v0, u1, v1]; `land` knows how high the ground is; `still`: the scene stands still, so what lives by moving is silent.
   */
  function update(view, sources, { still = false, trim = null, land = null, now = ctx.currentTime, dt = 0.09 } = {}) {
    const was = ear ? [ear.x, ear.y, ear.w] : null;
    ground = land; ear = earOf(view[0], view[1], view[2], view[3], land, ear || {});
    const steady = was && Math.abs(was[0] - ear.x) + Math.abs(was[1] - ear.y) < 0.4 && Math.abs(was[2] - ear.w) < 0.4;
    for (const k of Object.keys(calls)) calls[k] *= Math.exp(-dt / (k === 'lake_waves' ? 0.4 : 2.5));      // single calls are reported for a moment, loops as they are
    for (const k of Object.keys(told)) told[k] = 0;
    const want = [], all = [];
    for (const s of sources) if (CROWDS[s.sound] && !s.shot && !s.soon && !s.told) both(s, now, all); else all.push(s);
    for (const s of all) {
      const k = KINDS[s.sound]; if (!k || (still && s.moves)) continue;
      if (s.soon) { bank.get(s.file || s.sound); continue; }                     // will be needed
      const h = listen(s), vol = trim ? trim(k[0]) : 1, heard = power(s, k, h, s.level), g = heard * vol;
      if (!s.shot || s.told !== undefined) { const t = s.group || k[0]; if (heard > (told[t] || 0)) told[t] = Math.min(1, heard * (s.whole || 1)); }
      if (s.told) continue;                                            // only says how much of it there is just now
      let rate = s.rate || 1;
      if (!s.wide && s.moves) {                                         // what comes nearer sounds higher
        const id = `${s.sound}|${s.id}`, p = pos.get(id);
        if (p && steady && dt > 0 && now - p.at < 0.6) { const c = Math.max(-34, Math.min(34, (h.way - p.way) / Math.max(0.02, now - p.at))); p.c += (c - p.c) * 0.35; rate *= 343 / (343 + p.c); p.way = h.way; p.at = now; } else pos.set(id, { way: h.way, at: now, c: 0 });
      }
      if (s.shot) { if (g > 0.0018) { waiting.push({ s, at: now }); bank.get(s.sound); } continue; }
      if (g < 0.0016) continue;
      want.push({ key: s.key || `${s.sound}|${s.id}`, s, g, rate, h: { ...h } });
    }

    // loops: the best heard get a voice; who has one keeps it a little more easily
    for (const w of want) w.rank = w.g * (loops.has(w.key) ? 1.4 : 1);
    want.sort((a, b) => b.rank - a.rank);
    const taken = {}, keep = new Set(); let n = 0;
    for (const w of want) {
      const m = KINDS[w.s.sound][2];
      taken[w.s.sound] = (taken[w.s.sound] || 0) + 1;
      if (taken[w.s.sound] > m || n >= most) continue;                  // what is not among the best heard goes into the hum
      n++; keep.add(w.key); w.on = true;
    }
    for (const w of want) {
      if (!w.on) continue;
      const g = w.g; let v = loops.get(w.key);
      if (!v || v.ended) {
        const it = bank.get(w.s.file || w.s.sound); if (!it) continue;
        const r = w.s.of ? hash(`${w.key}|${now}`) : hash(w.key);
        v = voice(it, w.s.sound, w.s.id, w.rate, w.s.variant === undefined ? Math.floor(r * 97) : w.s.variant);
        v.src.loop = true; v.src.loopStart = v.from; v.src.loopEnd = v.from + v.len;
        set(v, w.h, 0, w.rate, now, 0);
        v.src.start(now, v.from + ((r * 7.31) % 1) * v.len);
        loops.set(w.key, v);
        v.of = w.s.of; v.slow = w.s.born !== undefined && now - w.s.born < 1 ? now + 4 : 0;
        set(v, w.h, g, w.rate, now, v.slow ? 1.1 : w.s.wide ? 0.6 : 0.2);
      } else { bank.get(w.s.file || w.s.sound); set(v, w.h, g, w.rate, now, now < v.slow ? 1.1 : v.of ? 0.3 : 0.12); }
    }
    for (const [key, v] of loops) if (!keep.has(key)) { const c = v.of && crowds.get(v.of); quiet(v, now, c && c.seen === now ? 1.1 : 0.18); loops.delete(key); }
    for (const [id, c] of crowds) if (now - c.seen > 6) crowds.delete(id);

    // single calls, each where it was made; they move along with whoever makes them
    for (let i = shots.length - 1; i >= 0; i--) {
      const v = shots[i];
      if (v.ended || now > v.until) { shots.splice(i, 1); continue; }
      const src = v.follow && sources.find((s) => s.id === v.follow && !s.told);
      const at = src || v.at, k = KINDS[v.sound], h = listen(at);
      set(v, h, power(at, k, h, v.level) * (trim ? trim(k[0]) : 1), v.rate, now, 0.1);
    }
    for (let i = waiting.length - 1; i >= 0; i--) {
      const { s, at } = waiting[i], k = KINDS[s.sound], it = bank.get(s.sound), late = now - at > (LATE[s.sound] || (k[0] === 'birds' ? 1.2 : 0.25));
      if (!it && !late) continue;
      waiting.splice(i, 1);
      if (!it || late) continue;
      const same = shots.filter((v) => v.sound === s.sound && !v.ended);
      if (same.some((v) => now - v.since < (s.sound === 'bell' || (s.exact && v.id !== s.id) ? 0 : 0.05)) || shots.length > most) continue;
      const level = s.level === undefined ? 1 : s.level, h = listen(s), g = power(s, k, h, level) * (trim ? trim(k[0]) : 1);
      if (g < 0.0016) continue;
      if (same.length >= k[2] && s.sound !== 'bell') {                  // as many as may be: one that is much nearer takes the place of the faintest
        const faint = same.reduce((a, b) => (b.g < a.g ? b : a)); if (g < faint.g * 2) continue;
        quiet(faint, now, 0.05); shots.splice(shots.indexOf(faint), 1);
      }
      const turn = hash(`${s.id}|${serial++}`), rate = (s.rate || 1) * (s.exact ? 1 : 0.965 + 0.07 * turn), v = voice(it, s.sound, s.id, rate, s.variant === undefined ? Math.floor(turn * 9973) : s.variant);
      // music has to be in time: it begins in `wait` seconds, and what should have begun already joins in where the others are
      const due = s.wait === undefined ? 0 : s.wait - (now - at), wait = Math.max(0, due), skip = Math.max(0, -due) * rate; if (v.len - skip < 0.8 && skip) continue;
      v.at = { u: s.u, v: s.v, x: s.x, y: s.y, z: s.z, wide: s.wide, pan: s.pan, loud: s.loud }; v.level = level; v.rate = rate; v.since = now; v.follow = s.follow || null; v.until = now + wait + (v.len - skip) / rate + 0.1;
      set(v, h, skip ? 0 : g, rate, now, 0); if (skip) set(v, h, g, rate, now, 0.08);
      v.src.start(now + wait, v.from + skip, v.len - skip);
      shots.push(v);
      calls[k[0]] = Math.min(1, Math.max(calls[k[0]] || 0, power(s, k, h, level)));
    }
    for (const k of Object.keys(calls)) told[k] = Math.max(told[k] || 0, calls[k]);
    if (pos.size > 900) for (const [id, p] of pos) if (now - p.at > 3) pos.delete(id);
  }
  function endCalls(now = ctx.currentTime) { for (const v of shots) quiet(v, now, 0.08); shots.length = 0; waiting.length = 0; for (const k of Object.keys(calls)) delete calls[k]; }
  function silence(now = ctx.currentTime) { for (const v of loops.values()) quiet(v, now, 0.05); loops.clear(); for (const v of shots) quiet(v, now, 0.05); shots.length = 0; waiting.length = 0; }
  return { update, silence, endCalls, out, end, told, get loops() { return loops; }, get shots() { return shots; }, get voices() { return loops.size + shots.length; }, get ear() { return ear; } };
}
