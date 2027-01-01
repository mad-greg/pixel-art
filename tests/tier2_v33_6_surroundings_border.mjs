#!/usr/bin/env node
// v33.6 verification: LOD2 surroundings JSON, relief fade-to-black sheet, multi-species trees,
// depth-classified Kilchberg municipal border, createTownPainter render smoke test, and invariants.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(REPO_ROOT, 'docs');
const DATA_PATH = path.join(DOCS_DIR, 'data', 'kilchberg_surroundings.json');
const RELIEF_PATH = path.join(DOCS_DIR, 'assets', 'surroundings_relief.webp');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`PASS: ${name}`);
}

const data = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));

await test('kilchberg_surroundings.json size < 5.5 MB and schema complete', () => {
  const sz = fs.statSync(DATA_PATH).size;
  assert.ok(sz > 200_000 && sz < 5_500_000, `Unexpected JSON size: ${(sz / 1e6).toFixed(2)} MB`);
  for (const k of ['view', 'outline', 'lake', 'shore', 'wood', 'park', 'road_curb', 'road', 'road_mark', 'rail_bed', 'rail', 'buildings', 'trees', 'lamps', 'border', 'names', 'lake_colours', 'light_path']) {
    assert.ok(k in data, `Missing key "${k}" in kilchberg_surroundings.json`);
  }
  assert.deepEqual(data.contour || [], [], 'Blueprint contour lines should be empty');
  assert.deepEqual(data.contour50 || [], [], 'Blueprint contour50 lines should be empty');
});

await test('>= 2500 true 3D LOD2 buildings with multi-palette roofs (0..7) & walls (0..7)', () => {
  assert.ok(data.buildings.length >= 2500, `Expected >= 2500 buildings, got ${data.buildings.length}`);
  const rpals = new Set();
  const wpals = new Set();
  let totalFaces = 0;
  let wallFaces = 0;
  let roofFaces = 0;
  for (const b of data.buildings) {
    assert.equal(b.length, 6, 'Building tuple length must be 6');
    rpals.add(b[1]);
    wpals.add(b[2]);
    assert.ok(b[1] >= 0 && b[1] <= 7, `Invalid rpal: ${b[1]}`);
    assert.ok(b[2] >= 0 && b[2] <= 7, `Invalid wpal: ${b[2]}`);
    assert.ok(Array.isArray(b[5]) && b[5].length >= 1, 'Building has no visible faces');
    for (const f of b[5]) {
      totalFaces++;
      if (f[0] === 0) wallFaces++;
      else roofFaces++;
    }
  }
  assert.ok(rpals.size >= 6, `Expected >= 6 roof palettes used, got ${rpals.size}`);
  assert.ok(wpals.size >= 6, `Expected >= 6 wall palettes used, got ${wpals.size}`);
  assert.ok(wallFaces > 2000 && roofFaces > 2000, `Insufficient 3D faces: walls=${wallFaces}, roofs=${roofFaces}`);
  console.log(`  info: ${data.buildings.length} buildings, ${totalFaces} faces (walls=${wallFaces}, roofs=${roofFaces}), rpals=${rpals.size}, wpals=${wpals.size}`);
});

await test('>= 15000 multi-species trees including conifers (sp === 4)', () => {
  const nTrees = data.trees.length / 4;
  assert.ok(nTrees >= 15000, `Expected >= 15000 trees, got ${nTrees}`);
  const spCounts = [0, 0, 0, 0, 0];
  for (let i = 0; i < data.trees.length; i += 4) {
    const sp = data.trees[i + 2] & 7;
    assert.ok(sp >= 0 && sp <= 4, `Unexpected tree species code ${sp}`);
    spCounts[sp]++;
  }
  assert.ok(spCounts[4] >= 1000, `Expected >= 1000 evergreen conifers, got ${spCounts[4]}`);
  console.log(`  info: ${nTrees} trees, species=${JSON.stringify(spCounts)}`);
});

await test('Depth-classified Kilchberg municipal border covers leaf/bare open & under + water ticks', () => {
  const b = data.border;
  assert.ok(b && b.leaf && b.bare && b.water, 'Missing border sub-objects');
  assert.ok(b.leaf.open.length >= 10, `Expected >= 10 leaf.open runs, got ${b.leaf.open.length}`);
  assert.ok(b.leaf.under.length >= 10, `Expected >= 10 leaf.under runs, got ${b.leaf.under.length}`);
  assert.ok(b.bare.open.length >= 10, `Expected >= 10 bare.open runs, got ${b.bare.open.length}`);
  assert.ok(b.bare.under.length >= 10, `Expected >= 10 bare.under runs, got ${b.bare.under.length}`);
  assert.equal(b.water.length, 2, `Expected 2 offshore shore ticks, got ${b.water.length}`);
});

let reliefW = 1574;
let reliefH = 2304;

