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
      // outside the view the strength in decibels falls with the distance from the edge, at least 10 dB within a fifth of the picture; loud things carry farther
      const [car, bell, order] = await audioTab.evaluate(`Promise.all([import('./js/sound/ear.js'), import('./js/sound/kinds.js')]).then(([{ earOf, hear, W_M }, { KINDS, strength }]) => { const e = earOf(0.45, 0.45, 0.58, 0.58), at = (dB) => [-0.065 * W_M, 0, 40, 80, 120, 2000].map((d) => hear(e, 0.58 + d / W_M, 0.515, dB).gain); return [at(68), at(90), ['steps', 'robin', 'car_tyre', 's_bahn', 'train_roll', 'bell'].map((k) => strength(KINDS[k][1]))]; })`);
      const [middle, edge, a, b, c, gone] = car, drop = (p, q) => 20 * Math.log10(p / q);
      assert(middle > edge && edge > middle * 0.5, `The middle of the view must be heard best, its edge still well: ${car}`);
      assert(drop(edge, b) > 10 && drop(edge, a) > 4 && Math.abs(drop(edge, a) / drop(edge, b) - 0.5) < 0.08 && c < b, `Dimming does not follow the distance: ${car}`);
      assert(bell[3] / bell[1] > (b / edge) * 1.5, `A bell must carry farther than a car: ${bell}`);
      assert(order.every((v, i) => !i || v > order[i - 1] * 1.2), `Loudness does not follow nature: ${order}`);
      assert(gone === 0, `A sound far away is still heard: ${gone}`);
      const quiet = await audioTab.evaluate(`import('./js/sound/kinds.js').then(({ KINDS, strength }) => 20 * Math.log10(strength(KINDS.car_tyre[1]) / strength(KINDS.motorway[1])))`);
      assert(quiet > 6, `The motorway must stay in the background, well below a car that passes by: ${quiet} dB`);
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
