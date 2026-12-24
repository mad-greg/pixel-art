/**
 * Kilchberg Terrestrial & Micro-Fauna Plugin (Kilchberg v16.0).
 *
 * Truthful to Kilchberg's forest edges, parks, garden walls, meadows, and reed ponds:
 *   - 'ground_y' (depthMasked: true, evalWalkerD16):
 *       * Roe Deer (Reh) family groups at Stockengut, Sanatorium & Spinnergut forest edges (dawn/dusk/night)
 *       * Red Foxes (Rotfuchs) patrolling quiet village edges & parks at dusk/night
 *       * European Hedgehogs (Igel) foraging in gardens & parks at night (spring–autumn, hibernates winter)
 *       * Red Squirrels (Eichhörnchen) scurrying & nibbling in Kilchberg parks (daytime)
 *       * Village Cats (Hauskatzen) lounging & prowling on sunny garden walls (day/sunset, dry)
 *   - 'water' / 'ground_y':
 *       * Green Pond Frogs (Wasserfrosch) on the lily pads at Morfanlage & Sulzergut (spring–summer)
 *   - 'air':
 *       * Butterflies (Zitronenfalter, Tagpfauenauge, Bläuling) & Honeybees in spring/summer meadows (batched)
 *       * Pipistrelle Bats (Zwergfledermaus) hawking insects at dusk & night (spring–autumn, dry)
 *
 * 100% deterministic (seeded PRNG only, zero Math.random), pre-allocated pools, viewport-culled.
 * Emits spatial audio signals for `sound` worker: crickets, frogs, owls.
 */

import { cat, deer, drawButterfly, drawParts, fox, hedgehog, songbird, squirrel } from '../../render/animals.js?v=20.0';
import { drawBird } from '../../render/birds.js?v=20.0';
import { createRng } from '../../sim/rng.js?v=20.0';
import { drawWaterRipples } from '../draw.js?v=20.0';
import { drawFrogs, planted } from '../../render/reeds.js?v=20.0';

// Verified open-ground forest-edge Roe Deer (Reh) habitats
const DEER_HERDS = [
  { id: 'deer:stockengut', u: 0.5371, v: 0.1767, count: 3, ph: 0.2, loc: 'Stockengut Forest Edge' },
  { id: 'deer:sanatorium', u: 0.6733, v: 0.2515, count: 2, ph: 2.4, loc: 'Sanatorium Woods Edge' },
  { id: 'deer:spinnergut', u: 0.1642, v: 0.3452, count: 2, ph: 4.1, loc: 'Nidelbad / Spinnergut Edge' },
];

// Verified open-ground nocturnal Red Fox (Rotfuchs) patrol zones
const FOX_ROUTES = [
  { id: 'fox:kirchhuegel', cu: 0.3186, cv: 0.3395, ru: 0.0032, rv: 0.0022, spd: 0.14, ph: 0.3, loc: 'Kirchhügel Lane' },
  { id: 'fox:sanatorium', cu: 0.6580, cv: 0.2961, ru: 0.0035, rv: 0.0024, spd: 0.13, ph: 1.9, loc: 'Sanatorium Park Edge' },
  { id: 'fox:broelberg', cu: 0.3077, cv: 0.4882, ru: 0.0028, rv: 0.0020, spd: 0.15, ph: 3.7, loc: 'Brölberggut Meadow' },
  { id: 'fox:stockengut', cu: 0.5292, cv: 0.2170, ru: 0.0036, rv: 0.0024, spd: 0.12, ph: 5.1, loc: 'Stockengut Ridge' },
];

// Verified open-ground nocturnal European Hedgehog (Igel) garden spots
const HEDGEHOG_SPOTS = [
  { id: 'hedgehog:sulzergut', cu: 0.3135, cv: 0.8001, ru: 0.0014, rv: 0.0011, spd: 0.055, ph: 0.5, loc: 'Sulzergut Park' },
  { id: 'hedgehog:cfmeyer', cu: 0.3506, cv: 0.4591, ru: 0.0013, rv: 0.0010, spd: 0.050, ph: 2.1, loc: 'C.F. Meyer-Haus Garden' },
  { id: 'hedgehog:naville', cu: 0.4530, cv: 0.6401, ru: 0.0014, rv: 0.0011, spd: 0.058, ph: 3.8, loc: 'Navillepark Lawn' },
  { id: 'hedgehog:dorf', cu: 0.4992, cv: 0.5007, ru: 0.0013, rv: 0.0010, spd: 0.052, ph: 5.0, loc: 'Dorfstrasse Garden' },
];

// Verified open-ground daytime Red Squirrel (Eichhörnchen) park habitats
const SQUIRREL_SPOTS = [
  { id: 'squirrel:sulzergut', cu: 0.3147, cv: 0.8033, ru: 0.0022, rv: 0.0016, ph: 0.4, loc: 'Sulzergut Park' },
  { id: 'squirrel:naville', cu: 0.4437, cv: 0.6445, ru: 0.0020, rv: 0.0015, ph: 1.7, loc: 'Navillepark' },
  { id: 'squirrel:morfanlage', cu: 0.6599, cv: 0.4973, ru: 0.0021, rv: 0.0015, ph: 3.1, loc: 'Morfanlage' },
  { id: 'squirrel:sanatorium', cu: 0.6627, cv: 0.2974, ru: 0.0024, rv: 0.0017, ph: 4.5, loc: 'Sanatorium Park' },
  { id: 'squirrel:kirche', cu: 0.2794, cv: 0.3369, ru: 0.0020, rv: 0.0015, ph: 5.6, loc: 'Kirchhügel' },
];