await test('surroundings_relief.webp exists, < 350 KB, and near band fades to 0 at edges', () => {
  const sz = fs.statSync(RELIEF_PATH).size;
  assert.ok(sz > 20_000 && sz < 350_000, `Unexpected relief size: ${(sz / 1000).toFixed(1)} KB`);
  const out = execSync(
    `/home/greg/.venvs/kilchberg-pipeline/bin/python -c "import numpy as np; from PIL import Image; a=np.asarray(Image.open('${RELIEF_PATH}'))[...,0]; h=a.shape[0]//3; near=a[2*h:]; print(a.shape[1], a.shape[0], int(near.min()), int(near.max()), int(near[0].max()), int(near[-1].max()), int(near[:,0].max()), int(near[:,-1].max()))"`,
    { encoding: 'utf8' },
  ).trim().split(/\s+/).map(Number);
  const [relW, relH, nMin, nMax, topMax, botMax, leftMax, rightMax] = out;
  reliefW = relW;
  reliefH = relH;
  assert.equal(nMin, 0, `Expected near min=0, got ${nMin}`);
  assert.ok(nMax >= 245, `Expected near max >= 245 right at Kilchberg, got ${nMax}`);
  assert.ok(topMax <= 8, `Top edge not faded to black (${topMax})`);
  assert.ok(botMax <= 8, `Bottom edge not faded to black (${botMax})`);
  assert.ok(leftMax <= 8, `Left edge not faded to black (${leftMax})`);
  assert.ok(rightMax <= 8, `Right edge not faded to black (${rightMax})`);
});

await test('createTownPainter renders day/sunset/night/autumn/winter pieces cleanly without throwing', async () => {
  const townsUrl = path.join(DOCS_DIR, 'js', 'render', 'towns.js');
  const { createTownPainter } = await import(townsUrl);
  // Minimal canvas mock
  const makeCtx = (w, h) => new Proxy({
    canvas: { width: w, height: h }, globalAlpha: 1, globalCompositeOperation: 'source-over',
    fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineJoin: 'round', lineCap: 'round',
    imageSmoothingEnabled: true, imageSmoothingQuality: 'medium', filter: 'none',
  }, {
    get(t, p) {
      if (p in t) return t[p];
      if (p === 'createLinearGradient') return () => ({ addColorStop() {} });
      if (p === 'createImageData') return (iw, ih) => ({ data: new Uint8ClampedArray(Math.max(4, iw * ih * 4)) });
      if (p === 'getImageData') return (_x, _y, iw, ih) => ({ data: new Uint8ClampedArray(Math.max(4, iw * ih * 4)).fill(200) });
      return () => {};
    },
    set(t, p, v) { t[p] = v; return true; },
  });
  globalThis.document = { createElement: () => { const c = { width: 513, height: 513, getContext: () => makeCtx(c.width, c.height) }; return c; } };
  globalThis.OffscreenCanvas = undefined;
  globalThis.createImageBitmap = async () => ({ width: reliefW, height: reliefH, close() {} });
  globalThis.fetch = async (url) => {
    if (url.includes('kilchberg_surroundings.json')) return { ok: true, json: async () => data };
    if (url.includes('surroundings_relief.webp')) return { ok: true, blob: async () => ({}) };
    return { ok: false };
  };
  const painter = createTownPainter();
  assert.equal(await painter.load('', '33.6'), true);
  assert.ok(painter.info()?.border, 'painter.info() missing border');
  for (const [mode, look] of [
    ['day', { id: 'leaf', doy: 196, leaf: 1, grass: 1, tinted: false, snow: 0, wet: 0 }],
    ['sunset', { id: 'leaf', doy: 196, leaf: 1, grass: 1, tinted: false, snow: 0, wet: 0 }],
    ['night', { id: 'leaf', doy: 196, leaf: 1, grass: 1, tinted: false, snow: 0, wet: 0 }],
    ['day', { id: 'd290s0w0', doy: 290, leaf: 1, grass: 1, tinted: true, snow: 0, wet: 0 }],
    ['day', { id: 'd20s8w0', doy: 20, leaf: 0, grass: 0, tinted: false, snow: 1, wet: 0 }],
  ]) {
    const out = painter.paint(mode, look, 2, 1, 1);
    assert.ok(out, `Expected non-null piece for ${mode}/${look.id}`);
  }
});

await test('Invariants: dark black backdrops, boats.js paintShip untouched, zero prohibited terms', () => {
  const app = fs.readFileSync(path.join(DOCS_DIR, 'app.js'), 'utf8');
  const css = fs.readFileSync(path.join(DOCS_DIR, 'styles.css'), 'utf8');
  assert.match(app, /day:\s*'#07090e'/);
  assert.match(app, /night:\s*'#04060a'/);
  assert.match(css, /body\[data-mode="day"\] \.viewport\s*\{\s*background:\s*#07090e;/);

  const diff = execSync('git diff -U0 docs/js/render/boats.js', { cwd: REPO_ROOT, encoding: 'utf8' });
  const nonMeta = diff.split('\n').filter((l) => (l.startsWith('+') || l.startsWith('-')) && !l.startsWith('+++') && !l.startsWith('---'));
  for (const line of nonMeta) assert.match(line, /\?v=33\.[56]'/, `Unexpected boats.js edit: ${line}`);

  const re = /paraglider|hot-air|balloon|glider/i;
  for (const f of ['app.js', 'index.html', 'styles.css', 'js/render/towns.js', 'js/render/surroundings.js', 'data/kilchberg_surroundings.json']) {
    const txt = fs.readFileSync(path.join(DOCS_DIR, f), 'utf8');
    assert.equal(re.test(txt), false, `Prohibited term found in docs/${f}`);
  }
});

console.log(`\nALL ${passed}/${passed} v33.6 checks PASSED`);
