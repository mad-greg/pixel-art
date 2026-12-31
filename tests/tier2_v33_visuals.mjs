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
const VER = '?v=33.0';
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

console.log(`\nSummary: ${passed} passed, ${process.exitCode ? 'FAILED' : 'ALL OK'}`);