// Verified sunny stone/wall edges for Village Cats (Hauskatzen)
const VILLAGE_CATS = [
  { id: 'cat:cfmeyer', u: 0.35015, v: 0.44786, coat: '#d97706', accent: '#fef3c7', ph: 0.2, name: 'Ginger Tabby · C.F. Meyer-Haus Wall' },
  { id: 'cat:broelberg', u: 0.31139, v: 0.47714, coat: '#1e293b', accent: '#f8fafc', ph: 1.5, name: 'Tuxedo Cat · Brölberggut Terrace' },
  { id: 'cat:altelandstr', u: 0.56301, v: 0.38409, coat: '#92400e', accent: '#fbbf24', ph: 2.8, name: 'Tortoiseshell · Alte Landstrasse Wall' },
  { id: 'cat:schooren', u: 0.3660, v: 0.6470, coat: '#64748b', accent: '#e2e8f0', ph: 4.0, name: 'Silver Tabby · Schooren Garden Wall' },
  { id: 'cat:kirchhuegel', u: 0.3016, v: 0.33707, coat: '#ea580c', accent: '#ffedd5', ph: 5.2, name: 'Marmalade Cat · Kirchhügel Wall' },
];

// Green Pond Frogs (Wasserfrosch) among the reeds
const FROG_PONDS = [
  { id: 'frog:morfanlage', u: 0.6685, v: 0.5087, count: 3, loc: 'Morfanlage Reed Shallows' },
  { id: 'frog:sulzergut', u: 0.3380, v: 0.7983, count: 3, loc: 'Sulzergut Reed Shallows' },
];

// Verified open-ground winter park songbirds (Rotkehlchen robins & Amseln blackbirds)
const WINTER_SONGBIRDS = [
  { id: 'songbird:sulzergut', cu: 0.3151, cv: 0.8033, ru: 0.0014, rv: 0.0011, kind: 'robin', ph: 0.3, loc: 'Sulzergut Park Bushes' },
  { id: 'songbird:naville', cu: 0.4504, cv: 0.6454, ru: 0.0014, rv: 0.0011, kind: 'blackbird', ph: 1.5, loc: 'Navillepark Lawn' },
  { id: 'songbird:morfanlage', cu: 0.6599, cv: 0.4968, ru: 0.0015, rv: 0.0011, kind: 'robin', ph: 2.9, loc: 'Morfanlage Shrubs' },
  { id: 'songbird:cfmeyer', cu: 0.3507, cv: 0.4592, ru: 0.0013, rv: 0.0010, kind: 'blackbird', ph: 4.1, loc: 'C.F. Meyer-Haus Garden' },
  { id: 'songbird:kirche', cu: 0.2797, cv: 0.3377, ru: 0.0013, rv: 0.0010, kind: 'robin', ph: 5.3, loc: 'Kirchhügel Grove' },
];

// Summer & spring butterfly/bee meadow zones (Zitronenfalter yellow, Admiral orange-white-black, Bläuling)
const MEADOW_ZONES = [
  [0.5450, 0.1750], // Stockengut meadow
  [0.4417, 0.4425], // Schlimberg vineyard edge
  [0.3135, 0.8000], // Sulzergut Park
  [0.3500, 0.4530], // C.F. Meyer-Haus garden
  [0.4468, 0.6422], // Navillepark
];
const BUTTERFLIES = [                                                 // fore wing, hind wing: brimstone, (red admiral), common blue
  [[250, 224, 84], [240, 206, 70]], null, [[250, 246, 226], [244, 236, 206]], null, [[106, 156, 238], [140, 180, 244]],
];
const ADMIRAL = [[226, 92, 34], [52, 38, 34]];
const BUTTERFLY_COUNT = 25;
const BEE_COUNT = 20;

// Pipistrelle Bat (Zwergfledermaus) dusk/night hunting zones
const BAT_ZONES = [
  [0.6680, 0.4980], // Morfanlage reeds
  [0.3200, 0.7950], // Sulzergut Park
  [0.2980, 0.3300], // Kirchhügel
  [0.6580, 0.2960], // Sanatorium woods
  [0.3540, 0.4460], // C.F. Meyer-Haus
  [0.4500, 0.6500], // Navillepark
];
const BAT_COUNT = 12;

