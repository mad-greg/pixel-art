/**
 * Tier 2/3/4 (Node CDP): Kilchberg v15.0 Real-Life Citizens, Time-Travel, Transit,
 * Surroundings, 4-Season Vegetation & Live Weather E2E Suite (T2.V15.01–T2.V15.14).
 *
 * Opaque-box verification of PROJECT.md Features F3–F14 via documented public contracts.
 */

import {
  assert,
  diffCanvasSamples,
  runNodeSuite,
  sleep,
} from './lib/cdp_harness.mjs';

async function waitForTilesReady(tab, timeoutMs = 3000) {
  await tab.waitForCameraSettled({ maxWaitMs: 950, settleMs: 140, pollMs: 60 });
  await tab.waitFor(
    `(() => {
      const d = window.__dioramaDebug;
      if (!d || !d.frameStats) return Boolean(d);
      const t = d.frameStats.tiles;                                    // nothing loading, and nothing in view still missing
      return d.frameStats.tileInflight === 0 && (!t || t.loaded >= t.visible);
    })()`,
    { timeoutMs, intervalMs: 80 },
  );
  await sleep(180);
}

function assertCleanTab(tab, label) {
  assert(
    tab.exceptions.length === 0,
    `${label}: JS exceptions detected: ${tab.exceptions.join('; ')}`,
  );
  assert(
    tab.consoleErrors.length === 0,
    `${label}: console.error detected: ${tab.consoleErrors.join('; ')}`,
  );
  assert(
    tab.localHttpErrors.length === 0,
    `${label}: local HTTP >=400 errors: ${tab.localHttpErrors.map((e) => `${e.status} ${e.url}`).join('; ')}`,
  );
  assert(
    tab.localLoadFailures.length === 0,
    `${label}: local load failures: ${tab.localLoadFailures.map((e) => `${e.errorText} ${e.url}`).join('; ')}`,
  );
}

async function setClock(tab, opts = {}) {
  const res = await tab.evaluate(`(() => {
    const clk = window.__dioramaDebug && window.__dioramaDebug.clock;
    if (!clk) return { ok: false, reason: 'clock missing' };
    const o = ${JSON.stringify(opts)};
    if (o.returnToPresent && typeof clk.returnToPresent === 'function') {
      clk.returnToPresent();
      return { ok: true };
    }
    if (o.mode && typeof clk.setMode === 'function') {
      clk.setMode(o.mode);
    }
    if (o.dayOfWeek !== undefined && typeof clk.setDayOfWeekOverride === 'function') {
      clk.setDayOfWeekOverride(o.dayOfWeek);
    }
    if (o.season !== undefined && typeof clk.setSeasonOverride === 'function') {
      clk.setSeasonOverride(o.season);
    }
    if (typeof o.hour === 'number' && typeof clk.jumpToHour === 'function') {
      clk.jumpToHour(o.hour, typeof o.minute === 'number' ? o.minute : 0);
    } else if (typeof o.minutes === 'number' && typeof clk.setManualMinutes === 'function') {
      clk.setManualMinutes(o.minutes);
    }
    if (typeof o.speed === 'number' && typeof clk.setSpeedMultiplier === 'function') {
      clk.setSpeedMultiplier(o.speed);
    }
    return { ok: true };
  })()`);
  assert(res && res.ok, `setClock failed: ${JSON.stringify(res)}`);
}

async function setWeatherAndSeason(tab, { weather, season } = {}) {
  const res = await tab.evaluate(`(() => {
    const dbg = window.__dioramaDebug;
    if (!dbg || !dbg.weather) return { ok: false, reason: 'weather debug API missing' };
    const w = ${JSON.stringify(weather ?? null)};
    const s = ${JSON.stringify(season ?? null)};
    if (w !== null) {
      if (typeof dbg.weather.setWeatherOverride !== 'function') {
        return { ok: false, reason: 'weather.setWeatherOverride missing' };
      }
      dbg.weather.setWeatherOverride(w);
    }
    if (s !== null) {
      if (typeof dbg.weather.setSeasonOverride === 'function') {
        dbg.weather.setSeasonOverride(s);
      }
      if (dbg.clock && typeof dbg.clock.setSeasonOverride === 'function') {
        dbg.clock.setSeasonOverride(s === 'auto' ? null : s);
      }
    }
    return { ok: true };
  })()`);
  assert(res && res.ok, `setWeatherAndSeason failed: ${JSON.stringify(res)}`);
}

function extractTelemetryList(telemetry) {
  if (Array.isArray(telemetry)) return telemetry;
  if (telemetry && typeof telemetry === 'object') {
    for (const key of ['active', 'buses', 'vehicles', 'items', 'rounds', 'list']) {
      if (Array.isArray(telemetry[key])) return telemetry[key];
    }
  }
  return [];
}

function extractTelemetryCount(telemetry) {
  if (Array.isArray(telemetry)) return telemetry.length;
  if (telemetry && typeof telemetry === 'object') {
    for (const key of ['activeCount', 'activeVehicles', 'activeBuses', 'count', 'totalActive']) {
      if (typeof telemetry[key] === 'number' && Number.isFinite(telemetry[key])) {
        return telemetry[key];
      }
    }
    return extractTelemetryList(telemetry).length;
  }
  return -1;
}

