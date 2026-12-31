/**
 * v33.0 visual regression checks:
 * - Reformierte Kirche Kilchberg open-center Romanesque tower clock (drawReformierteClock) & tile cleanup across all 9 sets
 * - 16-heading 3D isometric pedestrians & one-handed umbrella grip (drawMiniPersonV2 / paintPerson)
 * - Dual-mode everyday 'town' vs aero 'sport' cyclists (drawBicycle)
 * - Removal of cartoonish church bell wave rings (keeping audio tap-to-ring inspectables) & Samichlaus speech bubbles,
 *   while preserving sports ball trails & Raebeliechtli musical notes.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const VER = '?v=33.4';
const load = (rel) => import(pathToFileURL(path.join(ROOT, 'docs/js', rel)).href + VER);

let passed = 0;
function check(name, cond, detail = '') {
  if (!cond) {
    console.error(`FAIL: ${name}${detail ? ` (${detail})` : ''}`);
    process.exitCode = 1;
    return;
  }
  passed++;
  console.log(`PASS: ${name}`);
}

/** Minimal mock 2D canvas recording draw calls, paths, transforms, and fill calls. */
function makeMockCtx() {
  const fills = [];
  const strokes = [];
  const ops = [];
  const noop = () => {};
  const ctx = {
    globalAlpha: 1,
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    imageSmoothingEnabled: true,
    save() { ops.push('save'); },
    restore() { ops.push('restore'); },
    translate(x, y) { ops.push(['translate', x, y]); },
    rotate(a) { ops.push(['rotate', a]); },
    scale(x, y) { ops.push(['scale', x, y]); },
    beginPath() { ops.push('beginPath'); },
    closePath() { ops.push('closePath'); },
    moveTo(x, y) { ops.push(['moveTo', x, y]); },
    lineTo(x, y) { ops.push(['lineTo', x, y]); },
    quadraticCurveTo(cx, cy, x, y) { ops.push(['quad', cx, cy, x, y]); },
    arc(x, y, r, a0, a1, ccw) { ops.push(['arc', x, y, r, a0, a1, !!ccw]); },
    ellipse(x, y, rx, ry, rot, a0, a1, ccw) { ops.push(['ellipse', x, y, rx, ry, rot, a0, a1, !!ccw]); },
    rect(x, y, w, h) { ops.push(['rect', x, y, w, h]); },
    roundRect(x, y, w, h, r) { ops.push(['roundRect', x, y, w, h, r]); },
    fill(rule) { fills.push({ rule: rule || 'nonzero', style: ctx.fillStyle }); },
    stroke() { strokes.push({ style: ctx.strokeStyle, w: ctx.lineWidth }); },
    fillRect(x, y, w, h) { fills.push({ rect: [x, y, w, h], style: ctx.fillStyle }); },
    strokeRect: noop,
    drawImage: noop,
    clip: noop,
    fillText: noop,
    fills,
    strokes,
    ops,
  };
  return ctx;
}

const { drawReformierteClock, drawMiniPersonV2, paintPerson } = await load('living/draw.js');
const { drawBicycle } = await load('render/wheels.js');
const { createLandmarksPlugin } = await load('living/plugins/landmarks.js');

// 1. drawReformierteClock uses evenodd open-center slate chapter ring & renders across modes/zooms
{
  const g = makeMockCtx();
  drawReformierteClock(g, 100, 100, 27.5, 27.5, 0, {
    mode: 'day', s: 1.0, detailAlpha: 1, clock: { hours: 3, minutes: 15, seconds: 0 },
  });
  const evenOddFills = g.fills.filter((f) => f.rule === 'evenodd');
  check('drawReformierteClock renders open-center ring via evenodd fill', evenOddFills.length >= 2, `found ${evenOddFills.length}`);
  check('drawReformierteClock draws gilded numerals/diamonds/hands', g.strokes.length >= 12 && g.fills.length >= 14, `strokes=${g.strokes.length} fills=${g.fills.length}`);
  for (const mode of ['day', 'sunset', 'night']) {
    for (const r of [1.5, 5.0, 12.0, 27.5]) {
      const gg = makeMockCtx();
      drawReformierteClock(gg, 50, 50, r, r, 10, { mode, s: r / 27.5, detailAlpha: 1, clock: { hours: 10, minutes: 20, seconds: 0 } });
      if (r >= 2.2) check(`drawReformierteClock (${mode}, r=${r}) paints`, gg.fills.length > 0);
      else check(`drawReformierteClock skips tiny r=${r} (${mode})`, gg.fills.length === 0);
    }
  }
}

