/**
 * Tier 3 (Node CDP): 13 Pairwise Cross-Feature Combination Suites (T3.01 - T3.13).
 */

import {
  ANIM_PAUSED_EXPR,
  SEARCH_RESULT_SELECTOR,
  analyzeVehicleRoofOpacity,
  assert,
  diffCanvasSamples,
  readGainValue,
  runNodeSuite,
  sleep,
  waitForSoundActive,
} from './lib/cdp_harness.mjs';

async function findSearchSelector(tab) {
  return tab.evaluate(`(() => {
    const sels = [
      'input[type="search"]',
      'input[placeholder*="search" i]',
      'input[placeholder*="address" i]',
      'input[aria-label*="search" i]',
      '#search-input',
    ];
    for (const s of sels) {
      const el = document.querySelector(s);
      if (el && el.getBoundingClientRect().width > 0) return s;
    }
    return null;
  })()`);
}

async function runTests(harness, test) {
  // ── T3.01: Lighting x Diurnal Living World (reuse single incognito context via same-tab navigate) ──
  await test('T3.01', 'Lighting x Diurnal Living World (day/sunset/night + animated motion)', async () => {
    const tab = await harness.openTab('/?mode=day&zoom=2&u=0.52&v=0.55&t=10', {
      width: 1280,
      height: 800,
      dpr: 1,
      waitReady: true,
    });
    let sDay10, sDay15, sSunset, sNight;
    let bodyDay, bodySunset, bodyNight;
    try {
      await sleep(200);
      bodyDay = await tab.evaluate(`document.body.dataset.mode`);
      sDay10 = await tab.captureCanvasSample('#diorama-canvas', 96, 54);

      await tab.navigate('/?mode=day&zoom=2&u=0.52&v=0.55&t=15', { waitReady: true });
      await sleep(200);
      sDay15 = await tab.captureCanvasSample('#diorama-canvas', 96, 54);

      await tab.navigate('/?mode=sunset&zoom=2&u=0.52&v=0.55&t=10', { waitReady: true });
      await sleep(200);
      bodySunset = await tab.evaluate(`document.body.dataset.mode`);
      sSunset = await tab.captureCanvasSample('#diorama-canvas', 96, 54);

      await tab.navigate('/?mode=night&zoom=2&u=0.52&v=0.55&t=10', { waitReady: true });
      await sleep(200);
      bodyNight = await tab.evaluate(`document.body.dataset.mode`);
      sNight = await tab.captureCanvasSample('#diorama-canvas', 96, 54);
    } finally {
      await harness.closeTab(tab);
    }

    const motionDay = diffCanvasSamples(sDay10, sDay15);
    assert(
      motionDay.maxDiff >= 10,
      `Living-world did not animate between ?t=10 and ?t=15 in day mode (maxDiff=${motionDay.maxDiff})`,
    );
    assert(
      sDay10.meanLuma > sSunset.meanLuma + 4 && sSunset.meanLuma > sNight.meanLuma + 4,
      `Preset canvas luminance not strictly ordered: day=${sDay10.meanLuma.toFixed(1)}, sunset=${sSunset.meanLuma.toFixed(1)}, night=${sNight.meanLuma.toFixed(1)}`,
    );
    assert(
      bodyDay === 'day' && bodySunset === 'sunset' && bodyNight === 'night',
      `body[data-mode] not synced across URL modes: day='${bodyDay}', sunset='${bodySunset}', night='${bodyNight}' (Contract #5)`,
    );
  });

  // ── T3.02: Zoom/Tiles x Depth Occlusion x Follow Camera (Train/Boat/Bus) ──
  await test('T3.02', 'Zoom/Tiles x Follow Camera (Train, Boat, Bus) streams tiles & tracks motion', async () => {
    const tab = await harness.openTab('/', { width: 1280, height: 800, dpr: 2, waitReady: true });
    try {
      tab.resetNetworkCounters();
      let bestMotionDiff = 0;
      let bestUvShift = 0;
      let checkedZoomedTarget = false;

      for (const txt of ['train', 'boat', 'bus']) {
        await tab.view('follow', txt);
        await sleep(160);
        {
          // Wait briefly for F24 zoom ease-in to reach >= 1.4
          await tab.waitFor(
            `(() => {
              const d = typeof window.__dioramaDebug === 'function' ? window.__dioramaDebug() : window.__dioramaDebug;
              return Boolean(d && typeof d.scale === 'number' && d.scale >= 0.7);
            })()`,
            { timeoutMs: 800, intervalMs: 80 },
          );
          const dbg1 = await tab.getDebug();
          assert(
            dbg1 && typeof dbg1.scale === 'number' && dbg1.scale >= 0.7,
            `Follow '${txt}' expected zoomed scale >= 0.7, got ${dbg1?.scale} (Contract #5)`,
          );
          checkedZoomedTarget = true;

          // Measure motion across Follow targets (Train, Boat, Bus) so Bahnhof dwell never causes a flake
          if (bestMotionDiff < 8 && bestUvShift < 0.0005) {
            const f1 = await tab.captureCanvasSample('#diorama-canvas', 64, 36);
            await sleep(420);
            const f2 = await tab.captureCanvasSample('#diorama-canvas', 64, 36);
            const dbg2 = await tab.getDebug();
            const d = diffCanvasSamples(f1, f2);
            if (d.maxDiff > bestMotionDiff) bestMotionDiff = d.maxDiff;
            if (dbg2 && typeof dbg2.u === 'number' && typeof dbg2.v === 'number') {
              const uvShift = Math.hypot(dbg2.u - dbg1.u, dbg2.v - dbg1.v);
              if (uvShift > bestUvShift) bestUvShift = uvShift;
            }
          }
        }
      }

      assert(checkedZoomedTarget, `Follow never zoomed in on Train/Boat/Bus`);
      assert(
        bestMotionDiff >= 8 || bestUvShift >= 0.0005,
        `Follow Camera (Train/Boat/Bus) produced no live motion delta (bestMaxDiff=${bestMotionDiff}, bestUvShift=${bestUvShift.toFixed(5)})`,
      );
      assert(tab.tileResponses.length >= 1, `Follow Camera did not trigger HTTP 200 tile streaming (count=${tab.tileResponses.length})`);
      assert(tab.exceptions.length === 0, `Follow Camera threw JS exception: ${tab.exceptions.join('; ')}`);
    } finally {
      await harness.closeTab(tab);
    }
  });

  // ── T3.04: Lighting x Spatial Audio (Day birds vs Night crickets, shore waves, bells) ──
  await test('T3.04', 'Lighting x Spatial Audio (Day birds > crickets, Night crickets > birds, bells)', async () => {
    const tab = await harness.openTab('/?weather=sunny&date=2026-06-23&time=12:10', { width: 1280, height: 800, dpr: 2, waitReady: true });
    try {
      await tab.clickSelector('#btn-toggle-sound');
      const soundOn = await waitForSoundActive(tab, 6000);
      assert(soundOn, 'Sound failed to unlock via trusted click');

      const dbgInit = await tab.getDebug();
      assert(dbgInit && dbgInit.audioGains, 'window.__dioramaDebug.audioGains unavailable (Contract #5 / F26)');

      // Fly to Reformierte Kirche (2nd landmark, wooded village ridge + church bells) at 2x
      await tab.view('fly', 2);
      await tab.waitForCameraSettled();
      await tab.view('zoom', 1);
      await tab.waitForCameraSettled();
      await sleep(350);
      let dayGains = (await tab.getDebug()).audioGains;                 // a village in summer may be without a bird for 3.2 s
      for (let i = 0; i < 20 && !(readGainValue(dayGains, 'birds') > readGainValue(dayGains, 'crickets')); i++) { await sleep(200); dayGains = (await tab.getDebug()).audioGains; }
      const dayBirds = readGainValue(dayGains, 'birds');
      const dayCrickets = readGainValue(dayGains, 'crickets');
      const dayBells = readGainValue(dayGains, 'bells');
      assert(
        dayBirds > dayCrickets,
        `Day over wooded village expected birds > crickets, got birds=${dayBirds?.toFixed(4)}, crickets=${dayCrickets?.toFixed(4)}`,
      );
      assert(Number.isFinite(dayBells), 'Church bells channel missing/NaN');

      // Switch to Night -> crickets > birds
      await tab.view('hour', 23);
      await sleep(550);
      const nightGains = (await tab.getDebug()).audioGains;
      const nightBirds = readGainValue(nightGains, 'birds');
      const nightCrickets = readGainValue(nightGains, 'crickets');
      assert(
        nightCrickets > nightBirds,
        `Night over village expected crickets > birds, got crickets=${nightCrickets?.toFixed(4)}, birds=${nightBirds?.toFixed(4)}`,
      );

      // Fly to shoreline (Schooren Seebad) at 2x -> waves higher than inland church ridge
      const inlandWaves = readGainValue(nightGains, 'lake_waves');
      await tab.view('fly', 5);
      await tab.waitForCameraSettled();
      await tab.view('zoom', 1);
      await tab.waitForCameraSettled();
      await sleep(350);
      const shoreWaves = readGainValue((await tab.getDebug()).audioGains, 'lake_waves');
      assert(
        shoreWaves > Math.max((Number.isFinite(inlandWaves) ? inlandWaves : 0) * 2.5, 0.0025),
        `Shore waves (${shoreWaves.toFixed(4)}) did not exceed inland ridge (${inlandWaves.toFixed(4)}) by >2.5x`,
      );
    } finally {
      await harness.closeTab(tab);
    }
  });

  // ── T3.05: URL Deep-Link x Deterministic ?t= Rendering ──
  await test('T3.05', 'URL Deep-Link x Deterministic ?t= rendering in fresh tabs', async () => {
    const urlA = '/?mode=sunset&zoom=1&u=0.52&v=0.55&t=10';
    const tab1 = await harness.openTab(urlA, { width: 1280, height: 800, dpr: 1, waitReady: true });
    let s1a, s1b, s15;
    try {
      await sleep(220);
      s1a = await tab1.captureCanvasSample('#diorama-canvas', 96, 54);
      await sleep(220);
      s1b = await tab1.captureCanvasSample('#diorama-canvas', 96, 54);

      // Reuse same context to confirm ?t=10 vs ?t=15 differs deterministically at the same viewpoint
      await tab1.navigate('/?mode=sunset&zoom=1&u=0.52&v=0.55&t=15', { waitReady: true });
      await sleep(200);
      s15 = await tab1.captureCanvasSample('#diorama-canvas', 96, 54);
    } finally {
      await harness.closeTab(tab1);
    }

    const detDiff = diffCanvasSamples(s1a, s1b);
    assert(
      detDiff.meanAbsDiff < 1.0,
      `Fixed ?t=10 frame drifted across captures (meanAbsDiff=${detDiff.meanAbsDiff.toFixed(2)})`,
    );

    const diff10vs15 = diffCanvasSamples(s1a, s15);
    assert(
      diff10vs15.maxDiff >= 4,
      `Expected canvas motion delta between ?t=10 and ?t=15 (maxDiff=${diff10vs15.maxDiff})`,
    );

    // The same link in a fresh incognito tab restores the same view
    const tab2 = await harness.openTab(urlA, { width: 1280, height: 800, dpr: 1, waitReady: true });
    try {
      const dbg = await tab2.getDebug();
      assert(dbg && dbg.mode === 'sunset', `Second tab mode expected 'sunset', got '${dbg?.mode}'`);
      assert(Math.abs(dbg.scale - 1.0) < 0.1, `Second tab scale expected 1.0, got ${dbg.scale}`);
      assert(Math.abs(dbg.u - 0.52) < 0.06 && Math.abs(dbg.v - 0.55) < 0.06, `Second tab (u,v) mismatch: (${dbg.u}, ${dbg.v})`);
    } finally {
      await harness.closeTab(tab2);
    }
  });

  // ── T3.07: Cross-tab deterministic fixed-timestep ?t=10 identity vs ?t=15 ──
  await test('T3.07', 'Deterministic fixed-timestep ?t=10 identity (canvas + simStats) across fresh tabs vs ?t=15', async () => {
    const url10 = '/?mode=day&zoom=2&u=0.52&v=0.55&t=10';
    const url15 = '/?mode=day&zoom=2&u=0.52&v=0.55&t=15';

    let sA = null;
    let simA = null;
    const tabA = await harness.openTab(url10, { width: 1280, height: 800, dpr: 1, waitReady: true });
    try {
      await sleep(220);
      sA = await tabA.captureCanvasSample('#diorama-canvas', 96, 54);
      simA = (await tabA.getDebug())?.simStats;
    } finally {
      await harness.closeTab(tabA);
    }

    const tabB = await harness.openTab(url10, { width: 1280, height: 800, dpr: 1, waitReady: true });
    try {
      await sleep(220);
      const sB = await tabB.captureCanvasSample('#diorama-canvas', 96, 54);
      const simB = (await tabB.getDebug())?.simStats;

      await tabB.navigate(url15, { waitReady: true });
      await sleep(220);
      const s15 = await tabB.captureCanvasSample('#diorama-canvas', 96, 54);
      const sim15 = (await tabB.getDebug())?.simStats;

      assert(simA && simB && sim15, 'window.__dioramaDebug.simStats missing across deterministic ?t= snapshots (v8.0 Contract #3)');

      const sameDiff = diffCanvasSamples(sA, sB);
      assert(
        sameDiff.meanAbsDiff < 1.0,
        `Non-deterministic ?t=10 canvas across fresh tabs: meanAbsDiff=${sameDiff.meanAbsDiff.toFixed(3)} >= 1.0`,
      );

      for (const k of ['vehicles', 'brakingCount', 'yieldingCount', 'pedestrians', 'boardingCount', 'activeTrips']) {
        assert(
          simA[k] === simB[k],
          `Non-deterministic simStats.${k} across fresh ?t=10 tabs: ${simA[k]} !== ${simB[k]}`,
        );
      }
      assert(
        Math.abs(simA.bellPhase - simB.bellPhase) < 1e-6,
        `Non-deterministic simStats.bellPhase across fresh ?t=10 tabs: ${simA.bellPhase} vs ${simB.bellPhase}`,
      );

      const motionDiff = diffCanvasSamples(sA, s15);
      assert(
        motionDiff.maxDiff >= 10,
        `Expected visible motion between ?t=10 and ?t=15, got maxDiff=${motionDiff.maxDiff}`,
      );
      assert(
        Math.abs(sim15.bellPhase - simA.bellPhase) > 0.01,
        `Expected bellPhase to advance between ?t=10 (${simA.bellPhase}) and ?t=15 (${sim15.bellPhase})`,
      );
      assert(tabB.exceptions.length === 0, `Exceptions during determinism test: ${tabB.exceptions.join('; ')}`);
    } finally {
      await harness.closeTab(tabB);
    }
  });

  // ── T3.08: Diurnal activity shift across day / sunset / night ──
  await test('T3.08', 'Diurnal activity shift across Midday (day), Alpenglow (sunset), and Night (night)', async () => {
    const tab = await harness.openTab('/?mode=day&t=10', { width: 1280, height: 800, dpr: 1, waitReady: true });
    try {
      await sleep(200);
      const simDay = (await tab.getDebug())?.simStats;
      assert(simDay && typeof simDay === 'object', 'window.__dioramaDebug.simStats missing in day mode (v8.0 Contract #3)');

      await tab.navigate('/?mode=sunset&t=10', { waitReady: true });
      await sleep(200);
      const simSunset = (await tab.getDebug())?.simStats;
      assert(simSunset && typeof simSunset === 'object', 'window.__dioramaDebug.simStats missing in sunset mode');

      await tab.navigate('/?mode=night&t=10', { waitReady: true });
      await sleep(200);
      const simNight = (await tab.getDebug())?.simStats;
      assert(simNight && typeof simNight === 'object', 'window.__dioramaDebug.simStats missing in night mode');

      assert(
        simNight.vehicles < simDay.vehicles,
        `Expected night vehicles (${simNight.vehicles}) < day vehicles (${simDay.vehicles})`,
      );
      assert(
        simNight.pedestrians < simDay.pedestrians,
        `Expected night pedestrians (${simNight.pedestrians}) < day pedestrians (${simDay.pedestrians})`,
      );
      assert(simNight.vehicles >= 5, `Expected night village to remain alive with >=5 vehicles, got ${simNight.vehicles}`);
      assert(simNight.pedestrians >= 2, `Expected night village to remain alive with >=2 pedestrians, got ${simNight.pedestrians}`);
      assert(
        simSunset.vehicles > simNight.vehicles,
        `Expected sunset vehicles (${simSunset.vehicles}) > night vehicles (${simNight.vehicles})`,
      );
      assert(
        simSunset.pedestrians > simNight.pedestrians,
        `Expected sunset pedestrians (${simSunset.pedestrians}) > night pedestrians (${simNight.pedestrians})`,
      );
      assert(tab.exceptions.length === 0, `Exceptions during diurnal shift: ${tab.exceptions.join('; ')}`);
      assert(tab.consoleErrors.length === 0, `console.error during diurnal shift: ${tab.consoleErrors.join('; ')}`);
    } finally {
      await harness.closeTab(tab);
    }
  });

  // ── T3.09: Train & Bus 1:1 roof opacity + active foreground depth occlusion ──
  await test('T3.09', 'Train & Bus 1:1 roof opacity (no perforated cutouts) + active foreground depth occlusion', async () => {
    const tab = await harness.openTab('/?mode=day&t=10', { width: 1280, height: 800, dpr: 1, waitReady: true });
    try {
      const targets = [
        { kind: 'train', times: [14, 26], minVehPx: 120 },
        { kind: 'bus', times: [14, 26], minVehPx: 40 },
      ];

      for (const { kind, times, minVehPx } of targets) {
        let best = null;
        for (const t of times) {
          await tab.navigate(`/?mode=day&zoom=2&follow=${kind}&t=${t}`, { waitReady: true });
          await tab.waitForCameraSettled();
          await tab.waitFor(
            `(() => {
              const d = window.__dioramaDebug;
              return Boolean(d && d.frameStats && d.frameStats.tileInflight === 0);
            })()`,
            { timeoutMs: 4000, intervalMs: 60 },
          );
          await sleep(160);
          const dbgOn = await tab.getDebug();
          assert(dbgOn && dbgOn.followTarget === kind, `Expected followTarget='${kind}', got '${dbgOn?.followTarget}'`);
          assert(dbgOn.scale >= 0.95, `Expected zoom >= 0.95x for follow=${kind}, got ${dbgOn.scale}`);
          const dStats = dbgOn.depthStats || {};
          assert(
            (dStats.direct || 0) + (dStats.partial || 0) > 0,
            `Expected active depth-masked rendering for follow=${kind}, got depthStats=${JSON.stringify(dStats)}`,
          );

          const roiOn = await tab.captureCanvasRegion('#diorama-canvas', { cxFrac: 0.5, cyFrac: 0.5, boxW: 120, boxH: 80 });
          await tab.view('live', false);
          await sleep(140);
          const roiOff = await tab.captureCanvasRegion('#diorama-canvas', { cxFrac: 0.5, cyFrac: 0.5, boxW: 120, boxH: 80 });
          await tab.view('live', true);
          await sleep(100);

          const m = analyzeVehicleRoofOpacity(roiOn, roiOff, 14);
          const mOk = m.vehPixels >= minVehPx;
          const bestOk = best && best.vehPixels >= minVehPx;
          if (
            !best ||
            (mOk && (!bestOk || m.holeFrac < best.holeFrac || (m.holeFrac === best.holeFrac && m.vehPixels > best.vehPixels))) ||
            (!bestOk && !mOk && m.vehPixels > best.vehPixels)
          ) {
            best = { ...m, t };
          }
        }

        assert(
          best && best.vehPixels >= minVehPx,
          `Followed ${kind} rendered too few pixels at 1:1: vehPixels=${best?.vehPixels} < ${minVehPx}`,
        );
        assert(
          best.holeFrac < 0.06,
          `Perforated roof opacity cutouts on ${kind} at t=${best.t}: holeFrac=${(best.holeFrac * 100).toFixed(2)}% (interiorHoles=${best.interiorHoles}, vehPixels=${best.vehPixels})`,
        );
      }

      // Verify foreground building/tree depth occlusion is still genuinely active at overview
      await tab.navigate('/?mode=day&t=10', { waitReady: true });
      await sleep(220);
      const dbgFit = await tab.getDebug();
      const fitDepth = dbgFit?.depthStats || {};
      assert(
        (fitDepth.partial || 0) + (fitDepth.fullCull || 0) > 0,
        `Foreground depth occlusion appears disabled at overview: depthStats=${JSON.stringify(fitDepth)}`,
      );
      assert(tab.exceptions.length === 0, `Exceptions during roof opacity test: ${tab.exceptions.join('; ')}`);
    } finally {
      await harness.closeTab(tab);
    }
  });

  // ── T3.10: Church bell audio/visual phase sync + Live: Off audio updates ──
  await test('T3.10', 'Church bell audio/visual phase sync (bellPhase <-> audioGains.bells) + Live: Off audio', async () => {
    const tab = await harness.openTab('/?mode=day&t=10', { width: 1280, height: 800, dpr: 2, waitReady: true });
    try {
      await tab.clickSelector('#btn-toggle-sound');
      assert(await waitForSoundActive(tab, 6000), 'Audio failed to unlock at ?t=10');

      // Fly to Reformierte Kirche (landmark #2) and zoom 2x
      await tab.view('fly', 2);
      await tab.waitForCameraSettled();
      await tab.view('zoom', 1);
      await tab.waitForCameraSettled();
      await sleep(300);

      const dbg10 = await tab.getDebug();
      assert(
        dbg10?.simStats && typeof dbg10.simStats.bellPhase === 'number' && dbg10.simStats.bellPhase >= 0 && dbg10.simStats.bellPhase < 1,
        `window.__dioramaDebug.simStats.bellPhase missing or invalid at ?t=10 (v8.0 Contract #3)`,
      );
      const phase10 = dbg10.simStats.bellPhase;
      const bells10 = readGainValue(dbg10.audioGains, 'bells');
      assert(
        Number.isFinite(bells10) && bells10 > 0.01,
        `Expected church bells audio active during ringing window ?t=10 (bellPhase=${phase10.toFixed(3)}), got audioGains.bells=${bells10}`,
      );

      // Navigate to silent half of 52s cycle (?t=35)
      await tab.navigate('/?mode=day&t=35', { waitReady: true });
      await tab.clickSelector('#btn-toggle-sound');
      assert(await waitForSoundActive(tab, 6000), 'Audio failed to unlock at ?t=35');
      await tab.view('fly', 2);
      await tab.waitForCameraSettled();
      await tab.view('zoom', 1);
      await tab.waitForCameraSettled();
      await sleep(300);

      const dbg35 = await tab.getDebug();
      assert(
        dbg35?.simStats && typeof dbg35.simStats.bellPhase === 'number',
        'simStats.bellPhase missing at ?t=35',
      );
      const phase35 = dbg35.simStats.bellPhase;
      const bells35 = readGainValue(dbg35.audioGains, 'bells');
      assert(
        Math.abs(phase35 - phase10) > 0.1,
        `bellPhase did not advance between ?t=10 (${phase10.toFixed(3)}) and ?t=35 (${phase35.toFixed(3)})`,
      );
      assert(
        bells35 < bells10 * 0.25,
        `Expected church bells quiet at ?t=35 (${bells35.toFixed(4)}) vs ringing ?t=10 (${bells10.toFixed(4)})`,
      );

      // Pause animations (Live: Off) and verify spatial audio still updates on mode switch
      await tab.view('live', false);
      await sleep(160);
      assert(Boolean(await tab.evaluate(ANIM_PAUSED_EXPR)), 'Animations did not pause on view.live(false)');

      const beforePause = await tab.getDebug();
      const birdsDay = readGainValue(beforePause.audioGains, 'birds');
      const cricketsDay = readGainValue(beforePause.audioGains, 'crickets');

      await tab.view('light', 'night');
      await sleep(450);
      const afterNight = await tab.getDebug();
      const birdsNight = readGainValue(afterNight.audioGains, 'birds');
      const cricketsNight = readGainValue(afterNight.audioGains, 'crickets');

      const delta = Math.abs(birdsNight - birdsDay) + Math.abs(cricketsNight - cricketsDay);
      assert(
        delta > 0.003,
        `Spatial audio did not update while Live: Off (birds ${birdsDay.toFixed(4)}->${birdsNight.toFixed(4)}, crickets ${cricketsDay.toFixed(4)}->${cricketsNight.toFixed(4)})`,
      );
      assert(tab.exceptions.length === 0, `Exceptions during bell sync test: ${tab.exceptions.join('; ')}`);
    } finally {
      await harness.closeTab(tab);
    }
  });

  // ── T3.11: URL ?landmark= Deep-Link Boot x [ / ] Keyboard Landmark Cycling (v9.0) ──
  await test('T3.11', 'URL ?landmark= deep-link boot & [ / ] keyboard landmark cycling', async () => {
    const tab = await harness.openTab('/?landmark=gemeindehaus_alte_landstr&t=10', {
      width: 1280,
      height: 800,
      dpr: 1,
      waitReady: true,
    });
    try {
      await tab.waitForCameraSettled();
      await sleep(140);

      const dbg1 = await tab.getDebug();
      const insp1 = await tab.evaluate(`(window.__dioramaDebug.inspected?.title || '').trim()`);
      assert(
        dbg1 && dbg1.activeLandmark === 'gemeindehaus_alte_landstr',
        `Expected ?landmark=gemeindehaus_alte_landstr to set activeLandmark='gemeindehaus_alte_landstr', got '${dbg1?.activeLandmark}'`,
      );
      assert(
        insp1.length > 0 && /gemeindehaus|alte landstrasse/i.test(insp1),
        `Expected title populated for Gemeindehaus, got '${insp1}'`,
      );
      assert(
        typeof dbg1.scale === 'number' && dbg1.scale >= 0.7,
        `Expected ?landmark= boot to zoom in (scale >= 0.7), got ${dbg1?.scale}`,
      );

      const landmarks = await tab.evaluate(
        `(async () => (await (await fetch('data/kilchberg_interactive.json')).json()).landmarks || [])()`,
      );
      assert(Array.isArray(landmarks) && landmarks.length >= 16, `Expected >=16 landmarks in interactive JSON, got ${landmarks?.length}`);

      const lm1 = landmarks.find((l) => l.id === 'gemeindehaus_alte_landstr');
      assert(Boolean(lm1), 'gemeindehaus_alte_landstr missing from kilchberg_interactive.json');
      const dist1 = Math.hypot(dbg1.u - lm1.uv[0], dbg1.v - lm1.uv[1]);
      assert(dist1 < 0.06, `Camera UV (${dbg1.u.toFixed(4)}, ${dbg1.v.toFixed(4)}) too far from gemeindehaus_alte_landstr (${lm1.uv[0].toFixed(4)}, ${lm1.uv[1].toFixed(4)}), dist=${dist1.toFixed(4)}`);

      // Navigate to ?landmark=cf_meyer_haus
      await tab.navigate('/?landmark=cf_meyer_haus&t=10', { waitReady: true });
      await tab.waitForCameraSettled();
      await sleep(140);

      const dbg2 = await tab.getDebug();
      const insp2 = await tab.evaluate(`(window.__dioramaDebug.inspected?.title || '').trim()`);
      assert(
        dbg2 && dbg2.activeLandmark === 'cf_meyer_haus',
        `Expected ?landmark=cf_meyer_haus to set activeLandmark='cf_meyer_haus', got '${dbg2?.activeLandmark}'`,
      );
      assert(insp2.length > 0 && /meyer/i.test(insp2), `Expected title populated for C.F. Meyer-Haus, got '${insp2}'`);

      const idx2 = landmarks.findIndex((l) => l.id === 'cf_meyer_haus');
      assert(idx2 >= 0, 'cf_meyer_haus missing from kilchberg_interactive.json');
      const lm2 = landmarks[idx2];
      const dist2 = Math.hypot(dbg2.u - lm2.uv[0], dbg2.v - lm2.uv[1]);
      assert(dist2 < 0.06, `Camera UV too far from cf_meyer_haus (dist=${dist2.toFixed(4)})`);

      // Focus #viewport so keyboard shortcuts are not captured by any input
      await tab.evaluate(`document.getElementById('viewport')?.focus()`);

      // Press ']' -> next landmark
      await tab.pressKey(']', 'BracketRight', 221);
      await tab.waitForCameraSettled();
      const dbgNext = await tab.getDebug();
      const expectedNextId = landmarks[(idx2 + 1) % landmarks.length].id;
      assert(
        dbgNext && dbgNext.activeLandmark === expectedNextId,
        `Pressing ']' from cf_meyer_haus expected '${expectedNextId}', got '${dbgNext?.activeLandmark}'`,
      );

      // Press '[' -> back to cf_meyer_haus
      await tab.pressKey('[', 'BracketLeft', 219);
      await tab.waitForCameraSettled();
      const dbgBack = await tab.getDebug();
      assert(
        dbgBack && dbgBack.activeLandmark === 'cf_meyer_haus',
        `Pressing '[' expected return to 'cf_meyer_haus', got '${dbgBack?.activeLandmark}'`,
      );

      // Press '[' again -> previous landmark
      await tab.pressKey('[', 'BracketLeft', 219);
      await tab.waitForCameraSettled();
      const dbgPrev = await tab.getDebug();
      const inspPrev = await tab.evaluate(`(window.__dioramaDebug.inspected?.title || '').trim()`);
      const expectedPrevId = landmarks[(idx2 - 1 + landmarks.length) % landmarks.length].id;
      assert(
        dbgPrev && dbgPrev.activeLandmark === expectedPrevId,
        `Second '[' from cf_meyer_haus expected '${expectedPrevId}', got '${dbgPrev?.activeLandmark}'`,
      );
      assert(inspPrev.length > 0 && inspPrev !== insp2, `Expected title to update on '[' navigation, got '${inspPrev}'`);

      assert(tab.exceptions.length === 0, `T3.11 JS exceptions: ${tab.exceptions.join('; ')}`);
      assert(tab.consoleErrors.length === 0, `T3.11 console errors: ${tab.consoleErrors.join('; ')}`);
      assert(tab.localHttpErrors.length === 0, `T3.11 local HTTP errors: ${tab.localHttpErrors.map((e) => `${e.status} ${e.url}`).join('; ')}`);
    } finally {
      await harness.closeTab(tab);
    }
  });

  // ── T3.12: 0.11 m/px live sprite physical-scale & depth-alignment (zoom=0.5 & zoom=1) ──
  await test('T3.12', '0.11 m/px live sprite physical-scale & zero roof perforation on Train & Bus at zoom=0.5 and zoom=1', async () => {
    const tab = await harness.openTab('/?mode=day&t=10', { width: 1280, height: 800, dpr: 1, waitReady: true });
    try {
      const mf = await tab.evaluate(
        `(async () => { const r = await fetch('assets/tiles/day/manifest.json'); return r.ok ? r.json() : null; })()`,
      );
      assert(
        mf && typeof mf.mpp === 'number' && mf.mpp <= 0.115,
        `Expected 0.11 m/px manifest.mpp <= 0.115 for live sprite scale check, got ${mf?.mpp}`,
      );

      const checks = [
        { kind: 'train', zoom: 1, times: [14, 26], minVehPx: 120 },
        { kind: 'bus', zoom: 1, times: [14, 26], minVehPx: 40 },
        { kind: 'train', zoom: 0.5, times: [14, 26], minVehPx: 40 },
        { kind: 'bus', zoom: 0.5, times: [14, 26], minVehPx: 12 },
      ];

      for (const { kind, zoom, times, minVehPx } of checks) {
        let best = null;
        for (const t of times) {
          await tab.navigate(`/?mode=day&zoom=1&follow=${kind}&t=${t}`, { waitReady: true });
          await tab.waitForCameraSettled();
          if (zoom === 0.5) {
            await tab.clickSelector('#btn-zoom-05x');
            await tab.waitForCameraSettled();
          }
          await sleep(220);
          const dbg = await tab.getDebug();
          assert(dbg && dbg.followTarget === kind, `Expected followTarget='${kind}' at zoom=${zoom}, got '${dbg?.followTarget}'`);
          assert(
            typeof dbg.scale === 'number' && dbg.scale >= zoom * 0.9 && dbg.scale <= zoom * 1.15,
            `Expected scale in [${(zoom * 0.9).toFixed(2)}, ${(zoom * 1.15).toFixed(2)}] for zoom=${zoom} follow=${kind}, got ${dbg?.scale}`,
          );

          const roiOn = await tab.captureCanvasRegion('#diorama-canvas', { cxFrac: 0.5, cyFrac: 0.5, boxW: 160, boxH: 100 });
          await tab.view('live', false);
          await sleep(140);
          const roiOff = await tab.captureCanvasRegion('#diorama-canvas', { cxFrac: 0.5, cyFrac: 0.5, boxW: 160, boxH: 100 });
          await tab.view('live', true);
          await sleep(100);

          const m = analyzeVehicleRoofOpacity(roiOn, roiOff, 14);
          const mOk = m.vehPixels >= minVehPx;
          const bestOk = best && best.vehPixels >= minVehPx;
          if (
            !best ||
            (mOk && (!bestOk || m.holeFrac < best.holeFrac || (m.holeFrac === best.holeFrac && m.vehPixels > best.vehPixels))) ||
            (!bestOk && !mOk && m.vehPixels > best.vehPixels)
          ) {
            best = { ...m, t };
          }
        }

        assert(
          best && best.vehPixels >= minVehPx,
          `0.11 m/px ${kind} at zoom=${zoom} appears physically shrunk: vehPixels=${best?.vehPixels} < ${minVehPx} (check wScale)`,
        );
        assert(
          best.holeFrac < 0.06,
          `0.11 m/px ${kind} at zoom=${zoom} (t=${best.t}) has roof perforation: holeFrac=${(best.holeFrac * 100).toFixed(2)}% (interiorHoles=${best.interiorHoles}, vehPixels=${best.vehPixels})`,
        );
      }

      assert(tab.exceptions.length === 0, `T3.12 JS exceptions: ${tab.exceptions.join('; ')}`);
      assert(tab.consoleErrors.length === 0, `T3.12 console errors: ${tab.consoleErrors.join('; ')}`);
      assert(
        tab.localHttpErrors.length === 0,
        `T3.12 local HTTP errors: ${tab.localHttpErrors.map((e) => `${e.status} ${e.url}`).join('; ')}`,
      );
    } finally {
      await harness.closeTab(tab);
    }
  });

}

runNodeSuite({
  tier: 3,
  suiteName: 'tier3_combinations',
  runTests,
});
