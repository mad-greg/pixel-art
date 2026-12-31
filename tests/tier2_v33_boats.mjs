/**
 * Small boats on the lake move like boats: they pass moored boats in one bow instead of being pushed to and fro, turn round slowly at the end of
 * their way, and point where they go. In the real time of the day no paddle boarder of the old kind is out; those of rowing.js go out on warm days only.
 */
import { createVesselSim } from '../docs/js/sim/vessel_sim.js';
import { paddlersAt, wish } from '../docs/js/sim/rowing.js';

let bad = 0;
const check = (name, ok, more = '') => { console.log(`${ok ? '[PASS]' : '[FAIL]'} ${name} ${more}`); if (!ok) bad++; };
const day = (sec, month = 7) => ({ clockMode: 'live', zurichSecOfDay: sec, hours: Math.floor(sec / 3600), year: 2027, month, dayOfMonth: 18, dayOfWeek: 0, season: month === 12 ? 'winter' : 'summer', jumpNonce: 0 });
const SUN = { condition: 'sunny', season: 'summer', temperatureC: 25, windSpeedKmh: 5 }, RAIN = { condition: 'rain', season: 'winter', temperatureC: 4, windSpeedKmh: 10 };

{ // forty minutes on a summer day
  const sim = createVesselSim(null), DT = 0.1; let boat = null, side = 0, sways = 0, jumps = 0, wrong = 0, n = 0, sups = 0;
  for (let z = 13 * 3600; z < 13 * 3600 + 2400; z += DT) {
    sim.updateToTime(z, 'day', null, day(z), null, SUN);
    for (const v of sim.getVessels()) {
      if (v.kind === 'sup') sups++;
      if (v.kind !== 'skiff') continue;
      if (boat) {
        const dx = v.xM - boat.x, dy = v.yM - boat.y, d = Math.hypot(dx, dy), l = (dx * v.dirY - dy * v.dirX) / DT, s = Math.abs(l) > 0.3 ? Math.sign(l) : 0; n++;
        if (s && side && s !== side) sways++; if (s) side = s;
        if (v.bowX * boat.bx + v.bowY * boat.by < 0.99) jumps++;
        if (v.speedMps > 0.6 && dx * v.bowX + dy * v.bowY < 0.9 * d) wrong++;
      }
      boat = { x: v.xM, y: v.yM, bx: v.bowX, by: v.bowY };
    }
  }
  check('the rowing boat is out in summer', n > 20000, `${n}`);
  check('it does not sway to and fro', sways <= 40, `${sways} changes of side in 40 minutes`);
  check('its bow never jumps round', jumps === 0, `${jumps}`);
  check('it points where it goes', wrong < n * 0.03, `${wrong} of ${n}`);
  check('no paddle boarders of the old kind', sups === 0);
}
{ // the last day of the year, in the rain
  const sim = createVesselSim(null); let out = 0;
  for (let z = 8 * 3600; z < 16 * 3600; z += 600) { sim.updateToTime(z, 'day', null, day(z, 12), null, RAIN); out += sim.getVessels().filter((v) => v.kind !== 'zsg_steamer').length; const w = wish(day(z, 12), RAIN, z / 3600); paddlersAt(day(z, 12), z, (b, g, u, T, o) => { if (o.need < w) out++; }); }
  check('nobody is out in a small boat in the winter rain', out === 0, `${out}`);
}
console.log(bad ? `${bad} FAILED` : 'ALL PASSED'); process.exit(bad ? 1 : 0);
