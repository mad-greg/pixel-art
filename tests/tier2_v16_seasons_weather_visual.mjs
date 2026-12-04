#!/usr/bin/env node
/**
 * Tier 2 (4-Tier Opaque-Box E2E) — Kilchberg v16 Seasons & Weather Visual Perfection.
 *
 * Covers PROJECT.md Features F1–F7 across Tiers 1–4:
 *   T2.V16.01 (Tier 1) 4-season activation, telemetry & pairwise pixel distinctness
 *   T2.V16.02 (Tier 1) 5-weather activation, telemetry & pixel distinctness vs sunny
 *   T2.V16.03 (Tier 1) First-class Fog ('fog') telemetry & HUD button contract
 *   T2.V16.04 (Tier 2) Rapid 20-step season/weather switching & bounded tile cache
 *   T2.V16.05 (Tier 2) Multi-zoom visual integrity (Fit, 1.2x, 2.5x, 4.0x)
 *   T2.V16.06 (Tier 2) Guardrail #6: 0 createRadialGradient (static + runtime per-frame)
 *   T2.V16.07 (Tier 2) 60 fps performance budget under heavy weather (Snow, Rain, Fog)
 *   T2.V16.08 (Tier 3) Pairwise Season x Weather x Lighting Mode & diurnal ordering
 *   T2.V16.09 (Tier 3) Lighting-mode-aware snow contrast across Day, Sunset, Night
 *   T2.V16.10 (Tier 4) URL deep-linking (?season=, ?weather=, ?mode=, ?zoom=, ?cinema=1)
 *   T2.V16.11 (Tier 4) Interactive Weather HUD & Cinema mode UI journey
 *   T2.V16.12 (Tier 4) Deterministic /?t=10 default parity & zero external network calls
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  DOCS_DIR,
  assert,
  diffCanvasSamples,
  runNodeSuite,
  sleep,
} from './lib/cdp_harness.mjs';

function stripJsComments(code) {
  return code.replace(
    /'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,
    (m) => (m.startsWith('/') ? '' : m)
  );
}

function resetTabTelemetry(tab) {
  tab.consoleErrors.length = 0;
  tab.exceptions.length = 0;
  tab.localHttpErrors.length = 0;
  tab.localLoadFailures.length = 0;
  tab.responses.length = 0;
  tab.requestUrls.clear();
  tab.resetNetworkCounters();
}

function assertCleanTab(tab, label) {
  assert(
    tab.exceptions.length === 0,
    `${label}: uncaught page exception(s): ${tab.exceptions.slice(0, 3).join(' | ')}`
  );
  assert(
    tab.consoleErrors.length === 0,
    `${label}: console error(s): ${tab.consoleErrors.slice(0, 3).join(' | ')}`
  );
  assert(
    tab.localHttpErrors.length === 0,
    `${label}: local HTTP error(s): ${tab.localHttpErrors
      .slice(0, 3)
      .map((e) => `${e.status} ${e.url}`)
      .join(' | ')}`
  );
  assert(
    tab.localLoadFailures.length === 0,
    `${label}: local load failure(s): ${tab.localLoadFailures
      .slice(0, 3)
      .map((e) => `${e.errorText} ${e.url}`)
      .join(' | ')}`
  );
}

async function flushRafs(tab, count = 2) {
  await tab.evaluate(
    `(async () => {
      for (let i = 0; i < ${count}; i++) {
        await new Promise((r) => requestAnimationFrame(r));
      }
      return true;
    })()`
  );
}

async function waitForRenderReady(tab, { timeoutMs = 10000 } = {}) {
  const ok = await tab.waitFor(
    `(() => {
      const d = window.__dioramaDebug;
      if (!d) return false;
      if (d.seasons?.ready !== true) return false;
      if (d.waterMaskReady !== true) return false;
      if (d.frameStats?.tileInflight !== 0) return false;
      const z = typeof d.zoom === 'number' ? d.zoom : 0;
      if (z >= 0.5 && !(d.tilesLoaded > 0)) return false;
      return true;
    })()`,
    { timeoutMs, intervalMs: 60 }
  );
  await flushRafs(tab, 2);
  return Boolean(ok);
}

async function switchModeUi(tab, mode, { waitReady = true } = {}) {
  const current = await tab.evaluate(`window.__dioramaDebug?.mode`);
  if (current !== mode) {
    await tab.clickSelector(`#btn-mode-${mode}`);
    const switched = await tab.waitFor(
      `window.__dioramaDebug?.mode === ${JSON.stringify(mode)}`,
      { timeoutMs: 8000, intervalMs: 50 }
    );
    assert(switched, `Failed to switch lighting mode to "${mode}"`);
  }
  if (waitReady) {
    const readyOk = await waitForRenderReady(tab, { timeoutMs: 12000 });
    assert(readyOk === true, `Render-ready timed out after switching lighting mode to "${mode}"`);
  }
}

async function setSeasonAndWeather(tab, { season, weather } = {}) {
  const res = await tab.evaluate(`(() => {
    const d = window.__dioramaDebug;
    if (!d || !d.weather) return { ok: false };
    let seasonRet = null;
    let weatherRet = null;
    if (${JSON.stringify(season !== undefined)}) {
      const s = ${JSON.stringify(season ?? null)};
      seasonRet = d.weather.setSeasonOverride(s);
      if (d.clock && typeof d.clock.setSeasonOverride === 'function') {
        d.clock.setSeasonOverride(s === 'auto' ? null : s);
      }
    }
    if (${JSON.stringify(weather !== undefined)}) {
      const w = ${JSON.stringify(weather ?? null)};
      weatherRet = d.weather.setWeatherOverride(w);
    }
    return { ok: true, seasonRet, weatherRet };
  })()`);
  assert(res && res.ok, 'window.__dioramaDebug.weather must be available');
  const readyOk = await waitForRenderReady(tab, { timeoutMs: 12000 });
  assert(
    readyOk === true,
    `Render-ready timed out after setting season=${season ?? 'unchanged'}, weather=${weather ?? 'unchanged'}`
  );
  const dbg = await tab.getDebug();
  return { ...res, dbg };
}

async function runTests(harness, test) {
  // Reuse one warm deterministic tab across in-tab season/weather/zoom/mode/HUD tests
  // so masks & overview decode once instead of 8x (keeps total suite runtime well under 90s).
  const detTab = await harness.openTab(
    '/?mode=day&zoom=1.2&u=0.52&v=0.45&t=10&pins=0',
    { width: 800, height: 500, dpr: 1, loadTimeoutMs: 45000, readyTimeoutMs: 30000 }
  );
  try {
    await detTab.waitForCameraSettled();
    assert(
      (await waitForRenderReady(detTab, { timeoutMs: 15000 })) === true,
      'detTab initial render-ready timed out'
    );

    // ── T2.V16.01 (Tier 1): All 4 seasons activate & produce pairwise distinct renders ──
    await test(
      'T2.V16.01',
      'All 4 seasons activate via debug hooks and produce pairwise distinct renders',
      async () => {
        resetTabTelemetry(detTab);
        await switchModeUi(detTab, 'day');

        const seasons = ['spring', 'summer', 'autumn', 'winter'];
        const samples = {};

        for (const s of seasons) {
          const { dbg } = await setSeasonAndWeather(detTab, { season: s, weather: 'sunny' });
          assert(
            dbg?.seasons?.ready === true,
            `Season "${s}": expected seasons.ready === true, got ${dbg?.seasons?.ready}`
          );
          assert(
            dbg?.weather?.season === s,
            `Season "${s}": expected weather.season === "${s}", got "${dbg?.weather?.season}"`
          );
          const sample = await detTab.captureCanvasSample('#diorama-canvas', 80, 48);
          assert(sample && sample.meanLuma > 8, `Season "${s}": blank canvas sample`);
          samples[s] = sample;
        }

        for (let i = 0; i < seasons.length; i++) {
          for (let j = i + 1; j < seasons.length; j++) {
            const a = seasons[i];
            const b = seasons[j];
            const diff = diffCanvasSamples(samples[a], samples[b]);
            assert(
              diff.meanAbsDiff > 0.3 || diff.changedFrac > 0.01,
              `Seasons "${a}" vs "${b}" are not visually distinct ` +
                `(meanAbsDiff=${diff.meanAbsDiff.toFixed(3)}, changedFrac=${diff.changedFrac.toFixed(4)})`
            );
          }
        }
        assertCleanTab(detTab, 'T2.V16.01');
      }
    );

    // ── T2.V16.02 (Tier 1): All 5 weather conditions activate & produce distinct renders vs sunny ──
    await test(
      'T2.V16.02',
      'All 5 weather conditions activate, update telemetry, and differ from sunny',
      async () => {
        resetTabTelemetry(detTab);
        await switchModeUi(detTab, 'day');

        const weathers = ['sunny', 'cloudy', 'rain', 'snow', 'fog'];
        const samples = {};

        for (const w of weathers) {
          const { dbg } = await setSeasonAndWeather(detTab, { season: 'summer', weather: w });
          assert(
            dbg?.weather?.condition === w,
            `Weather "${w}": expected weather.condition === "${w}", got "${dbg?.weather?.condition}"`
          );
          if (w === 'snow') {
            assert(
              dbg.weather.snowCover > 0,
              `Weather "snow": expected snowCover > 0, got ${dbg.weather.snowCover}`
            );
          }
          if (w === 'rain') {
            assert(
              dbg.weather.wetness > 0,
              `Weather "rain": expected wetness > 0, got ${dbg.weather.wetness}`
            );
          }
          if (w === 'fog') {
            assert(
              dbg.weather.wmoCode === 45,
              `Weather "fog": expected wmoCode === 45, got ${dbg.weather.wmoCode}`
            );
          }
          const sample = await detTab.captureCanvasSample('#diorama-canvas', 80, 48);
          assert(sample && sample.meanLuma > 8, `Weather "${w}": blank canvas sample`);
          samples[w] = sample;
        }

        for (const w of ['cloudy', 'rain', 'snow', 'fog']) {
          const diff = diffCanvasSamples(samples.sunny, samples[w]);
          assert(
            diff.meanAbsDiff > 0.3 || diff.changedFrac > 0.01,
            `Weather "${w}" vs "sunny" is not visually distinct ` +
              `(meanAbsDiff=${diff.meanAbsDiff.toFixed(3)}, changedFrac=${diff.changedFrac.toFixed(4)})`
          );
        }
        assertCleanTab(detTab, 'T2.V16.02');
      }
    );

    // ── T2.V16.03 (Tier 1): First-class Fog ('fog') weather contract ──
    await test(
      'T2.V16.03',
      'First-class Fog contract: telemetry (wmoCode=45, visibilityM=350) & HUD button',
      async () => {
        resetTabTelemetry(detTab);
        await switchModeUi(detTab, 'day');

        const { weatherRet, dbg } = await setSeasonAndWeather(detTab, {
          season: 'autumn',
          weather: 'fog',
        });
        assert(
          weatherRet === 'fog',
          `setWeatherOverride('fog') must return "fog", got "${weatherRet}"`
        );
        assert(
          dbg?.weather?.condition === 'fog',
          `Expected weather.condition === "fog", got "${dbg?.weather?.condition}"`
        );
        assert(
          dbg?.weather?.wmoCode === 45,
          `Expected weather.wmoCode === 45, got ${dbg?.weather?.wmoCode}`
        );
        assert(
          dbg?.weather?.visibilityM === 350,
          `Expected weather.visibilityM === 350, got ${dbg?.weather?.visibilityM}`
        );

        const hasFogBtn = await detTab.evaluate(
          `Boolean(document.querySelector('#weather-override-panel [data-weather-override="fog"]'))`
        );
        assert(
          hasFogBtn,
          'Expected [data-weather-override="fog"] button inside #weather-override-panel'
        );

        // Downstream Fog consumers: audio, street_lighting, and lake leisure (summer+fog)
        const { dbg: summerFogDbg } = await setSeasonAndWeather(detTab, {
          season: 'summer',
          weather: 'fog',
        });
        assert(
          summerFogDbg?.audio?.weatherCondition === 'fog',
          `Expected audio.weatherCondition === "fog", got "${summerFogDbg?.audio?.weatherCondition}"`
        );
        assert(
          summerFogDbg?.streetLighting?.shadowIntensity === 0,
          `Expected streetLighting.shadowIntensity === 0 under fog, got ${summerFogDbg?.streetLighting?.shadowIntensity}`
        );
        assert(
          summerFogDbg?.vesselTelemetry?.activeSailboats === 0,
          `Expected vesselTelemetry.activeSailboats === 0 under summer fog, got ${summerFogDbg?.vesselTelemetry?.activeSailboats}`
        );
        assert(
          summerFogDbg?.vesselTelemetry?.activeSups === 0,
          `Expected vesselTelemetry.activeSups === 0 under explicit fog override, got ${summerFogDbg?.vesselTelemetry?.activeSups}`
        );
        assertCleanTab(detTab, 'T2.V16.03');
      }
    );

    // ── T2.V16.04 (Tier 2): Rapid season/weather switching (20 transitions) & bounded tile cache ──
    await test(
      'T2.V16.04',
      'Rapid 20-step season/weather switching produces zero errors and bounded tile cache',
      async () => {
        resetTabTelemetry(detTab);
        await switchModeUi(detTab, 'day');

        const seasons = ['spring', 'summer', 'autumn', 'winter'];
        const weathers = ['sunny', 'cloudy', 'rain', 'snow', 'fog'];

        for (let i = 0; i < 20; i++) {
          const s = seasons[i % seasons.length];
          const w = weathers[i % weathers.length];
          await detTab.evaluate(`(() => {
            const d = window.__dioramaDebug;
            d.weather.setSeasonOverride(${JSON.stringify(s)});
            if (d.clock?.setSeasonOverride) d.clock.setSeasonOverride(${JSON.stringify(s)});
            d.weather.setWeatherOverride(${JSON.stringify(w)});
          })()`);
        }

        assert(
          (await waitForRenderReady(detTab, { timeoutMs: 12000 })) === true,
          'Did not settle after 20 rapid switches'
        );
        const dbg = await detTab.getDebug();
        const cacheSize = dbg?.frameStats?.tileCacheSize ?? -1;
        assert(
          cacheSize >= 0 && cacheSize <= 128,
          `Expected bounded frameStats.tileCacheSize <= 128, got ${cacheSize}`
        );
        assertCleanTab(detTab, 'T2.V16.04');
      }
    );

    // ── T2.V16.05 (Tier 2): Multi-zoom visual integrity (Fit, 1.2x, 2.5x, 4.0x) ──
    await test(
      'T2.V16.05',
      'Multi-zoom visual integrity (Fit, 1.2x, 2.5x, 4.0x) under Winter+Snow & Autumn+Sunny',
      async () => {
        resetTabTelemetry(detTab);
        await switchModeUi(detTab, 'day', { waitReady: false });

        // detTab booted at /?mode=day&zoom=1.2&u=0.52&v=0.45&t=10&pins=0, so check 1.2x
        // first without a redundant reload, then Fit via HUD, 2.5x via URL, and 4.0x via HUD.
        const zoomSteps = [
          {
            name: '1.2x',
            url: '/?mode=day&zoom=1.2&u=0.52&v=0.45&t=10&pins=0',
            reuseIfClose: true,
            targetZoom: 1.2,
            isZoomed: true,
          },
          { name: 'Fit', selector: '#btn-zoom-fit', targetZoom: null, isZoomed: false },
          {
            name: '2.5x',
            url: '/?mode=day&zoom=2.5&u=0.52&v=0.45&t=10&pins=0',
            targetZoom: 2.5,
            isZoomed: true,
          },
          { name: '4.0x', selector: '#btn-zoom-4x', targetZoom: 4.0, isZoomed: true },
        ];
        const combos = [
          { label: 'Winter+Snow', season: 'winter', weather: 'snow' },
          { label: 'Autumn+Sunny', season: 'autumn', weather: 'sunny' },
        ];

        for (const z of zoomSteps) {
          if (z.url) {
            const curZoom = await detTab.evaluate('window.__dioramaDebug?.zoom ?? 0');
            if (!(z.reuseIfClose && Math.abs(curZoom - z.targetZoom) < 0.05)) {
              await detTab.navigate(z.url, {
                waitReady: true,
                loadTimeoutMs: 45000,
                readyTimeoutMs: 30000,
              });
            }
          } else {
            await detTab.clickSelector(z.selector);
          }
          await detTab.waitForCameraSettled();
          assert(
            (await waitForRenderReady(detTab, { timeoutMs: 12000 })) === true,
            `Zoom ${z.name}: failed render-ready gate`
          );

          for (const combo of combos) {
            const { dbg } = await setSeasonAndWeather(detTab, {
              season: combo.season,
              weather: combo.weather,
            });
            if (z.targetZoom === null) {
              assert(
                typeof dbg?.zoom === 'number' && dbg.zoom < 0.5,
                `${z.name} ${combo.label}: expected dbg.zoom < 0.5, got ${dbg?.zoom}`
              );
            } else {
              assert(
                Math.abs((dbg?.zoom ?? 0) - z.targetZoom) < 0.15,
                `${z.name} ${combo.label}: expected dbg.zoom ~ ${z.targetZoom}, got ${dbg?.zoom}`
              );
            }
            assert(
              dbg?.frameStats?.tileInflight === 0,
              `${z.name} ${combo.label}: expected tileInflight === 0, got ${dbg?.frameStats?.tileInflight}`
            );
            if (z.isZoomed) {
              assert(
                (dbg?.tilesLoaded ?? 0) > 0,
                `${z.name} ${combo.label}: expected tilesLoaded > 0, got ${dbg?.tilesLoaded}`
              );
            }
            const sample = await detTab.captureCanvasSample('#diorama-canvas', 64, 36);
            assert(
              sample && sample.meanLuma > 8,
              `${z.name} ${combo.label}: blank render (meanLuma=${sample?.meanLuma})`
            );
          }
        }
        assertCleanTab(detTab, 'T2.V16.05');
      }
    );

    // ── T2.V16.08 (Tier 3): Pairwise Season x Weather x Lighting Mode & diurnal ordering ──
    await test(
      'T2.V16.08',
      'Pairwise Season x Weather x Lighting Mode luminance bounds, distinctness & Day > Sunset > Night',
      async () => {
        resetTabTelemetry(detTab);
        await detTab.clickSelector('#btn-zoom-1x');
        await detTab.waitForCameraSettled();

        const combos = [
          { key: 'Winter+Snow+Day', mode: 'day', season: 'winter', weather: 'snow' },
          { key: 'Spring+Rain+Day', mode: 'day', season: 'spring', weather: 'rain' },
          { key: 'Summer+Cloudy+Day', mode: 'day', season: 'summer', weather: 'cloudy' },
          { key: 'Winter+Snow+Sunset', mode: 'sunset', season: 'winter', weather: 'snow' },
          { key: 'Autumn+Sunny+Sunset', mode: 'sunset', season: 'autumn', weather: 'sunny' },
          { key: 'Autumn+Fog+Sunset', mode: 'sunset', season: 'autumn', weather: 'fog' },
          { key: 'Winter+Snow+Night', mode: 'night', season: 'winter', weather: 'snow' },
          { key: 'Autumn+Snow+Night', mode: 'night', season: 'autumn', weather: 'snow' },
        ];

        const samples = {};
        for (const c of combos) {
          await switchModeUi(detTab, c.mode, { waitReady: false });
          const { dbg } = await setSeasonAndWeather(detTab, { season: c.season, weather: c.weather });
          assert(
            dbg?.weather?.season === c.season && dbg?.weather?.condition === c.weather,
            `${c.key}: expected season="${c.season}" & condition="${c.weather}", ` +
              `got "${dbg?.weather?.season}"/"${dbg?.weather?.condition}"`
          );
          const sample = await detTab.captureCanvasSample('#diorama-canvas', 80, 48);
          assert(sample, `${c.key}: missing canvas sample`);
          assert(
            sample.meanLuma >= 8 && sample.meanLuma <= 245,
            `${c.key}: luminance out of readable bounds [8, 245], got ${sample.meanLuma.toFixed(2)}`
          );
          samples[c.key] = sample;
        }

        const lumaDay = samples['Winter+Snow+Day'].meanLuma;
        const lumaSunset = samples['Winter+Snow+Sunset'].meanLuma;
        const lumaNight = samples['Winter+Snow+Night'].meanLuma;
        assert(
          lumaDay > lumaSunset && lumaSunset > lumaNight,
          `Expected Day > Sunset > Night luminance under Winter+Snow, ` +
            `got Day=${lumaDay.toFixed(2)}, Sunset=${lumaSunset.toFixed(2)}, Night=${lumaNight.toFixed(2)}`
        );

        const pairs = [
          ['Spring+Rain+Day', 'Summer+Cloudy+Day'],
          ['Winter+Snow+Sunset', 'Autumn+Fog+Sunset'],
          ['Autumn+Fog+Sunset', 'Autumn+Sunny+Sunset'],
          ['Winter+Snow+Night', 'Winter+Snow+Sunset'],
          ['Winter+Snow+Day', 'Spring+Rain+Day'],
        ];
        for (const [a, b] of pairs) {
          const diff = diffCanvasSamples(samples[a], samples[b]);
          assert(
            diff.meanAbsDiff > 0.3 || diff.changedFrac > 0.01,
            `${a} vs ${b} not visually distinct (meanAbsDiff=${diff.meanAbsDiff.toFixed(3)})`
          );
        }
        assertCleanTab(detTab, 'T2.V16.08');
      }
    );

    // ── T2.V16.09 (Tier 3): Lighting-mode-aware snow contrast across Day, Sunset, Night ──
    await test(
      'T2.V16.09',
      'Winter+Snow vs Summer+Sunny is measurably distinct in Day, Sunset, and Night',
      async () => {
        resetTabTelemetry(detTab);
        await detTab.clickSelector('#btn-zoom-1x');
        await detTab.waitForCameraSettled();

        for (const mode of ['night', 'sunset', 'day']) {
          await switchModeUi(detTab, mode, { waitReady: false });

          await setSeasonAndWeather(detTab, { season: 'summer', weather: 'sunny' });
          const sunnySample = await detTab.captureCanvasSample('#diorama-canvas', 80, 48);

          await setSeasonAndWeather(detTab, { season: 'winter', weather: 'snow' });
          const snowSample = await detTab.captureCanvasSample('#diorama-canvas', 80, 48);

          assert(
            snowSample && snowSample.meanLuma >= 8 && snowSample.meanLuma <= 245,
            `Mode "${mode}" Winter+Snow luminance out of [8, 245]: ${snowSample?.meanLuma?.toFixed(2)}`
          );

          const diff = diffCanvasSamples(sunnySample, snowSample);
          assert(
            diff.meanAbsDiff > 0.5 || diff.changedFrac > 0.02,
            `Mode "${mode}": Winter+Snow vs Summer+Sunny is not measurably distinct ` +
              `(meanAbsDiff=${diff.meanAbsDiff.toFixed(3)}, changedFrac=${diff.changedFrac.toFixed(4)})`
          );
        }
        assertCleanTab(detTab, 'T2.V16.09');
      }
    );

    // ── T2.V16.11 (Tier 4): Interactive UI Weather HUD & Cinema mode journey ──
    await test(
      'T2.V16.11',
      'Interactive Weather HUD override panel & Cinema mode toggle/exit journey',
      async () => {
        resetTabTelemetry(detTab);
        await switchModeUi(detTab, 'day');
        await setSeasonAndWeather(detTab, { season: 'summer', weather: 'sunny' });

        await detTab.clickSelector('#weather-pill-toggle');
        await sleep(120);

        const panelState = await detTab.evaluate(`(() => {
          const btn = document.getElementById('weather-pill-toggle');
          const panel = document.getElementById('weather-override-panel');
          return {
            expanded: btn?.getAttribute('aria-expanded'),
            hidden: panel?.classList.contains('hidden'),
          };
        })()`);
        assert(
          panelState.expanded === 'true' && panelState.hidden === false,
          `Weather override panel did not open: ${JSON.stringify(panelState)}`
        );

        await detTab.clickSelector('#weather-override-panel [data-season-override="winter"]');
        await detTab.clickSelector('#weather-override-panel [data-weather-override="snow"]');
        assert(
          (await waitForRenderReady(detTab, { timeoutMs: 12000 })) === true,
          'T2.V16.11: render-ready timed out after HUD override click'
        );

        const hudState = await detTab.evaluate(`(() => ({
          seasonLabel: document.getElementById('weather-season-label')?.textContent?.trim(),
          condLabel: document.getElementById('weather-cond-label')?.textContent?.trim(),
        }))()`);
        const dbg = await detTab.getDebug();

        assert(
          hudState.seasonLabel === 'Winter',
          `Expected #weather-season-label === "Winter", got "${hudState.seasonLabel}"`
        );
        assert(
          hudState.condLabel === 'Snow',
          `Expected #weather-cond-label === "Snow", got "${hudState.condLabel}"`
        );
        assert(
          dbg?.weather?.season === 'winter' && dbg?.weather?.condition === 'snow',
          `Expected telemetry winter/snow, got ${dbg?.weather?.season}/${dbg?.weather?.condition}`
        );

        // Share permalink must preserve active season & weather overrides
        await detTab.clickSelector('#btn-share');
        await sleep(80);
        const sharedParams = await detTab.evaluate(`(() => {
          const sp = new URLSearchParams(window.location.search);
          return { season: sp.get('season'), weather: sp.get('weather') };
        })()`);
        assert(
          sharedParams.season === 'winter' && sharedParams.weather === 'snow',
          `Expected #btn-share permalink to include season=winter&weather=snow, got ${JSON.stringify(sharedParams)}`
        );

        // Enter Cinema Mode from Fit zoom and verify scale is clamped >= new fitScale
        await detTab.clickSelector('#btn-zoom-fit');
        await detTab.waitForCameraSettled();
        const preCinemaScale = await detTab.evaluate(`window.__dioramaDebug?.scale ?? 0`);

        await detTab.clickSelector('#btn-cinema');
        await sleep(120);
        await flushRafs(detTab, 2);
        const cinemaCheck = await detTab.evaluate(`(() => {
          const c = document.getElementById('diorama-canvas');
          const d = window.__dioramaDebug;
          const dpr = d?.dpr || 1;
          const pad = 20 * dpr;
          const fitScale = Math.min((c.width - pad * 2) / 27971, (c.height - pad * 2) / 12294) / dpr;
          return {
            inCinema: document.body.classList.contains('cinema-mode'),
            scale: d?.scale ?? 0,
            fitScale,
          };
        })()`);
        assert(cinemaCheck.inCinema === true, 'Clicking #btn-cinema did not activate body.cinema-mode');
        assert(
          cinemaCheck.scale >= cinemaCheck.fitScale - 1e-4 && cinemaCheck.scale > preCinemaScale,
          `Cinema Mode from Fit zoom left scale under-scaled: scale=${cinemaCheck.scale.toFixed(5)}, ` +
            `fitScale=${cinemaCheck.fitScale.toFixed(5)}, preCinemaScale=${preCinemaScale.toFixed(5)}`
        );

        await detTab.clickSelector('#btn-exit-cinema');
        await sleep(120);
        const outCinema = await detTab.evaluate(`document.body.classList.contains('cinema-mode')`);
        assert(outCinema === false, 'Clicking #btn-exit-cinema did not exit body.cinema-mode');

        assertCleanTab(detTab, 'T2.V16.11');
      }
    );
  } finally {
    await harness.closeTab(detTab);
  }

  // Shared live (non-?t=) tab for Guardrail #6 runtime radial-gradient audit & 60 fps budget
  const liveTab = await harness.openTab('/?mode=day&zoom=1.5&u=0.52&v=0.45&pins=0', {
    width: 800,
    height: 500,
    dpr: 1,
    loadTimeoutMs: 45000,
    readyTimeoutMs: 30000,
  });
  try {
    await liveTab.waitForCameraSettled();
    assert(
      (await waitForRenderReady(liveTab, { timeoutMs: 15000 })) === true,
      'liveTab initial render-ready timed out'
    );

    // ── T2.V16.06 (Tier 2): Guardrail #6 — zero createRadialGradient (static + runtime per-frame) ──
    await test(
      'T2.V16.06',
      'Guardrail #6: zero createRadialGradient in weather plugin (static + runtime per-frame)',
      async () => {
        resetTabTelemetry(liveTab);

        const weatherPluginPath = path.join(DOCS_DIR, 'js', 'living', 'plugins', 'weather.js');
        const rawSrc = fs.readFileSync(weatherPluginPath, 'utf8');
        const src = stripJsComments(rawSrc);
        const staticMatches = src.match(/createRadialGradient\s*\(/g) || [];
        const drawIdx = src.indexOf('draw(');
        const drawSlice = drawIdx >= 0 ? src.slice(drawIdx) : '';
        const drawMatches = drawSlice.match(/createRadialGradient\s*\(/g) || [];

        const weathers = ['sunny', 'cloudy', 'rain', 'snow', 'fog'];
        // Warmup pass so any one-time sprite caches are populated before per-frame counting
        for (const w of weathers) {
          await setSeasonAndWeather(liveTab, { season: 'winter', weather: w });
          await flushRafs(liveTab, 1);
        }

        await liveTab.evaluate(`(() => {
          const orig = CanvasRenderingContext2D.prototype.createRadialGradient;
          window.__origCreateRadialGradient = orig;
          window.__radialGradientCalls = 0;
          CanvasRenderingContext2D.prototype.createRadialGradient = function (...args) {
            window.__radialGradientCalls++;
            return orig.apply(this, args);
          };
        })()`);

        const runtimeCallsByWeather = {};
        try {
          for (const w of weathers) {
            await setSeasonAndWeather(liveTab, { season: 'winter', weather: w });
            await liveTab.evaluate('window.__radialGradientCalls = 0;');
            await flushRafs(liveTab, 3);
            runtimeCallsByWeather[w] = await liveTab.evaluate('window.__radialGradientCalls');
          }
        } finally {
          await liveTab.evaluate(`(() => {
            if (window.__origCreateRadialGradient) {
              CanvasRenderingContext2D.prototype.createRadialGradient = window.__origCreateRadialGradient;
              delete window.__origCreateRadialGradient;
            }
          })()`);
        }

        assertCleanTab(liveTab, 'T2.V16.06');

        const totalRuntimeCalls = Object.values(runtimeCallsByWeather).reduce((a, b) => a + b, 0);
        assert(
          drawMatches.length === 0 && staticMatches.length === 0 && totalRuntimeCalls === 0,
          `Guardrail #6 violation: static weather.js createRadialGradient=${staticMatches.length} ` +
            `(in draw=${drawMatches.length}), runtime per-frame calls=${JSON.stringify(runtimeCallsByWeather)}`
        );
      }
    );

    // ── T2.V16.07 (Tier 2): 60 fps performance budget under heavy weather (Snow, Rain, Fog) ──
    await test(
      'T2.V16.07',
      '60 fps performance budget (updateMs < 50, drawMs < 50, rafActive) under Snow, Rain, Fog',
      async () => {
        resetTabTelemetry(liveTab);

        for (const w of ['snow', 'rain', 'fog']) {
          await setSeasonAndWeather(liveTab, { season: 'winter', weather: w });
          await sleep(250);
          const dbg = await liveTab.getDebug();
          const updateMs = dbg?.engineStats?.updateMs;
          const drawMs = dbg?.engineStats?.drawMs;
          const rafActive = dbg?.frameStats?.rafActive;

          assert(
            dbg?.weather?.condition === w,
            `Heavy weather "${w}": expected weather.condition === "${w}", got "${dbg?.weather?.condition}"`
          );
          assert(
            rafActive === true,
            `Heavy weather "${w}": expected frameStats.rafActive === true, got ${rafActive}`
          );
          assert(
            typeof updateMs === 'number' && updateMs < 50,
            `Heavy weather "${w}": expected engineStats.updateMs < 50ms, got ${updateMs}`
          );
          assert(
            typeof drawMs === 'number' && drawMs < 50,
            `Heavy weather "${w}": expected engineStats.drawMs < 50ms, got ${drawMs}`
          );
        }
        assertCleanTab(liveTab, 'T2.V16.07');
      }
    );
  } finally {
    await harness.closeTab(liveTab);
  }

  // ── T2.V16.10 (Tier 4): URL parameter deep-linking (?season=, ?weather=, ?mode=, ?zoom=, ?cinema=1) ──
  await test(
    'T2.V16.10',
    'URL deep-linking applies ?season=, ?weather=, ?mode=, ?zoom=, and ?cinema=1 at boot',
    async () => {
      const cases = [
        {
          url: '/?season=autumn&weather=fog&mode=sunset&zoom=1.2&t=10&pins=0&cinema=1',
          season: 'autumn',
          weather: 'fog',
          mode: 'sunset',
          zoom: 1.2,
          cinema: true,
        },
        {
          url: '/?season=winter&weather=snow&mode=night&zoom=2.5&t=10',
          season: 'winter',
          weather: 'snow',
          mode: 'night',
          zoom: 2.5,
          cinema: false,
        },
      ];

      const tab = await harness.openTab(cases[0].url, {
        width: 800,
        height: 500,
        dpr: 1,
        loadTimeoutMs: 45000,
        readyTimeoutMs: 30000,
      });
      try {
        for (let i = 0; i < cases.length; i++) {
          const c = cases[i];
          if (i > 0) {
            resetTabTelemetry(tab);
            await tab.navigate(c.url, {
              waitReady: true,
              loadTimeoutMs: 45000,
              readyTimeoutMs: 30000,
            });
          }
          await tab.waitForCameraSettled();
          assert(
            (await waitForRenderReady(tab, { timeoutMs: 12000 })) === true,
            `${c.url}: render-ready failed`
          );
          const dbg = await tab.getDebug();
          const hasCinema = await tab.evaluate(`document.body.classList.contains('cinema-mode')`);

          assert(
            dbg?.mode === c.mode,
            `${c.url}: expected mode="${c.mode}", got "${dbg?.mode}"`
          );
          assert(
            dbg?.weather?.season === c.season,
            `${c.url}: expected weather.season="${c.season}", got "${dbg?.weather?.season}"`
          );
          assert(
            dbg?.weather?.condition === c.weather,
            `${c.url}: expected weather.condition="${c.weather}", got "${dbg?.weather?.condition}"`
          );
          assert(
            Math.abs((dbg?.zoom ?? 0) - c.zoom) < 0.15,
            `${c.url}: expected zoom~${c.zoom}, got ${dbg?.zoom}`
          );
          assert(
            hasCinema === c.cinema,
            `${c.url}: expected cinema-mode=${c.cinema}, got ${hasCinema}`
          );
          assertCleanTab(tab, `T2.V16.10 (${c.url})`);
        }
      } finally {
        await harness.closeTab(tab);
      }
    }
  );

  // ── T2.V16.12 (Tier 4): Deterministic /?t=10 default parity & zero external network calls ──
  await test(
    'T2.V16.12',
    'Deterministic /?t=10 default parity (day/summer/sunny, 0 external calls, maxDiff === 0)',
    async () => {
      async function captureDetTab(label) {
        const tab = await harness.openTab('/?t=10', {
          width: 800,
          height: 500,
          dpr: 1,
          loadTimeoutMs: 45000,
          readyTimeoutMs: 30000,
        });
        try {
          await tab.waitForCameraSettled();
          assert(
            (await waitForRenderReady(tab, { timeoutMs: 12000 })) === true,
            `${label}: render-ready failed`
          );
          const dbg = await tab.getDebug();
          const sample = await tab.captureCanvasSample('#diorama-canvas', 120, 72);
          const perfResources = await tab.evaluate(
            `performance.getEntriesByType('resource').map((r) => r.name)`
          );
          const isIgnoredExternal = (u) =>
            u.startsWith(tab.baseUrl) ||
            u.startsWith('data:') ||
            /fonts\.(googleapis|gstatic)\.com/i.test(u);
          const externalUrls = [
            ...perfResources.filter((u) => !isIgnoredExternal(u)),
            ...tab.responses.filter((r) => !r.isLocal && !isIgnoredExternal(r.url)).map((r) => r.url),
            ...[...tab.requestUrls.values()].filter((u) => !isIgnoredExternal(u)),
          ];
          assertCleanTab(tab, label);
          return { dbg, sample, externalUrls };
        } finally {
          await harness.closeTab(tab);
        }
      }

      const [r1, r2] = await Promise.all([
        captureDetTab('T2.V16.12-tab1'),
        captureDetTab('T2.V16.12-tab2'),
      ]);

      for (const [idx, r] of [r1, r2].entries()) {
        assert(
          r.dbg?.mode === 'day',
          `Tab ${idx + 1}: expected mode="day", got "${r.dbg?.mode}"`
        );
        assert(
          r.dbg?.weather?.season === 'summer',
          `Tab ${idx + 1}: expected season="summer", got "${r.dbg?.weather?.season}"`
        );
        assert(
          r.dbg?.weather?.condition === 'sunny',
          `Tab ${idx + 1}: expected condition="sunny", got "${r.dbg?.weather?.condition}"`
        );
        assert(
          r.dbg?.weather?.source === 'deterministic',
          `Tab ${idx + 1}: expected weather.source="deterministic", got "${r.dbg?.weather?.source}"`
        );
        assert(
          r.externalUrls.length === 0,
          `Tab ${idx + 1}: unexpected external network call(s): ${r.externalUrls.slice(0, 3).join(', ')}`
        );
      }

      const diff = diffCanvasSamples(r1.sample, r2.sample);
      assert(
        diff.maxDiff === 0,
        `Deterministic /?t=10 parity violated: maxDiff=${diff.maxDiff}, meanAbsDiff=${diff.meanAbsDiff.toFixed(4)}`
      );
    }
  );
}

runNodeSuite({
  tier: 2,
  suiteName: 'tier2_v16_seasons_weather_visual',
  runTests,
});
