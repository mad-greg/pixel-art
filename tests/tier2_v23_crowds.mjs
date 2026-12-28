#!/usr/bin/env node
/**
 * People are heard as a crowd: two recordings of many voices at once, which keep changing, and no single voices one after the other.
 *
 *   node tests/tier2_v23_crowds.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), DOCS = path.join(ROOT, 'docs', 'js');
const VER = /\?v=([\d.]+)/.exec(fs.readFileSync(path.join(DOCS, 'sound/mixer.js'), 'utf8'))[0], load = (f) => import(path.join(DOCS, f + VER));
const { CROWDS, KINDS } = await load('sound/kinds.js'), { createMixer } = await load('sound/mixer.js'), { createWorld } = await load('sound/world.js'), { W_M, H_M } = await load('sound/ear.js'), { createChristmasPlugin } = await load('living/plugins/christmas.js');
let bad = 0; const check = (ok, what) => { console.log(`${ok ? '[PASS]' : '[FAIL]'} ${what}`); if (!ok) bad++; };

console.log('the recordings');
const index = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/assets/sound/index.json'), 'utf8')), files = Object.entries(CROWDS).flatMap(([k, n]) => Array.from({ length: n }, (_, i) => `${k}${i}`));
check(files.length >= 13 && files.every((f) => index[f] && index[f].loop && index[f].at[0][1] >= 14 && fs.existsSync(path.join(ROOT, 'docs/assets/sound', `${f}.mp3`))), `${files.length} crowds of 15 seconds and more`);
check(files.every((f) => fs.readFileSync(path.join(ROOT, 'docs/assets/sound/CREDITS.md'), 'utf8').includes(`| ${f} |`)), 'everybody who recorded them is named');
const source = fs.readdirSync(path.join(DOCS, 'living/plugins')).map((f) => fs.readFileSync(path.join(DOCS, 'living/plugins', f), 'utf8')).join('\n') + fs.readFileSync(path.join(DOCS, 'sound/world.js'), 'utf8');
check(!KINDS.kids && !index.kids && !/sound: '(kids|people|crowd|children)', shot/.test(source), 'no scene plays single voices any more');

console.log('how they play');
const started = [];
const param = () => ({ value: 0, setTargetAtTime(v) { this.value = v; }, setValueAtTime(v) { this.value = v; }, cancelScheduledValues() {} });
const node = (more) => ({ connect() {}, disconnect() {}, gain: param(), frequency: param(), Q: param(), pan: param(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), ...more });
const ctx = { currentTime: 0, sampleRate: 100, createGain: node, createDynamicsCompressor: node, createBiquadFilter: node, createStereoPanner: node, createBufferSource: () => node({ playbackRate: param(), start(t, from) { started.push([t, from]); }, stop() {} }) };
const mixer = createMixer(ctx, { get: (name) => ({ name, buffer: {}, at: index[name] ? index[name].at : [[0, 1]], db: [-20], loop: 1 }) }, { room: false });
const view = [0.52, 0.37, 0.54, 0.39], seen = new Map(), order = []; let two = 0, beats = 0, low = 1, high = 0;
for (let t = 0; t < 600; t += 0.1) {
  mixer.update(view, [{ id: 'x', sound: 'people', u: 0.53, v: 0.38, level: 1 }], { now: t, dt: 0.1 }); beats++; const all = [...mixer.loops.entries()]; if (all.length === 2) two++;
  low = Math.min(low, mixer.told.people); high = Math.max(high, mixer.told.people);
  for (const [k] of all) if (!seen.has(k)) { seen.set(k, t); order.push(k); }
}
check(two === beats, 'always two at once');
check(order.length > 60 && order.length < 130, `${order.length} different stretches in ten minutes`);
const gaps = started.map((s) => Math.round(s[1] * 10)); check(new Set(gaps).size > gaps.length * 0.55, `each begins somewhere else (${new Set(gaps).size} places)`);
check(high / low < 1.8 && low > 0, `they swell softly, by ${(20 * Math.log10(high / low)).toFixed(1)} dB`);

console.log('who stands together');
const plugin = createChristmasPlugin(), scene = (people, hour = 17.5) => ({ tSec: 100, worldW: 1000, worldH: 1000, shared: { town: { walkers: { all: people } } }, clock: { month: 12, day: 12, dayOfMonth: 12, dayOfWeek: 6, zurichSecOfDay: hour * 3600, clockMode: 'manual' }, weather: { condition: 'sunny', season: 'winter' } });
const hear = (people, facts, at = [0.51, 0.36, 0.55, 0.41, 0]) => createWorld().listen(scene(people), facts, at, 10).sources.filter((s) => CROWDS[s.sound] && !s.wide);
const c = { ...scene([]) }, market = plugin.getAudioSignals(c);
check(market.length === 1 && market[0].n > 60, `${market[0] && market[0].n} voices at the Chlausmarkt`);
check(Math.abs(market[0].u - 0.5183) < 0.004 && Math.abs(market[0].v - 0.2093) < 0.008, 'the Chlausmarkt is in the farmyard of the Stockengut');
const sum = (list) => 10 * Math.log10(list.reduce((n, s) => n + 10 ** ((KINDS[s.sound][1] + 20 * Math.log10(s.level)) / 10), 0));
const m = hear([], market, [0.50, 0.185, 0.54, 0.235, 0]); check(m.length >= 1 && m.length <= 5 && sum(m) > 71 && sum(m) < 78, `the market is one crowd of ${sum(m).toFixed(0)} dB(A) at two metres`);
const group = (n, x) => [{ what: 'gathering', id: 'g', u: 0.53 + x / W_M, v: 0.38, n, young: 0 }];
check(hear([], group(3, 0)).length === 0, 'three people who meet are no crowd');
let jump = 0, last = null; for (let x = 0; x < 120; x += 1) { const l = sum(hear([], group(20, x))); if (last !== null) jump = Math.max(jump, Math.abs(l - last)); last = l; }
check(jump < 1.5, `a group that walks on is heard without a jump (${jump.toFixed(2)} dB a metre)`);
check(sum(hear([], group(200, 0))) > sum(hear([], group(20, 0))) + 7 && hear([], group(200, 0)).some((s) => s.sound === 'crowd'), 'two hundred are a big crowd');
console.log(bad ? `${bad} FAILED` : 'all passed'); process.exit(bad ? 1 : 0);