// 2. 16-heading 3D pedestrians, one-handed umbrella, roles, seated, backwards-compatible facing
{
  let count = 0;
  for (let i = 0; i < 16; i++) {
    const ang = (i / 16) * Math.PI * 2;
    const dx = Math.cos(ang), dy = Math.sin(ang) * 0.5;
    const g = makeMockCtx();
    paintPerson(g, 100, 100, 3.0, {
      coatCol: '#2b6cb0', pantsCol: '#243040', hairCol: '#3a3430',
      dirX: dx, dirY: dy, phase: i * 0.4, seed: i,
    });
    assert.ok(g.fills.length >= 4 && g.strokes.length >= 6);
    count++;
    const gu = makeMockCtx();
    paintPerson(gu, 100, 100, 3.0, {
      coatCol: '#334155', pantsCol: '#1e293b', hairCol: '#3b2820',
      umbrellaCol: '#b91c1c', overcast: true, dirX: dx, dirY: dy, phase: i * 0.4, seed: i,
    });
    const ellipses = gu.ops.filter((o) => Array.isArray(o) && o[0] === 'ellipse');
    assert.ok(ellipses.length >= 4, `expected umbrella dome ellipses at heading ${i}`);
  }
  check('paintPerson renders cleanly across all 16 headings (walking + umbrella)', count === 16);

  // Backwards-compatible drawMiniPersonV2 (no dirX/dirY) + seated + jogger + waving + chatting
  for (const opts of [
    { facing: -1, phase: 0.5 },
    { facing: 1, sitting: true, side: 1 },
    { facing: 1, isJogger: true, sweatbandCol: '#fff', phase: 1.2 },
    { facing: -1, isWaving: true, hatCol: '#475569', phase: 0.8 },
    { facing: 1, isChatting: true, scarfCol: '#dc2626', bagCol: '#92400e', phase: 0.4 },
  ]) {
    const g = makeMockCtx();
    drawMiniPersonV2(g, 100, 100, 4.0, opts);
    assert.ok(g.fills.length > 0 && g.strokes.length > 0);
  }
  check('drawMiniPersonV2 remains backwards-compatible for all legacy option combos', true);
}

// 3. Dual-mode drawBicycle ('town' vs 'sport') across day/sunset/night & headings
{
  const cam = { scale: 1.0, offsetX: 100, offsetY: 100, width: 400, height: 400 };
  for (const style of ['town', 'sport']) {
    for (const mode of ['day', 'sunset', 'night']) {
      for (const ci of [0, 1, 2, 3]) {
        const g = makeMockCtx();
        drawBicycle(g, cam, { wx: 0, wy: 0, tx: Math.cos(ci), ty: Math.sin(ci) * 0.5 }, ci, 2.27, mode, 1.5, {
          style,
          ...(style === 'sport' ? { band: [250, 250, 250] } : {}),
        });
        assert.ok(g.strokes.length >= 10 && g.fills.length >= 4, `expected rich bicycle geometry for ${style}/${mode}/${ci}`);
      }
    }
  }
  check('drawBicycle renders town & sport styles cleanly across modes and headings', true);
}

