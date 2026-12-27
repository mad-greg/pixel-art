/**
 * Tier 1 (Node CDP): FA3 Interactive Web App Feature Coverage (6 tests)
 *                  + FA4 Live Spatial Audio Feature Coverage (2 tests).
 */

import {
  assert,
  diffCanvasSamples,
  parseZoomReadout,
  readGainValue,
  runNodeSuite,
  sleep,
  waitForSoundActive,
} from './lib/cdp_harness.mjs';

const REQUIRED_DEBUG_KEYS = [
  'mode',
  'scale',
  'u',
  'v',
  'dpr',
  'animTime',
  'fps',
  'audioEnabled',
  'audioState',
  'audioGains',
  'activeLandmark',
  'selectedBuilding',
  'searchResultCount',
];

async function runTests(harness, test) {
  // ── Tab 1: Desktop 1280x800 DPR=2 for FA3 interactive feature checks ──
  const tab = await harness.openTab('/?t=10', {
    width: 1280,
    height: 800,
    dpr: 2,
    blockFonts: true,
    waitReady: true,
  });

  try {
    await test('T1.FA3.01', 'Clean desktop boot with zero JS/console/local-404 errors', async () => {
      assert(tab.exceptions.length === 0, `Uncaught JS exceptions: ${tab.exceptions.join('; ')}`);
      assert(tab.consoleErrors.length === 0, `console.error entries: ${tab.consoleErrors.join('; ')}`);
      assert(
        tab.localHttpErrors.length === 0,
        `Local HTTP >=400 errors: ${tab.localHttpErrors.map((e) => `${e.status} ${e.url}`).join('; ')}`,
      );
      assert(
        tab.localLoadFailures.length === 0,
        `Local load failures: ${tab.localLoadFailures.map((e) => `${e.errorText} ${e.url}`).join('; ')}`,
      );
      const sample = await tab.captureCanvasSample();
      assert(sample && sample.meanLuma > 5, `Canvas appears blank (meanLuma=${sample?.meanLuma})`);
    });

    await test('T1.FA3.02', 'Day, sunset and night update body[data-mode] & canvas', async () => {
      const modes = ['day', 'sunset', 'night'];
      const samples = {};
      const bodyModes = {};

      for (const m of modes) {
        await tab.view('light', m);
        await tab.waitFor(`document.body.dataset.mode === ${JSON.stringify(m)} && !document.querySelector('.mode-switching') && window.__dioramaDebug.frameStats.tileInflight === 0`, { timeoutMs: 15000 });      // its pictures are there
        await sleep(300);
        bodyModes[m] = await tab.evaluate('document.body.dataset.mode');
        samples[m] = await tab.captureCanvasSample();
      }

      // Restore day
      await tab.view('light', 'day');
      await sleep(220);

      const dSunset = diffCanvasSamples(samples.day, samples.sunset);
      const dNight = diffCanvasSamples(samples.day, samples.night);
      assert(dSunset.meanAbsDiff > 3.0, `Day vs Sunset canvas diff too small (${dSunset.meanAbsDiff.toFixed(2)})`);
      assert(dNight.meanAbsDiff > 5.0, `Day vs Night canvas diff too small (${dNight.meanAbsDiff.toFixed(2)})`);

      for (const m of modes) {
        assert(
          bodyModes[m] === m,
          `document.body.dataset.mode expected '${m}', got '${bodyModes[m]}' (Contract #5)`,
        );
      }
    });

    await test('T1.FA3.03', 'Zoom presets (Fit, 0.25x, 0.5x, 1:1) update readout & stream tiles', async () => {
      tab.resetNetworkCounters();
      const read = {};
      for (const z of ['fit', '025x', '05x', '1x']) {
        await tab.clickSelector(`#btn-zoom-${z}`);
        await tab.waitForCameraSettled();
        await sleep(160);
        read[z] = parseZoomReadout(await tab.evaluate(`document.getElementById('zoom-readout')?.textContent?.trim() || ''`));
      }
      assert(
        read.fit !== null && read.fit < read['025x'] && read['025x'] < read['05x'] && read['05x'] < read['1x'],
        `Zoom readout does not grow from Fit to 1:1: ${JSON.stringify(read)}`,
      );
      assert(tab.tileResponses.length >= 1, `Expected tiles to stream in at 1:1, observed ${tab.tileResponses.length}`);
    });

    await test('T1.FA3.08', 'Cinema Mode hides chrome on H and restores on Escape', async () => {
      const chromeExpr = `(() => ({
        cinema: document.body.classList.contains('cinema-mode'),
        shown: ['.nav-overlay', '#kilchberg-clock', '#data-attribution'].filter((q) => {
          const el = document.querySelector(q);
          return el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().height > 2;
        }),
        exitVis: getComputedStyle(document.getElementById('btn-exit-cinema')).display !== 'none',
      }))()`;
      const before = await tab.evaluate(chromeExpr);
      await tab.evaluate(`document.activeElement?.blur?.(); document.getElementById('viewport')?.focus?.();`);
      await tab.pressKey('h', 'KeyH', 72);
      await sleep(180);
      const on = await tab.evaluate(chromeExpr);
      assert(on.cinema, 'body.cinema-mode not added when pressing H');
      assert(before.shown.length >= 2 && on.shown.length === 0, `Still visible in Cinema Mode: ${on.shown.join(', ')} (before: ${before.shown.join(', ')})`);
      assert(on.exitVis, '#btn-exit-cinema not visible in Cinema Mode');

      await tab.pressKey('Escape', 'Escape', 27);
      await sleep(180);
      const off = await tab.evaluate(chromeExpr);
      assert(!off.cinema, 'body.cinema-mode not removed on Escape');
      assert(off.shown.length === before.shown.length, `Not restored after Cinema Mode: ${off.shown.join(', ')} (before: ${before.shown.join(', ')})`);
    });

    await test('T1.FA3.12', 'window.__dioramaDebug exposes all 13 Contract #5 keys with valid types', async () => {
      const dbg = await tab.getDebug();
      assert(dbg && typeof dbg === 'object', 'window.__dioramaDebug is missing or not an object (Contract #5)');
      const missing = REQUIRED_DEBUG_KEYS.filter((k) => !(k in dbg));
      assert(missing.length === 0, `window.__dioramaDebug missing keys: ${missing.join(', ')}`);
      assert(['day', 'sunset', 'night'].includes(dbg.mode), `Invalid debug.mode: ${dbg.mode}`);
      assert(typeof dbg.scale === 'number' && dbg.scale > 0, `Invalid debug.scale: ${dbg.scale}`);
      assert(typeof dbg.u === 'number' && typeof dbg.v === 'number', `Invalid debug u/v: ${dbg.u}, ${dbg.v}`);
      assert(typeof dbg.dpr === 'number' && dbg.dpr >= 1, `Invalid debug.dpr: ${dbg.dpr}`);
      assert(typeof dbg.audioEnabled === 'boolean', `Invalid debug.audioEnabled: ${dbg.audioEnabled}`);
      assert(typeof dbg.searchResultCount === 'number', `Invalid debug.searchResultCount: ${dbg.searchResultCount}`);
    });

    await test('T1.FA3.13', 'window.__dioramaDebug.simStats exposes v8.0 simulation telemetry with valid numeric fields', async () => {
      const dbg = await tab.getDebug();
      assert(dbg && typeof dbg === 'object', 'window.__dioramaDebug is missing or not an object (Contract #5)');
      const missingContract5 = REQUIRED_DEBUG_KEYS.filter((k) => !(k in dbg));
      assert(missingContract5.length === 0, `window.__dioramaDebug missing Contract #5 keys: ${missingContract5.join(', ')}`);
      assert(dbg.livingCounts && typeof dbg.livingCounts === 'object', 'window.__dioramaDebug.livingCounts missing');
      assert(dbg.depthStats && typeof dbg.depthStats === 'object', 'window.__dioramaDebug.depthStats missing');

      const sim = dbg.simStats;
      assert(sim && typeof sim === 'object', 'window.__dioramaDebug.simStats missing (v8.0 Contract #3)');

      const reqSimKeys = ['vehicles', 'brakingCount', 'yieldingCount', 'pedestrians', 'boardingCount', 'activeTrips', 'bellPhase'];
      const missingSim = reqSimKeys.filter((k) => typeof sim[k] !== 'number' || !Number.isFinite(sim[k]));
      assert(missingSim.length === 0, `simStats missing finite numeric keys: ${missingSim.join(', ')}`);

      assert(sim.vehicles > 0, `Expected simStats.vehicles > 0, got ${sim.vehicles}`);
      assert(sim.pedestrians > 0, `Expected simStats.pedestrians > 0, got ${sim.pedestrians}`);
      assert(sim.activeTrips > 0, `Expected simStats.activeTrips > 0, got ${sim.activeTrips}`);
      assert(sim.brakingCount >= 0 && sim.brakingCount <= sim.vehicles, `Invalid simStats.brakingCount=${sim.brakingCount} (vehicles=${sim.vehicles})`);
      assert(sim.yieldingCount >= 0 && sim.yieldingCount <= sim.vehicles, `Invalid simStats.yieldingCount=${sim.yieldingCount} (vehicles=${sim.vehicles})`);
      assert(sim.boardingCount >= 0, `Invalid simStats.boardingCount=${sim.boardingCount}`);
      assert(sim.bellPhase >= 0 && sim.bellPhase < 1, `Invalid simStats.bellPhase=${sim.bellPhase} (expected [0, 1))`);

      assert(tab.localHttpErrors.length === 0, `Local HTTP errors (ES module 404s): ${tab.localHttpErrors.map((e) => `${e.status} ${e.url}`).join('; ')}`);
      assert(tab.localLoadFailures.length === 0, `Local load failures: ${tab.localLoadFailures.map((e) => `${e.errorText} ${e.url}`).join('; ')}`);
      assert(tab.exceptions.length === 0, `Runtime JS exceptions: ${tab.exceptions.join('; ')}`);
    });

  } finally {
    await harness.closeTab(tab);
  }

  // ── Tab 2: Fresh Desktop tab for FA4 live spatial audio checks ──
  const audioTab = await harness.openTab('/', {
    width: 1280,
    height: 800,
    dpr: 2,
    blockFonts: true,
    waitReady: true,
  });

  try {
    await test('T1.FA4.03', 'Trusted click on #btn-toggle-sound unlocks AudioContext & fetches only the recordings near the view', async () => {
      audioTab.resetNetworkCounters();
      await audioTab.clickSelector('#btn-toggle-sound');

      // nothing is fetched before; afterwards what can be heard here, never the whole collection
      const soundOn = await waitForSoundActive(audioTab, 6000, { minMp3Count: 4 });
      const btnText = await audioTab.evaluate(`document.getElementById('btn-toggle-sound')?.textContent?.trim()`);
      assert(soundOn, `Sound toggle did not activate after trusted click (text='${btnText}')`);

      const uniqueAudio = new Set(audioTab.audioResponses.map((r) => new URL(r.url).pathname));
      assert(uniqueAudio.size >= 4 && uniqueAudio.size < 55, `Expected the recordings of this place (4..54), got ${uniqueAudio.size}`);
      assert(audioTab.exceptions.length === 0, `JS exceptions during audio unlock: ${audioTab.exceptions.join('; ')}`);
      assert(audioTab.consoleErrors.length === 0, `console.error during audio unlock: ${audioTab.consoleErrors.join('; ')}`);

      const dbg = await audioTab.getDebug();
      assert(dbg && typeof dbg === 'object', 'Audio loaded, but window.__dioramaDebug missing to verify AudioContext state');
      assert(dbg.audioEnabled === true, `Expected debug.audioEnabled === true, got ${dbg.audioEnabled}`);
      assert(dbg.audioState === 'running', `Expected AudioContext state === 'running' after trusted click, got '${dbg.audioState}'`);
    });

    await test('T1.FA4.04', 'window.__dioramaDebug.audioGains exposes live spatial audio channels', async () => {
      const dbg = await audioTab.getDebug();
      assert(dbg && dbg.audioGains && typeof dbg.audioGains === 'object', 'window.__dioramaDebug.audioGains missing (Contract #5)');
      const gains = dbg.audioGains;
      const requiredChannels = ['lake_waves', 'birds', 'crickets', 'traffic', 'town_traffic', 'train', 'bells'];
      const missing = requiredChannels.filter((ch) => !Number.isFinite(readGainValue(gains, ch)));
      assert(missing.length === 0, `audioGains missing finite numeric channels: ${missing.join(', ')}`);
    });

    await test('T1.FA4.05', 'An observer in space: real loudness at two metres, 6 dB less with every doubling of the distance to them, left and right by place', async () => {
      const r = await audioTab.evaluate(`(async () => {
        const V = '?v=' + /v=([\\d.]+)/.exec(document.querySelector('script[src*="app.js"]').src)[1], get = (f) => import('./js/' + f + V);
        const [{ earOf, hear, placeOf, W_M }, { KINDS, strength }, { createMixer }, { createLand }, { project }] = await Promise.all(['sound/ear.js', 'sound/kinds.js', 'sound/mixer.js', 'nature/land.js', 'town/net.js'].map(get));
        const land = createLand(await (await fetch('data/kilchberg_nature.json')).json()), P = {}, h = {};
        const near = earOf(0.45, 0.45, 0.5, 0.5, land), high = earOf(0, 0, 1, 1, land), moved = earOf(0.5, 0.5, 0.55, 0.55, land);
        const ground = land.zAt(near.x, near.y), eye = [near, high, moved].map((e) => [e.x, e.y, e.z, e.up]);
        // things in all directions and heights, drawn where the picture has them: the distance must be that in space, also up and down the slope
        const loss = [];
        for (const [dx, dy, up] of [[0, 0, 0], [150, 0, 0], [-300, 80, 0], [60, 420, 0], [-500, -500, 0], [40, 30, 25], [900, 200, 0]]) {
          const x = near.x + dx, y = near.y + dy, z = land.zAt(x, y) + up; project(x, y, z, P); const u = P.u, v = P.v;
          const real = Math.hypot(x - near.x, y - near.y, z - near.z), q = { ...hear(near, up ? { x, y, z } : placeOf(u, v, land, {}), u, h) }; loss.push([real, q.way, q.loss]);
        }
        const pan = [-3, -1.2, -1, -0.5, -0.1, 0, 0.1, 0.5, 1, 1.2, 3].map((k) => hear(near, near, near.u + (k * near.w) / 2 / W_M, h).pan);
        // the whole mix, computed: noise from one place, what each ear gets of it
        const ears = [];
        for (const k of [-6, -1.3, 0, 1.3, 6]) {
          const ctx = new OfflineAudioContext(2, 48000, 24000), b = ctx.createBuffer(1, 24000, 24000), y = b.getChannelData(0); let x = 7;
          for (let i = 0; i < y.length; i++) { x = (x * 16807) % 2147483647; y[i] = x / 1073741824 - 1; }
          const mixer = createMixer(ctx, { get: () => ({ buffer: b, at: [[0, 1]], db: [-5] }) }); mixer.end.connect(ctx.destination);
          mixer.update([0.45, 0.45, 0.5, 0.5], [{ id: 'a', sound: 's_bahn', u: 0.475 + k * 0.025, v: 0.475, level: 1 }], { now: 0, land });
          const out = await ctx.startRendering(); ears.push([0, 1].map((c) => Math.sqrt(out.getChannelData(c).subarray(24000).reduce((n, v) => n + v * v, 0) / 24000)));
        }
        return { eye, ground, loss, pan, ears, kinds: Object.keys(KINDS), db: Object.fromEntries(['fountain', 'shore', 'motorway', 'car_tyre', 's_bahn', 'train_roll', 'bell'].map((k) => [k, KINDS[k][1]])), ten: 20 * Math.log10(strength(50) / strength(40)), live: window.__dioramaDebug.audio.observer };
      })()`);
      const [[nx, ny, nz, nup], [, , , hup], [mx, my]] = r.eye;
      assert(Math.abs(nz - r.ground - nup) < 0.6, `The observer does not hover above the ground in the middle of the view: ${JSON.stringify(r.eye)}, ground ${r.ground}`);
      assert(hup > nup * 10 && Math.hypot(mx - nx, my - ny) > 100, `The observer must rise when one zooms out and move when one pans: ${JSON.stringify(r.eye)}`);
      assert(r.live && Number.isFinite(r.live.x + r.live.y + r.live.z), `The app has no observer: ${JSON.stringify(r.live)}`);
      for (const [real, way, loss] of r.loss) assert(Math.abs(real - way) < Math.max(3, real * 0.02) && Math.abs(loss - 20 * Math.log10(way / 2)) < 0.01, `Not the distance in space: ${real} m, reckoned as ${way} m, ${loss} dB`);
      assert(Math.abs(r.ten - 10) < 0.01, `Ten decibels must be ten decibels in the mix: ${r.ten}`);
      assert(r.pan[5] === 0 && r.pan.every((p, i) => !i || p >= r.pan[i - 1]) && Math.abs(r.pan[6]) < 0.1 && r.pan[9] === 1 && r.pan[1] === -1, `Left and right do not glide with the place: ${r.pan}`);
      const [far0, left, mid, right, far1] = r.ears;
      assert(left[1] < left[0] * 0.02 && right[0] < right[1] * 0.02 && Math.abs(mid[0] / mid[1] - 1) < 0.1, `Beside the view a sound belongs to one ear, in the middle to both: ${JSON.stringify(r.ears)}`);
      assert(far0[0] > left[0] * 0.05 && far1[1] > right[1] * 0.05 && far0[0] < left[0] && far1[1] < right[1], `A train well outside the view must still be heard, only fainter: ${JSON.stringify(r.ears)}`);
      assert(!r.kinds.some((k) => /step/.test(k)), 'Footsteps are not to be heard');
      const order = Object.values(r.db); assert(order.every((v, i) => !i || v > order[i - 1]), `Loudness does not follow nature: ${JSON.stringify(r.db)}`);
      assert(r.db.car_tyre - r.db.motorway > 6 && r.db.s_bahn - r.db.shore > 15, `Motorway and waves must stay in the background: ${JSON.stringify(r.db)}`);
    });

  } finally {
    await harness.closeTab(audioTab);
  }
}

runNodeSuite({
  tier: 1,
  suiteName: 'tier1_browser_features',
  runTests,
});
