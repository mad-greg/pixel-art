/**
 * Tier 4 (Node CDP): 8 Real-World End-User Application Journeys + Tier 5 Hardening (T4.01 - T4.13).
 */

import {
  SEARCH_RESULT_SELECTOR,
  assert,
  diffCanvasSamples,
  readGainValue,
  runNodeSuite,
  sleep,
  waitForSoundActive,
} from './lib/cdp_harness.mjs';

async function runTests(harness, test) {
  // ── T4.01: Journey 1 — First-Time Visitor Full Tour ──
  await test('T4.01', 'Journey 1: First-time visitor tour (Midday -> Alpenglow -> Night -> Cinema)', async () => {
    const tab = await harness.openTab('/?t=10', { width: 1280, height: 800, dpr: 2, waitReady: true });
    try {
      assert(tab.exceptions.length === 0, `Boot JS exceptions: ${tab.exceptions.join('; ')}`);
      assert(tab.consoleErrors.length === 0, `Boot console.error: ${tab.consoleErrors.join('; ')}`);
      assert(tab.localHttpErrors.length === 0, `Boot local 404/500: ${tab.localHttpErrors.map((e) => e.url).join('; ')}`);

      // Clean non-clipped layout check
      const clip = await tab.evaluate(`(() => {
        const vh = window.innerHeight;
        const els = ['.workspace', '#viewport', '.nav-overlay', '#kilchberg-clock', '#data-attribution'];
        const bad = [];
        for (const s of els) {
          const el = document.querySelector(s);
          if (!el) continue;
          const r = el.getBoundingClientRect();
          if (r.bottom > vh + 1) bad.push(s + '=' + Math.round(r.bottom));
        }
        return bad;
      })()`);
      assert(clip.length === 0, `First-time desktop layout clipped below 800px: ${clip.join(', ')}`);

      // Switch Midday -> Alpenglow -> Night
      const samples = {};
      for (const mode of ['day', 'sunset', 'night']) {
        await tab.view('light', mode);
        await tab.waitFor(`document.body.dataset.mode === ${JSON.stringify(mode)} && !document.querySelector('.mode-switching')`, { timeoutMs: 15000 });      // its pictures are there
        await sleep(400);
        const bm = await tab.evaluate(`document.body.dataset.mode`);
        assert(bm === mode, `Expected body[data-mode]="${mode}", got "${bm}"`);
        samples[mode] = await tab.captureCanvasSample();
      }
      assert(
        samples.day.meanLuma > samples.sunset.meanLuma && samples.sunset.meanLuma > samples.night.meanLuma,
        `Tour preset luminance order invalid: day=${samples.day.meanLuma.toFixed(1)}, sunset=${samples.sunset.meanLuma.toFixed(1)}, night=${samples.night.meanLuma.toFixed(1)}`,
      );

      // Enter & exit Cinema Mode
      await tab.pressKey('h', 'KeyH', 72);
      await sleep(160);
      assert(await tab.evaluate(`document.body.classList.contains('cinema-mode')`), 'Cinema Mode failed to activate on H');
      await tab.pressKey('Escape', 'Escape', 27);
      await sleep(160);
      assert(!(await tab.evaluate(`document.body.classList.contains('cinema-mode')`)), 'Cinema Mode failed to exit on Esc');

    } finally {
      await harness.closeTab(tab);
    }
  });

  // ── T4.02: Journey 2 — Lindt HoC & Schooren Seebad Deep-Zoom Inspection ──
  await test('T4.02', 'Journey 2: Lindt HoC 1:1 live 0.11m/px tiles + Schooren Seebad water/SUP motion', async () => {
    const tab = await harness.openTab('/?mode=day&t=10', { width: 1280, height: 800, dpr: 2, waitReady: true });
    let s10, s16;
    try {
      tab.resetNetworkCounters();
      // Fly to Lindt Home of Chocolate (1st landmark) & zoom 2x
      await tab.view('fly', 1);
      await tab.waitForCameraSettled();
      await tab.view('zoom', 1);
      await tab.waitForCameraSettled();
      await sleep(160);
      assert(tab.tileResponses.length >= 1, `Expected 0.11m/px tile HTTP 200 streaming at Lindt 2x, got ${tab.tileResponses.length}`);

      const snapLindt = await tab.captureCanvasSample('#diorama-canvas', 48, 27);
      assert(snapLindt.meanLuma > 5, `Canvas appears blank at Lindt HoC, 1:1 (meanLuma=${snapLindt.meanLuma.toFixed(2)})`);

      // Reuse same incognito context via same-tab navigate to verify water/SUP motion at Schooren Seebad
      await tab.navigate('/?mode=day&zoom=2&u=0.41&v=0.70&t=10', { waitReady: true });
      await sleep(200);
      s10 = await tab.captureCanvasSample('#diorama-canvas', 96, 54);

      await tab.navigate('/?mode=day&zoom=2&u=0.41&v=0.70&t=16', { waitReady: true });
      await sleep(200);
      s16 = await tab.captureCanvasSample('#diorama-canvas', 96, 54);
      assert(tab.exceptions.length === 0, `Schooren Seebad render threw exception: ${tab.exceptions.join('; ')}`);
    } finally {
      await harness.closeTab(tab);
    }

    const diff = diffCanvasSamples(s10, s16);
    assert(diff.maxDiff >= 8, `No water/SUP animation motion detected at Schooren Seebad between t=10 and t=16 (maxDiff=${diff.maxDiff})`);
  });

  // ── T4.03: Journey 3 — Commuter Transit Showcase (Train -> Boat -> Bus) ──
  await test('T4.03', 'Journey 3: Commuter transit showcase (SBB Train, ZSG Steamer, ZVV Bus Follow)', async () => {
    const tab = await harness.openTab('/', { width: 1280, height: 800, dpr: 2, waitReady: true });
    try {
      // Inspect Bahnhof Kilchberg (4th landmark)
      await tab.view('fly', 4);
      await tab.waitForCameraSettled();
      tab.resetNetworkCounters();

      for (const mode of ['train', 'boat', 'bus']) {
        await tab.view('follow', mode);
        await sleep(160);
        await tab.waitFor('window.__dioramaDebug.scale >= 0.7', { timeoutMs: 800, intervalMs: 80 });
        const dbg = await tab.getDebug();
        assert(dbg?.followTarget === mode && dbg.scale >= 0.7, `Follow '${mode}': target '${dbg?.followTarget}', scale ${dbg?.scale}`);
      }

      assert(tab.tileResponses.length >= 1, `Expected tile streaming during Follow tour, got ${tab.tileResponses.length}`);
      assert(tab.exceptions.length === 0, `Transit showcase threw JS exception: ${tab.exceptions.join('; ')}`);
    } finally {
      await harness.closeTab(tab);
    }
  });

  // ── T4.05: Journey 5 — Spatial Soundscape Walk ──
  await test('T4.05', 'Journey 5: Spatial soundscape walk (Shore -> Ridge -> Night -> Mute)', async () => {
    const tab = await harness.openTab('/?weather=sunny&date=2026-06-23&time=12:10', { width: 1280, height: 800, dpr: 2, waitReady: true });
    try {
      tab.resetNetworkCounters();
      await tab.clickSelector('#btn-toggle-sound');
      const ok = await waitForSoundActive(tab, 6000, { minMp3Count: 9 });
      assert(ok, 'Trusted click failed to unlock sound');
      const mp3Count = new Set(tab.audioResponses.map((r) => new URL(r.url).pathname)).size;
      assert(mp3Count >= 9, `Expected 9/9 MP3s decoded, saw ${mp3Count}`);

      const dbgFit = await tab.getDebug();
      assert(dbgFit && dbgFit.audioState === 'running' && dbgFit.audioGains, 'AudioContext running telemetry / audioGains missing (F26)');
      const gOverview = readGainValue(dbgFit.audioGains, 'lake_waves');

      // Walk to shore (Schooren Seebad, 2x)
      await tab.view('fly', 5);
      await tab.waitForCameraSettled();
      await tab.view('zoom', 1);
      await tab.waitForCameraSettled();
      await sleep(350);
      const gShore = readGainValue((await tab.getDebug()).audioGains, 'lake_waves');
      assert(
        gShore > Math.max((Number.isFinite(gOverview) ? gOverview : 0) * 2.5, 0.0025),
        `Shore waves (${gShore.toFixed(4)}) not >2.5x overview (${gOverview.toFixed(4)})`,
      );

      // Walk uphill to wooded ridge (Reformierte Kirche, 2x)
      await tab.view('fly', 2);
      await tab.waitForCameraSettled();
      await tab.view('zoom', 1);
      await tab.waitForCameraSettled();
      await sleep(350);
      const ridgeDay = (await tab.getDebug()).audioGains;
      let ridgeBirds = 0;                                                // birds pause between their songs: the average of eight seconds, not one moment
      for (let i = 0; i < 20; i++) { await sleep(400); ridgeBirds += readGainValue((await tab.getDebug()).audioGains, 'birds') / 20; }
      assert(ridgeBirds > 0.005, `Expected uphill tree birds > 0.005, got ${ridgeBirds}`);
      assert(
        Number.isFinite(readGainValue(ridgeDay, 'traffic')) &&
          Number.isFinite(readGainValue(ridgeDay, 'town_traffic')),
        'Traffic channels missing',
      );

      // Switch to Night -> crickets > birds
      await tab.view('hour', 23);
      await sleep(500);
      const ridgeNight = (await tab.getDebug()).audioGains;
      const nightCrickets = readGainValue(ridgeNight, 'crickets');
      const nightBirds = readGainValue(ridgeNight, 'birds');
      assert(nightCrickets > nightBirds, `Night crickets (${nightCrickets}) not > birds (${nightBirds})`);

      // Mute & verify suspended AudioContext
      await tab.clickSelector('#btn-toggle-sound');
      await sleep(200);
      const muted = await tab.getDebug();
      assert(muted.audioEnabled === false && muted.audioState === 'suspended', `Expected suspended AudioContext after mute, got ${muted.audioState}`);
    } finally {
      await harness.closeTab(tab);
    }
  });

  // ── T4.06: Journey 6 — Mobile Portrait Explorer (390x844 DPR=2) ──
  await test('T4.06', 'Journey 6: Mobile portrait explorer (390x844 zero clipping, modes & landmark tour)', async () => {
    const tab = await harness.openTab('/?t=10', {
      width: 390,
      height: 844,
      dpr: 2,
      mobile: true,
      waitReady: true,
    });
    try {
      assert(tab.exceptions.length === 0, `Mobile boot JS exceptions: ${tab.exceptions.join('; ')}`);
      assert(tab.consoleErrors.length === 0, `Mobile boot console.error: ${tab.consoleErrors.join('; ')}`);
      assert(tab.localHttpErrors.length === 0, `Mobile boot local 404/500: ${tab.localHttpErrors.map((e) => e.url).join('; ')}`);

      // Zero clipping on visible containers
      const clip = await tab.evaluate(`(() => {
        const vw = window.innerWidth, vh = window.innerHeight;
        const bad = [];
        for (const s of ['.workspace', '#viewport', '.nav-overlay', '#kilchberg-clock', '#data-attribution']) {
          const el = document.querySelector(s);
          if (!el) continue;
          const st = getComputedStyle(el);
          if (st.display === 'none' || st.visibility === 'hidden') continue;
          const r = el.getBoundingClientRect();
          if (r.width <= 4 || r.height <= 4 || r.left >= vw - 1) continue;
          if (r.bottom > vh + 1) bad.push(s + '.bottom=' + Math.round(r.bottom));
          if (r.right > vw + 1) bad.push(s + '.right=' + Math.round(r.right));
        }
        return bad;
      })()`);
      assert(clip.length === 0, `Mobile 390x844 viewport clipping: ${clip.join(', ')}`);

      // Switch presets day -> sunset -> night
      const sDay = await tab.captureCanvasSample();
      await tab.view('light', 'sunset');
      await sleep(220);
      const bmSun = await tab.evaluate(`document.body.dataset.mode`);
      await tab.view('light', 'night');
      await sleep(220);
      const bmNight = await tab.evaluate(`document.body.dataset.mode`);
      const sNight = await tab.captureCanvasSample();
      assert(bmSun === 'sunset' && bmNight === 'night', `Mobile body[data-mode] not updated: sunset='${bmSun}', night='${bmNight}'`);
      assert(diffCanvasSamples(sDay, sNight).meanAbsDiff > 4.0, 'Mobile mode switch did not update canvas');

      await tab.view('fly', 1);
      await tab.waitForCameraSettled();
      assert(tab.exceptions.length === 0, `Mobile landmark tour threw exception: ${tab.exceptions.join('; ')}`);
    } finally {
      await harness.closeTab(tab);
    }
  });

  // ── T4.07: Journey 7 — Living Kilchberg Commuter & Village Life ──
  await test('T4.07', 'Journey 7: Living Kilchberg commuter & village life (Bahnhof, Bus dwell, Pier/Lindt/Seebad & trip readout)', async () => {
    const tab = await harness.openTab('/?mode=day&date=2026-06-23&time=12:10', { width: 1280, height: 800, dpr: 2, waitReady: true });
    try {
      // Step 1: Bahnhof Kilchberg & Follow Train
      tab.resetNetworkCounters();
      await tab.view('fly', 4);
      await tab.waitForCameraSettled();
      await tab.view('zoom', 1);
      await tab.waitForCameraSettled();
      await sleep(160);

      const dbg1 = await tab.getDebug();
      assert(dbg1?.simStats && typeof dbg1.simStats === 'object', 'window.__dioramaDebug.simStats missing at Bahnhof (v8.0 Contract #3)');
      assert(dbg1.simStats.activeTrips > 0, `Expected activeTrips > 0 at Bahnhof, got ${dbg1.simStats.activeTrips}`);
      assert(dbg1.simStats.pedestrians > 0, `Expected pedestrians > 0 at Bahnhof, got ${dbg1.simStats.pedestrians}`);
      assert(dbg1.simStats.vehicles > 0, `Expected vehicles > 0 at Bahnhof, got ${dbg1.simStats.vehicles}`);

      await tab.view('follow', 'train');
      await sleep(300);
      const dbgTrain = await tab.getDebug();
      assert(dbgTrain.scale >= 0.7, `Expected zoom >= 0.7x during Follow: Train, got ${dbgTrain.scale}`);
      assert(tab.tileResponses.length >= 1, `Expected >=1 tile load across Bahnhof 2x + Follow: Train, got ${tab.tileResponses.length}`);
      const trainSample = await tab.captureCanvasSample('#diorama-canvas', 48, 27);
      assert(trainSample && trainSample.meanLuma > 5, 'Canvas blank during Follow: Train');

      // Step 2: Follow Bus (stop dwell & queueing/braking)
      await tab.view('follow', 'bus');
      await sleep(400);
      const dbgBusInit = await tab.getDebug();
      assert(dbgBusInit.scale >= 0.7, `Expected zoom >= 0.7x during Follow: Bus, got ${dbgBusInit.scale}`);

      for (let s = 0; s < 3; s++) {
        await sleep(360);
        const d = await tab.getDebug();
        assert(d?.simStats && d.simStats.vehicles > 0, `Invalid simStats.vehicles during Follow: Bus sample ${s}`);
        assert(
          d.simStats.brakingCount >= 0 && d.simStats.brakingCount <= d.simStats.vehicles,
          `Invalid simStats.brakingCount=${d.simStats.brakingCount} during Follow: Bus sample ${s}`,
        );
      }

      await tab.view('follow', null);

      // Step 3: Bendlikon Pier, Lindt HoC & Schooren Seebad living activity
      await tab.view('fly', 3);
      await tab.waitForCameraSettled();
      const pierSample = await tab.captureCanvasSample('#diorama-canvas', 48, 27);
      const dbgPier = await tab.getDebug();
      assert(pierSample && pierSample.meanLuma > 5, 'Canvas blank at Bendlikon Pier');
      assert(dbgPier?.simStats?.activeTrips > 0, 'Expected activeTrips > 0 at Bendlikon Pier');

      await tab.view('fly', 1);
      await tab.waitForCameraSettled();
      await tab.view('zoom', 1);
      await tab.waitForCameraSettled();
      const lindtSample = await tab.captureCanvasSample('#diorama-canvas', 48, 27);
      const dbgLindt = await tab.getDebug();
      assert(lindtSample && lindtSample.meanLuma > 5, 'Canvas blank at Lindt HoC');
      assert(dbgLindt?.simStats?.pedestrians > 0, 'Expected pedestrians > 0 at Lindt HoC');

      await tab.view('fly', 5);
      await tab.waitForCameraSettled();
      await tab.view('zoom', 1);
      await tab.waitForCameraSettled();
      await sleep(160);
      const dbgSeebad = await tab.getDebug();
      assert(dbgSeebad?.waterMaskReady === true, `Expected waterMaskReady === true at Seebad, got ${dbgSeebad?.waterMaskReady}`);
      assert(
        dbgSeebad?.livingCounts?.sups >= 2,
        `Expected livingCounts.sups >= 2 at Schooren Seebad, got ${dbgSeebad?.livingCounts?.sups}`,
      );

      // Step 4: Entity trip inspection & zero layout regression
      const preInsp = await tab.evaluate(`(() => ({
        title: (window.__dioramaDebug.inspected?.title || '').trim(),
      }))()`);
      await tab.view('follow', 'train');
      await sleep(200);
      const vpCenter = await tab.evaluate(`(() => {
        const r = document.getElementById('viewport').getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })()`);
      await tab.clickPoint(vpCenter.x, vpCenter.y);
      await sleep(160);

      const layoutCheck = await tab.evaluate(`(() => {
        const title = (window.__dioramaDebug.inspected?.title || '').trim();
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const sels = ['.workspace', '#viewport', '.nav-overlay', '#kilchberg-clock', '#data-attribution'];
        const clipped = [];
        for (const s of sels) {
          const el = document.querySelector(s);
          if (!el) continue;
          const r = el.getBoundingClientRect();
          if (r.bottom > vh + 1) clipped.push(s + '.bottom=' + Math.round(r.bottom));
          if (r.right > vw + 1) clipped.push(s + '.right=' + Math.round(r.right));
        }
        return { title, clipped };
      })()`);
      assert(layoutCheck.title.length > 0, 'Title empty after entity trip inspection');
      assert(layoutCheck.title !== preInsp.title, `Inspecting the train changed nothing (still "${preInsp.title}")`);
      assert(layoutCheck.clipped.length === 0, `Layout clipping detected in Journey 7: ${layoutCheck.clipped.join(', ')}`);
      assert(tab.exceptions.length === 0, `Exceptions in Journey 7: ${tab.exceptions.join('; ')}`);
      assert(tab.consoleErrors.length === 0, `console.error in Journey 7: ${tab.consoleErrors.join('; ')}`);
      assert(tab.localHttpErrors.length === 0, `Local HTTP errors in Journey 7: ${tab.localHttpErrors.map((e) => `${e.status} ${e.url}`).join('; ')}`);
    } finally {
      await harness.closeTab(tab);
    }
  });

  // ── T4.08: RAF Loop Non-Leak Across Repeated Live: Off -> On Toggles ──
  await test('T4.08', 'Hardening: repeated Live Off/On toggles never multiply requestAnimationFrame loops', async () => {
    const tab = await harness.openTab('/', { width: 1280, height: 800, dpr: 2, waitReady: true });
    try {
      await sleep(200);
      await tab.evaluate(`(() => {
        const orig = window.requestAnimationFrame.bind(window);
        window.__rafCount = 0;
        window.requestAnimationFrame = (cb) => {
          window.__rafCount++;
          return orig(cb);
        };
      })()`);
      await tab.evaluate('window.__rafCount = 0');
      await sleep(400);
      const baseCount = await tab.evaluate('window.__rafCount');
      assert(baseCount > 0, `Expected active baseline RAF loop, got ${baseCount}`);

      // Toggle Live Off -> On 6 times rapidly (12 clicks)
      for (let i = 0; i < 12; i++) {
        await tab.view('live', i % 2 === 1);
        await sleep(15);
      }
      await sleep(100);
      await tab.evaluate('window.__rafCount = 0');
      await sleep(400);
      const afterCount = await tab.evaluate('window.__rafCount');
      const maxAllowed = Math.max(Math.ceil(baseCount * 1.8), 40);
      assert(
        afterCount <= maxAllowed,
        `RAF loop multiplied after Live Off/On toggles: baseline=${baseCount}/400ms, after=${afterCount}/400ms (max ${maxAllowed})`,
      );
      assert(tab.exceptions.length === 0, `Exceptions in T4.08: ${tab.exceptions.join('; ')}`);
      assert(tab.consoleErrors.length === 0, `console.error in T4.08: ${tab.consoleErrors.join('; ')}`);
    } finally {
      await harness.closeTab(tab);
    }
  });

  // ── T4.09: Negative & Extreme ?t= Timestamp Clamping & Frame Stability ──
  await test('T4.09', 'Hardening: negative (?t=-5) and extreme (?t=1e16) timestamps stay finite and fast', async () => {
    for (const q of ['/?t=-5', '/?t=1e16']) {
      const tab = await harness.openTab(q, { width: 1280, height: 800, dpr: 2, waitReady: true });
      try {
        const probe = await tab.evaluate(`(async () => {
          const d = window.__dioramaDebug;
          // Settle 2 warmup RAF frames so initial depth-map decode / tile composite finishes cleanly
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          const t0 = performance.now();
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          const twoFrameMs = performance.now() - t0;
          return {
            animTime: d ? d.animTime : null,
            simStats: d ? d.simStats : null,
            twoFrameMs,
          };
        })()`);
        assert(Number.isFinite(probe.animTime) && probe.animTime >= 0 && probe.animTime <= 1e9,
          `${q}: animTime out of clamped range [0, 1e9]: ${probe.animTime}`);
        assert(probe.simStats && Number.isFinite(probe.simStats.vehicles) && probe.simStats.vehicles > 0,
          `${q}: invalid simStats.vehicles: ${JSON.stringify(probe.simStats)}`);
        assert(probe.twoFrameMs < 800,
          `${q}: frame stall detected (2 RAF frames took ${probe.twoFrameMs.toFixed(1)} ms)`);
        assert(tab.exceptions.length === 0, `${q} exceptions: ${tab.exceptions.join('; ')}`);
        assert(tab.consoleErrors.length === 0, `${q} console.error: ${tab.consoleErrors.join('; ')}`);
      } finally {
        await harness.closeTab(tab);
      }
    }
  });

  // ── T4.10: Warmup Crosswalk Non-Freeze Across ?t=22, 35, 48 ──
  await test('T4.10', 'Hardening: ZVV buses advance cleanly across cold ?t=22, 35, 48 loads without crosswalk warmup freeze', async () => {
    // a bus may stand only while people get on and off at its stop, and then it has to leave again
    const look = async (tVal) => {
      const tab = await harness.openTab(`/?mode=day&zoom=2&follow=bus&t=${tVal}`, {
        width: 1280,
        height: 800,
        dpr: 2,
        waitReady: true,
      });
      try {
        await sleep(160);
        const at = await tab.evaluate(`(() => {
          const d = window.__dioramaDebug; const { town } = globalThis.__trafficDebug;
          let atStop = false; let near = 0.004;
          for (const list of Object.values(town.trafficSim.getDrawableVehicles(27971, 12293, 1))) {
            if (Array.isArray(list)) for (const b of list) {
              const far = b.pos && String(b.id).startsWith('bus:') ? Math.hypot(b.pos.wx / 27971 - d.u, b.pos.wy / 12293 - d.v) : 1;
              if (far < near) { near = far; const body = town.roads.all.find((v) => v.id === b.id); atStop = !!(body && body.halt && body.v < 0.05); }
            }
          }
          return { u: d.u, v: d.v, atStop };
        })()`);
        assert(Number.isFinite(at.u) && Number.isFinite(at.v), `Invalid bus follow UV at t=${tVal}: ${JSON.stringify(at)}`);
        assert(tab.exceptions.length === 0, `t=${tVal} exceptions: ${tab.exceptions.join('; ')}`);
        return { tVal, ...at };
      } finally {
        await harness.closeTab(tab);
      }
    };
    const moved = (a, b) => Math.hypot(b.u - a.u, b.v - a.v) > 0.002;
    const positions = [];
    for (const tVal of [22, 35, 48]) positions.push(await look(tVal));
    for (let i = 1; i < positions.length; i++) {
      if (moved(positions[i - 1], positions[i])) continue;
      assert(positions[i].atStop, `Followed ZVV bus stands between ?t=${positions[i - 1].tVal} and ${positions[i].tVal} without being at its stop: ${JSON.stringify(positions)}`);
      const later = await look(positions[i].tVal + 11.5);
      assert(moved(positions[i], later), `Followed ZVV bus does not leave its stop after ?t=${positions[i].tVal}: ${JSON.stringify([...positions, later])}`);
    }
  });

  // ── T4.11: Follow: Train 2x Center Click & Human-Readable Road Inspector Titles ──
  await test('T4.11', 'Hardening: Follow: Train 2x center click selects SBB train & bus/car titles hide raw snake_case road IDs', async () => {
    // 1. Follow: Train center click at 2x must hit the SBB train (not a background house)
    const trainTab = await harness.openTab('/?mode=day&zoom=2&follow=train&t=22', {
      width: 1280,
      height: 800,
      dpr: 2,
      waitReady: true,
    });
    try {
      await sleep(220);
      const vp = await trainTab.evaluate(`(() => {
        const r = document.getElementById('viewport').getBoundingClientRect();
        return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
      })()`);
      await trainTab.clickPoint(vp.x, vp.y);
      await sleep(180);
      const res = await trainTab.evaluate(`(() => ({
        title: window.__dioramaDebug.inspected?.title || '',
      }))()`);
      assert(
        /SBB\s+(S8|S24|IC)/i.test(res.title),
        `Follow: Train center click at 2x missed train: title="${res.title}"`,
      );
      assert(trainTab.exceptions.length === 0, `T4.11 train exceptions: ${trainTab.exceptions.join('; ')}`);
    } finally {
      await harness.closeTab(trainTab);
    }

    // 2. Follow: Bus center click at 2x must show human-readable road name (no raw snake_case IDs)
    const busTab = await harness.openTab('/?mode=day&zoom=2&follow=bus&t=22', {
      width: 1280,
      height: 800,
      dpr: 2,
      waitReady: true,
    });
    try {
      await sleep(220);
      const vp = await busTab.evaluate(`(() => {
        const r = document.getElementById('viewport').getBoundingClientRect();
        return { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 };
      })()`);
      await busTab.clickPoint(vp.x, vp.y);
      await sleep(180);
      const title = await busTab.evaluate(`window.__dioramaDebug.inspected?.title || ''`);
      assert(/ZVV\s+Bus/i.test(title), `Follow: Bus center click did not select ZVV bus: title="${title}"`);
      assert(
        !/(dorfstrasse_viaduct|seestrasse_|alte_landstrasse|a3_motorway)/i.test(title),
        `Raw snake_case road ID leaked into inspector title: "${title}"`,
      );
      assert(busTab.exceptions.length === 0, `T4.11 bus exceptions: ${busTab.exceptions.join('; ')}`);
    } finally {
      await harness.closeTab(busTab);
    }
  });

  // ── T4.13: Journey 8 — Kilchberg Heritage & New Landmarks Tour ──
  await test('T4.13', 'Journey 8: Kilchberg Heritage & New Landmarks Tour (7 landmarks, live 0.11m/px tiles, zero clipping)', async () => {
    const tab = await harness.openTab('/?mode=day&t=10', {
      width: 1280,
      height: 800,
      dpr: 2,
      waitReady: true,
    });
    try {
      const tourIds = [
        'cf_meyer_haus',
        'gemeindehaus_alte_landstr',
        'stockengut_farm',
        'hallenbad_hochweid',
        'broelberggut_estate',
        'villa_spinnergut_tc',
        'morfanlage_promenade',
      ];

      // Precondition check before clicking so missing items fail cleanly with AssertionError
      const presentIds = await tab.evaluate(`(async () => (await (await fetch('data/kilchberg_interactive.json')).json()).landmarks.map((l) => l.id))()`);
      const missingIds = tourIds.filter((id) => !presentIds.includes(id));
      assert(
        missingIds.length === 0,
        `Missing landmarks (found ${presentIds.length}): ${missingIds.join(', ')}`,
      );

      // Navigate across all 7 heritage & new landmarks
      tab.resetNetworkCounters();
      for (const lmId of tourIds) {
        await tab.view('fly', lmId);
        await tab.waitForCameraSettled();
        const dbg = await tab.getDebug();
        assert(dbg && dbg.activeLandmark === lmId, `Expected activeLandmark='${lmId}', got '${dbg?.activeLandmark}'`);
        const inspTitle = await tab.evaluate(`(window.__dioramaDebug.inspected?.title || '').trim()`);
        assert(inspTitle.length > 0, `Title empty after navigating to ${lmId}`);
      }

      const canvasSnap = await tab.captureCanvasSample('#diorama-canvas', 48, 27);
      assert(canvasSnap.meanLuma > 5, `Canvas appears blank after Journey 8 tour (meanLuma=${canvasSnap.meanLuma.toFixed(2)})`);
      assert(
        tab.tileResponses.length >= 1,
        `Expected HTTP 200 tile streaming during Journey 8 tour, got ${tab.tileResponses.length}`,
      );

      await tab.view('fly', 'cf_meyer_haus');
      await tab.waitForCameraSettled();
      await tab.view('zoom', 1);
      await tab.waitForCameraSettled();
      await sleep(140);

      const dbgAfterFly = await tab.getDebug();
      assert(
        dbgAfterFly && dbgAfterFly.activeLandmark === 'cf_meyer_haus',
        `Expected direct fly-to to activate 'cf_meyer_haus', got '${dbgAfterFly?.activeLandmark}'`,
      );
      assert(
        typeof dbgAfterFly.scale === 'number' && dbgAfterFly.scale >= 0.95,
        `Expected 1:1 scale >= 0.95 at cf_meyer_haus, got ${dbgAfterFly?.scale}`,
      );
      const cfSnap = await tab.captureCanvasSample('#diorama-canvas', 48, 27);
      assert(cfSnap.meanLuma > 5, `Canvas appears blank at cf_meyer_haus 2x zoom (meanLuma=${cfSnap.meanLuma.toFixed(2)})`);

      // Desktop layout zero clipping check
      const clipped = await tab.evaluate(`(() => {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const sels = ['.workspace', '#viewport', '.nav-overlay', '#kilchberg-clock', '#data-attribution'];
        const out = [];
        for (const s of sels) {
          const el = document.querySelector(s);
          if (!el) continue;
          const r = el.getBoundingClientRect();
          if (r.width <= 4 || r.height <= 4) continue;
          if (r.bottom > vh + 1 || r.right > vw + 1) {
            out.push(s + ' (' + Math.round(r.right) + 'x' + Math.round(r.bottom) + ' vs ' + vw + 'x' + vh + ')');
          }
        }
        return out;
      })()`);
      assert(clipped.length === 0, `Journey 8 desktop layout clipped: ${clipped.join(', ')}`);

      assert(tab.exceptions.length === 0, `T4.13 JS exceptions: ${tab.exceptions.join('; ')}`);
      assert(tab.consoleErrors.length === 0, `T4.13 console errors: ${tab.consoleErrors.join('; ')}`);
      assert(tab.localHttpErrors.length === 0, `T4.13 local HTTP errors: ${tab.localHttpErrors.map((e) => `${e.status} ${e.url}`).join('; ')}`);
    } finally {
      await harness.closeTab(tab);
    }
  });
}

runNodeSuite({
  tier: 4,
  suiteName: 'tier4_journeys',
  runTests,
});
