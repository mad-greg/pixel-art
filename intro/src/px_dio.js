// node px_dio.js [first last]  -  films the living diorama itself along build/iso_path.json (or RIDE_PATH): its tiles, trains, cars and boats, at its own clock.
// The app is served from the checkout in build/diorama; hooks are added to app.js on the way out, nothing is written there.
// Every cut is one take: its traffic runs on from the first picture to the last, so no car comes or goes in the middle of it.
// Writes build/iso/w%04d.png (the world, with a margin for the motion blur) and build/iso/c%04d.png (the rider alone, on clear ground).
const fs = require('fs'), http = require('http'), path = require('path'); const { chromium } = require('playwright');
const B = process.env.RIDE_BUILD || path.join(__dirname, '..', 'build'), ROOT = path.join(fs.realpathSync(process.env.DIORAMA || B + '/diorama'), 'docs'), OUT = B + '/' + (process.env.RIDE_ISO || 'iso'), W = 960, H = 560;
const P = JSON.parse(fs.readFileSync(B + '/' + (process.env.RIDE_PATH || 'iso_path.json'))), lo = +(process.argv[2] || 0), hi = +(process.argv[3] || P.length - 1);
const TYPES = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.mp3': 'audio/mpeg' };
function app() {
  let s = fs.readFileSync(ROOT + '/app.js', 'utf8'); const swap = (a, b) => { if (!s.includes(a)) throw new Error('app.js changed: ' + a); s = s.replace(a, b); };
  const old = s.includes("import { setDeterministicVehicleSnap } from './js/living/draw.js") || /draw3DCyclist/.test(fs.readFileSync(ROOT + '/js/render/vehicles.js', 'utf8'));      // the rider of the pixel version is drawn by the app of version 19
  if (old) swap("import { setDeterministicVehicleSnap } from", "import { setDeterministicVehicleSnap, draw3DCyclist as rideCyclist } from"); swap('const fixedAnimTime =', 'let fixedAnimTime ='); swap('  function getAnimTimeSec() {', `
  window.__ride = {
    ready: () => livingInitialized && !!animData && !!overviewImages[currentMode] && getWorldSize().tiled,
    pose(t, cx, cy, sc) { fixedAnimTime = t; kilchbergClock.setDeterministic(t, 'day'); const w = getWorldSize(); camCtrl.setView(cx / w.width, cy / w.height, sc, { unclamped: true, skipClamp: true }); livingEngine.update(t, 1 / 24, currentMode); draw(); return tileMgr.getStats().inflight + (tileMgr.getStats().queued || 0) + (tileMgr.getStats().stale || 0); },
    rider(c, x, y, tx, ty, t, col) { const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height); g.imageSmoothingEnabled = false; (typeof rideCyclist === 'function') && rideCyclist(g, getCamState(), { wx: x, wy: y, tx, ty }, col, 0.25 / 0.11 * 1.12, 'day', t); },
  };
  function getAnimTimeSec() {`); return s;
}
function alone(f) { const d = JSON.parse(fs.readFileSync(f)), n = d.network; if (n && n.extra_sports) n.extra_sports = n.extra_sports.filter(q => q.kind !== 'tennis'); return JSON.stringify(d); }      // the film puts its own players on the court by the lake
(async () => {
  fs.mkdirSync(OUT, { recursive: true }); const code = app();
  const srv = http.createServer((q, r) => { const u = decodeURIComponent(q.url.split('?')[0]), f = path.normalize(path.join(ROOT, u === '/' ? 'index.html' : u)); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); u === '/app.js' ? r.end(code) : u === '/data/kilchberg_animations.json' ? r.end(alone(f)) : fs.createReadStream(f).pipe(r); }).listen(0);
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 }); p.on('pageerror', e => console.log('page:', e.message)); await p.route(u => !u.href.startsWith('http://localhost'), r => r.abort());
  const begin = async i => { await p.goto(`http://localhost:${srv.address().port}/?t=${P[i].t}&mode=day&season=summer&weather=sunny&pins=0&cinema=1`); await p.waitForFunction(() => window.__ride && window.__ride.ready(), null, { timeout: 60000 }); await p.waitForTimeout(1500);
  await p.evaluate(() => { window.__c = document.createElement('canvas'); const m = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0]; window.__m = m; __c.width = m.width; __c.height = m.height; }); console.log(P[i].cut || '', 'canvas', await p.evaluate(() => [__m.width, __m.height])); };
  await begin(lo);
  const save = (n, d) => fs.writeFileSync(n, Buffer.from(d.split(',')[1], 'base64')); const t0 = Date.now();
  for (let i = lo; i <= hi; i++) {
    const f = P[i], n = String(i).padStart(4, '0'); if (i > lo && f.cut !== P[i - 1].cut) await begin(i); for (let k = 0; k < 60; k++) { const left = await p.evaluate(f => __ride.pose(f.t, f.cx, f.cy, f.sc), f); if (!left && k > 0) break; await p.waitForTimeout(left ? 40 : 0); }
    const [a, c] = await p.evaluate(f => { if (f.x === undefined) return [__m.toDataURL('image/png')]; __ride.rider(__c, f.x, f.y, f.tx, f.ty, f.t * Math.min(2.2, Math.max(.0, f.v / 9)), 1); return [__m.toDataURL('image/png'), __c.toDataURL('image/png')]; }, f); save(`${OUT}/w${n}.png`, a); if (c) save(`${OUT}/c${n}.png`, c); if (i % 40 === 0) console.log(i, ((Date.now() - t0) / (i - lo + 1) / 1000).toFixed(2) + ' s/frame');
  }
  await b.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
