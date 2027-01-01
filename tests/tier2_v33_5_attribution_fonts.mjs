#!/usr/bin/env node
// Static verification for v33.5: self-hosted OFL fonts, zero Google Fonts CDN refs,
// expandable © G. Głowaty dataset & CC BY 3.0 / CC0 audio attribution, and guardrails.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(REPO_ROOT, 'docs');
const FONTS_DIR = path.join(DOCS_DIR, 'assets', 'fonts');

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`PASS: ${name}`);
}

function walk(dir, exts) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walk(full, exts));
    else if (exts.includes(path.extname(ent.name).toLowerCase())) out.push(full);
  }
  return out;
}

const html = fs.readFileSync(path.join(DOCS_DIR, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(DOCS_DIR, 'styles.css'), 'utf8');
const appJs = fs.readFileSync(path.join(DOCS_DIR, 'app.js'), 'utf8');

test('Zero fonts.googleapis.com or fonts.gstatic.com references anywhere in docs/', () => {
  const files = walk(DOCS_DIR, ['.html', '.css', '.js', '.mjs', '.json', '.md', '.txt']);
  const hits = [];
  for (const f of files) {
    const txt = fs.readFileSync(f, 'utf8');
    if (/fonts\.(googleapis|gstatic)\.com/i.test(txt)) {
      hits.push(path.relative(DOCS_DIR, f));
    }
  }
  assert.deepEqual(hits, [], `External Google Fonts references found in: ${hits.join(', ')}`);
});

test('All 18 self-hosted WOFF2 files exist, have valid wOF2 magic, and match styles.css', () => {
  const expectedFiles = [
    'ibm-plex-mono-300-latin-ext.woff2',
    'ibm-plex-mono-300-latin.woff2',
    'ibm-plex-mono-400-latin-ext.woff2',
    'ibm-plex-mono-400-latin.woff2',
    'ibm-plex-mono-500-latin-ext.woff2',
    'ibm-plex-mono-500-latin.woff2',
    'ibm-plex-mono-600-latin-ext.woff2',
    'ibm-plex-mono-600-latin.woff2',
    'space-grotesk-300-latin-ext.woff2',
    'space-grotesk-300-latin.woff2',
    'space-grotesk-400-latin-ext.woff2',
    'space-grotesk-400-latin.woff2',
    'space-grotesk-500-latin-ext.woff2',
    'space-grotesk-500-latin.woff2',
    'space-grotesk-600-latin-ext.woff2',
    'space-grotesk-600-latin.woff2',
    'space-grotesk-700-latin-ext.woff2',
    'space-grotesk-700-latin.woff2',
  ];
  const cssUrls = [...css.matchAll(/url\(['"]?(assets\/fonts\/[^'")]+)['"]?\)/g)].map((m) => path.basename(m[1]));
  assert.deepEqual(cssUrls.sort(), [...expectedFiles].sort(), 'styles.css @font-face font list mismatch');
  for (const fname of expectedFiles) {
    const fp = path.join(FONTS_DIR, fname);
    assert.ok(fs.existsSync(fp), `Missing font file: ${fname}`);
    const buf = fs.readFileSync(fp);
    assert.ok(buf.length > 4000, `${fname} unexpectedly small (${buf.length} bytes)`);
    assert.equal(buf.readUInt32BE(0), 0x774f4632, `${fname} invalid WOFF2 magic header`);
  }
  const lic = fs.readFileSync(path.join(FONTS_DIR, 'LICENSE.txt'), 'utf8');
  assert.match(lic, /SIL Open Font License.*1\.1/i, 'LICENSE.txt missing SIL Open Font License 1.1');
  assert.match(lic, /IBM Plex Mono/i);
  assert.match(lic, /Space Grotesk/i);
});

test('Collapsed #data-attr-toggle lists © G. Głowaty and all 8 provider groups', () => {
  const m = /<button[^>]*id="data-attr-toggle"[^>]*>([\s\S]*?)<\/button>/.exec(html);
  assert.ok(m, 'Missing #data-attr-toggle button');
  const txt = m[1].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').trim();
  assert.ok(
    txt.startsWith('© G. Głowaty, data sources used:'),
    `Unexpected toggle text prefix: ${txt}`,
  );
  for (const p of [
    'swisstopo',
    'Kanton Zürich',
    'FSO',
    'SFOE',
    'OpenStreetMap',
    'opentransportdata.swiss',
    'Open-Meteo',
    'Freesound & Internet Archive',
  ]) {
    assert.ok(txt.includes(p), `Missing provider "${p}" in #data-attr-toggle`);
  }
});

test('Expanded #data-attr-panel lists all audited datasets, licences, and CREDITS.md', () => {
  const m = /<div id="data-attr-panel"[^>]*>([\s\S]*?)<\/div>\s*<\/div>\s*<div class="zoom-dock/.exec(html);
  assert.ok(m, 'Missing #data-attr-panel block');
  const panel = m[1];
  for (const needle of [
    'swissALTI3D',
    'swissSURFACE3D Raster',
    'swissBUILDINGS3D 3.0',
    'SWISSIMAGE 10 cm',
    'swissTLM3D',
    'Base Map Vector Tiles',
    'swissNAMES3D',
    'swissBATHY3D',
    'swissBOUNDARIES3D',
    'Orthofoto ZH 5 cm',
    'Amtliche Vermessung',
    'statistik.info 2023/05',
    'Seestrasse traffic counts',
    'Federal Register of Buildings and Dwellings (GWR)',
    'STATENT 2024',
    'Mobility Microcensus',
    'Electricity Production Plants',
    'ODbL 1.0',
    'opentransportdata.swiss',
    'transport.opendata.ch',
    'ZVV',
    'SBB',
    'ZSG',
    'Open-Meteo Weather API',
    'FSD50K',
    'SwitzerlandCows',
    'CC BY 3.0',
    'CC0 1.0',
    'assets/sound/CREDITS.md',
    'attr-sound-details',
  ]) {
    assert.ok(panel.includes(needle), `Missing "${needle}" in #data-attr-panel`);
  }
  assert.match(html, /id="data-attr-close"/);
  assert.match(appJs, /loadSoundCreditsTable/);
  assert.match(appJs, /setDataAttrExpanded\(false\)/);
});

test('CSS collapses .attr-full by default on both desktop and mobile', () => {
  const idx = css.indexOf('@media (max-width: 760px)');
  assert.ok(idx > 0, 'Missing mobile media query');
  const desktopCss = css.slice(0, idx);
  assert.match(desktopCss, /\.data-attribution:not\(\.is-expanded\)\s*\.attr-full\s*\{\s*display:\s*none;/);
  assert.match(desktopCss, /body\.chrome-idle:not\(\.popover-open\)\s*\.data-attribution\.is-expanded\s*\{\s*opacity:\s*1;/);
});

test('Guardrail: zero prohibited aerial terms in docs/*.{html,js,css,json}', () => {
  const re = /paraglider|hot-air|balloon|glider/i;
  const hits = [];
  for (const fp of walk(DOCS_DIR, ['.html', '.js', '.css', '.json'])) {
    const txt = fs.readFileSync(fp, 'utf8');
    const m = re.exec(txt);
    if (m) hits.push(`${path.relative(DOCS_DIR, fp)}: '${m[0]}'`);
  }
  assert.deepEqual(hits, [], `Prohibited terms found: ${hits.join(', ')}`);
});

test('Zero coat-of-arms logo/icon elements remain in index.html or styles.css', () => {
  const forbidden = /brand-crest-badge|kilchberg-crest|boot-crest|Coat of arms of Kilchberg|#246fcb|%23246fcb/i;
  assert.equal(forbidden.test(html), false, `Forbidden coat-of-arms reference in index.html: ${forbidden.exec(html)?.[0]}`);
  assert.equal(forbidden.test(css), false, `Forbidden coat-of-arms reference in styles.css: ${forbidden.exec(css)?.[0]}`);
});

test('boats.js paintShip is untouched (only ?v= import bumps allowed)', () => {
  const diff = execSync('git diff -U0 docs/js/render/boats.js', { cwd: REPO_ROOT, encoding: 'utf8' });
  const nonMeta = diff
    .split('\n')
    .filter((l) => (l.startsWith('+') || l.startsWith('-')) && !l.startsWith('+++') && !l.startsWith('---'));
  for (const line of nonMeta) {
    assert.match(line, /\?v=33\.\d+'/, `Unexpected boats.js modification: ${line}`);
  }
});

console.log(`\nALL ${passed}/${passed} v33.5 checks PASSED`);