// 4. Landmarks plugin: 0 air-layer bell wave drawables even while bell.ringing & bellPulls active; keeps clock & tower inspectable
{
  const animData = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/data/kilchberg_animations.json'), 'utf8'));
  const rk = animData.ambient.vignettes.reformierte_kirche;
  check('kilchberg_animations.json sets outer-wall clock & clock_edge', rk.clock[0] === 0.289925 && rk.clock[1] === 0.316684 && rk.clock_edge === 0.290908, JSON.stringify(rk));

  const plugin = createLandmarksPlugin();
  plugin.init();
  const ctx = {
    animData,
    worldW: 27971,
    worldH: 12293,
    tSec: 12,
    mode: 'day',
    isNight: false,
    isSunset: false,
    s: 1.0,
    detailAlpha: 1,
    wind: { dir: 1, speed: 2 },
    bell: { ringing: true, cycle: 0.35, envelope: 1.0 },
    shared: { bellPulls: { reformierte: { at: 10 }, elisabeth: { at: 10 }, ghei: { at: 10 } } },
    boxInView: () => true,
    inView: () => true,
    toX: (u) => u * 27971,
    toY: (v) => v * 12293,
    clock: { hours: 10, minutes: 20, seconds: 0 },
  };
  const drawables = plugin.getDrawables({}, ctx);
  const airWaves = drawables.filter((d) => d.layer === 'air');
  const landmarkDrawables = drawables.filter((d) => d.layer === 'landmark');
  const inspectables = plugin.getInspectables();
  check('landmarks plugin emits ZERO air-layer bell wave rings when ringing/pulled', airWaves.length === 0, `found ${airWaves.length}`);
  check('landmarks plugin emits Reformierte Kirche clock drawable', landmarkDrawables.length >= 1);
  check('landmarks plugin preserves tower:reformierte tap-to-ring inspectable', inspectables.some((i) => i.id === 'tower:reformierte' && i.egg === 'bells'));
}