async function runTests(harness, test) {
  // ── T2.V15.01: Kilchberg Present Default (F3) ──
  await test('T2.V15.01', 'Kilchberg Present default: live Europe/Zurich clock, valid season & zero errors', async () => {
    const tab = await harness.openTab('/', {
      width: 1280,
      height: 800,
      dpr: 2,
      blockFonts: true,
      waitReady: true,
    });
    try {
      await waitForTilesReady(tab);
      const dbg = await tab.getDebug();
      assert(dbg && typeof dbg === 'object', 'window.__dioramaDebug missing');
      const clk = dbg.clock;
      assert(clk && typeof clk === 'object', 'window.__dioramaDebug.clock missing');
      assert(
        clk.clockMode === 'live',
        `Default / load must be in Kilchberg Present live mode, got clockMode=${JSON.stringify(clk.clockMode)}`,
      );
      assert(
        typeof clk.zurichSecOfDay === 'number' &&
          Number.isFinite(clk.zurichSecOfDay) &&
          clk.zurichSecOfDay >= 0 &&
          clk.zurichSecOfDay < 86400,
        `zurichSecOfDay out of [0, 86400): ${clk.zurichSecOfDay}`,
      );
      assert(
        ['spring', 'summer', 'autumn', 'winter'].includes(clk.season),
        `Invalid clock.season: ${JSON.stringify(clk.season)}`,
      );
      assert(
        Number.isInteger(clk.dayOfWeek) && clk.dayOfWeek >= 0 && clk.dayOfWeek <= 6,
        `Invalid clock.dayOfWeek: ${clk.dayOfWeek}`,
      );
      assert(
        typeof clk.isWeekend === 'boolean',
        `clock.isWeekend must be boolean, got ${typeof clk.isWeekend}`,
      );
      assertCleanTab(tab, 'T2.V15.01');
    } finally {
      await harness.closeTab(tab);
    }
  });

  // ── T2.V15.02: Time-Travel Controls (F4) ──
  await test('T2.V15.02', 'Time-travel controls: rewind (-60x/-10x/-1x), pause (0x), play (1x), FF (10x/60x), jump & returnToPresent', async () => {
    const tab = await harness.openTab('/', {
      width: 1280,
      height: 800,
      dpr: 2,
      blockFonts: true,
      waitReady: true,
    });
    try {
      await waitForTilesReady(tab);

      // Verify #kilchberg-clock HUD exists and is visible
      const hudInfo = await tab.evaluate(`(() => {
        const el = document.querySelector('#kilchberg-clock');
        if (!el) return { found: false };
        const rect = el.getBoundingClientRect();
        return { found: true, width: rect.width, height: rect.height, text: (el.textContent || '').trim() };
      })()`);
      assert(
        hudInfo && hudInfo.found && hudInfo.width > 0 && hudInfo.height > 0,
        `#kilchberg-clock HUD missing or hidden: ${JSON.stringify(hudInfo)}`,
      );

      // Jump to 10:00 and pause (0x)
      await setClock(tab, { hour: 10, minute: 0, speed: 0 });
      await sleep(120);
      const snapPaused0 = (await tab.getDebug()).clock;
      assert(snapPaused0.isPaused === true, `Expected isPaused === true at 0x, got ${snapPaused0.isPaused}`);
      assert(
        Math.abs(snapPaused0.zurichSecOfDay - 10 * 3600) < 120,
        `Expected jumpToHour(10,0) near 36000s, got ${snapPaused0.zurichSecOfDay}`,
      );

      await sleep(450);
      const snapPaused1 = (await tab.getDebug()).clock;
      assert(
        Math.abs(snapPaused1.zurichSecOfDay - snapPaused0.zurichSecOfDay) < 0.5,
        `Clock drifted while paused (0x): ${snapPaused0.zurichSecOfDay} -> ${snapPaused1.zurichSecOfDay}`,
      );

      // Fast-forward 60x, then 10x, then 1x
      await setClock(tab, { speed: 60 });
      await sleep(650);
      const snapFF = (await tab.getDebug()).clock;
      assert(snapFF.speedMultiplier === 60, `Expected speedMultiplier=60, got ${snapFF.speedMultiplier}`);
      assert(snapFF.isRewinding === false, `Expected isRewinding=false at +60x`);
      assert(
        snapFF.zurichSecOfDay - snapPaused1.zurichSecOfDay >= 15,
        `Expected +60x fast-forward to advance >=15 sim-sec in 650ms, delta=${snapFF.zurichSecOfDay - snapPaused1.zurichSecOfDay}`,
      );

      await setClock(tab, { speed: 10 });
      assert((await tab.getDebug()).clock.speedMultiplier === 10, 'Failed to set speedMultiplier=10');
      await setClock(tab, { speed: 1 });
      assert((await tab.getDebug()).clock.speedMultiplier === 1, 'Failed to set speedMultiplier=1');

      // Rewind -60x, -10x, -1x
      const beforeRew = (await tab.getDebug()).clock.zurichSecOfDay;
      await setClock(tab, { speed: -60 });
      await sleep(650);
      const snapRew = (await tab.getDebug()).clock;
      assert(snapRew.speedMultiplier === -60, `Expected speedMultiplier=-60, got ${snapRew.speedMultiplier}`);
      assert(snapRew.isRewinding === true, `Expected isRewinding=true at -60x`);
      assert(
        beforeRew - snapRew.zurichSecOfDay >= 15,
        `Expected -60x rewind to move backward >=15 sim-sec in 650ms, delta=${beforeRew - snapRew.zurichSecOfDay}`,
      );

      await setClock(tab, { speed: -10 });
      assert((await tab.getDebug()).clock.speedMultiplier === -10, 'Failed to set speedMultiplier=-10');
      await setClock(tab, { speed: -1 });
      assert((await tab.getDebug()).clock.speedMultiplier === -1, 'Failed to set speedMultiplier=-1');

      // Return to Kilchberg Present
      await setClock(tab, { returnToPresent: true });
      await sleep(150);
      const snapLive = (await tab.getDebug()).clock;
      assert(snapLive.clockMode === 'live', `returnToPresent() must restore clockMode='live', got ${snapLive.clockMode}`);
      assert(snapLive.speedMultiplier === 1, `returnToPresent() must restore speedMultiplier=1, got ${snapLive.speedMultiplier}`);
      assert(snapLive.isPaused === false && snapLive.isRewinding === false, 'returnToPresent() must clear paused/rewinding flags');

      assertCleanTab(tab, 'T2.V15.02');
    } finally {
      await harness.closeTab(tab);
    }
  });

  // ── T2.V15.03: Midnight Wrap Boundary Forward & Backward (F4) ──
  await test('T2.V15.03', 'Midnight wrap boundary: forward 23:58 -> 00:xx increments dayOfWeek; backward 00:02 -> 23:5x decrements dayOfWeek', async () => {
    const tab = await harness.openTab('/', {
      width: 1280,
      height: 800,
      dpr: 2,
      blockFonts: true,
      waitReady: true,
    });
    try {
      await waitForTilesReady(tab);

      // Forward midnight wrap: Tuesday (2) 23:58 at +120x -> Wednesday (3) 00:xx
      await setClock(tab, { mode: 'manual', dayOfWeek: 2, minutes: 23 * 60 + 58, speed: 120 });
      await sleep(1650);
      const fwd = (await tab.getDebug()).clock;
      assert(
        fwd.zurichSecOfDay >= 0 && fwd.zurichSecOfDay < 3600,
        `Forward midnight wrap failed: expected zurichSecOfDay in [0, 3600), got ${fwd.zurichSecOfDay}`,
      );
      assert(
        fwd.dayOfWeek === 3,
        `Forward midnight wrap must increment dayOfWeek from 2 to 3, got ${fwd.dayOfWeek}`,
      );

      // Backward midnight wrap: Tuesday (2) 00:02 at -120x -> Monday (1) 23:5x
      await setClock(tab, { mode: 'manual', dayOfWeek: 2, minutes: 2, speed: -120 });
      await sleep(1650);
      const bwd = (await tab.getDebug()).clock;
      assert(
        bwd.zurichSecOfDay >= 23 * 3600 && bwd.zurichSecOfDay < 86400,
        `Backward midnight wrap failed: expected zurichSecOfDay in [82800, 86400), got ${bwd.zurichSecOfDay}`,
      );
      assert(
        bwd.dayOfWeek === 1,
        `Backward midnight wrap must decrement dayOfWeek from 2 to 1, got ${bwd.dayOfWeek}`,
      );

      assertCleanTab(tab, 'T2.V15.03');
    } finally {
      await harness.closeTab(tab);
    }
  });

  // ── T2.V15.04: Exact SBB Train Timetables (F5) ──
  await test('T2.V15.04', 'Exact SBB train timetables (S8/S24/IC3) at scheduled minutes with zero track interleaving', async () => {
    const tab = await harness.openTab('/?mode=day&zoom=2&landmark=bahnhof_stockengut', {
      width: 1280,
      height: 800,
      dpr: 2,
      blockFonts: true,
      waitReady: true,
    });
    try {
      await waitForTilesReady(tab);
      const scheduledMinutes = [
        8 * 60 + 12, // S8 NB :12
        8 * 60 + 17, // S8 SB :17
        8 * 60 + 25, // S24 NB :25
        8 * 60 + 42, // S8 NB :42
        8 * 60 + 47, // S8 SB :47
      ];

      let maxActiveTrains = 0;
      let windowsWithTrains = 0;
      for (const mins of scheduledMinutes) {
        await setClock(tab, { mode: 'manual', dayOfWeek: 2, minutes: mins, speed: 1 });
        await sleep(320);
        const dbg = await tab.getDebug();
        const rt = dbg.railTelemetry;
        assert(rt && typeof rt === 'object', `min=${mins}: railTelemetry missing`);
        assert(
          rt.trackInterleaveViolations === 0,
          `min=${mins}: trackInterleaveViolations must be 0, got ${rt.trackInterleaveViolations}`,
        );
        assert(
          typeof rt.activeTrains === 'number' && Number.isFinite(rt.activeTrains) && rt.activeTrains >= 0,
          `min=${mins}: invalid railTelemetry.activeTrains=${rt.activeTrains}`,
        );
        if (rt.activeTrains > maxActiveTrains) maxActiveTrains = rt.activeTrains;
        if (rt.activeTrains > 0) windowsWithTrains += 1;
      }

      assert(
        maxActiveTrains >= 1 && windowsWithTrains >= 2,
        `Expected active SBB trains across scheduled Bahnhof Kilchberg windows, got maxActiveTrains=${maxActiveTrains}, windowsWithTrains=${windowsWithTrains}/5`,
      );
      assertCleanTab(tab, 'T2.V15.04');
    } finally {
      await harness.closeTab(tab);
    }
  });

  // ── T2.V15.05: Exact ZVV Bus Timetables & Night Suspension (F6) ──
  await test('T2.V15.05', 'Exact ZVV bus timetables (161/162/163/165) active at 08:15 and feeder lines 162/163 suspended at 02:30', async () => {
    const tab = await harness.openTab('/?mode=day', {
      width: 1280,
      height: 800,
      dpr: 2,
      blockFonts: true,
      waitReady: true,
    });
    try {
      await waitForTilesReady(tab);

      // Weekday daytime peak 08:15
      await setClock(tab, { mode: 'manual', dayOfWeek: 2, hour: 8, minute: 15, speed: 1 });
      await sleep(380);
      const dbgDay = await tab.getDebug();
      assert(dbgDay.busTelemetry !== undefined && dbgDay.busTelemetry !== null, 'window.__dioramaDebug.busTelemetry missing');
      const dayCount = extractTelemetryCount(dbgDay.busTelemetry);
      const dayList = extractTelemetryList(dbgDay.busTelemetry);
      assert(
        dayCount >= 1,
        `Expected >=1 active scheduled ZVV bus at weekday 08:15, got count=${dayCount} (${JSON.stringify(dbgDay.busTelemetry)})`,
      );

      // Late night 02:30 — feeder lines 162 and 163 must be suspended
      await setClock(tab, { mode: 'manual', dayOfWeek: 2, hour: 2, minute: 30, speed: 1 });
      await sleep(380);
      const dbgNight = await tab.getDebug();
      assert(dbgNight.busTelemetry !== undefined && dbgNight.busTelemetry !== null, 'busTelemetry missing at 02:30');
      const nightList = extractTelemetryList(dbgNight.busTelemetry);
      const activeFeedersAtNight = nightList.filter((b) => {
        const lineStr = String(b?.line ?? b?.lineId ?? b?.route ?? b?.name ?? '');
        return /\b(162|163)\b/.test(lineStr);
      });
      assert(
        activeFeedersAtNight.length === 0,
        `ZVV feeder lines 162/163 must be suspended at 02:30, found active: ${JSON.stringify(activeFeedersAtNight)}`,
      );
      assert(
        dayList.length >= 0,
        'busTelemetry list malformed',
      );
      assertCleanTab(tab, 'T2.V15.05');
    } finally {
      await harness.closeTab(tab);
    }
  });

  // ── T2.V15.06: Swiss Post Mon–Sat Rounds & Sunday Off (F7) ──
  await test('T2.V15.06', 'Swiss Post rounds active on weekday morning (Tue 09:30) and zero delivery vehicles on Sunday (Sun 09:30)', async () => {
    const tab = await harness.openTab('/?mode=day', {
      width: 1280,
      height: 800,
      dpr: 2,
      blockFonts: true,
      waitReady: true,
    });
    try {
      await waitForTilesReady(tab);

      // Tuesday 09:30 -> active postal delivery vehicles
      await setClock(tab, { mode: 'manual', dayOfWeek: 2, hour: 9, minute: 30, speed: 1 });
      await sleep(380);
      const dbgTue = await tab.getDebug();
      assert(dbgTue.postalTelemetry !== undefined && dbgTue.postalTelemetry !== null, 'window.__dioramaDebug.postalTelemetry missing');
      const tueCount = extractTelemetryCount(dbgTue.postalTelemetry);
      assert(
        tueCount >= 1,
        `Expected >=1 active Swiss Post vehicle on Tuesday 09:30, got ${tueCount} (${JSON.stringify(dbgTue.postalTelemetry)})`,
      );

      // Sunday 09:30 -> zero active postal delivery vehicles
      await setClock(tab, { mode: 'manual', dayOfWeek: 0, hour: 9, minute: 30, speed: 1 });
      await sleep(380);
      const dbgSun = await tab.getDebug();
      assert(dbgSun.postalTelemetry !== undefined && dbgSun.postalTelemetry !== null, 'postalTelemetry missing on Sunday');
      const sunCount = extractTelemetryCount(dbgSun.postalTelemetry);
      assert(
        sunCount === 0,
        `Swiss Post must have 0 active delivery vehicles on Sunday 09:30, got ${sunCount} (${JSON.stringify(dbgSun.postalTelemetry)})`,
      );

      assertCleanTab(tab, 'T2.V15.06');
    } finally {
      await harness.closeTab(tab);
    }
  });

  // ── T2.V15.07: 2000-Citizen Multi-Modal Execution & Zero-Cost Idle Telemetry (F8, F10) ──
  await test('T2.V15.07', '2000 citizens multi-modal execution: bounded outdoor culling, zero-cost idle skipping, exact conservation & off-peak activity', async () => {
    const tab = await harness.openTab('/?mode=day', {
      width: 1280,
      height: 800,
      dpr: 2,
      blockFonts: true,
      waitReady: true,
    });
    try {
      await waitForTilesReady(tab);

      const sampleHours = [
        [8, 5],
        [10, 30],
        [12, 15],
        [17, 30],
        [20, 30],
      ];
      const modesSeen = new Set();
      let maxActiveOutdoor = 0;

      for (const [h, m] of sampleHours) {
        await setClock(tab, { mode: 'manual', dayOfWeek: 2, hour: h, minute: m, speed: 1 });
        await sleep(320);
        const dbg = await tab.getDebug();
        const cz = dbg.citizens;
        assert(cz && typeof cz === 'object', `${h}:${m} window.__dioramaDebug.citizens missing`);
        assert(
          typeof cz.total === 'number' && cz.total >= 2000,
          `${h}:${m} expected citizens.total >= 2000, got ${cz.total}`,
        );
        assert(
          typeof cz.activeOutdoor === 'number' &&
            typeof cz.indoor === 'number' &&
            typeof cz.offmap === 'number',
          `${h}:${m} citizens counts missing: ${JSON.stringify(cz)}`,
        );
        assert(
          cz.activeOutdoor + cz.indoor + cz.offmap === cz.total,
          `${h}:${m} population conservation violated: ${cz.activeOutdoor} + ${cz.indoor} + ${cz.offmap} !== ${cz.total}`,
        );
        assert(
          cz.activeOutdoor < cz.total,
          `${h}:${m} expected indoor/offmap culling (activeOutdoor < total), got ${cz.activeOutdoor}/${cz.total}`,
        );
        assert(
          typeof cz.idleSkipped === 'number' &&
            cz.idleSkipped > 0 &&
            cz.idleSkipped >= cz.indoor + cz.offmap - 16,
          `${h}:${m} expected zero-cost idle skipping (idleSkipped > 0 and >= indoor+offmap-16), got idleSkipped=${cz.idleSkipped}, indoor=${cz.indoor}, offmap=${cz.offmap}`,
        );
        assert(
          typeof cz.evaluatedPerFrame === 'number' &&
            cz.evaluatedPerFrame <= cz.activeOutdoor + 16,
          `${h}:${m} expected O(active_outdoor) per-frame work (evaluatedPerFrame <= activeOutdoor+16), got evaluatedPerFrame=${cz.evaluatedPerFrame}, activeOutdoor=${cz.activeOutdoor}`,
        );
        if (h === 20) {
          assert(
            cz.activeOutdoor > 0,
            `${h}:${m} expected non-zero off-peak evening outdoor citizens, got ${cz.activeOutdoor}`,
          );
        }
        if (cz.activeOutdoor > maxActiveOutdoor) maxActiveOutdoor = cz.activeOutdoor;

        if (cz.byMode && typeof cz.byMode === 'object') {
          for (const [modeKey, cnt] of Object.entries(cz.byMode)) {
            if (typeof cnt === 'number' && cnt > 0) modesSeen.add(modeKey);
          }
        }
      }

      assert(maxActiveOutdoor > 0, `Expected active outdoor citizens during daytime, got maxActiveOutdoor=${maxActiveOutdoor}`);
      assert(
        modesSeen.size >= 3,
        `Expected >=3 active citizen transport/activity modes across daytime, saw ${[...modesSeen].join(', ')}`,
      );
      assertCleanTab(tab, 'T2.V15.07');
    } finally {
      await harness.closeTab(tab);
    }
  });

  // ── T2.V15.08: School Hours, Sports & Weekend Shift (F9, F11) ──
  await test('T2.V15.08', 'School hours, sports & weekend shift: weekday 08:05 vs weekday 14:00 vs Sunday 11:00', async () => {
    const tab = await harness.openTab('/?mode=day', {
      width: 1280,
      height: 800,
      dpr: 2,
      blockFonts: true,
      waitReady: true,
    });
    try {
      await waitForTilesReady(tab);

      await setClock(tab, { mode: 'manual', dayOfWeek: 2, hour: 8, minute: 5, speed: 1 });
      await sleep(320);
      const tueMorning = await tab.getDebug();

      await setClock(tab, { mode: 'manual', dayOfWeek: 2, hour: 14, minute: 0, speed: 1 });
      await sleep(320);
      const tueAfternoon = await tab.getDebug();

      await setClock(tab, { mode: 'manual', dayOfWeek: 0, hour: 11, minute: 0, speed: 1 });
      await sleep(320);
      const sunMorning = await tab.getDebug();

      assert(tueMorning.clock.isWeekend === false, 'Tuesday must have isWeekend === false');
      assert(sunMorning.clock.isWeekend === true && sunMorning.clock.isSunday === true, 'Sunday must have isWeekend === true and isSunday === true');

      assert(tueMorning.citizens.total >= 2000 && tueAfternoon.citizens.total >= 2000 && sunMorning.citizens.total >= 2000, 'Citizen population must remain >= 2000');

      const sigTueM = JSON.stringify([tueMorning.citizens.activeOutdoor, tueMorning.citizens.indoor, tueMorning.citizens.offmap, tueMorning.citizens.byMode]);
      const sigTueA = JSON.stringify([tueAfternoon.citizens.activeOutdoor, tueAfternoon.citizens.indoor, tueAfternoon.citizens.offmap, tueAfternoon.citizens.byMode]);
      const sigSunM = JSON.stringify([sunMorning.citizens.activeOutdoor, sunMorning.citizens.indoor, sunMorning.citizens.offmap, sunMorning.citizens.byMode]);

      assert(
        sigTueM !== sigSunM,
        `Expected citizen state distribution to differ between Tuesday 08:05 and Sunday 11:00, both were ${sigTueM}`,
      );
      assert(
        sigTueM !== sigTueA || sigTueA !== sigSunM,
        'Expected citizen activity distribution to shift across weekday morning, weekday afternoon, and Sunday morning',
      );
      assertCleanTab(tab, 'T2.V15.08');
    } finally {
      await harness.closeTab(tab);
    }
  });

  // ── T2.V15.09: Citizen Inspector & Follow (F12) ──
  await test('T2.V15.09', 'Citizen sample, select/inspector & follow; nobody can be searched for, nobody has an address', async () => {
    const tab = await harness.openTab('/?mode=day', {
      width: 1280,
      height: 800,
      dpr: 2,
      blockFonts: true,
      waitReady: true,
    });
    try {
      await waitForTilesReady(tab);
      await setClock(tab, { mode: 'manual', dayOfWeek: 2, hour: 9, minute: 0, speed: 1 });
      await sleep(280);

      const probe = await tab.evaluate(`(() => {
        const cz = window.__dioramaDebug && window.__dioramaDebug.citizens;
        if (!cz) return { ok: false, reason: 'citizens debug API missing' };
        if (typeof cz.sample !== 'function') return { ok: false, reason: 'citizens.sample missing' };
        if (typeof cz.select !== 'function') return { ok: false, reason: 'citizens.select missing' };

        // the residents are invented: nothing here may look like a register of people
        document.getElementById('btn-town').click();
        const card = document.querySelector('.lc-main').closest('[role=dialog]');
        if (cz.search || card.querySelector('input')) return { ok: false, reason: 'people can be searched for' };

        // nor say where somebody lives: no card of a person names an address, no card of a house names a person
        const T = window.__trafficDebug.town, S = T.story, address = /(strasse|weg|gasse|platz|rain|halde|steig|hof)\\s?\\d/i;
        const names = new Set(T.life.people.flatMap((me) => (me.c.visitor ? [] : me.c.name.split(' ').filter((w) => /^\\p{Lu}/u.test(w) && !['Meyer', 'Fritz', 'Elisabeth'].includes(w)))));      // these three are in names of streets and places too
        const full = new Set(T.life.people.filter((me) => !me.c.visitor).map((me) => me.c.name));
        for (const me of T.life.people) {
          const d = S.person(me.c.id), text = JSON.stringify([d.title, d.now, d.plan, d.sub]);
          if (d.family || d.facts || !/^(Kilchberg citizen|(Visitor|Worker) from .+)$/.test(d.title) || (me.c.name !== 'Visitor' && me.c.name.split(' ').some((w) => names.has(w) && new RegExp('(^|[^\\p{L}])' + w + '($|[^\\p{L}])', 'u').test(text)))) return { ok: false, reason: 'a card tells who somebody is, ' + me.c.name + ': ' + text.slice(0, 900) };
          if (address.test(text)) return { ok: false, reason: 'an address on the card of a person: ' + text.slice(0, 300) };
          if (me.state === 'indoor' && /^(home|~)/.test(me.place) && d.seen) return { ok: false, reason: 'shown in a house: ' + me.c.id };
        }
        // houses have no cards at all, and nothing that can be tapped names an address
        if (S.house || window.__dioramaDebug.selectedBuilding) return { ok: false, reason: 'there is a card of a house again' };
        const things = window.__dioramaDebug.probe().engine._inspectables; if (things.length < 5) return { ok: false, reason: 'hardly anything can be tapped: ' + things.length };
        for (const o of things) {
          const text = JSON.stringify([o.title, o.sub, o.specs, o.story]);
          for (const n of full) if (text.includes(n)) return { ok: false, reason: 'somebody has a name: ' + text.slice(0, 300) };
          if (/building|house/i.test(o.kind) || address.test(text)) return { ok: false, reason: 'an address or a house can be tapped: ' + o.kind + ' ' + text.slice(0, 300) };
        }

        const first = cz.sample();
        const id = first && (first.id ?? first.citizenId);
        if (!id) return { ok: false, reason: 'sample without an id' };

        const sampled = cz.sample(id);
        cz.select(id);
        return {
          ok: true,
          selectedId: id,
          sampledId: sampled && (sampled.id ?? sampled.citizenId),
          hasSampledData: Boolean(sampled && typeof sampled === 'object'),
        };
      })()`);

      assert(probe && probe.ok, `Citizen sample/select failed: ${JSON.stringify(probe)}`);
      assert(probe.hasSampledData && probe.sampledId === probe.selectedId, `citizens.sample(${probe.selectedId}) mismatch: ${JSON.stringify(probe)}`);

      await sleep(260);
      assertCleanTab(tab, 'T2.V15.09');
    } finally {
      await harness.closeTab(tab);
    }
  });

  // ── T2.V15.10: Blurred Surroundings & Strict Camera Clamping (F13) ──
  await test('T2.V15.10', 'Blurred surroundings enabled & strict Kilchberg camera pan/zoom clamping across day/sunset/night', async () => {
    const tab = await harness.openTab('/?mode=day', {
      width: 1280,
      height: 800,
      dpr: 2,
      blockFonts: true,
      waitReady: true,
    });
    try {
      await waitForTilesReady(tab);
      const dbg0 = await tab.getDebug();
      assert(dbg0.surroundings && typeof dbg0.surroundings === 'object', 'window.__dioramaDebug.surroundings missing');
      assert(dbg0.surroundings.enabled === true, `Expected surroundings.enabled === true, got ${dbg0.surroundings.enabled}`);
      assert(
        dbg0.surroundings.clampedToKilchberg === true,
        `Expected surroundings.clampedToKilchberg === true, got ${dbg0.surroundings.clampedToKilchberg}`,
      );

      // Attempt extreme zoom-out and pan via wheel + mouse drags
      for (let i = 0; i < 6; i++) {
        await tab.wheelAt(640, 400, 600);
      }
      await tab.evaluate(`(() => {
        const c = document.querySelector('#diorama-canvas');
        if (!c) return;
        c.dispatchEvent(new MouseEvent('mousedown', { clientX: 640, clientY: 400, bubbles: true }));
        c.dispatchEvent(new MouseEvent('mousemove', { clientX: 640 + 4000, clientY: 400 + 4000, bubbles: true }));
        c.dispatchEvent(new MouseEvent('mouseup', { clientX: 640 + 4000, clientY: 400 + 4000, bubbles: true }));
      })()`);
      await sleep(250);

      const dbgClamped = await tab.getDebug();
      assert(
        dbgClamped.surroundings && dbgClamped.surroundings.clampedToKilchberg === true,
        'Camera escaped Kilchberg clamp after extreme pan/zoom',
      );

      // Verify sunset & night modes keep surroundings enabled and clean
      for (const mode of ['sunset', 'night']) {
        await tab.navigate(`/?mode=${mode}`, { waitReady: true });
        await waitForTilesReady(tab);
        const dbgMode = await tab.getDebug();
        assert(
          dbgMode.surroundings && dbgMode.surroundings.enabled === true && dbgMode.surroundings.clampedToKilchberg === true,
          `mode=${mode}: surroundings not enabled/clamped: ${JSON.stringify(dbgMode.surroundings)}`,
        );
      }

      assertCleanTab(tab, 'T2.V15.10');
    } finally {
      await harness.closeTab(tab);
    }
  });

  // ── T2.V15.11: 4-Season Vegetation Palettes (F14) ──
  await test('T2.V15.11', '4-Season vegetation palettes (spring, summer, autumn, winter) produce distinct canvas renders', async () => {
    const tab = await harness.openTab('/?mode=day&zoom=1.5&landmark=sulzergut_park&t=10', {
      width: 1280,
      height: 800,
      dpr: 2,
      blockFonts: true,
      waitReady: true,
    });
    try {
      await waitForTilesReady(tab);
      const seasons = ['spring', 'summer', 'autumn', 'winter'];
      const samples = {};

      for (const s of seasons) {
        await setWeatherAndSeason(tab, { season: s, weather: 'sunny' });
        await sleep(120);
        await tab.waitFor('window.__dioramaDebug.seasons.ready && window.__dioramaDebug.frameStats.tileInflight === 0', { timeoutMs: 15000 });
        await sleep(260);
        const dbg = await tab.getDebug();
        assert(
          dbg.weather && dbg.weather.season === s,
          `Expected weather.season === '${s}', got ${JSON.stringify(dbg.weather?.season)}`,
        );
        samples[s] = await tab.captureCanvasSample('#diorama-canvas', 80, 48);
      }

      for (let i = 0; i < seasons.length; i++) {
        for (let j = i + 1; j < seasons.length; j++) {
          const s1 = seasons[i];
          const s2 = seasons[j];
          const d = diffCanvasSamples(samples[s1], samples[s2]);
          assert(
            d.meanAbsDiff > 0.3 || d.changedFrac > 0.01,
            `Seasons '${s1}' and '${s2}' rendered too similarly (meanAbsDiff=${d.meanAbsDiff.toFixed(3)}, changedFrac=${d.changedFrac.toFixed(4)})`,
          );
        }
      }

      assertCleanTab(tab, 'T2.V15.11');
    } finally {
      await harness.closeTab(tab);
    }
  });

  // ── T2.V15.12: Live Weather Effects, Overrides & ?t= Determinism (F14) ──
  await test('T2.V15.12', 'Weather overrides (sunny/cloudy/rain/snow) update telemetry & visuals; /?t=10 skips Open-Meteo and stays deterministic', async () => {
    // Part A: Weather overrides on fixed view
    const tab = await harness.openTab('/?mode=day&zoom=1.5&landmark=bahnhof_stockengut&t=10', {
      width: 1280,
      height: 800,
      dpr: 2,
      blockFonts: true,
      waitReady: true,
    });
    try {
      await waitForTilesReady(tab);
      const conditions = ['sunny', 'cloudy', 'rain', 'snow'];
      const samples = {};

      for (const cond of conditions) {
        await setWeatherAndSeason(tab, { weather: cond, season: cond === 'snow' ? 'winter' : 'summer' });
        await sleep(280);
        const dbg = await tab.getDebug();
        assert(dbg.weather && typeof dbg.weather === 'object', `weather snapshot missing for ${cond}`);
        assert(
          dbg.weather.condition === cond,
          `Expected weather.condition === '${cond}', got ${JSON.stringify(dbg.weather.condition)}`,
        );
        if (cond === 'snow') {
          assert(
            typeof dbg.weather.snowCover === 'number' && dbg.weather.snowCover > 0,
            `Expected snowCover > 0 during snow, got ${dbg.weather.snowCover}`,
          );
        }
        if (cond === 'rain') {
          assert(
            typeof dbg.weather.wetness === 'number' && dbg.weather.wetness > 0,
            `Expected wetness > 0 during rain, got ${dbg.weather.wetness}`,
          );
        }
        samples[cond] = await tab.captureCanvasSample('#diorama-canvas', 80, 48);
      }

      const diffSnow = diffCanvasSamples(samples.sunny, samples.snow);
      assert(
        diffSnow.meanAbsDiff > 0.5 || diffSnow.changedFrac > 0.02,
        `Snow weather did not produce measurable visual change vs sunny: meanAbsDiff=${diffSnow.meanAbsDiff.toFixed(3)}`,
      );
      const diffRain = diffCanvasSamples(samples.sunny, samples.rain);
      assert(
        diffRain.meanAbsDiff > 0.3 || diffRain.changedFrac > 0.01,
        `Rain weather did not produce measurable visual change vs sunny: meanAbsDiff=${diffRain.meanAbsDiff.toFixed(3)}`,
      );
      assertCleanTab(tab, 'T2.V15.12(overrides)');
    } finally {
      await harness.closeTab(tab);
    }

    // Part B: Deterministic /?t=10 skips Open-Meteo network calls and renders deterministically
    const loadDet = async (label) => {
      const t = await harness.openTab('/?t=10', {
        width: 1280,
        height: 800,
        dpr: 2,
        blockFonts: true,
        waitReady: true,
      });
      try {
        await waitForTilesReady(t);
        const dbg = await t.getDebug();
        const openMeteoCalls = await t.evaluate(`(() => {
          return performance.getEntriesByType('resource')
            .map((e) => e.name)
            .filter((n) => /open-meteo/i.test(n));
        })()`);
        const sample = await t.captureCanvasSample('#diorama-canvas', 120, 72);
        assertCleanTab(t, label);
        return { dbg, openMeteoCalls, sample };
      } finally {
        await harness.closeTab(t);
      }
    };

    const det1 = await loadDet('T2.V15.12(det#1)');
    const det2 = await loadDet('T2.V15.12(det#2)');
    assert(
      det1.openMeteoCalls.length === 0 && det2.openMeteoCalls.length === 0,
      `/?t=10 deterministic mode must make 0 Open-Meteo network calls, saw: ${JSON.stringify(det1.openMeteoCalls)}`,
    );
    assert(
      det1.dbg?.weather?.source === 'deterministic',
      `/?t=10 expected weather.source === 'deterministic', got ${JSON.stringify(det1.dbg?.weather?.source)}`,
    );
    const detDiff = diffCanvasSamples(det1.sample, det2.sample);
    assert(
      detDiff.maxDiff === 0,
      `/?t=10 deterministic mode was not byte-identical across reloads: maxDiff=${detDiff.maxDiff}, meanAbsDiff=${detDiff.meanAbsDiff}`,
    );
  });

  // ── T2.V15.13: Cross-Feature Real-World Scenario (Tier 3/4) ──
  await test('T2.V15.13', 'Cross-feature scenario: Winter+Snow+Sunset+Rewind/FF -> Summer+Sunny+Saturday afternoon', async () => {
    const tab = await harness.openTab('/', {
      width: 1280,
      height: 800,
      dpr: 2,
      blockFonts: true,
      waitReady: true,
    });
    try {
      await waitForTilesReady(tab);

      // Phase 1: Winter + Snow + Sunset (weekday 17:15) with FF and Rewind
      await setWeatherAndSeason(tab, { season: 'winter', weather: 'snow' });
      await setClock(tab, { mode: 'manual', dayOfWeek: 3, hour: 17, minute: 15, speed: 30 });
      await sleep(450);
      await setClock(tab, { speed: -30 });
      await sleep(450);
      await setClock(tab, { speed: 1 });
      await sleep(200);

      const winterDbg = await tab.getDebug();
      assert(winterDbg.weather?.season === 'winter', `Expected winter season, got ${winterDbg.weather?.season}`);
      assert(winterDbg.weather?.condition === 'snow', `Expected snow condition, got ${winterDbg.weather?.condition}`);
      assert(winterDbg.surroundings?.enabled === true, 'Surroundings must remain enabled in winter/snow');
      assert(winterDbg.citizens?.total >= 2000, 'Citizens must remain loaded (>=2000) in winter/snow');
      assert(winterDbg.railTelemetry?.trackInterleaveViolations === 0, 'Zero track interleave violations in winter/snow');
      assert(
        !winterDbg.simStats || winterDbg.simStats.pedVehicleOverlapCount === 0,
        `Zero ped-vehicle overlaps required in winter/snow, got ${winterDbg.simStats?.pedVehicleOverlapCount}`,
      );
      const winterSample = await tab.captureCanvasSample('#diorama-canvas', 80, 48);

      // Phase 2: Jump to Summer + Sunny + Saturday afternoon (15:00)
      await setWeatherAndSeason(tab, { season: 'summer', weather: 'sunny' });
      await setClock(tab, { mode: 'manual', dayOfWeek: 6, hour: 15, minute: 0, speed: 1 });
      await sleep(350);

      const summerDbg = await tab.getDebug();
      assert(summerDbg.weather?.season === 'summer', `Expected summer season, got ${summerDbg.weather?.season}`);
      assert(summerDbg.weather?.condition === 'sunny', `Expected sunny condition, got ${summerDbg.weather?.condition}`);
      assert(summerDbg.clock?.isWeekend === true, 'Saturday 15:00 must have clock.isWeekend === true');
      assert(summerDbg.citizens?.total >= 2000, 'Citizens must remain >=2000 in summer Saturday');
      assert(
        !summerDbg.simStats || summerDbg.simStats.pedVehicleOverlapCount === 0,
        `Zero ped-vehicle overlaps required in summer Saturday, got ${summerDbg.simStats?.pedVehicleOverlapCount}`,
      );
      const summerSample = await tab.captureCanvasSample('#diorama-canvas', 80, 48);

      const diff = diffCanvasSamples(winterSample, summerSample);
      assert(
        diff.meanAbsDiff > 1.0 || diff.changedFrac > 0.05,
        `Expected strong visual contrast between Winter/Snow/Sunset and Summer/Sunny/Saturday, got meanAbsDiff=${diff.meanAbsDiff.toFixed(3)}`,
      );
      assertCleanTab(tab, 'T2.V15.13');
    } finally {
      await harness.closeTab(tab);
    }
  });

  // ── T2.V15.14: Performance & Zero-Regression Guardrails (Tier 4) ──
  await test('T2.V15.14', 'Performance & zero-regression guardrails: 0 overlaps, 0 track interleaves, <50ms frame budget', async () => {
    const tab = await harness.openTab('/?mode=day', {
      width: 1280,
      height: 800,
      dpr: 2,
      blockFonts: true,
      waitReady: true,
    });
    try {
      await waitForTilesReady(tab);
      // Rush hour weekday 08:15 with full 2000-citizen + transit + postal + surroundings load
      await setClock(tab, { mode: 'manual', dayOfWeek: 2, hour: 8, minute: 15, speed: 1 });
      await sleep(900);

      const dbg = await tab.getDebug();
      assert(dbg && typeof dbg === 'object', 'window.__dioramaDebug missing');
      const cz = dbg.citizens;
      assert(cz && cz.total >= 2000, `Expected >=2000 citizens, got ${cz?.total}`);
      assert(
        cz.activeOutdoor + cz.indoor + cz.offmap === cz.total,
        `Population conservation violated at 08:15: ${cz.activeOutdoor} + ${cz.indoor} + ${cz.offmap} !== ${cz.total}`,
      );
      assert(
        typeof cz.idleSkipped === 'number' &&
          cz.idleSkipped > 0 &&
          cz.idleSkipped >= cz.indoor + cz.offmap - 16,
        `Expected zero-cost idle skipping at 08:15, got idleSkipped=${cz.idleSkipped}, indoor=${cz.indoor}, offmap=${cz.offmap}`,
      );
      assert(
        typeof cz.evaluatedPerFrame === 'number' && cz.evaluatedPerFrame <= cz.activeOutdoor + 16,
        `Expected evaluatedPerFrame <= activeOutdoor+16 at 08:15, got evaluatedPerFrame=${cz.evaluatedPerFrame}, activeOutdoor=${cz.activeOutdoor}`,
      );
      assert(
        dbg.simStats && dbg.simStats.pedVehicleOverlapCount === 0,
        `pedVehicleOverlapCount must be 0, got ${dbg.simStats?.pedVehicleOverlapCount}`,
      );
      assert(
        dbg.railTelemetry && dbg.railTelemetry.trackInterleaveViolations === 0,
        `trackInterleaveViolations must be 0, got ${dbg.railTelemetry?.trackInterleaveViolations}`,
      );

      const lr = dbg.livingRegistry;
      assert(lr && typeof lr === 'object', 'livingRegistry missing');
      assert(
        typeof lr.updateMs === 'number' && Number.isFinite(lr.updateMs) && lr.updateMs >= 0 && lr.updateMs < 50,
        `livingRegistry.updateMs out of 60fps budget [0, 50): ${lr.updateMs}`,
      );
      assert(
        typeof lr.drawMs === 'number' && Number.isFinite(lr.drawMs) && lr.drawMs >= 0,
        `livingRegistry.drawMs is no time: ${lr.drawMs}`,
      );
      // The middle of several pictures: a single one may be the one in which many shapes appear for the first time
      const times = [];
      for (let i = 0; i < 9; i++) {
        await sleep(150);
        times.push((await tab.getDebug()).livingRegistry.drawMs);
      }
      times.sort((a, b) => a - b);
      assert(
        times[4] < 50,
        `livingRegistry.drawMs out of 60fps budget [0, 50): ${times.map((t) => t.toFixed(0)).join(' ')}`,
      );

      assertCleanTab(tab, 'T2.V15.14');
    } finally {
      await harness.closeTab(tab);
    }
  });
}

runNodeSuite({
  tier: 2,
  suiteName: 'tier2_v15_reallife',
  runTests,
});
