#!/usr/bin/env node
/**
 * The veil of clouds: more of it with more cloud cover, always see-through somewhere, no seam where it repeats, it changes slowly and never jumps.
 *
 *   node tests/tier2_v32_veil.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DOCS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const VER = /\?v=([\d.]+)/.exec(fs.readFileSync(path.join(DOCS, 'js/town/town.js'), 'utf8'))[0];
const { openSky, veilRows, VEIL } = await import(path.join(DOCS, 'js/render/veil.js' + VER));
let failed = 0; const check = (name, ok, more = '') => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${more !== '' ? `  (${more})` : ''}`); if (!ok) failed++; };
const { W, H } = VEIL;
const at = (t, cover, tone = 'day') => { const px = new Uint8ClampedArray(W * H * 4); veilRows(px, 0, H, t, openSky(cover), tone); return px; };
const veiled = (px) => { let n = 0; for (let i = 3; i < px.length; i += 4) n += px[i] > 60; return n / (W * H); };

const shares = [0, 0.12, 0.4, 0.82, 0.95].map((c) => veiled(at(1000, c)));
check('more cloud cover, more veil', shares.every((v, i) => !i || v > shares[i - 1]), shares.map((v) => v.toFixed(2)).join(' '));
check('a clear day has only a few wisps', shares[1] > 0.01 && shares[1] < 0.2);
check('a cloudy day is covered in patches, not closed', shares[3] > 0.2 && shares[3] < 0.55);
const tides = []; for (let t = 0; t < 1200; t += 120) tides.push(veiled(at(t, 0.82)));
check('it gets denser and thinner over the minutes', Math.max(...tides) > 1.2 * Math.min(...tides), tides.map((v) => v.toFixed(2)).join(' '));

const a = at(500, 0.82), b = at(506, 0.82); let most = 0, sum = 0;
for (let i = 3; i < a.length; i += 4) { const d = Math.abs(a[i] - b[i]); sum += d; if (d > most) most = d; }
check('from one round of painting to the next it hardly changes', sum / (W * H) < 4 && most < 60, `${(sum / (W * H)).toFixed(1)}, at most ${most}`);
let seam = 0, inside = 0; for (let y = 0; y < H; y++) { const o = y * W * 4; seam += Math.abs(a[o + 3] - a[o + (W - 1) * 4 + 3]); inside += Math.abs(a[o + 4003] - a[o + 3999]); }
for (let x = 0; x < W; x++) { seam += Math.abs(a[x * 4 + 3] - a[((H - 1) * W + x) * 4 + 3]); inside += Math.abs(a[(400 * W + x) * 4 + 3] - a[(399 * W + x) * 4 + 3]); }
check('no seam where the sheet repeats', seam < inside * 2.5 + 200, `${seam} against ${inside}`);
check('the same moment gives the same clouds', Buffer.compare(Buffer.from(at(77, 0.5).buffer), Buffer.from(at(77, 0.5).buffer)) === 0);
console.log(failed ? `\n${failed} FAILED` : '\nALL PASSED'); process.exit(failed ? 1 : 0);
