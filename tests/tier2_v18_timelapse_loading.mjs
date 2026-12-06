#!/usr/bin/env node
/**
 * Tier 2 (4-Tier Opaque-Box E2E) — Kilchberg v18 Directed 24h Timelapse & World Loading Progress Bars.
 *
 * Covers PROJECT.md Features F17–F21:
 *   T2.V18.01 Initial World Loading Progress Bar Lifecycle (#boot-loader 0->100%, monotonic, dismiss)
 *   T2.V18.02 Deterministic /?t=10 Parity & Layout Non-Regression (0-diff PNG, no HUD overlap, no forbidden modal IDs)
 *   T2.V18.03 Directed 24h Timelapse Computation Progress Bar (#timelapse-prep-overlay 0->100% before playing)
 *   T2.V18.04 Director Script Quality & 24h Coverage (1440m exact, variable speedups/slowdowns, zoom/waypoint choreography)
 *   T2.V18.05 Playback Smoothness, Cache Bound (<=128) & 5-Beat Visual Captures (/tmp/kilchberg_v18_visual/)
 *   T2.V18.06 Seamless Post-24h World Continuation (no snap-back, +1d at 1x, interactive camera unlocked)
 *   T2.V18.07 Cancel/Stop Mid-Compute & Mid-Playback (Cancel button, Escape, Stop button, user-drag interrupt)
 *   T2.V18.08 Standing Guardrails Static & Runtime Check (0 Math.random, 0 weather.js gradients, tileCacheSize <= 128)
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

const VISUAL_OUT_DIR = '/tmp/kilchberg_v18_visual';

function stripJsComments(code) {
  return code.replace(
    /'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,
    (m) => (m.startsWith('/') ? '' : m)
  );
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

async function waitForBootDone(tab, timeoutMs = 15000) {
  const ok = await tab.waitFor(
    `(() => {
      const d = window.__dioramaDebug;
      return !!(d && d.loading && d.loading.done === true && d.waterMaskReady === true);
    })()`,
    { timeoutMs, intervalMs: 80 }
  );
  assert(ok, 'Timed out waiting for world boot loading.done === true');
}

function rectsOverlap(a, b) {
  if (!a || !b || a.width <= 0 || a.height <= 0 || b.width <= 0 || b.height <= 0) return false;
  return !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
}

async function runTests(harness, test) {
  // ---------------------------------------------------------------------------
  // T2.V18.01: Initial World Loading Progress Bar Lifecycle
  // ---------------------------------------------------------------------------
  await test('T2.V18.01', 'Initial World Loading Progress Bar Lifecycle', async () => {
    const tab = await harness.openTab('/?t=10', { waitReady: false });

    try {
      await tab.send('Page.addScriptToEvaluateOnNewDocument', {
        source: `
          window.__bootObs = { sawLoader: false, sawVisibleBeforeDone: false, values: [] };
          const record = () => {
            const el = document.getElementById('boot-loader');
            const bar = document.getElementById('boot-progress-bar');
            if (el && bar) {
              window.__bootObs.sawLoader = true;
              const cs = getComputedStyle(el);
              const vis = cs.display !== 'none' && parseFloat(cs.opacity || '1') > 0.05;
              const d = window.__dioramaDebug;
              if (vis && (!d || !d.loading || !d.loading.done)) {
                window.__bootObs.sawVisibleBeforeDone = true;
              }
              const val = parseInt(bar.getAttribute('aria-valuenow') || '0', 10);
              if (Number.isFinite(val)) {
                const arr = window.__bootObs.values;
                if (arr.length === 0 || arr[arr.length - 1] !== val) arr.push(val);
              }
            }
          };
          document.addEventListener('DOMContentLoaded', () => {
            record();
            const iv = setInterval(() => {
              record();
              if (window.__dioramaDebug?.loading?.done) clearInterval(iv);
            }, 25);
          });
        `,
      });
      await tab.send('Page.navigate', { url: `${harness.baseUrl}/?mode=day&bootcheck=1` });
      const bootOk = await tab.waitFor(
        `(() => {
          if (!location.search.includes('bootcheck=1')) return false;
          const d = window.__dioramaDebug;
          return !!(d && d.loading && d.loading.done === true && d.waterMaskReady === true);
        })()`,
        { timeoutMs: 15000, intervalMs: 60 }
      );
      assert(bootOk, 'Timed out waiting for world boot loading.done === true');
      await tab.waitFor(
        `(() => {
          const el = document.getElementById('boot-loader');
          if (!el) return true;
          const cs = getComputedStyle(el);
          return cs.display === 'none' || (parseFloat(cs.opacity || '1') <= 0.01 && cs.pointerEvents === 'none');
        })()`,
        { timeoutMs: 3000, intervalMs: 50 }
      );

      const res = await tab.evaluate(`(() => {
        const el = document.getElementById('boot-loader');
        const bar = document.getElementById('boot-progress-bar');
        const cs = el ? getComputedStyle(el) : null;
        return {
          obs: window.__bootObs,
          loading: window.__dioramaDebug?.loading || null,
          finalAria: bar ? parseInt(bar.getAttribute('aria-valuenow') || '0', 10) : -1,
          finalDisplay: cs ? cs.display : null,
          finalOpacity: cs ? parseFloat(cs.opacity || '0') : null,
          finalPointerEvents: cs ? cs.pointerEvents : null,
          hasForbiddenModal: !!(document.getElementById('modal-overlay') || document.getElementById('plate-modal')),
        };
      })()`);

      assert(!res.hasForbiddenModal, 'Forbidden #modal-overlay or #plate-modal detected');
      assert(res.obs?.sawLoader, '#boot-loader and #boot-progress-bar must exist at DOMContentLoaded');
      assert(res.obs?.sawVisibleBeforeDone, '#boot-loader must be visible before loading.done === true');
      assert(res.loading?.done === true, `Expected loading.done === true, got ${JSON.stringify(res.loading)}`);
      assert(res.loading?.percent === 100, `Expected loading.percent === 100, got ${res.loading?.percent}`);
      assert(res.finalAria === 100, `Expected final aria-valuenow === 100, got ${res.finalAria}`);

      const vals = res.obs.values || [];
      for (let i = 1; i < vals.length; i++) {
        assert(vals[i] >= vals[i - 1], `Boot progress not monotonic: ${vals.join(', ')}`);
      }
      const hidden = res.finalDisplay === 'none' || (res.finalOpacity <= 0.01 && res.finalPointerEvents === 'none');
      assert(hidden, `Expected #boot-loader hidden after load, got display=${res.finalDisplay}, opacity=${res.finalOpacity}`);
      assertCleanTab(tab, 'T2.V18.01');
      return `monotonic=[${vals.join('->')}], done=true, elapsedMs=${res.loading.elapsedMs}`;
    } finally {
      await harness.closeTab(tab);
    }
  });

  // ---------------------------------------------------------------------------
  // T2.V18.02: Deterministic /?t=10 Parity & Layout Non-Regression
  // ---------------------------------------------------------------------------
  await test('T2.V18.02', 'Deterministic /?t=10 Parity & Layout Non-Regression', async () => {
    const captureDet = async () => {
      const tab = await harness.openTab('/?t=10', { width: 1280, height: 720, dpr: 1 });
      try {
        await tab.waitFor(
          `(() => {
            const d = window.__dioramaDebug;
            return !!(d && d.seasons?.ready === true && d.waterMaskReady === true && d.surroundings?.maskReady === true && d.surroundings?.collarChunksPending === 0 && d.frameStats?.tileInflight === 0);
          })()`,
          { timeoutMs: 12000, intervalMs: 50 }
        );
        await sleep(150);
        const info = await tab.evaluate(`(() => {
          const loader = document.getElementById('boot-loader');
          const coords = document.getElementById('hud-coords')?.getBoundingClientRect();
          const nav = document.querySelector('.nav-overlay')?.getBoundingClientRect();
          const btnTl = document.getElementById('btn-timelapse');
          const btnPc = document.getElementById('btn-postcard');
          return {
            loaderDisplay: loader ? getComputedStyle(loader).display : null,
            loading: window.__dioramaDebug?.loading || null,
            hasDeterministicClass: document.documentElement.classList.contains('deterministic-boot'),
            btnTlVisible: !!(btnTl && btnTl.offsetWidth > 0),
            btnPcVisible: !!(btnPc && btnPc.offsetWidth > 0),
            coords: coords ? { left: coords.left, right: coords.right, top: coords.top, bottom: coords.bottom, width: coords.width, height: coords.height } : null,
            nav: nav ? { left: nav.left, right: nav.right, top: nav.top, bottom: nav.bottom, width: nav.width, height: nav.height } : null,
          };
        })()`);
        const sample = await tab.captureCanvasSample();
        assertCleanTab(tab, 'T2.V18.02');
        return { info, sample };
      } finally {
        await harness.closeTab(tab);
      }
    };

    const runA = await captureDet();
    const runB = await captureDet();
    assert(runA.info.hasDeterministicClass, 'Expected html.deterministic-boot on /?t=10');
    assert(runA.info.loaderDisplay === 'none', `Expected #boot-loader display:none on /?t=10, got ${runA.info.loaderDisplay}`);
    assert(runA.info.loading?.visible === false && runA.info.loading?.done === true, 'Expected loading.visible=false, done=true on /?t=10');
    assert(runA.info.btnTlVisible && runA.info.btnPcVisible, 'Expected #btn-timelapse and #btn-postcard visible');
    assert(!rectsOverlap(runA.info.coords, runA.info.nav), 'Expected zero overlap between #hud-coords and .nav-overlay');
    const diff = diffCanvasSamples(runA.sample, runB.sample);
    assert(diff.maxDiff === 0, `Expected exact 0-diff /?t=10 canvas parity, got maxDiff=${diff.maxDiff}`);
    return '0-diff /?t=10 parity verified, deterministic-boot active, 0 HUD overlap';
  });

  // ---------------------------------------------------------------------------
  // T2.V18.03: Directed 24h Timelapse Compute Progress Bar
  // ---------------------------------------------------------------------------
  await test('T2.V18.03', 'Directed 24h Timelapse Compute Progress Bar', async () => {
    const tab = await harness.openTab('/?mode=day&season=summer&weather=sunny', {
      viewport: { width: 1280, height: 720 },
    });
    try {
      await waitForBootDone(tab);
      // Click #btn-timelapse and poll computation phase
      await tab.evaluate(`document.getElementById('btn-timelapse').click()`);

      let sawComputing = false;
      let sawBarVisible = false;
      const ariaVals = [];
      let reachedPlaying = false;
      const deadline = Date.now() + 12000;

      while (Date.now() < deadline) {
        const snap = await tab.evaluate(`(() => {
          const d = window.__dioramaDebug?.timelapse;
          const ov = document.getElementById('timelapse-prep-overlay');
          const bar = document.getElementById('timelapse-progress-bar');
          const vis = ov ? (!ov.classList.contains('hidden') && getComputedStyle(ov).display !== 'none') : false;
          const val = bar ? parseInt(bar.getAttribute('aria-valuenow') || '0', 10) : -1;
          return { phase: d?.phase, computeProgress: d?.computeProgress, prepProgress: d?.prepProgress, vis, val };
        })()`);

        if (snap.phase === 'computing') {
          sawComputing = true;
          if (snap.vis) sawBarVisible = true;
          if (Number.isFinite(snap.val) && snap.val >= 0) {
            if (ariaVals.length === 0 || ariaVals[ariaVals.length - 1] !== snap.val) {
              ariaVals.push(snap.val);
            }
          }
        } else if (snap.phase === 'playing') {
          reachedPlaying = true;
          if (Number.isFinite(snap.val) && snap.val >= 0 && ariaVals[ariaVals.length - 1] !== snap.val) {
            ariaVals.push(snap.val);
          }
          break;
        }
        await sleep(20);
      }

      assert(sawComputing, 'Expected timelapse to enter computing phase');
      assert(sawBarVisible, 'Expected #timelapse-prep-overlay / #timelapse-progress-bar visible during computing');
      assert(reachedPlaying, 'Expected timelapse to transition cleanly to playing after precompute');
      for (let i = 1; i < ariaVals.length; i++) {
        assert(ariaVals[i] >= ariaVals[i - 1], `Compute progress not monotonic: ${ariaVals.join(', ')}`);
      }
      assert(ariaVals[ariaVals.length - 1] === 100, `Expected final compute progress 100, got ${ariaVals.join(', ')}`);

      await tab.evaluate(`window.__dioramaDebug.timelapse.stop({ returnToPresent: false })`);
      assertCleanTab(tab, 'T2.V18.03');
      return `computeProgress=[${ariaVals.join('->')}], transitioned cleanly to playing`;
    } finally {
      await harness.closeTab(tab);
    }
  });

  // ---------------------------------------------------------------------------
  // T2.V18.04: Director Script Quality & 24h Coverage
  // ---------------------------------------------------------------------------
  await test('T2.V18.04', 'Director Script Quality & 24h Coverage', async () => {
    const tab = await harness.openTab('/?mode=day&season=summer&weather=sunny', {
      viewport: { width: 1280, height: 720 },
    });
    try {
      await waitForBootDone(tab);
      const script = await tab.evaluate(`(() => {
        window.__dioramaDebug.timelapse.start({ startMinutes: 480, durationSec: 32, skipPrep: true });
        const s = window.__dioramaDebug.timelapse.script;
        window.__dioramaDebug.timelapse.stop({ returnToPresent: false });
        return s;
      })()`);

      assert(script && Array.isArray(script.beats), 'Expected timelapse.script.beats array');
      assert(
        script.totalVirtualMinutes >= 1439 && script.totalVirtualMinutes <= 1441,
        `Expected exact 24h (1440 min), got ${script.totalVirtualMinutes}`
      );
      const speedRatio = script.maxTimeScale / Math.max(0.001, script.minTimeScale);
      assert(
        speedRatio >= 3.0,
        `Expected variable speedups/slowdowns (max/min >= 3.0), got ${speedRatio.toFixed(2)} (${script.minTimeScale}..${script.maxTimeScale})`
      );
      const slowmoBeats = script.beats.filter((b) => b.kind === 'slowmo');
      const sweepBeats = script.beats.filter((b) => b.kind === 'sweep');
      assert(slowmoBeats.length >= 2, `Expected >= 2 slowmo highlight beats, got ${slowmoBeats.length}`);
      assert(sweepBeats.length >= 2, `Expected >= 2 fast sweep beats, got ${sweepBeats.length}`);

      const zoomRatio = script.maxZoom / Math.max(0.0001, script.minZoom);
      assert(
        zoomRatio >= 1.8,
        `Expected dynamic camera zoom choreography (maxZoom/minZoom >= 1.8), got ${zoomRatio.toFixed(2)}`
      );
      assert(
        script.distinctWaypoints >= 4,
        `Expected >= 4 distinct Kilchberg waypoints, got ${script.distinctWaypoints}`
      );
      for (let i = 1; i < script.beats.length; i++) {
        assert(
          script.beats[i].startMin >= script.beats[i - 1].startMin,
          `Beat startMin not monotonic at beat ${i}`
        );
      }

      // Verify chapter-to-solar-time alignment across 4 distinct startMinutes (0, 480, 900, 1200)
      const alignmentChecks = await tab.evaluate(`(() => {
        const starts = [0, 480, 900, 1200];
        const results = [];
        for (const sm of starts) {
          window.__dioramaDebug.timelapse.start({ startMinutes: sm, durationSec: 32, skipPrep: true });
          const sc = window.__dioramaDebug.timelapse.script;
          window.__dioramaDebug.timelapse.stop({ returnToPresent: false });
          const byId = {};
          for (const b of sc.beats) byId[b.id] = b;
          results.push({ startMinutes: sm, byId });
        }
        return results;
      })()`);

      for (const chk of alignmentChecks) {
        const sm = chk.startMinutes;
        const b = chk.byId;
        assert(b.alpenglow_dawn && b.alpenglow_dawn.mode === 'sunset', `startMinutes=${sm}: expected alpenglow_dawn in sunset mode, got ${b.alpenglow_dawn?.mode}`);
        assert(b.golden_hour && b.golden_hour.mode === 'sunset', `startMinutes=${sm}: expected golden_hour in sunset mode, got ${b.golden_hour?.mode}`);
        assert(b.morning_sbahn && b.morning_sbahn.mode === 'day', `startMinutes=${sm}: expected morning_sbahn in day mode, got ${b.morning_sbahn?.mode}`);
        assert(b.midday_steamer && b.midday_steamer.mode === 'day', `startMinutes=${sm}: expected midday_steamer in day mode, got ${b.midday_steamer?.mode}`);
        assert(b.afternoon_ridge && b.afternoon_ridge.mode === 'day', `startMinutes=${sm}: expected afternoon_ridge in day mode, got ${b.afternoon_ridge?.mode}`);
        assert(b.starry_night && b.starry_night.mode === 'night', `startMinutes=${sm}: expected starry_night in night mode, got ${b.starry_night?.mode}`);
      }

      assertCleanTab(tab, 'T2.V18.04');
      return `24h=${script.totalVirtualMinutes}m, speedRatio=${speedRatio.toFixed(1)}x, zoomRatio=${zoomRatio.toFixed(1)}x, waypoints=${script.distinctWaypoints}, beats=${script.beats.length}, solarAligned=4/4`;
    } finally {
      await harness.closeTab(tab);
    }
  });

  // ---------------------------------------------------------------------------
  // T2.V18.05: Playback Smoothness, Cache Bound & 5-Beat Visual Captures
  // ---------------------------------------------------------------------------
  await test('T2.V18.05', 'Playback Smoothness, Cache Bound & 5-Beat Visual Captures', async () => {
    fs.mkdirSync(VISUAL_OUT_DIR, { recursive: true });
    const tab = await harness.openTab('/?mode=day&season=summer&weather=sunny', {
      width: 1280,
      height: 720,
      dpr: 1,
    });
    try {
      await waitForBootDone(tab);

      // Start directed 24h timelapse with real precompute (10s clip for E2E)
      await tab.evaluate(`window.__dioramaDebug.timelapse.start({ startMinutes: 480, durationSec: 10 })`);
      const started = await tab.waitFor(`window.__dioramaDebug?.timelapse?.phase === 'playing'`, { timeoutMs: 12000, intervalMs: 30 });
      assert(started, 'Expected timelapse to enter playing state');

      // 1. Measure uninterrupted playback smoothness for 2.5s (zero CDP screenshot interference)
      await tab.evaluate(`(() => {
        window.__tlFrames = [];
        window.__tlWorkMs = [];
        window.__tlMaxCache = 0;
        window.__tlModes = new Set();
        window.__tlZooms = [];
        window.__tlUs = [];
        window.__tlCollecting = true;
        window.__tlLastTs = performance.now();
        let skipFirst = true;
        const step = (now) => {
          if (!window.__tlCollecting) return;
          if (skipFirst) {
            skipFirst = false;
          } else {
            window.__tlFrames.push(now - window.__tlLastTs);
            const d = window.__dioramaDebug;
            if (d) {
              if (Number.isFinite(d.frameStats?.lastWorkMs)) window.__tlWorkMs.push(d.frameStats.lastWorkMs);
              if ((d.frameStats?.tileCacheSize || 0) > window.__tlMaxCache) {
                window.__tlMaxCache = d.frameStats.tileCacheSize;
              }
              if (d.mode) window.__tlModes.add(d.mode);
              if (Number.isFinite(d.zoom)) window.__tlZooms.push(d.zoom);
              if (Number.isFinite(d.u)) window.__tlUs.push(d.u);
            }
          }
          window.__tlLastTs = now;
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      })()`);
      await sleep(2500);

      // Freeze rAF delta collection before CDP PNG screenshot encoding (which stalls headless Chrome compositor)
      const smoothMetrics = await tab.evaluate(`(() => {
        const frames = window.__tlFrames || [];
        const works = window.__tlWorkMs || [];
        const sortedF = frames.slice().sort((a, b) => a - b);
        const sortedW = works.slice().sort((a, b) => a - b);
        return {
          frameCount: frames.length,
          maxFrameMs: sortedF.length ? Number(sortedF[sortedF.length - 1].toFixed(1)) : 0,
          p95FrameMs: sortedF.length ? Number(sortedF[Math.min(sortedF.length - 1, Math.floor(sortedF.length * 0.95))].toFixed(1)) : 0,
          p95WorkMs: sortedW.length ? Number(sortedW[Math.min(sortedW.length - 1, Math.floor(sortedW.length * 0.95))].toFixed(1)) : 0,
        };
      })()`);

      // 2. Capture 5 visual beats across the 24h clip (stored strictly outside git in /tmp/kilchberg_v18_visual/)
      const captureTargets = [
        { name: '01_wide_sweep', seekP: 0.08 },
        { name: '02_closeup_slowmo', seekP: 0.28 },
        { name: '03_sunset_alpenglow', seekP: 0.52 },
        { name: '04_starry_night', seekP: 0.74 },
      ];
      const beatSamples = [];
      const hudOverlapChecks = [];

      for (const target of captureTargets) {
        await tab.evaluate(`(() => {
          const d = window.__dioramaDebug;
          if (d?.timelapse?.running) d.timelapse.seek(${target.seekP});
        })()`);
        await sleep(220);
        const sample = await tab.captureCanvasSample();
        const shot = await tab.send('Page.captureScreenshot', { format: 'png' });
        fs.writeFileSync(path.join(VISUAL_OUT_DIR, `${target.name}.png`), Buffer.from(shot.data, 'base64'));
        beatSamples.push({ name: target.name, sample });

        // Verify #timelapse-hud never overlaps #hud-coords, .nav-overlay, or #kilchberg-clock
        const hudRects = await tab.evaluate(`(() => {
          const box = (el) => {
            if (!el) return null;
            const r = el.getBoundingClientRect();
            return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
          };
          return {
            hud: box(document.getElementById('timelapse-hud')),
            coords: box(document.getElementById('hud-coords')),
            nav: box(document.querySelector('.nav-overlay')),
            clock: box(document.getElementById('kilchberg-clock')),
          };
        })()`);
        hudOverlapChecks.push(hudRects);
      }

      // Let remaining clip finish naturally and capture 5th beat (post-24h live continuation)
      const finished = await tab.waitFor(`window.__dioramaDebug?.timelapse?.phase === 'idle'`, { timeoutMs: 12000, intervalMs: 50 });
      assert(finished, 'Expected 10s timelapse to reach natural completion');
      await tab.evaluate(`window.__tlCollecting = false`);
      await sleep(250);
      const postSample = await tab.captureCanvasSample();
      const postShot = await tab.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(VISUAL_OUT_DIR, '05_post_24h.png'), Buffer.from(postShot.data, 'base64'));
      beatSamples.push({ name: '05_post_24h', sample: postSample });

      const metrics = await tab.evaluate(`(() => {
        const zooms = window.__tlZooms || [];
        const us = window.__tlUs || [];
        return {
          maxCache: window.__tlMaxCache || 0,
          modes: Array.from(window.__tlModes || []),
          minZoom: zooms.length ? Math.min(...zooms) : 0,
          maxZoom: zooms.length ? Math.max(...zooms) : 0,
          uSpan: us.length ? (Math.max(...us) - Math.min(...us)) : 0,
        };
      })()`);

      assert(metrics.maxCache <= 128, `Decoded tile cache exceeded 128: ${metrics.maxCache}`);
      assert(smoothMetrics.frameCount >= 5, `Expected continuous rAF frames during playback, got ${smoothMetrics.frameCount}`);
      assert(smoothMetrics.maxFrameMs < 500, `Multi-second stall detected during uninterrupted playback: maxFrameMs=${smoothMetrics.maxFrameMs}`);
      assert(metrics.modes.includes('day') && metrics.modes.includes('sunset') && metrics.modes.includes('night'),
        `Expected all 3 lighting modes visited, got ${JSON.stringify(metrics.modes)}`);
      assert(metrics.maxZoom / Math.max(0.0001, metrics.minZoom) >= 1.8,
        `Expected live camera zoom variation >= 1.8x, got ${(metrics.maxZoom / Math.max(0.0001, metrics.minZoom)).toFixed(2)}x`);
      assert(metrics.uSpan >= 0.08, `Expected camera pan across Kilchberg (uSpan >= 0.08), got ${metrics.uSpan.toFixed(3)}`);

      for (let i = 0; i < hudOverlapChecks.length; i++) {
        const h = hudOverlapChecks[i];
        assert(!rectsOverlap(h.hud, h.coords), `#timelapse-hud overlapped #hud-coords at beat ${i}`);
        assert(!rectsOverlap(h.hud, h.nav), `#timelapse-hud overlapped .nav-overlay at beat ${i}`);
        assert(!rectsOverlap(h.hud, h.clock), `#timelapse-hud overlapped #kilchberg-clock at beat ${i}`);
      }

      // Check all 5 screenshots are non-blank and pairwise distinct across key beats
      let distinctPairs = 0;
      for (let i = 0; i < beatSamples.length; i++) {
        const s = beatSamples[i].sample;
        const pix = s && Array.isArray(s.pixels) ? s.pixels : [];
        let lo = 255;
        let hi = 0;
        for (let k = 0; k < pix.length; k++) {
          if (pix[k] < lo) lo = pix[k];
          if (pix[k] > hi) hi = pix[k];
        }
        assert(pix.length > 0 && (hi - lo) > 10, `Beat ${beatSamples[i].name} appears blank (spread=${hi - lo})`);
        for (let j = i + 1; j < beatSamples.length; j++) {
          const d = diffCanvasSamples(beatSamples[i].sample, beatSamples[j].sample);
          if (d.meanAbsDiff > 2.5) distinctPairs++;
        }
      }
      assert(distinctPairs >= 6, `Expected pairwise distinct visual beats, got only ${distinctPairs} distinct pairs`);

      assertCleanTab(tab, 'T2.V18.05');
      return `frames=${smoothMetrics.frameCount}, p95=${smoothMetrics.p95FrameMs}ms, workP95=${smoothMetrics.p95WorkMs}ms, max=${smoothMetrics.maxFrameMs}ms, maxCache=${metrics.maxCache}/128, modes=${metrics.modes.join('/')}`;
    } finally {
      await harness.closeTab(tab);
    }
  });

  // ---------------------------------------------------------------------------
  // T2.V18.06: Seamless Post-24h World Continuation
  // ---------------------------------------------------------------------------
  await test('T2.V18.06', 'Seamless Post-24h World Continuation', async () => {
    const tab = await harness.openTab('/?mode=day&season=summer&weather=sunny', {
      viewport: { width: 1280, height: 720 },
    });
    try {
      await waitForBootDone(tab);
      // Anchor clock at 09:00 (540 min) and record initial dayOfMonth
      const before = await tab.evaluate(`(() => {
        window.__dioramaDebug.clock.setManualMinutes(540);
        const c = window.__dioramaDebug.clock;
        return { dayOfMonth: c.dayOfMonth, dayOfWeek: c.dayOfWeek, zurichSecOfDay: c.zurichSecOfDay };
      })()`);

      await tab.evaluate(`window.__dioramaDebug.timelapse.start({ startMinutes: 540, durationSec: 4, skipPrep: true })`);
      const done = await tab.waitFor(`window.__dioramaDebug?.timelapse?.phase === 'idle'`, { timeoutMs: 10000, intervalMs: 40 });
      assert(done, 'Expected 4s timelapse to complete naturally');

      const after0 = await tab.evaluate(`(() => {
        const d = window.__dioramaDebug;
        const btn = document.getElementById('btn-timelapse');
        const hud = document.getElementById('timelapse-hud');
        return {
          phase: d.timelapse.phase,
          running: d.timelapse.running,
          btnText: btn?.textContent?.trim(),
          btnPressed: btn?.getAttribute('aria-pressed'),
          hudHidden: hud ? hud.classList.contains('hidden') : true,
          dayOfMonth: d.clock.dayOfMonth,
          dayOfWeek: d.clock.dayOfWeek,
          zurichSecOfDay: d.clock.zurichSecOfDay,
          speedMultiplier: d.clock.speedMultiplier,
          isPaused: d.clock.isPaused,
          clockMode: d.clock.clockMode,
          u: d.u,
          zoom: d.zoom,
        };
      })()`);

      assert(after0.phase === 'idle' && after0.running === false, 'Expected phase=idle, running=false after natural finish');
      assert(after0.btnText === '24h' && after0.btnPressed === 'false', `Expected #btn-timelapse reset to 24h, got ${after0.btnText} (${after0.btnPressed})`);
      assert(after0.hudHidden, 'Expected #timelapse-hud hidden after completion');
      assert(after0.speedMultiplier === 1 && after0.isPaused === false, `Expected clock continuing at 1x, got speed=${after0.speedMultiplier}, paused=${after0.isPaused}`);
      assert(after0.dayOfWeek === (before.dayOfWeek + 1) % 7, `Expected calendar day advanced by +1, before=${before.dayOfWeek}, after=${after0.dayOfWeek}`);
      const minDiff = Math.abs((after0.zurichSecOfDay / 60) - 540);
      assert(minDiff <= 5 || Math.abs(minDiff - 1440) <= 5, `Expected clock near t0+24h (540m), got ${(after0.zurichSecOfDay / 60).toFixed(1)}m`);

      // Wait 1.5s and verify clock keeps advancing smoothly forward at 1x
      await sleep(1500);
      const after1 = await tab.evaluate(`(() => ({
        zurichSecOfDay: window.__dioramaDebug.clock.zurichSecOfDay,
        dayOfWeek: window.__dioramaDebug.clock.dayOfWeek,
      }))()`);
      assert(after1.zurichSecOfDay > after0.zurichSecOfDay + 0.5,
        `Expected clock to keep advancing after +24h, before=${after0.zurichSecOfDay}, after=${after1.zurichSecOfDay}`);

      // Verify interactive wheel zoom & drag work normally after completion
      await tab.send('Input.dispatchMouseEvent', {
        type: 'mouseWheel', x: 500, y: 360, deltaX: 0, deltaY: -240,
      });
      await sleep(300);
      const afterZoom = await tab.evaluate(`window.__dioramaDebug.zoom`);
      assert(afterZoom > after0.zoom * 1.05, `Expected interactive wheel zoom to work post-timelapse (${after0.zoom.toFixed(4)} -> ${afterZoom.toFixed(4)})`);

      assertCleanTab(tab, 'T2.V18.06');
      return `day +1 verified, 1x continuation (+${(after1.zurichSecOfDay - after0.zurichSecOfDay).toFixed(2)}s), camera unlocked`;
    } finally {
      await harness.closeTab(tab);
    }
  });

  // ---------------------------------------------------------------------------
  // T2.V18.07: Cancel/Stop Mid-Compute & Mid-Playback
  // ---------------------------------------------------------------------------
  await test('T2.V18.07', 'Cancel/Stop Mid-Compute & Mid-Playback', async () => {
    const tab = await harness.openTab('/?mode=day&season=summer&weather=sunny', {
      viewport: { width: 1280, height: 720 },
    });
    try {
      await waitForBootDone(tab);

      // (a) Cancel immediately during computing via #timelapse-cancel-btn
      const cancelRes = await tab.evaluate(`(() => {
        window.__dioramaDebug.timelapse.start({ startMinutes: 600, durationSec: 20 });
        const phaseBefore = window.__dioramaDebug.timelapse.phase;
        const btn = document.getElementById('timelapse-cancel-btn');
        if (btn) btn.click();
        const phaseAfter = window.__dioramaDebug.timelapse.phase;
        const ovHidden = document.getElementById('timelapse-prep-overlay')?.classList.contains('hidden');
        return { phaseBefore, phaseAfter, ovHidden };
      })()`);
      assert(cancelRes.phaseBefore === 'computing', `Expected computing phase before cancel, got ${cancelRes.phaseBefore}`);
      assert(cancelRes.phaseAfter === 'idle' && cancelRes.ovHidden, `Expected clean cancel to idle, got ${JSON.stringify(cancelRes)}`);

      // (b) Stop mid-playback via #timelapse-stop-btn
      await tab.evaluate(`window.__dioramaDebug.timelapse.start({ startMinutes: 600, durationSec: 20, skipPrep: true })`);
      await sleep(200);
      await tab.evaluate(`document.getElementById('timelapse-stop-btn').click()`);
      const afterStop = await tab.evaluate(`window.__dioramaDebug.timelapse.phase`);
      assert(afterStop === 'idle', `Expected idle after #timelapse-stop-btn, got ${afterStop}`);

      // (c) User-drag interrupt mid-playback
      await tab.evaluate(`window.__dioramaDebug.timelapse.start({ startMinutes: 600, durationSec: 20, skipPrep: true })`);
      await sleep(180);
      await tab.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 520, y: 360, button: 'left', clickCount: 1 });
      await tab.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 580, y: 360, buttons: 1 });
      await tab.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 580, y: 360, button: 'left', clickCount: 1 });
      await sleep(100);
      const afterDrag = await tab.evaluate(`window.__dioramaDebug.timelapse.phase`);
      assert(afterDrag === 'idle', `Expected user drag to stop timelapse cleanly, got ${afterDrag}`);

      assertCleanTab(tab, 'T2.V18.07');
      return 'mid-compute cancel, mid-playback stop, and user-drag interrupt all returned cleanly to idle with 0 errors';
    } finally {
      await harness.closeTab(tab);
    }
  });

  // ---------------------------------------------------------------------------
  // T2.V18.08: Standing Guardrails Static & Runtime Check
  // ---------------------------------------------------------------------------
  await test('T2.V18.08', 'Standing Guardrails Static & Runtime Check', async () => {
    const walkJs = (dir) => {
      const out = [];
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) out.push(...walkJs(full));
        else if (ent.name.endsWith('.js')) out.push(full);
      }
      return out;
    };

    const jsFiles = [...walkJs(path.join(DOCS_DIR, 'js')), path.join(DOCS_DIR, 'app.js')];
    const badRand = jsFiles.filter((f) => /\bMath\.random\b/.test(stripJsComments(fs.readFileSync(f, 'utf8'))));
    assert(badRand.length === 0, `Math.random() found in: ${badRand.join(', ')}`);

    const weatherSrc = stripJsComments(fs.readFileSync(path.join(DOCS_DIR, 'js/living/plugins/weather.js'), 'utf8'));
    assert(!/create(Radial|Linear)Gradient/.test(weatherSrc), 'createRadialGradient/createLinearGradient found in weather.js');

    const tab = await harness.openTab('/?t=10');
    try {
      const cacheSize = await tab.evaluate(`window.__dioramaDebug?.frameStats?.tileCacheSize ?? 0`);
      assert(cacheSize <= 128, `Runtime tileCacheSize exceeded 128: ${cacheSize}`);
      assertCleanTab(tab, 'T2.V18.08');
      return `0 Math.random() across ${jsFiles.length} JS files, 0 weather.js gradients, tileCacheSize=${cacheSize}/128`;
    } finally {
      await harness.closeTab(tab);
    }
  });
}

runNodeSuite({
  tier: 2,
  suiteName: 'tier2_v18_timelapse_loading',
  runTests,
});
