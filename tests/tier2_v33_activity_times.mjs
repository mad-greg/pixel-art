#!/usr/bin/env node
/**
 * Activity timing, seasons, school calendar & extreme-weather gating (32.9).
 * Verifies outdoor clay tennis, grass football Winterpause, cyclists in rain,
 * school calendar recess, floodlights, sweepers, fountains, lake boats,
 * micro-magic vignettes, ambient workers/fireflies, whistle preserved, and ?t= parity.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const load = (f) => import(path.join(DOCS, 'js', f));
const animData = JSON.parse(fs.readFileSync(path.join(DOCS, 'data', 'kilchberg_animations.json'), 'utf8'));

const { KILCHBERG_SPORTS_SCHEDULES } = await load('specs/sports_kilchberg.js');
const { createSportsSim } = await load('sim/sports_sim.js');
const { createSportsPlugin } = await load('living/plugins/sports.js');
const { evalSportsTeamsSchedule } = await load('living/plugins/sports_teams.js');
const { evalEasterEggsState } = await load('living/plugins/easter_eggs_big.js');
const { evalMicroMagicState } = await load('living/plugins/micro_magic.js');
const { evalActiveEvents } = await load('living/plugins/municipal_events.js');
const { evalCyclistSchedule, evalMx5Schedule } = await load('living/plugins/roadster.js');
const { createFountainsPlugin } = await load('living/plugins/fountains.js');
const { createAtmospherePlugin } = await load('living/plugins/atmosphere.js');
const { computeLakeLeisureProfile } = await load('sim/vessel_sim.js');
const { isRough, wish } = await load('sim/rowing.js');
const { KINDS } = await load('sound/kinds.js');

let failed = 0;
const check = (name, ok, more = '') => {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${more !== '' ? `  (${more})` : ''}`);
  if (!ok) failed++;
};

const specs = { getSportsSchedules: () => KILCHBERG_SPORTS_SCHEDULES };
const mkClock = (year, month, dayOfMonth, dayOfWeek, hours, minutes = 0, extra = {}) => ({
  clockMode: 'manual',
  year,
  month,
  dayOfMonth,
  dayOfWeek,
  isWeekend: dayOfWeek === 0 || dayOfWeek === 6,
  hours,
  minutes,
  zurichSecOfDay: hours * 3600 + minutes * 60,
  season: month >= 3 && month <= 5 ? 'spring' : month >= 6 && month <= 8 ? 'summer' : month >= 9 && month <= 11 ? 'autumn' : 'winter',
  ...extra,
});
const mkCtx = (clock, weather, mode = 'day', tSec = 10) => ({
  animData,
  specs,
  clock,
  weather,
  mode,
  tSec,
  isNight: mode === 'night',
  isSunset: mode === 'sunset',
  worldW: 27971,
  worldH: 12293,
  wScale: 2.2727,
  s: 1.0,
  shared: {},
  depthMgr: null,
  toX: (u) => u * 27971,
  toY: (v) => v * 12293,
  boxInView: () => true,
  inView: () => true,
});
const fakeCam = { width: 1280, height: 800, scale: 1, dpr: 1 };

// 1. Rainy December morning (Dec 31 2026, Thu, 09:30, 4°C, light rain)
{
  const c = mkClock(2026, 12, 31, 4, 9, 30);
  const w = { condition: 'rain', season: 'winter', temperatureC: 4, precipIntensity: 0.25, wetness: 0.6, snowCover: 0 };
  const sim = createSportsSim(animData, specs);
  sim.updateToTime(10, 'day', c, specs);
  check('no clay tennis courts active in Dec', !sim.isVenueActive('tc_kilchberg_court_0') && !sim.isVenueActive('sports_lakeside_tennis'));
  check('no FC grass pitch active in Dec Winterpause', !sim.isVenueActive('sportplatz_hochweid'));

  const sp = createSportsPlugin();
  sp.init(mkCtx(c, w));
  sp.getDrawables(fakeCam, mkCtx(c, w));
  check('sports plugin shows 0 players on rainy Dec morning', sp.getLivingCounts().sportsPlayers === 0, JSON.stringify(sp.getLivingCounts()));

  const teams = evalSportsTeamsSchedule(c, w);
  check('sports_teams suppresses tennis, FC & beach volleyball in Dec rain', !teams.tennisInterclub.active && !teams.fcKilchberg.active && !teams.beachVolleyball.active);
  const teamsRun = evalSportsTeamsSchedule(mkClock(2026, 12, 31, 4, 12, 30), w);
  check('Lauftreff runner group still runs in light 4°C rain', teamsRun.runningGroup.active);

  const cyc = evalCyclistSchedule(mkClock(2026, 12, 31, 4, 7, 18), w);
  check('cyclist STILL rides in non-freezing 4°C rain', cyc.onMap && cyc.state === 'riding_out', cyc.state);

  const cycIce = evalCyclistSchedule(mkClock(2026, 12, 31, 4, 7, 18), { ...w, temperatureC: -1 });
  check('cyclist stays home in freezing rain (-1°C)', !cycIce.onMap, cycIce.state);

  const cycSnow = evalCyclistSchedule(mkClock(2026, 12, 31, 4, 7, 18), { condition: 'snow', season: 'winter', temperatureC: -1, snowCover: 0.4 });
  check('cyclist stays home in snow', !cycSnow.onMap, cycSnow.state);

  const ftn = createFountainsPlugin();
  check('fountains still run at mild 4°C', ftn.getDrawables(fakeCam, mkCtx(c, w)).length > 0);
  check('fountains shut off at 0°C frost', ftn.getDrawables(fakeCam, mkCtx(c, { ...w, temperatureC: 0, condition: 'sunny' })).length === 0);

  const atm = createAtmospherePlugin();
  atm.getDrawables(fakeCam, mkCtx(c, w));
  check('no vineyard workers or fireflies on rainy Dec morning', atm.getLivingCounts().vineyardWorkers === 0 && atm.getLivingCounts().fireflies === 0);

  check('bay SUP wish is 0 for condition=rain', wish(c, { condition: 'rain', season: 'summer', temperatureC: 24, windSpeedKmh: 5, precipMm: 0.5 }, 14) === 0);
  check('rowing isRough catches fog and snow', isRough({ condition: 'fog' }) && isRough({ condition: 'snow' }) && isRough({ precipMm: 3 }));
}

// 2. Light April rain: tennis closes, football & cyclists carry on
{
  const c = mkClock(2026, 4, 18, 6, 14, 30);
  const w = { condition: 'rain', season: 'spring', temperatureC: 11, precipIntensity: 0.25, wetness: 0.6, snowCover: 0 };
  const sp = createSportsPlugin();
  sp.init(mkCtx(c, w));
  sp.getDrawables(fakeCam, mkCtx(c, w));
  const counts = sp.getLivingCounts();
  check('football plays in light April rain (12+10 players) while clay tennis is closed', counts.sportsPlayers === 22, JSON.stringify(counts));
  const teams = evalSportsTeamsSchedule(c, w);
  check('sports_teams keeps FC active & tennis/beach off in light April rain', teams.fcKilchberg.active && !teams.tennisInterclub.active && !teams.beachVolleyball.active);
  const heavy = evalSportsTeamsSchedule(c, { ...w, precipIntensity: 0.75 });
  check('sports_teams suppresses FC in heavy downpour (0.75)', !heavy.fcKilchberg.active);
}

// 3. School calendar, dawn floodlights, 3 AM LEDs, municipal holidays
{
  const xmas = mkClock(2026, 12, 25, 5, 10, 0);
  const eggXmas = evalEasterEggsState(xmas, { condition: 'snow', snowCover: 0.8, season: 'winter' });
  check('no school recess or snowball fight on Dec 25', !eggXmas.snowballFight && !eggXmas.schoolRecessPlay);

  const wedPm = mkClock(2026, 1, 21, 3, 14, 40);
  const eggWedPm = evalEasterEggsState(wedPm, { condition: 'snow', snowCover: 0.8, season: 'winter' });
  check('no afternoon snowball fight on Wednesday afternoon', !eggWedPm.snowballFight);

  const tueAm = mkClock(2026, 1, 20, 2, 10, 0);
  const eggTueAm = evalEasterEggsState(tueAm, { condition: 'snow', snowCover: 0.8, season: 'winter' });
  check('snowball fight active on real snowy school Tuesday 10:00', eggTueAm.snowballFight);

  const sim = createSportsSim(animData, specs);
  sim.updateToTime(10, 'sunset', mkClock(2026, 10, 20, 2, 7, 15), specs);
  check('floodlit tennis does not open early at 07:15 dawn', !sim.isVenueActive('tc_kilchberg_court_0'));

  const night3am = mkCtx(mkClock(2026, 7, 15, 3, 3, 0), { condition: 'sunny', season: 'summer', temperatureC: 18 }, 'night');
  const sp = createSportsPlugin();
  sp.init(night3am);
  const drawsNight = sp.getDrawables(fakeCam, night3am);
  check('TC Kilchberg LEDs and Hochweid masts off at 03:00 AM', drawsNight.filter((d) => d.layer === 'landmark').length === 0, drawsNight.length);

  const sweeperFrost = evalActiveEvents(mkClock(2026, 11, 19, 4, 8, 30), { condition: 'sunny', temperatureC: 0, snowCover: 0 });
  check('street sweeper suppressed in freezing frost (0°C)', !sweeperFrost.wischmaschine);
  const sweeperSnow = evalActiveEvents(mkClock(2026, 12, 3, 4, 8, 30), { condition: 'sunny', temperatureC: 2, snowCover: 0.25 });
  check('street sweeper suppressed with snow cover', !sweeperSnow.wischmaschine);

  const lindtXmas = evalActiveEvents(mkClock(2026, 12, 25, 5, 13, 0), { condition: 'sunny', temperatureC: 4 });
  check('Lindt closed and garbage skipped on Dec 25 holiday', !lindtXmas.lindtTourism.active && !lindtXmas.kehrichtabfuhr);
  const lindtRain = evalActiveEvents(mkClock(2026, 7, 18, 6, 13, 0), { condition: 'rain', temperatureC: 18 });
  const lindtSun = evalActiveEvents(mkClock(2026, 7, 18, 6, 13, 0), { condition: 'sunny', temperatureC: 24 });
  check('Lindt outdoor plaza crowd smaller in rain', lindtRain.lindtTourism.plazaCrowdCount < lindtSun.lindtTourism.plazaCrowdCount * 0.5);

  const mx5Xmas = evalMx5Schedule(mkClock(2026, 12, 25, 5, 18, 15), { condition: 'sunny', season: 'winter', temperatureC: 3 });
  check('MX-5 never drives to Coop on Dec 25 holiday', mx5Xmas.destKey !== 'coop', mx5Xmas.destKey);
}

// 4. Seebad warm May/Sep shoulder, Micro-magic seasons, whistle preserved, ?t= parity
{
  const mayWarm = computeLakeLeisureProfile(mkClock(2026, 5, 23, 6, 14, 0), { condition: 'sunny', season: 'spring', temperatureC: 23 }, 'day');
  check('Seebad opens at full level on 23°C sunny May Saturday', mayWarm.level === 2);

  const novDuck = evalMicroMagicState(mkClock(2026, 11, 5, 4, 6, 30), { condition: 'sunny', season: 'autumn', temperatureC: 9 }, 'day');
  check('no duckling parade in November', !novDuck.ducklingParadeActive);
  const mayDuck = evalMicroMagicState(mkClock(2026, 5, 10, 0, 6, 30), { condition: 'sunny', season: 'spring', temperatureC: 14 }, 'day');
  check('duckling parade active in May spring dawn', mayDuck.ducklingParadeActive);
  const coldChoc = evalMicroMagicState(mkClock(2026, 12, 10, 4, 10, 20), { condition: 'sunny', season: 'winter', temperatureC: 1 }, 'day');
  check('chocolatier stays indoors at 1°C', !coldChoc.chocolatierWindowActive);

  check('whistle sound mapping remains intact', Array.isArray(KINDS.whistle) && KINDS.whistle[0] === 'people');

  const detClock = { clockMode: 'deterministic', zurichSecOfDay: 43200 };
  const detWeather = { source: 'deterministic', condition: 'sunny', season: 'summer', temperatureC: 22 };
  const spDet = createSportsPlugin();
  spDet.init(mkCtx(detClock, detWeather));
  spDet.getDrawables(fakeCam, mkCtx(detClock, detWeather));
  check('?t= deterministic summer keeps sports active', spDet.getLivingCounts().sportsPlayers >= 24, JSON.stringify(spDet.getLivingCounts()));
  const worldJs = fs.readFileSync(path.join(DOCS, 'js/sound/world.js'), 'utf8');
  check('sound/world.js still emits whistle untouched', worldJs.includes("shot(f.id, 'whistle'"));
}

console.log(failed ? `${failed} FAILED` : 'ALL PASSED');
process.exit(failed ? 1 : 0);