// Pre-allocated deterministic pools (zero per-frame heap allocation)
const LAND_POOLS = (() => {
  const rng = createRng('kilchberg:wildlife-land:v16');

  const bfU = new Float32Array(BUTTERFLY_COUNT);
  const bfV = new Float32Array(BUTTERFLY_COUNT);
  const bfRu = new Float32Array(BUTTERFLY_COUNT);
  const bfRv = new Float32Array(BUTTERFLY_COUNT);
  const bfSpd = new Float32Array(BUTTERFLY_COUNT);
  const bfPh = new Float32Array(BUTTERFLY_COUNT);
  const bfCol = new Uint8Array(BUTTERFLY_COUNT);
  for (let i = 0; i < BUTTERFLY_COUNT; i++) {
    const z = MEADOW_ZONES[i % MEADOW_ZONES.length];
    bfU[i] = z[0] + rng.range(-0.008, 0.008);
    bfV[i] = z[1] + rng.range(-0.006, 0.006);
    bfRu[i] = rng.range(0.0018, 0.0044);
    bfRv[i] = rng.range(0.0014, 0.0034);
    bfSpd[i] = rng.range(0.45, 0.95);
    bfPh[i] = rng.range(0, Math.PI * 2);
    bfCol[i] = i % BUTTERFLIES.length;
  }

  const beeU = new Float32Array(BEE_COUNT);
  const beeV = new Float32Array(BEE_COUNT);
  const beeRu = new Float32Array(BEE_COUNT);
  const beeRv = new Float32Array(BEE_COUNT);
  const beeSpd = new Float32Array(BEE_COUNT);
  const beePh = new Float32Array(BEE_COUNT);
  for (let i = 0; i < BEE_COUNT; i++) {
    const z = MEADOW_ZONES[i % MEADOW_ZONES.length];
    beeU[i] = z[0] + rng.range(-0.006, 0.006);
    beeV[i] = z[1] + rng.range(-0.005, 0.005);
    beeRu[i] = rng.range(0.0009, 0.0022);
    beeRv[i] = rng.range(0.0007, 0.0018);
    beeSpd[i] = rng.range(1.2, 2.2);
    beePh[i] = rng.range(0, Math.PI * 2);
  }

  const batU = new Float32Array(BAT_COUNT);
  const batV = new Float32Array(BAT_COUNT);
  const batRu = new Float32Array(BAT_COUNT);
  const batRv = new Float32Array(BAT_COUNT);
  const batSpd = new Float32Array(BAT_COUNT);
  const batPh = new Float32Array(BAT_COUNT);
  for (let i = 0; i < BAT_COUNT; i++) {
    const z = BAT_ZONES[i % BAT_ZONES.length];
    batU[i] = z[0] + rng.range(-0.007, 0.007);
    batV[i] = z[1] + rng.range(-0.005, 0.005);
    batRu[i] = rng.range(0.005, 0.011);
    batRv[i] = rng.range(0.0035, 0.0075);
    batSpd[i] = rng.range(0.55, 0.95);
    batPh[i] = rng.range(0, Math.PI * 2);
  }

  return {
    bfU, bfV, bfRu, bfRv, bfSpd, bfPh, bfCol,
    beeU, beeV, beeRu, beeRv, beeSpd, beePh,
    batU, batV, batRu, batRv, batSpd, batPh,
  };
})();

function wrapPos(val, period) {
  return ((val % period) + period) % period;
}

function resolveSeason(weather, clock) {
  if (weather && typeof weather.season === 'string' && weather.season) return weather.season;
  if (clock && typeof clock.season === 'string' && clock.season) return clock.season;
  const month = (clock && Number.isFinite(clock.month)) ? clock.month : null;
  if (month === 9 || month === 10 || month === 11) return 'autumn';
  if (month === 3 || month === 4 || month === 5) return 'spring';
  if (month === 12 || month === 1 || month === 2) return 'winter';
  return 'summer';
}

function isHeavyWeather(condition, weather) {
  if (condition === 'snow') return true;
  if (condition !== 'rain') return false;
  if (!weather) return true;
  if (Number.isFinite(weather.precipIntensity) && weather.precipIntensity >= 0.25) return true;
  if (Number.isFinite(weather.precipMm) && weather.precipMm >= 0.8) return true;
  return !Number.isFinite(weather.precipIntensity);
}