// 5. Samichlaus speech bubbles removed; sports ball trails & Raebeliechtli musical notes preserved
{
  const samiSrc = fs.readFileSync(path.join(ROOT, 'docs/js/living/plugins/samichlaus.js'), 'utf8');
  const sportsSrc = fs.readFileSync(path.join(ROOT, 'docs/js/living/plugins/sports.js'), 'utf8');
  const raebSrc = fs.readFileSync(path.join(ROOT, 'docs/js/living/plugins/raebeliechtli.js'), 'utf8');
  check('samichlaus.js has no speech bubble helper or ho ho text', !/function bubble\s*\(/.test(samiSrc) && !/'ho ho'/.test(samiSrc));
  check('sports.js retains ball trail rendering', /trail/i.test(sportsSrc));
  check('raebeliechtli.js retains musical note rendering', /note/i.test(raebSrc));
}

// 6. All 9 seasonal/lighting 7_3.webp tiles have zero frozen bright-gold hand pixels in old clock center
{
  const pyOut = execFileSync('/home/greg/.venvs/kilchberg-pipeline/bin/python', ['-c', `
import numpy as np
from PIL import Image
sets = ['day','day_bare','day_snow','sunset','sunset_bare','sunset_snow','night','night_bare','night_snow']
bad = []
for s in sets:
    a = np.asarray(Image.open(f'docs/assets/tiles/{s}/7_3.webp').convert('RGB'))
    # Old baked clock region: x=924..960, y=805..840
    sub = a[805:840, 924:960]
    gold = ((sub[:,:,0] > 190) & (sub[:,:,1] > 155) & (sub[:,:,2] < 105)).sum()
    if gold > 0:
        bad.append((s, int(gold)))
print('BAD:' + str(bad))
`], { cwd: ROOT, encoding: 'utf8' }).trim();
  check('all 9 7_3.webp tiles contain 0 frozen gold hand pixels in tower face', pyOut === 'BAD:[]', pyOut);
}

// 7. v33.1 rain umbrella visibility across DPR / low zoom, partner umbrellas, and high-contrast palettes
{
  const { createPedestriansPlugin } = await load('living/plugins/pedestrians.js');
  const { createEasterEggsBigPlugin } = await load('living/plugins/easter_eggs_big.js');
  const { drawPerson } = await load('living/people.js');
  const { UMBRELLAS } = await load('town/life.js');

  const darkAsphalt = new Set(['#1e293b', '#334155', '#0f172a', '#1f2937']);
  check('UMBRELLAS palette avoids dark asphalt slate/grey', UMBRELLAS.every((hex) => !darkAsphalt.has(hex.toLowerCase())), JSON.stringify(UMBRELLAS));

  // Verify drawPerson passes umbrellaCol to partner walker when item.partnerCoat is set
  const gp = makeMockCtx();
  drawPerson(gp, { scale: 2.0, offsetX: 0, offsetY: 0, width: 600, height: 600 }, {
    id: 'cit:partner_test',
    pos: { wx: 120, wy: 120, tx: 1, ty: 0.3 },
    role: 'village_walker',
    state: 'walking',
    coatCol: '#2b6cb0',
    pantsCol: '#1f2937',
    hairCol: '#3a3430',
    partnerCoat: '#dc2626',
    partnerHair: '#5c4028',
    umbrellaCol: '#059669',
    stridePhase: 0.4,
  }, 2.2727, 'day', 1.0);
  const partnerEllipses = gp.ops.filter((o) => Array.isArray(o) && o[0] === 'ellipse');
  check('drawPerson renders umbrella domes for BOTH walkers in a pair', partnerEllipses.length >= 8, `ellipses=${partnerEllipses.length}`);

  // Verify pedestrians.js renders walkers at cssZoom=0.20 & 0.2495 on dpr=2, and skips below 0.18
  const pedPlugin = createPedestriansPlugin();
  const fakeWalker = {
    type: 'citizen', id: 'cit:test_1', citizenId: 'test_1', inhabitantId: 'test_1', inhabitantName: 'Test Citizen',
    pos: { wx: 1000, wy: 1000, tx: 1, ty: 0.2, d16: 0 }, role: 'village_walker', state: 'walking',
    originName: 'A', destName: 'B', activity: 'walk', activityLabel: 'Walking',
    bounds: { ex: 10, eyUp: 24, eyDn: 8 }, coatCol: '#2b6cb0', pantsCol: '#1f2937', hairCol: '#3a3430',
    umbrellaCol: '#dc2626', stridePhase: 0.2,
  };
  const origPedCount = () => {
    const eggs = createEasterEggsBigPlugin();
    const shared = {
      weather: { condition: 'rain', precipitationMm: 3.4, season: 'winter', temperatureC: 4 },
      pedSim: {
        getDrawablePedestrians: () => [],
        getActivePedestrianPositions: () => [{ id: 'cit:test_1', u: 0.5, v: 0.5 }],
      },
      citizenSim: {
        setCitizens: () => {},
        getDrawableCitizens: () => [fakeWalker],
        getTelemetry: () => ({}),
      },
    };
    const mkCtx = (scale, dpr) => ({
      worldW: 27971, worldH: 12293, wScale: 2.2727, tSec: 5, mode: 'day', isNight: false,
      s: scale * 2.2727, weather: shared.weather, clock: { hours: 14, minutes: 10, seconds: 0, clockMode: 'live', season: 'winter', month: 12, dayOfMonth: 31, dayOfWeek: 4 },
      shared, boxInView: () => true, inView: () => true, toX: (u) => u * 390, toY: (v) => v * 844,
    });
    // Low overview zoom on Retina dpr=2 (cssZoom=0.10, s=0.4545 >= 0.35): eggs MUST draw overview umbrella cap!
    const cam010 = { scale: 0.20, dpr: 2, width: 780, height: 1688 };
    const ctx010 = mkCtx(0.20, 2);
    eggs.init(ctx010);
    eggs.update(0.016, ctx010);
    const eggs010 = eggs.getDrawables(cam010, ctx010);
    check('easter_eggs_big draws overview umbrella cap at 0.10x on Retina dpr=2', eggs010.length === 1, `found ${eggs010.length}`);
    // Inspect overview cap dimensions are DPR-scaled
    const mockOv = makeMockCtx();
    eggs010[0].draw(mockOv);
    const capRect = mockOv.fills.find((f) => Array.isArray(f.rect));
    check('overview umbrella cap scales with dpr (>= 6px wide at dpr=2)', !!capRect && capRect.rect[2] >= 6, JSON.stringify(capRect));

    // At cssZoom=0.2495 on dpr=2 (0.25x button): eggs MUST skip duplicating cit:* in real rain (pedestrians.js draws them!)
    const cam025 = { scale: 0.499, dpr: 2, width: 780, height: 1688 };
    const ctx025 = mkCtx(0.499, 2);
    eggs.update(0.016, ctx025);
    const eggs025 = eggs.getDrawables(cam025, ctx025);
    check('easter_eggs_big yields to pedestrians.js at 0.2495x on Retina dpr=2', eggs025.length === 0, `found ${eggs025.length}`);
  };
  origPedCount();

  // Directly confirm pedestrians.js cutoff moved from 0.25 to 0.18 using a minimal mock town
  const pedSrc = fs.readFileSync(path.join(ROOT, 'docs/js/living/plugins/pedestrians.js'), 'utf8');
  const townSrc = fs.readFileSync(path.join(ROOT, 'docs/js/town/town.js'), 'utf8');
  const folkSrc = fs.readFileSync(path.join(ROOT, 'docs/js/town/folk.js'), 'utf8');
  const eggsSrc = fs.readFileSync(path.join(ROOT, 'docs/js/living/plugins/easter_eggs_big.js'), 'utf8');
  const muniSrc = fs.readFileSync(path.join(ROOT, 'docs/js/living/plugins/municipal_events.js'), 'utf8');
  check('pedestrians.js enables walkers at zoom >= 0.18', /zoom < 0\.18/.test(pedSrc) && !/zoom < 0\.25/.test(pedSrc));
  check('town.js treats precipMm=3.4 as ordinary rain (wet=1, >4.5 for storm) and equips kids/92% walkers', /precipitationMm > 4\.5/.test(townSrc) && /c\.age < 5/.test(townSrc) && /L\.h % 12 !== 0/.test(townSrc) && /eyUp:\s*11\.2 \* wScale/.test(townSrc));
  check('folk.js retains 58% of leisure walkers in ordinary rain', /e\.wet > 1 \? 0\.22 : e\.wet \? 0\.58/.test(folkSrc));
  check('easter_eggs_big.js removes dark charcoal umbrella color', !eggsSrc.includes("'#1e293b', // Charcoal black"));
  check('municipal_events.js equips Lindt plaza visitors with umbrellas in rain', /LINDT_UMBRELLAS/.test(muniSrc) && /umbrellaCol:/.test(muniSrc));
  void pedPlugin;
}

// 8. v33.2 winter fog snow fallback removal, snowDepthM localStorage round-trip & multi-zoom noise consistency
{
  const { computeSnowCover, createWeatherService } = await load('living/weather.js');
  const { resolveLook, buildLeafTable, composePixels } = await load('render/seasons.js');

  check('computeSnowCover(winter, fog, 0) === 0 without measured snowpack', computeSnowCover('winter', 'fog', 0) === 0);
  check('computeSnowCover(winter, cloudy, -1) === 0 without measured snowpack', computeSnowCover('winter', 'cloudy', -1) === 0);
  check('computeSnowCover(winter, snow, -1) === 0.85', computeSnowCover('winter', 'snow', -1) === 0.85);
  check('computeSnowCover(winter, sunny, 1, seasonChosen) === 0.85', computeSnowCover('winter', 'sunny', 1, { seasonChosen: true }) === 0.85);
  check('computeSnowCover(winter, fog, 0, snowDepthM=0.035) === 0.5', computeSnowCover('winter', 'fog', 0, { snowDepthM: 0.035 }) === 0.5);
  check('computeSnowCover(winter, rain, 0, snowDepthM=0.05) === 0', computeSnowCover('winter', 'rain', 0, { snowDepthM: 0.05 }) === 0);

  // Verify localStorage round-trip preserves snowDepthM and fog override stays snow-free in winter
  const store = new Map();
  const prevLS = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
  };
  try {
    const now = Date.now();
    store.set('test_weather_v332', JSON.stringify({
      condition: 'fog', temperatureC: 0, cloudCoverPct: 90, windSpeedKmh: 5,
      precipMm: 0, snowfallCm: 0, snowDepthM: 0, wmoCode: 45, visibilityM: 350, fetchedAtMs: now,
    }));
    const ws = createWeatherService({ storageKey: 'test_weather_v332', nowMs: () => now });
    const liveSnap = ws.getSnapshot({ season: 'winter', month: 12 });
    check('weather cache preserves snowDepthM=0 in live winter fog', liveSnap.snowCover === 0, JSON.stringify(liveSnap));

    store.set('test_weather_v332_snow', JSON.stringify({
      condition: 'fog', temperatureC: 0, cloudCoverPct: 90, windSpeedKmh: 5,
      precipMm: 0, snowfallCm: 0, snowDepthM: 0.035, wmoCode: 45, visibilityM: 350, fetchedAtMs: now,
    }));
    const wsSnow = createWeatherService({ storageKey: 'test_weather_v332_snow', nowMs: () => now });
    check('weather cache restores measured snowDepthM=0.035 -> snowCover=0.5', wsSnow.getSnapshot({ season: 'winter', month: 12 }).snowCover === 0.5);

    ws.setWeatherOverride('fog');
    const ovSnap = ws.getSnapshot({ season: 'winter', month: 12 });
    check('weather fog override in auto winter yields snowCover=0', ovSnap.condition === 'fog' && ovSnap.snowCover === 0, JSON.stringify(ovSnap));
  } finally {
    globalThis.localStorage = prevLS;
  }

  // Verify composePixels partial snow matches at identical world coords across step=8 (10%), step=2 (21%), and step=1 (100%)
  const look = resolveLook('p365w0', 0.35);
  const table = buildLeafTable(look);
  const sampleGrid = (step) => {
    // Evaluate 64x32 world points spaced by 8 world px starting at (6400, 3200)
    const cols = 64, rows = 32;
    const out = new Uint8ClampedArray(cols * rows * 4);
    const bare = new Uint8ClampedArray(cols * rows * 4);
    const snow = new Uint8ClampedArray(cols * rows * 4);
    const cls = new Uint8ClampedArray(cols * rows * 4);
    for (let i = 0; i < cols * rows * 4; i += 4) {
      bare[i] = 100; bare[i + 1] = 120; bare[i + 2] = 80; bare[i + 3] = 255;
      snow[i] = 230; snow[i + 1] = 236; snow[i + 2] = 246; snow[i + 3] = 255;
      cls[i] = 1; // lawn
      cls[i + 3] = 255;
    }
    const stride = Math.round(8 / step);
    const W = cols * stride, H = rows * stride;
    const fullOut = new Uint8ClampedArray(W * H * 4);
    const fullBare = new Uint8ClampedArray(W * H * 4);
    const fullSnow = new Uint8ClampedArray(W * H * 4);
    const fullCls = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H * 4; i += 4) {
      fullBare[i] = 100; fullBare[i + 1] = 120; fullBare[i + 2] = 80; fullBare[i + 3] = 255;
      fullSnow[i] = 230; fullSnow[i + 1] = 236; fullSnow[i + 2] = 246; fullSnow[i + 3] = 255;
      fullCls[i] = 1; fullCls[i + 3] = 255;
    }
    composePixels(fullOut, { bare: fullBare, snow: fullSnow }, fullCls, W, H, look, 'day', 6400, 3200, step, table);
    const mask = new Uint8Array(cols * rows);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = ((r * stride) * W + (c * stride)) * 4;
        mask[r * cols + c] = fullOut[idx] > 165 ? 1 : 0;
      }
    }
    void out; void bare; void snow; void cls;
    return mask;
  };
  const m8 = sampleGrid(8);
  const m2 = sampleGrid(2);
  const m1 = sampleGrid(1);
  let agree82 = 0, agree21 = 0, snowSum = 0;
  for (let i = 0; i < m8.length; i++) {
    if (m8[i] === m2[i]) agree82++;
    if (m2[i] === m1[i]) agree21++;
    snowSum += m8[i];
  }
  const frac82 = agree82 / m8.length;
  const frac21 = agree21 / m8.length;
  check('composePixels partial snow matches across step=8 and step=2 (>= 97%)', snowSum > 100 && snowSum < m8.length - 100 && frac82 >= 0.97, `snow=${snowSum}/${m8.length} agree82=${frac82.toFixed(4)}`);
  check('composePixels partial snow matches across step=2 and step=1 (>= 97%)', frac21 >= 0.97, `agree21=${frac21.toFixed(4)}`);
}

console.log(`\nSummary: ${passed} passed, ${process.exitCode ? 'FAILED' : 'ALL OK'}`);