export function createWildlifeLandPlugin() {
  let counts = {
    deer: 0,
    foxes: 0,
    hedgehogs: 0,
    squirrels: 0,
    winterSongbirds: 0,
    cats: 0,
    butterflies: 0,
    bees: 0,
    frogs: 0,
    bats: 0,
  };
  let cachedInspectables = [];

  return {
    id: 'wildlife_land',
    name: 'Kilchberg Terrestrial & Micro-Fauna',
    category: 'nature',
    layers: ['water', 'ground_y', 'air'],
    priority: 26,
    enabledByDefault: true,

    init() {
      for (const k of Object.keys(counts)) counts[k] = 0;
      cachedInspectables = [];
    },

    getDrawables(cam, ctx) {
      const { mode, isNight, isSunset, depthMgr } = ctx;
      const worldW = (Number.isFinite(ctx.worldW) && ctx.worldW > 0) ? ctx.worldW : 1;
      const worldH = (Number.isFinite(ctx.worldH) && ctx.worldH > 0) ? ctx.worldH : 1;
      const wScale = (Number.isFinite(ctx.wScale) && ctx.wScale > 0) ? ctx.wScale : 1;
      const tSec = Number.isFinite(ctx.tSec) ? ctx.tSec : 0;
      const s = (Number.isFinite(ctx.s) && ctx.s > 0) ? ctx.s : 1;
      const isWater = (u, v) => (!depthMgr || !depthMgr.isWaterUV || depthMgr.isWaterUV(u, v));
      const waterReady = !!(depthMgr && depthMgr.isWaterMaskReady && depthMgr.isWaterMaskReady());
      const isGroundSafe = (u, v) => {
        if (depthMgr && typeof depthMgr.isOccUV === 'function' && depthMgr.isOccUV(u, v)) return false;
        if (waterReady && typeof depthMgr.isWaterUV === 'function' && depthMgr.isWaterUV(u, v)) return false;
        return true;
      };
      const weather = ctx.weather || null;
      const clock = ctx.clock || null;
      const season = resolveSeason(weather, clock);
      const condition = (weather && weather.condition) ? weather.condition : 'sunny';
      const heavyWeather = isHeavyWeather(condition, weather);
      const isDry = condition !== 'rain' && condition !== 'snow';

      const drawables = [];
      const inspectables = [];
      for (const k of Object.keys(counts)) counts[k] = 0;

      // Helper for ground_y depth-masked d16
      const evalD16 = (wx, wy) => (
        (depthMgr && depthMgr.evalWalkerD16)
          ? depthMgr.evalWalkerD16(wx, wy, null, worldW, worldH, false)
          : 0
      );

      // 1. GROUND_Y: Roe Deer (Reh) at forest edges near the ridge (dawn/dusk/night + calm forest edge)
      const deerActive = !heavyWeather;
      if (deerActive) {
        const hasFawn = (season === 'spring' || season === 'summer');
        const showFullHerd = isNight || isSunset || condition === 'fog' || condition === 'cloudy';

        for (let hi = 0; hi < DEER_HERDS.length; hi++) {
          const herd = DEER_HERDS[hi];
          const nDeer = showFullHerd ? herd.count : 1;
          for (let di = 0; di < nDeer; di++) {
            const slowT = tSec * 0.045 + herd.ph + di * 2.1;
            let du = herd.u + Math.sin(slowT) * 0.0020 + (di - 0.5) * 0.0014;
            let dv = herd.v + Math.cos(slowT * 0.8) * 0.0013 + (di % 2 === 0 ? -0.0007 : 0.0007);
            if (!isGroundSafe(du, dv)) {
              if (!isGroundSafe(herd.u, herd.v)) continue;
              du = herd.u;
              dv = herd.v;
            }
            const wx = du * worldW;
            const wy = dv * worldH;
            const isFawn = hasFawn && di === nDeer - 1 && nDeer >= 2;
            counts.deer++;

            if (di === 0) {
              inspectables.push({
                kind: 'wildlife',
                id: herd.id,
                wx,
                wy,
                radiusCss: 10,
                title: `Reh (Roe Deer) · ${herd.loc}`,
                sub: isNight || isSunset ? 'Grazing quietly along the forest edge' : 'Resting in woodland edge shade',
                specs: [
                  ['Species', 'Capreolus capreolus (Reh)'],
                  ['Group', `${nDeer} Deer${hasFawn && nDeer >= 2 ? ' (incl. Fawn)' : ''}`],
                  ['Habitat', herd.loc],
                ],
              });
            }

            if (s >= 0.35) {
              const d16 = evalD16(wx, wy);
              const dir = Math.cos(slowT) >= 0 ? 1 : -1;
              const alert = Math.sin(tSec * 0.45 + hi * 2.3 + di * 1.7) > 0.55;
              drawables.push({
                layer: 'ground_y',
                sortY: wy,
                depthMasked: true,
                wx,
                wy,
                bounds: { ex: 5.5 * wScale, eyUp: 5.5 * wScale, eyDn: 3.5 * wScale },
                d16,
                extraVertPx: 2.0,
                draw(targetCtx) {
                  const sx = ctx.toX(du);
                  const sy = ctx.toY(dv);
                  if (!ctx.inView(sx, sy, 18)) return;
                  const k = Math.max(4 * s, 3.4) * (isFawn ? 0.7 : 1);
                  drawParts(targetCtx, deer({ winter: season === 'winter' || season === 'autumn', graze: !alert, fawn: isFawn && !isNight }), sx, sy, dir, Math.sin(herd.ph + di * 1.9) * 0.4, k, mode, [0.55, 0.42]);
                },
              });
            }
          }
        }
      }

      // 2. GROUND_Y: Red Foxes (Rotfuchs) patrolling wooded garden edges at dusk & night (extra active Autumn/Winter)
      if ((isNight || isSunset) && !heavyWeather) {
        const foxLimit = (season === 'autumn' || season === 'winter') ? FOX_ROUTES.length : Math.min(3, FOX_ROUTES.length);
        for (let fi = 0; fi < foxLimit; fi++) {
          const fx = FOX_ROUTES[fi];
          // Periodic cautious pause while patrolling
          const cycle = wrapPos(tSec * 0.08 + fx.ph, 1);
          const paused = cycle > 0.78;
          const moveT = paused ? (Math.floor(tSec * 0.08 + fx.ph) + 0.78) / 0.08 : tSec;
          const ang = moveT * fx.spd + fx.ph;
          let fu = fx.cu + Math.cos(ang) * fx.ru;
          let fv = fx.cv + Math.sin(ang) * fx.rv;
          if (!isGroundSafe(fu, fv)) {
            if (!isGroundSafe(fx.cu, fx.cv)) continue;
            fu = fx.cu;
            fv = fx.cv;
          }
          const wx = fu * worldW;
          const wy = fv * worldH;
          const dir = (-Math.sin(ang)) >= 0 ? 1 : -1;
          counts.foxes++;

          inspectables.push({
            kind: 'wildlife',
            id: fx.id,
            wx,
            wy,
            radiusCss: 9,
            title: `Rotfuchs (Red Fox) · ${fx.loc}`,
            sub: paused ? 'Listening intently in the Kilchberg night' : 'Trotting cautiously along quiet garden edge',
            specs: [
              ['Species', 'Vulpes vulpes (Rotfuchs)'],
              ['Behavior', paused ? 'Alert Pause' : 'Nocturnal Patrol'],
              ['Location', fx.loc],
            ],
          });

          if (s >= 0.35) {
            const d16 = evalD16(wx, wy);
            drawables.push({
              layer: 'ground_y',
              sortY: wy,
              depthMasked: true,
              wx,
              wy,
              bounds: { ex: 5.0 * wScale, eyUp: 4.0 * wScale, eyDn: 3.0 * wScale },
              d16,
              extraVertPx: 1.8,
              draw(targetCtx) {
                const sx = ctx.toX(fu);
                const sy = ctx.toY(fv);
                if (!ctx.inView(sx, sy, 16)) return;
                drawParts(targetCtx, fox({ phase: paused ? 0 : tSec * 9.0 + fi, step: paused ? 0 : 0.1 }), sx, sy, dir, 0.15, Math.max(4 * s, 3.4), mode, [0.5, 0.3]);
              },
            });
          }
        }
      }

      // 3. GROUND_Y: European Hedgehogs (Igel) at night — spring–autumn only (hibernates winter!)
      if (isNight && season !== 'winter' && !heavyWeather) {
        for (let hi = 0; hi < HEDGEHOG_SPOTS.length; hi++) {
          const hg = HEDGEHOG_SPOTS[hi];
          const ang = tSec * hg.spd + hg.ph;
          const hu0 = hg.cu + Math.cos(ang) * hg.ru;
          const hv0 = hg.cv + Math.sin(ang) * hg.rv;
          const hu = isGroundSafe(hu0, hv0) ? hu0 : hg.cu;
          const hv = isGroundSafe(hu0, hv0) ? hv0 : hg.cv;
          if (!isGroundSafe(hu, hv)) continue;
          const wx = hu * worldW;
          const wy = hv * worldH;
          const dir = (-Math.sin(ang)) >= 0 ? 1 : -1;
          counts.hedgehogs++;

          inspectables.push({
            kind: 'wildlife',
            id: hg.id,
            wx,
            wy,
            radiusCss: 8,
            title: `Igel (European Hedgehog) · ${hg.loc}`,
            sub: 'Snuffling through garden grass for beetles & snails',
            specs: [
              ['Species', 'Erinaceus europaeus (Igel)'],
              ['Activity', 'Nocturnal Forager'],
              ['Season', 'Active Spring–Autumn'],
              ['Location', hg.loc],
            ],
          });

          if (s >= 0.45) {
            const d16 = evalD16(wx, wy);
            drawables.push({
              layer: 'ground_y',
              sortY: wy,
              depthMasked: true,
              wx,
              wy,
              bounds: { ex: 3.5 * wScale, eyUp: 3.0 * wScale, eyDn: 2.5 * wScale },
              d16,
              extraVertPx: 1.5,
              draw(targetCtx) {
                const sx = ctx.toX(hu);
                const sy = ctx.toY(hv);
                if (!ctx.inView(sx, sy, 14)) return;
                drawParts(targetCtx, hedgehog(), sx + Math.sin(tSec * 6.0 + hi * 2.0) * 0.08 * s, sy, dir, 0.2, Math.max(4 * s, 3.4), mode, [0.2, 0.2]);
              },
            });
          }
        }
      }

      // 4. GROUND_Y: Red Squirrels (Eichhörnchen) in Kilchberg parks (peaking Autumn & Spring, !heavyWeather)
      if (!isNight && !heavyWeather) {
        const sqLimit = (season === 'autumn' || season === 'spring')
          ? SQUIRREL_SPOTS.length
          : (season === 'winter' ? 2 : 4);
        for (let si = 0; si < sqLimit; si++) {
          const sq = SQUIRREL_SPOTS[si];
          // Quick burst scurries alternating with upright nibbling pauses
          const cyc = wrapPos(tSec * 0.18 + sq.ph, 1);
          const nibbling = cyc > 0.48;
          const phaseIdx = Math.floor(tSec * 0.18 + sq.ph);
          const scurryProg = nibbling ? 1.0 : (cyc / 0.48);
          const ang0 = phaseIdx * 1.35 + sq.ph;
          const ang1 = (phaseIdx + 1) * 1.35 + sq.ph;
          const ang = ang0 + (ang1 - ang0) * scurryProg;
          let su = sq.cu + Math.cos(ang) * sq.ru;
          let sv = sq.cv + Math.sin(ang) * sq.rv;
          if (!isGroundSafe(su, sv)) {
            if (!isGroundSafe(sq.cu, sq.cv)) continue;
            su = sq.cu;
            sv = sq.cv;
          }
          const wx = su * worldW;
          const wy = sv * worldH;
          const dir = (Math.cos(ang1) - Math.cos(ang0)) >= 0 ? 1 : -1;
          counts.squirrels++;

          inspectables.push({
            kind: 'wildlife',
            id: sq.id,
            wx,
            wy,
            radiusCss: 8,
            title: `Eichhörnchen (Red Squirrel) · ${sq.loc}`,
            sub: nibbling ? 'Sitting upright nibbling a hazelnut' : 'Scurrying across park lawn toward oak trees',
            specs: [
              ['Species', 'Sciurus vulgaris (Eichhörnchen)'],
              ['Behavior', nibbling ? 'Upright Nibbling' : 'Bounding Scurry'],
              ['Park', sq.loc],
            ],
          });

          if (s >= 0.40) {
            const d16 = evalD16(wx, wy);
            drawables.push({
              layer: 'ground_y',
              sortY: wy,
              depthMasked: true,
              wx,
              wy,
              bounds: { ex: 3.5 * wScale, eyUp: 3.5 * wScale, eyDn: 2.5 * wScale },
              d16,
              extraVertPx: 1.5,
              draw(targetCtx) {
                const sx = ctx.toX(su);
                const sy = ctx.toY(sv);
                if (!ctx.inView(sx, sy, 14)) return;
                const hop = nibbling ? 0 : Math.abs(Math.sin(tSec * 14.0 + si)) * 0.85 * s;
                drawParts(targetCtx, squirrel({ up: nibbling, tail: 0.02 * Math.sin(tSec * 3 + si) }), sx, sy - hop, dir, 0.2, Math.max(4 * s, 3.4), mode, [0.18, 0.16]);
              },
            });
          }
        }
      }

      // 4b. GROUND_Y (WINTER): Fluffed-up Winter Songbirds (Rotkehlchen Robins & Amseln Blackbirds) near park bushes
      if (season === 'winter' && !isNight && !heavyWeather) {
        for (let wi = 0; wi < WINTER_SONGBIRDS.length; wi++) {
          const sb = WINTER_SONGBIRDS[wi];
          const cyc = wrapPos(tSec * 0.22 + sb.ph, 1);
          const hopping = cyc < 0.42;
          const stepIdx = Math.floor(tSec * 0.22 + sb.ph);
          const hopProg = hopping ? (cyc / 0.42) : 1.0;
          const a0 = stepIdx * 1.6 + sb.ph;
          const a1 = (stepIdx + 1) * 1.6 + sb.ph;
          const ang = a0 + (a1 - a0) * hopProg;
          let bu = sb.cu + Math.cos(ang) * sb.ru;
          let bv = sb.cv + Math.sin(ang) * sb.rv;
          if (!isGroundSafe(bu, bv)) {
            if (!isGroundSafe(sb.cu, sb.cv)) continue;
            bu = sb.cu;
            bv = sb.cv;
          }
          const wx = bu * worldW;
          const wy = bv * worldH;
          const dir = (Math.cos(a1) - Math.cos(a0)) >= 0 ? 1 : -1;
          counts.winterSongbirds++;

          inspectables.push({
            kind: 'wildlife',
            id: sb.id,
            wx,
            wy,
            radiusCss: 8,
            title: sb.kind === 'robin' ? `Rotkehlchen (European Robin) · ${sb.loc}` : `Amsel (Eurasian Blackbird) · ${sb.loc}`,
            sub: hopping ? 'Hopping briskly near frosty park shrubs' : 'Fluffed up against the Kilchberg winter chill',
            specs: [
              ['Species', sb.kind === 'robin' ? 'Erithacus rubecula (Rotkehlchen)' : 'Turdus merula (Amsel)'],
              ['Season', 'Winter Resident'],
              ['Habitat', sb.loc],
            ],
          });

          if (s >= 0.45) {
            const d16 = evalD16(wx, wy);
            drawables.push({
              layer: 'ground_y',
              sortY: wy,
              depthMasked: true,
              wx,
              wy,
              bounds: { ex: 3.0 * wScale, eyUp: 3.0 * wScale, eyDn: 2.0 * wScale },
              d16,
              extraVertPx: 1.5,
              draw(targetCtx) {
                const sx = ctx.toX(bu);
                const sy = ctx.toY(bv);
                if (!ctx.inView(sx, sy, 12)) return;
                const hopY = hopping ? Math.abs(Math.sin(tSec * 12.0 + wi)) * 0.85 * s : 0;
                drawParts(targetCtx, songbird(sb.kind), sx, sy - hopY, dir, 0.25, Math.max(4 * s, 3.4), mode, [0.2, 0.15]);
              },
            });
          }
        }
      }

      // 5. GROUND_Y: Village Cats (Hauskatzen) on garden walls & terraces (dry, day & sunset)
      if (!isNight && isDry) {
        for (let ci = 0; ci < VILLAGE_CATS.length; ci++) {
          const pet = VILLAGE_CATS[ci];
          // Slow occasional stroll along a short wall segment
          const stroll = Math.sin(tSec * 0.09 + pet.ph) * 0.0006;
          const cu = pet.u + stroll;
          const cv = pet.v;
          if (!isGroundSafe(cu, cv)) continue;
          const wx = cu * worldW;
          const wy = cv * worldH;
          const dir = Math.cos(tSec * 0.09 + pet.ph) >= 0 ? 1 : -1;
          counts.cats++;

          inspectables.push({
            kind: 'wildlife',
            id: pet.id,
            wx,
            wy,
            radiusCss: 8,
            title: pet.name,
            sub: isSunset ? 'Watching twilight settle over the garden' : 'Basking on a warm Kilchberg garden wall',
            specs: [
              ['Species', 'Felis catus (Hauskatze)'],
              ['Behavior', 'Garden Wall Sunbathing'],
            ],
          });

          if (s >= 0.42) {
            const d16 = evalD16(wx, wy);
            drawables.push({
              layer: 'ground_y',
              sortY: wy,
              depthMasked: true,
              wx,
              wy,
              bounds: { ex: 3.5 * wScale, eyUp: 3.5 * wScale, eyDn: 2.5 * wScale },
              d16,
              extraVertPx: 1.5,
              draw(targetCtx) {
                const sx = ctx.toX(cu);
                const sy = ctx.toY(cv);
                if (!ctx.inView(sx, sy, 14)) return;
                const rgb = (h) => [1, 3, 5].map((n) => parseInt(h.slice(n, n + 2), 16));
                drawParts(targetCtx, cat({ coat: rgb(pet.coat), belly: rgb(pet.accent), tail: 0.1 * Math.sin(tSec * 2.3 + pet.ph) }), sx, sy, dir, 0.35, Math.max(4 * s, 3.4), mode, [0.26, 0.2]);
              },
            });
          }
        }
      }

      // 6. WATER / GROUND_Y: Green Pond Frogs (Wasserfrosch) — spring & summer (love light rain too!)
      if ((season === 'spring' || season === 'summer') && condition !== 'snow') {
        for (let pi = 0; pi < FROG_PONDS.length; pi++) {
          const pond = FROG_PONDS[pi];
          let stand = null;                                            // the nearest reeds with lily pads
          for (const r of planted) if (r.pads.length > 2 && (!stand || Math.hypot(r.u - pond.u, r.v - pond.v) < Math.hypot(stand.u - pond.u, stand.v - pond.v))) stand = r;
          if (!stand || Math.hypot(stand.u - pond.u, stand.v - pond.v) > 0.06) continue;
          counts.frogs += pond.count;
          const seat = stand.pads.find((q) => !q.bloom) || stand.pads[0];
          const wx = (stand.u + seat.x / (0.11 * 27971)) * worldW;
          const wy = (stand.v + seat.y / (0.11 * 12294)) * worldH;

          inspectables.push({
            kind: 'wildlife',
            id: pond.id,
            wx,
            wy,
            radiusCss: 9,
            title: `Wasserfrosch (Green Pond Frogs) · ${pond.loc}`,
            sub: (isNight || isSunset) ? 'Chorusing from floating lily pads at dusk' : 'Basking on lily pads & hopping into reed shallows',
            specs: [
              ['Species', 'Pelophylax esculentus (Wasserfrosch)'],
              ['Count', `${pond.count} Frogs`],
              ['Season', 'Spring & Summer'],
              ['Habitat', pond.loc],
            ],
          });

          drawables.push({
            layer: 'water',
            sortY: wy,
            depthMasked: false,
            wx,
            wy,
            bounds: { ex: 24 * wScale, eyUp: 14 * wScale, eyDn: 14 * wScale },
            d16: 0,
            extraVertPx: 1.5,
            draw(targetCtx) {
              drawFrogs(targetCtx, stand, pond.count, { toX: ctx.toX, toY: ctx.toY, k: 4 * s, tSec, mode: isNight ? 'night' : (isSunset ? 'sunset' : 'day') }, (x, y, hp) => {
                drawWaterRipples(targetCtx, x, y, s * 0.6, hp, { count: 2, speed: 1.0, minR: 0.7, maxR: 2.8, isNight, isSunset, alpha: 0.55 });
              });
            },
          });
        }
      }

      // 7. AIR: Summer & Spring Butterflies + Honeybees in Meadows (1 batched drawable)
      if (!isNight && (season === 'summer' || season === 'spring') && isDry) {
        counts.butterflies = BUTTERFLY_COUNT;
        counts.bees = BEE_COUNT;

        drawables.push({
          layer: 'air',
          sortY: 0.52 * worldH,
          draw(targetCtx) {
            const { bfU, bfV, bfRu, bfRv, bfSpd, bfPh, bfCol, beeU, beeV, beeRu, beeRv, beeSpd, beePh } = LAND_POOLS;
            const p = Math.max(0.75, s * 0.85);

            // Fluttering pixel butterflies (Zitronenfalter yellow & Admiral orange-white-black)
            for (let i = 0; i < BUTTERFLY_COUNT; i++) {
              const ang = tSec * bfSpd[i] + bfPh[i];
              const u = bfU[i] + Math.sin(ang) * bfRu[i];
              const v = bfV[i] + Math.sin(ang * 1.7 + bfPh[i]) * bfRv[i];
              const sx = ctx.toX(u);
              const sy = ctx.toY(v);
              if (!ctx.inView(sx, sy, 12)) continue;

              const open = 0.55 + 0.45 * Math.sin(tSec * 13.0 + i * 2.3);
              const colIdx = bfCol[i];
              drawButterfly(targetCtx, sx, sy - 2 * s, 4 * s, ang * 1.3 + i, open, colIdx === 1 || colIdx === 3 ? ADMIRAL : BUTTERFLIES[colIdx], mode);
            }

            // Hovering golden honeybees (only visible when zoomed in enough to read)
            if (s >= 0.45) {
              for (let i = 0; i < BEE_COUNT; i++) {
                const ang = tSec * beeSpd[i] + beePh[i];
                const u = beeU[i] + Math.cos(ang) * beeRu[i];
                const v = beeV[i] + Math.sin(ang * 2.0) * beeRv[i];
                const sx = ctx.toX(u);
                const sy = ctx.toY(v);
                if (!ctx.inView(sx, sy, 10)) continue;

                targetCtx.fillStyle = 'rgba(255, 255, 255, 0.55)';
                targetCtx.beginPath();
                targetCtx.ellipse(sx, sy - 0.4 * p, 0.5 * p, 0.28 * p, 0, 0, 6.2832);
                targetCtx.fill();
                targetCtx.fillStyle = '#e8ac24';
                targetCtx.beginPath();
                targetCtx.ellipse(sx, sy, 0.5 * p, 0.32 * p, 0, 0, 6.2832);
                targetCtx.fill();
                targetCtx.fillStyle = '#2a2018';
                targetCtx.beginPath();
                targetCtx.arc(sx + 0.4 * p, sy, 0.2 * p, 0, 6.2832);
                targetCtx.fill();
              }
            }
          },
        });
      }

      // 8. AIR: Pipistrelle Bats (Zwergfledermaus) at dusk & night — spring–autumn, dry
      if ((isSunset || isNight) && season !== 'winter' && isDry) {
        counts.bats = BAT_COUNT;

        drawables.push({
          layer: 'air',
          sortY: 0.44 * worldH,
          draw(targetCtx) {
            const { batU, batV, batRu, batRv, batSpd, batPh } = LAND_POOLS;
            for (let i = 0; i < BAT_COUNT; i++) {
              const ang = tSec * batSpd[i] + batPh[i];
              // Erratic zigzag insect-hawking flight path
              const u = batU[i] + Math.sin(ang) * batRu[i] + Math.sin(ang * 3.1 + i) * 0.0016;
              const v = batV[i] + Math.cos(ang * 1.4) * batRv[i] + Math.cos(ang * 2.7 + i) * 0.0012;
              const sx = ctx.toX(u);
              const sy = ctx.toY(v);
              if (!ctx.inView(sx, sy, 16)) continue;

              const dx = Math.cos(ang) * batRu[i] * worldW;
              const dy = -Math.sin(ang * 1.4) * 1.4 * batRv[i] * worldH;
              drawBird(targetCtx, 'bat', sx, sy, dx, dy, s, tSec, i * 2.9, isNight ? 'night' : 'sunset');
            }
          },
        });
      }

      cachedInspectables = inspectables;
      return drawables;
    },

    getInspectables() {
      return cachedInspectables;
    },

    getAudioSignals(ctx) {
      const weather = ctx.weather || null;
      const clock = ctx.clock || null;
      const season = resolveSeason(weather, clock);
      const condition = (weather && weather.condition) ? weather.condition : 'sunny';
      const heavy = isHeavyWeather(condition, weather);
      const isDry = condition !== 'rain' && condition !== 'snow';
      const sigs = [];

      // Summer & warm autumn evening/night crickets in Kilchberg meadows
      if ((ctx.isNight || ctx.isSunset) && (season === 'summer' || season === 'autumn') && isDry) {
        const w = season === 'summer' ? (ctx.isNight ? 0.85 : 0.60) : 0.42;
        sigs.push(
          { channel: 'crickets', u: 0.545, v: 0.175, weight: w, offscreenRange: 0.32, sumMode: 'max' },
          { channel: 'crickets', u: 0.315, v: 0.798, weight: w * 0.9, offscreenRange: 0.30, sumMode: 'max' },
          { channel: 'crickets', u: 0.445, v: 0.440, weight: w * 0.85, offscreenRange: 0.30, sumMode: 'max' },
        );
      }

      // Spring & summer dusk/night frog chorus at Morfanlage & Sulzergut
      if ((ctx.isNight || ctx.isSunset) && (season === 'spring' || season === 'summer') && condition !== 'snow') {
        const fw = ctx.isNight ? 0.82 : 0.62;
        sigs.push(
          { channel: 'frogs', u: 0.6685, v: 0.5087, weight: fw, offscreenRange: 0.22, sumMode: 'max' },
          { channel: 'frogs', u: 0.3380, v: 0.7983, weight: fw, offscreenRange: 0.22, sumMode: 'max' },
        );
      }

      // Nocturnal owls (Waldkauz / Tawny Owl) in Sanatorium woods & Stockengut ridge
      if (ctx.isNight && !heavy) {
        sigs.push(
          { channel: 'owls', u: 0.665, v: 0.285, weight: 0.72, offscreenRange: 0.34, sumMode: 'max' },
          { channel: 'owls', u: 0.535, v: 0.180, weight: 0.65, offscreenRange: 0.34, sumMode: 'max' },
        );
      }

      return sigs;
    },

    getLivingCounts() {
      return { ...counts };
    },
  };
}
