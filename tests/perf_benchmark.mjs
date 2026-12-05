#!/usr/bin/env node
/**
 * Kilchberg Pixel-Art Diorama v17 — Performance Benchmark & 12-State Visual Pixel-Parity Harness.
 *
 * Zero-dependency Node 22 script reusing BrowserHarness / CDPTab from tests/lib/cdp_harness.mjs
 * (plus Python3 Pillow for exact pixel-by-pixel PNG diffing in --compare mode).
 *
 * Usage:
 *   # Capture baseline (outputs strictly outside git):
 *   node tests/perf_benchmark.mjs --label baseline --out /tmp/kilchberg_perf_baseline
 *
 *   # Capture after optimization and compare against baseline:
 *   node tests/perf_benchmark.mjs --label optimized --out /tmp/kilchberg_perf_after --compare /tmp/kilchberg_perf_baseline
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  BrowserHarness,
  CDPTab,
  REPO_ROOT,
  sleep,
} from './lib/cdp_harness.mjs';

const PARITY_STATES = [
  { id: '01_default_t10', url: '/?t=10&pins=0', strictZero: true },
  { id: '02_day_summer_sunny_z2', url: '/?t=10&pins=0&mode=day&season=summer&weather=sunny&zoom=2&u=0.52&v=0.45', strictZero: false },
  { id: '03_day_spring_sunny_fit', url: '/?t=10&pins=0&mode=day&season=spring&weather=sunny', strictZero: false },
  { id: '04_day_spring_sunny_z2', url: '/?t=10&pins=0&mode=day&season=spring&weather=sunny&zoom=2&u=0.52&v=0.45', strictZero: false },
  { id: '05_day_autumn_sunny_fit', url: '/?t=10&pins=0&mode=day&season=autumn&weather=sunny', strictZero: false },
  { id: '06_day_autumn_sunny_z2', url: '/?t=10&pins=0&mode=day&season=autumn&weather=sunny&zoom=2&u=0.52&v=0.45', strictZero: false },
  { id: '07_day_winter_snow_fit', url: '/?t=10&pins=0&mode=day&season=winter&weather=snow', strictZero: false },
  { id: '08_day_winter_snow_z2', url: '/?t=10&pins=0&mode=day&season=winter&weather=snow&zoom=2&u=0.52&v=0.45', strictZero: false },
  { id: '09_sunset_autumn_fog_fit', url: '/?t=10&pins=0&mode=sunset&season=autumn&weather=fog', strictZero: false },
  { id: '10_sunset_autumn_fog_z15', url: '/?t=10&pins=0&mode=sunset&season=autumn&weather=fog&zoom=1.5&u=0.52&v=0.45', strictZero: false },
  { id: '11_night_winter_snow_fit', url: '/?t=10&pins=0&mode=night&season=winter&weather=snow', strictZero: false },
  { id: '12_sw_cliff_autumn_z18', url: '/?t=10&pins=0&mode=day&season=autumn&weather=sunny&zoom=1.8&u=0.25&v=0.65', strictZero: false },
];

const COLD_LOAD_SCENARIOS = [
  { id: 'live_day', url: '/?mode=day' },
  { id: 'live_night_winter_snow', url: '/?mode=night&season=winter&weather=snow' },
  { id: 'det_t10', url: '/?mode=day&t=10' },
];

const PAN_SCENARIOS = [
  { id: 'day_summer_sunny', url: '/?mode=day&season=summer&weather=sunny&zoom=2&u=0.50&v=0.50' },
  { id: 'day_winter_snow', url: '/?mode=day&season=winter&weather=snow&zoom=2&u=0.50&v=0.50' },
  { id: 'day_autumn_rain', url: '/?mode=day&season=autumn&weather=rain&zoom=2&u=0.50&v=0.50' },
];

const ZOOM_SCENARIOS = [
  { id: 'day_sunny', url: '/?mode=day&season=summer&weather=sunny' },
  { id: 'day_fog', url: '/?mode=day&season=autumn&weather=fog' },
];

function printHelp() {
  console.log(`Usage: node tests/perf_benchmark.mjs --label <name> --out <dir> [--compare <baseline_dir>]

Options:
  --label <name>        Run label (e.g. baseline, optimized)
  --out <dir>           Output directory outside the git repository for metrics.json + parity/*.png
  --compare <dir>       Optional baseline directory to compare metrics & run 12-state Pillow PNG pixel diff
  -h, --help            Show this help message and exit 0
`);
}

function resolveCanonicalPath(targetPath) {
  let cur = path.resolve(targetPath);
  const tail = [];
  const seen = new Set();
  while (true) {
    if (fs.existsSync(cur)) {
      const base = fs.realpathSync(cur);
      return tail.length > 0 ? path.join(base, ...tail) : base;
    }
    try {
      const st = fs.lstatSync(cur);
      if (st.isSymbolicLink()) {
        if (seen.has(cur)) break;
        seen.add(cur);
        cur = path.resolve(path.dirname(cur), fs.readlinkSync(cur));
        continue;
      }
    } catch {}
    const parent = path.dirname(cur);
    if (parent === cur) break;
    tail.unshift(path.basename(cur));
    cur = parent;
  }
  return tail.length > 0 ? path.join(cur, ...tail) : cur;
}

function isInsideDir(targetPath, parentDir) {
  const rel = path.relative(path.resolve(parentDir), path.resolve(targetPath));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function parseArgs(argv) {
  const opts = {
    label: 'run',
    out: null,
    compare: null,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const nextVal = () => {
      if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) {
        throw new Error(`Missing value for ${arg}`);
      }
      return argv[++i];
    };
    if (arg === '-h' || arg === '--help') {
      opts.help = true;
      return opts;
    } else if (arg === '--label') {
      opts.label = nextVal().trim();
    } else if (arg === '--out') {
      opts.out = nextVal().trim();
    } else if (arg === '--compare') {
      opts.compare = nextVal().trim();
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }
  if (!opts.out) {
    throw new Error('--out <dir> is required (must be outside the git repository).');
  }
  opts.out = path.resolve(opts.out);
  const canonicalRepoRoot = fs.realpathSync(REPO_ROOT);
  const canonicalOut = resolveCanonicalPath(opts.out);
  if (isInsideDir(canonicalOut, canonicalRepoRoot)) {
    throw new Error(
      `Refusing to write benchmark outputs inside git repository (${canonicalRepoRoot}). ` +
        `Got --out "${opts.out}". Use a directory outside git (e.g. /tmp/kilchberg_perf_baseline).`
    );
  }
  if (opts.compare) {
    opts.compare = path.resolve(opts.compare);
  }
  return opts;
}

function round(val, digits = 2) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return null;
  const f = 10 ** digits;
  return Math.round(val * f) / f;
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function summarizeFrameDeltas(deltas) {
  const clean = deltas.filter((d) => typeof d === 'number' && Number.isFinite(d) && d > 0);
  if (!clean.length) {
    return {
      frames: 0,
      avgFps: 0,
      p50FrameMs: 0,
      p95FrameMs: 0,
      maxFrameMs: 0,
      droppedFrames: 0,
    };
  }
  const sorted = [...clean].sort((a, b) => a - b);
  const sum = clean.reduce((acc, v) => acc + v, 0);
  const meanMs = sum / clean.length;
  const dropped = clean.filter((d) => d > 28).length;
  return {
    frames: clean.length,
    avgFps: round(1000 / Math.max(0.1, meanMs), 2),
    p50FrameMs: round(percentile(sorted, 50), 2),
    p95FrameMs: round(percentile(sorted, 95), 2),
    maxFrameMs: round(sorted[sorted.length - 1], 2),
    droppedFrames: dropped,
  };
}

function getGitHead() {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
    }).trim();
  } catch {
    return 'unknown';
  }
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

async function waitForRenderReady(tab, { timeoutMs = 15000, requireSurroundings = true } = {}) {
  const ok = await tab.waitFor(
    `(() => {
      const d = window.__dioramaDebug;
      if (!d) return false;
      if (d.seasons?.ready !== true) return false;
      if (d.waterMaskReady !== true) return false;
      if (${requireSurroundings} && d.surroundings && d.surroundings.maskReady !== true) return false;
      if (${requireSurroundings} && d.surroundings && typeof d.surroundings.collarChunksPending === 'number' && d.surroundings.collarChunksPending > 0) return false;
      if (d.frameStats?.tileInflight !== 0) return false;
      const z = typeof d.zoom === 'number' ? d.zoom : 0;
      if (z >= 0.5 && !(d.tilesLoaded > 0)) return false;
      return true;
    })()`,
    { timeoutMs, intervalMs: 50 }
  );
  await flushRafs(tab, 2);
  return Boolean(ok);
}

async function startRafCollector(tab) {
  await tab.evaluate(`(() => {
    window.__perfRaf = { active: true, deltas: [], last: 0 };
    const tick = (now) => {
      const st = window.__perfRaf;
      if (!st || !st.active) return;
      if (st.last > 0) st.deltas.push(now - st.last);
      st.last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  })()`);
}

async function stopRafCollector(tab) {
  return tab.evaluate(`(() => {
    const st = window.__perfRaf;
    if (!st) return [];
    st.active = false;
    const out = st.deltas.slice();
    delete window.__perfRaf;
    return out;
  })()`);
}

/**
 * Open a brand-new incognito tab, inject a document_start probe BEFORE navigation,
 * navigate to relUrl, and measure exact Cold Load timings from navigation start.
 */
async function measureColdLoadScenario(harness, scenario) {
  await harness._ensureConnected();
  let browserContextId = null;
  let targetId = null;
  let tab = null;

  const bootProbeScript = `(() => {
    const boot = {
      domContentLoadedMs: null,
      firstCanvasPaintMs: null,
      ttiRenderReadyMs: null,
      loadEventMs: null,
    };
    window.__perfBoot = boot;

    document.addEventListener('DOMContentLoaded', () => {
      if (boot.domContentLoadedMs === null) {
        boot.domContentLoadedMs = performance.now();
      }
    }, { once: true });

    window.addEventListener('load', () => {
      if (boot.loadEventMs === null) {
        boot.loadEventMs = performance.now();
      }
    }, { once: true });

    const samplePoints = [
      [0.5, 0.5],
      [0.3, 0.4],
      [0.7, 0.4],
      [0.3, 0.6],
      [0.7, 0.6],
    ];

    const hasPaintedPixels = () => {
      const c = document.getElementById('diorama-canvas');
      if (!c || c.width < 16 || c.height < 16) return false;
      try {
        const ctx = c.getContext('2d');
        if (!ctx) return false;
        let lumaSum = 0;
        let count = 0;
        for (const [fx, fy] of samplePoints) {
          const x = Math.max(0, Math.min(c.width - 4, Math.floor(c.width * fx)));
          const y = Math.max(0, Math.min(c.height - 4, Math.floor(c.height * fy)));
          const data = ctx.getImageData(x, y, 4, 4).data;
          for (let i = 0; i < data.length; i += 4) {
            lumaSum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
            count++;
          }
        }
        return count > 0 && (lumaSum / count) > 8;
      } catch {
        return false;
      }
    };

    const isTtiReady = () => {
      if (document.querySelectorAll('#landmark-list .lm-item').length < 10) return false;
      const d = window.__dioramaDebug;
      if (!d) return false;
      if (d.waterMaskReady !== true) return false;
      if (d.seasons?.ready !== true) return false;
      if (d.surroundings && d.surroundings.maskReady !== true) return false;
      if (d.frameStats?.tileInflight !== 0) return false;
      return true;
    };

    const probe = () => {
      const now = performance.now();
      if (boot.firstCanvasPaintMs === null && hasPaintedPixels()) {
        boot.firstCanvasPaintMs = now;
      }
      if (boot.firstCanvasPaintMs !== null && boot.ttiRenderReadyMs === null && isTtiReady()) {
        boot.ttiRenderReadyMs = now;
      }
      if (boot.firstCanvasPaintMs === null || boot.ttiRenderReadyMs === null) {
        requestAnimationFrame(probe);
      }
    };
    requestAnimationFrame(probe);
  })();`;

  try {
    ({ browserContextId } = await harness.cdp.send('Target.createBrowserContext', {
      disposeOnDetach: true,
    }));
    ({ targetId } = await harness.cdp.send('Target.createTarget', {
      url: 'about:blank',
      browserContextId,
    }));
    const { sessionId } = await harness.cdp.send('Target.attachToTarget', {
      targetId,
      flatten: true,
    });

    tab = new CDPTab(harness, { browserContextId, targetId, sessionId });
    harness.tabs.add(tab);
    tab._installTelemetry();

    await tab.send('Page.enable');
    await tab.send('Runtime.enable');
    await tab.send('Network.enable');
    await tab.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 800,
      deviceScaleFactor: 2,
      mobile: false,
    });
    await tab.send('Network.setBlockedURLs', {
      urls: ['*fonts.googleapis.com*', '*fonts.gstatic.com*'],
    });
    await tab.send('Page.addScriptToEvaluateOnNewDocument', {
      source: bootProbeScript,
    });

    const fullUrl = `${harness.baseUrl}${scenario.url}`;
    await tab.send('Page.navigate', { url: fullUrl }, 20000);

    const done = await tab.waitFor(
      `(() => {
        const b = window.__perfBoot;
        return Boolean(b && b.domContentLoadedMs !== null && b.firstCanvasPaintMs !== null && b.ttiRenderReadyMs !== null);
      })()`,
      { timeoutMs: 25000, intervalMs: 50 }
    );

    const timings = await tab.evaluate(`(() => {
      const nav = performance.getEntriesByType('navigation')[0];
      const b = window.__perfBoot || {};
      return {
        navDomContentLoadedMs: nav ? nav.domContentLoadedEventEnd : null,
        navLoadEventMs: nav ? nav.loadEventEnd : null,
        domContentLoadedMs: b.domContentLoadedMs,
        firstCanvasPaintMs: b.firstCanvasPaintMs,
        ttiRenderReadyMs: b.ttiRenderReadyMs,
      };
    })()`);

    const dcl =
      typeof timings.navDomContentLoadedMs === 'number' && timings.navDomContentLoadedMs > 0
        ? timings.navDomContentLoadedMs
        : timings.domContentLoadedMs;

    return {
      url: scenario.url,
      completed: Boolean(done),
      domContentLoadedMs: round(dcl, 2),
      firstCanvasPaintMs: round(timings.firstCanvasPaintMs, 2),
      ttiRenderReadyMs: round(timings.ttiRenderReadyMs, 2),
      errors: {
        console: tab.consoleErrors.length,
        exceptions: tab.exceptions.length,
        localHttp: tab.localHttpErrors.length,
        localLoad: tab.localLoadFailures.length,
      },
    };
  } finally {
    if (tab) {
      await harness.closeTab(tab);
    } else {
      if (targetId && harness.cdp) {
        try { await harness.cdp.send('Target.closeTarget', { targetId }, undefined, 2000); } catch {}
      }
      if (browserContextId && harness.cdp) {
        try { await harness.cdp.send('Target.disposeBrowserContext', { browserContextId }, undefined, 2000); } catch {}
      }
    }
  }
}

async function dispatchDrag(tab, startX, startY, dx, dy, steps = 10, stepMs = 16) {
  await tab.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: startX,
    y: startY,
    button: 'none',
    buttons: 0,
  });
  await tab.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: startX,
    y: startY,
    button: 'left',
    buttons: 1,
    clickCount: 1,
  });
  for (let i = 1; i < steps; i++) {
    await sleep(stepMs);
    await tab.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: startX + (dx * i) / steps,
      y: startY + (dy * i) / steps,
      button: 'left',
      buttons: 1,
    });
  }
  await sleep(stepMs);
  const endX = startX + dx;
  const endY = startY + dy;
  await Promise.all([
    tab.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: endX,
      y: endY,
      button: 'left',
      buttons: 1,
    }),
    tab.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: endX,
      y: endY,
      button: 'left',
      buttons: 0,
      clickCount: 1,
    }),
  ]);
}

async function getViewportCenter(tab) {
  return tab.evaluate(`(() => {
    const r = document.getElementById('viewport').getBoundingClientRect();
    return {
      left: r.left,
      top: r.top,
      width: r.width,
      height: r.height,
      cx: r.left + r.width * 0.5,
      cy: r.top + r.height * 0.5,
    };
  })()`);
}

async function measurePanScenario(harness, scenario) {
  const tab = await harness.openTab(scenario.url, {
    width: 1280,
    height: 800,
    dpr: 2,
    blockFonts: true,
    waitReady: true,
  });
  try {
    await waitForRenderReady(tab);
    await tab.waitForCameraSettled({ maxWaitMs: 950, settleMs: 140, pollMs: 60 });
    const vp = await getViewportCenter(tab);

    const engineSamples = [];
    const sampleEngine = async () => {
      const es = await tab.evaluate(`(() => {
        const d = window.__dioramaDebug;
        return d && d.engineStats ? { updateMs: d.engineStats.updateMs, drawMs: d.engineStats.drawMs } : null;
      })()`);
      if (es && typeof es.updateMs === 'number' && typeof es.drawMs === 'number') {
        engineSamples.push(es);
      }
    };

    await startRafCollector(tab);

    // Multi-step drag + inertial coast across tiles/borders
    await dispatchDrag(tab, vp.cx + 120, vp.cy + 80, -280, -160, 10, 16);
    await sleep(220);
    await sampleEngine();

    await dispatchDrag(tab, vp.cx - 140, vp.cy - 60, 320, 140, 10, 16);
    await sleep(220);
    await sampleEngine();

    await dispatchDrag(tab, vp.cx + 80, vp.cy - 90, -240, 180, 10, 16);
    await sleep(220);
    await sampleEngine();

    // Switch scroll wheel to pan mode temporarily or dispatch wheel pan deltas
    await tab.evaluate(`(() => {
      const btn = document.getElementById('btn-wheel-mode');
      if (btn && /zoom/i.test(btn.textContent || '')) btn.click();
    })()`);
    for (let i = 0; i < 8; i++) {
      await tab.send('Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x: vp.cx,
        y: vp.cy,
        deltaX: i < 4 ? 70 : -70,
        deltaY: i < 4 ? 45 : -45,
      });
      await sleep(32);
    }
    await sleep(200);
    await sampleEngine();

    const deltas = await stopRafCollector(tab);
    const stats = summarizeFrameDeltas(deltas);

    const avgUpdate = engineSamples.length
      ? engineSamples.reduce((s, e) => s + e.updateMs, 0) / engineSamples.length
      : null;
    const avgDraw = engineSamples.length
      ? engineSamples.reduce((s, e) => s + e.drawMs, 0) / engineSamples.length
      : null;

    return {
      url: scenario.url,
      ...stats,
      engineUpdateMs: round(avgUpdate, 2),
      engineDrawMs: round(avgDraw, 2),
      errors: {
        console: tab.consoleErrors.length,
        exceptions: tab.exceptions.length,
        localHttp: tab.localHttpErrors.length,
        localLoad: tab.localLoadFailures.length,
      },
    };
  } finally {
    await harness.closeTab(tab);
  }
}

async function measureZoomScenario(harness, scenario) {
  const tab = await harness.openTab(scenario.url, {
    width: 1280,
    height: 800,
    dpr: 2,
    blockFonts: true,
    waitReady: true,
  });
  try {
    await waitForRenderReady(tab);
    await tab.waitForCameraSettled({ maxWaitMs: 950, settleMs: 140, pollMs: 60 });
    const vp = await getViewportCenter(tab);

    await startRafCollector(tab);

    let peakZoom = 0;
    // Smooth wheel zoom: Fit -> ~1x -> ~2.5x -> ~4x
    for (let burst = 0; burst < 3; burst++) {
      for (let i = 0; i < 6; i++) {
        await tab.wheelAt(vp.cx, vp.cy, -180);
        await sleep(45);
      }
      await sleep(140);
      const z = await tab.evaluate(`window.__dioramaDebug?.zoom ?? 0`);
      if (z > peakZoom) peakZoom = z;
    }

    // Smooth wheel zoom back out to Fit
    for (let i = 0; i < 18; i++) {
      await tab.wheelAt(vp.cx, vp.cy, 180);
      await sleep(45);
    }
    await sleep(240);

    const endZoom = await tab.evaluate(`window.__dioramaDebug?.zoom ?? 0`);
    const deltas = await stopRafCollector(tab);
    const stats = summarizeFrameDeltas(deltas);

    return {
      url: scenario.url,
      ...stats,
      peakZoom: round(peakZoom, 2),
      endZoom: round(endZoom, 2),
      errors: {
        console: tab.consoleErrors.length,
        exceptions: tab.exceptions.length,
        localHttp: tab.localHttpErrors.length,
        localLoad: tab.localLoadFailures.length,
      },
    };
  } finally {
    await harness.closeTab(tab);
  }
}

async function measureSingleModeSwitch(tab, targetMode) {
  await startRafCollector(tab);
  const t0 = performance.now();
  await tab.evaluate(`(() => {
    const btn = document.getElementById('btn-mode-' + ${JSON.stringify(targetMode)});
    if (!btn) throw new Error('Missing mode button: ' + ${JSON.stringify(targetMode)});
    btn.click();
  })()`);
  await tab.waitFor(
    `window.__dioramaDebug?.mode === ${JSON.stringify(targetMode)} && window.__dioramaDebug?.frameStats?.tileInflight === 0`,
    { timeoutMs: 12000, intervalMs: 20 }
  );
  await flushRafs(tab, 2);
  const wallMs = performance.now() - t0;
  const deltas = await stopRafCollector(tab);
  const stats = summarizeFrameDeltas(deltas);
  return {
    targetMode,
    wallMs: round(wallMs, 2),
    maxFrameMs: stats.maxFrameMs,
    p95FrameMs: stats.p95FrameMs,
  };
}

async function measureTimeOfDaySuite(harness) {
  const results = {};

  // 1. Preset switches (day -> sunset -> night -> day, cold & warm) at Fit and z1.5
  for (const cfg of [
    { id: 'fit', url: '/?mode=day&season=summer&weather=sunny' },
    { id: 'z15', url: '/?mode=day&season=summer&weather=sunny&zoom=1.5&u=0.52&v=0.45' },
  ]) {
    const tab = await harness.openTab(cfg.url, {
      width: 1280,
      height: 800,
      dpr: 2,
      blockFonts: true,
      waitReady: true,
    });
    try {
      await waitForRenderReady(tab);
      await tab.waitForCameraSettled({ maxWaitMs: 950, settleMs: 140, pollMs: 60 });

      const seq = ['sunset', 'night', 'day'];
      const cold = [];
      for (const mode of seq) {
        cold.push(await measureSingleModeSwitch(tab, mode));
        await sleep(100);
      }
      const warm = [];
      for (const mode of seq) {
        warm.push(await measureSingleModeSwitch(tab, mode));
        await sleep(100);
      }

      const agg = (arr) => ({
        switches: arr,
        avgWallMs: round(arr.reduce((s, x) => s + x.wallMs, 0) / arr.length, 2),
        maxWallMs: round(Math.max(...arr.map((x) => x.wallMs)), 2),
        maxFrameMs: round(Math.max(...arr.map((x) => x.maxFrameMs)), 2),
      });

      results[`presets_${cfg.id}`] = {
        url: cfg.url,
        cold: agg(cold),
        warm: agg(warm),
      };
    } finally {
      await harness.closeTab(tab);
    }
  }

  // 2. #clock-scrub rapid slider drag (30 input events spanning 0..1440 crossing dawn & dusk)
  // + 3. 24h Time-Lapse (timelapse.start() for 3s across sunset->night)
  const tab = await harness.openTab('/?mode=day&season=summer&weather=sunny', {
    width: 1280,
    height: 800,
    dpr: 2,
    blockFonts: true,
    waitReady: true,
  });
  try {
    await waitForRenderReady(tab);
    await tab.waitForCameraSettled({ maxWaitMs: 950, settleMs: 140, pollMs: 60 });

    // Open clock panel so #clock-scrub is visible
    await tab.evaluate(`(() => {
      const btn = document.getElementById('clock-pill-toggle');
      if (btn && btn.getAttribute('aria-expanded') !== 'true') btn.click();
    })()`);
    await flushRafs(tab, 2);

    await startRafCollector(tab);
    const tScrub0 = performance.now();
    await tab.evaluate(`(async () => {
      const el = document.getElementById('clock-scrub');
      if (!el) throw new Error('Missing #clock-scrub');
      const steps = 30;
      for (let i = 0; i < steps; i++) {
        const val = Math.round((i / (steps - 1)) * 1439);
        el.value = String(val);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 16));
      }
      await new Promise((r) => requestAnimationFrame(r));
      await new Promise((r) => requestAnimationFrame(r));
    })()`);
    const scrubWallMs = performance.now() - tScrub0;
    const scrubDeltas = await stopRafCollector(tab);
    const scrubStats = summarizeFrameDeltas(scrubDeltas);

    results.clock_scrub = {
      events: 30,
      totalWallMs: round(scrubWallMs, 2),
      ...scrubStats,
    };

    // 24h Time-Lapse: start near sunset (19:00 = 1140 min) with preset override = 'auto'
    await tab.evaluate(`(() => {
      const d = window.__dioramaDebug;
      if (d?.clock?.setPresetOverride) d.clock.setPresetOverride('auto');
      if (d?.timelapse?.start) d.timelapse.start({ startMinutes: 1140 });
    })()`);
    await startRafCollector(tab);
    await sleep(3000);
    const tlDeltas = await stopRafCollector(tab);
    const endMode = await tab.evaluate(`(() => {
      const d = window.__dioramaDebug;
      const m = d?.mode ?? null;
      if (d?.timelapse?.stop) d.timelapse.stop({ returnToPresent: false });
      return m;
    })()`);
    const tlStats = summarizeFrameDeltas(tlDeltas);

    results.timelapse_3s = {
      durationMs: 3000,
      endMode,
      ...tlStats,
    };
  } finally {
    await harness.closeTab(tab);
  }

  return results;
}

async function measureSeasonOrWeatherCycle(tab, kind, sequence) {
  const measurePass = async () => {
    const items = [];
    for (const target of sequence) {
      await startRafCollector(tab);
      const t0 = performance.now();
      if (kind === 'season') {
        await tab.evaluate(`(() => {
          const d = window.__dioramaDebug;
          d.weather.setSeasonOverride(${JSON.stringify(target)});
          if (d.clock && typeof d.clock.setSeasonOverride === 'function') {
            d.clock.setSeasonOverride(${JSON.stringify(target)});
          }
        })()`);
      } else {
        await tab.evaluate(`(() => {
          const d = window.__dioramaDebug;
          d.weather.setWeatherOverride(${JSON.stringify(target)});
        })()`);
      }
      await tab.waitFor(
        `window.__dioramaDebug?.frameStats?.tileInflight === 0`,
        { timeoutMs: 12000, intervalMs: 20 }
      );
      await flushRafs(tab, 2);
      const wallMs = performance.now() - t0;
      const deltas = await stopRafCollector(tab);
      const stats = summarizeFrameDeltas(deltas);
      items.push({
        target,
        wallMs: round(wallMs, 2),
        maxFrameMs: stats.maxFrameMs,
      });
      await sleep(80);
    }
    return {
      switches: items,
      avgWallMs: round(items.reduce((s, x) => s + x.wallMs, 0) / items.length, 2),
      maxWallMs: round(Math.max(...items.map((x) => x.wallMs)), 2),
      maxFrameMs: round(Math.max(...items.map((x) => x.maxFrameMs)), 2),
    };
  };

  const cold = await measurePass();
  const warm = await measurePass();
  return { cold, warm };
}

async function measureSeasonWeatherSuite(harness) {
  const results = {};
  const seasonSeq = ['spring', 'autumn', 'winter', 'summer'];
  const weatherSeq = ['cloudy', 'rain', 'snow', 'fog', 'sunny'];

  for (const cfg of [
    { id: 'fit', url: '/?mode=day&season=summer&weather=sunny' },
    { id: 'z15', url: '/?mode=day&season=summer&weather=sunny&zoom=1.5&u=0.52&v=0.45' },
  ]) {
    const tab = await harness.openTab(cfg.url, {
      width: 1280,
      height: 800,
      dpr: 2,
      blockFonts: true,
      waitReady: true,
    });
    try {
      await waitForRenderReady(tab);
      await tab.waitForCameraSettled({ maxWaitMs: 950, settleMs: 140, pollMs: 60 });

      const seasons = await measureSeasonOrWeatherCycle(tab, 'season', seasonSeq);
      const weather = await measureSeasonOrWeatherCycle(tab, 'weather', weatherSeq);

      results[cfg.id] = {
        url: cfg.url,
        seasons,
        weather,
        errors: {
          console: tab.consoleErrors.length,
          exceptions: tab.exceptions.length,
          localHttp: tab.localHttpErrors.length,
          localLoad: tab.localLoadFailures.length,
        },
      };
    } finally {
      await harness.closeTab(tab);
    }
  }

  return results;
}

async function captureParitySuite(harness, parityDir) {
  fs.mkdirSync(parityDir, { recursive: true });
  const captures = [];
  const tab = await harness.openTab(PARITY_STATES[0].url, {
    width: 960,
    height: 600,
    dpr: 1,
    blockFonts: true,
    waitReady: true,
  });
  try {
    for (let i = 0; i < PARITY_STATES.length; i++) {
      const st = PARITY_STATES[i];
      if (i > 0) {
        await tab.navigate(st.url, { waitReady: true, readyTimeoutMs: 20000, loadTimeoutMs: 20000 });
      }
      const ready = await waitForRenderReady(tab, { timeoutMs: 20000, requireSurroundings: true });
      await flushRafs(tab, 2);

      const cap = await tab.evaluate(`(() => {
        const c = document.getElementById('diorama-canvas');
        if (!c || c.width < 10 || c.height < 10) return null;
        return {
          width: c.width,
          height: c.height,
          dataUrl: c.toDataURL('image/png'),
        };
      })()`);
      if (!cap || !cap.dataUrl) {
        throw new Error(`Failed to capture #diorama-canvas PNG for parity state ${st.id}`);
      }
      const b64 = cap.dataUrl.replace(/^data:image\/png;base64,/, '');
      const pngPath = path.join(parityDir, `${st.id}.png`);
      fs.writeFileSync(pngPath, Buffer.from(b64, 'base64'));
      captures.push({
        id: st.id,
        url: st.url,
        strictZero: st.strictZero,
        ready,
        width: cap.width,
        height: cap.height,
        file: `parity/${st.id}.png`,
      });
    }
  } finally {
    await harness.closeTab(tab);
  }
  return captures;
}

function runPillowParityDiff(baselineParityDir, currentParityDir) {
  const pyCode = `
import json, os, sys
from PIL import Image, ImageChops

base_dir = sys.argv[1]
curr_dir = sys.argv[2]
states = json.loads(sys.argv[3])

results = []
for st in states:
    sid = st["id"]
    strict_zero = bool(st["strictZero"])
    p1 = os.path.join(base_dir, f"{sid}.png")
    p2 = os.path.join(curr_dir, f"{sid}.png")
    if not os.path.exists(p1) or not os.path.exists(p2):
        results.append({
            "id": sid,
            "pass": False,
            "error": f"Missing PNG (base={os.path.exists(p1)}, curr={os.path.exists(p2)})",
        })
        continue
    im1 = Image.open(p1).convert("RGB")
    im2 = Image.open(p2).convert("RGB")
    if im1.size != im2.size:
        results.append({
            "id": sid,
            "pass": False,
            "error": f"Size mismatch: {im1.size} vs {im2.size}",
        })
        continue
    diff = ImageChops.difference(im1, im2)
    # Per-channel histogram (768 entries: 256 R + 256 G + 256 B)
    hist = diff.histogram()
    total_vals = im1.size[0] * im1.size[1] * 3
    sum_abs = 0
    max_abs = 0
    for ch in range(3):
        off = ch * 256
        for v in range(1, 256):
            cnt = hist[off + v]
            if cnt:
                sum_abs += v * cnt
                if v > max_abs:
                    max_abs = v
    mean_abs = sum_abs / max(1, total_vals)
    # Count changed pixels (any channel > 0) via max across RGB bands
    r, g, b = diff.split()
    max_band = ImageChops.lighter(ImageChops.lighter(r, g), b)
    mb_hist = max_band.histogram()
    n_pix = im1.size[0] * im1.size[1]
    changed_pix = n_pix - mb_hist[0]
    changed_gt1 = changed_pix - mb_hist[1]
    changed_pct = (changed_pix / max(1, n_pix)) * 100.0
    changed_gt1_pct = (changed_gt1 / max(1, n_pix)) * 100.0

    ok = (max_abs == 0) if strict_zero else (max_abs <= 1 and mean_abs < 0.05)
    results.append({
        "id": sid,
        "strictZero": strict_zero,
        "maxAbsDiff": int(max_abs),
        "meanAbsDiff": round(mean_abs, 5),
        "changedPct": round(changed_pct, 4),
        "changedGt1Pct": round(changed_gt1_pct, 4),
        "pass": bool(ok),
    })

print(json.dumps(results))
`;
  const raw = execFileSync(
    'python3',
    ['-c', pyCode, baselineParityDir, currentParityDir, JSON.stringify(PARITY_STATES)],
    { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }
  );
  return JSON.parse(raw);
}

function formatMetricComparison(baseMetrics, currMetrics) {
  const rows = [];
  const addRow = (name, baseVal, currVal, unit, higherIsBetter = false) => {
    if (typeof baseVal !== 'number' || typeof currVal !== 'number') return;
    let deltaStr = 'n/a';
    let speedupStr = 'n/a';
    if (baseVal > 0 && currVal > 0) {
      const pct = ((currVal - baseVal) / baseVal) * 100;
      const sign = pct >= 0 ? '+' : '';
      deltaStr = `${sign}${pct.toFixed(1)}%`;
      const factor = higherIsBetter ? currVal / baseVal : baseVal / currVal;
      speedupStr = `${factor.toFixed(2)}x`;
    } else if (baseVal === 0 && currVal === 0) {
      deltaStr = '0.0%';
      speedupStr = '1.00x';
    }
    rows.push({
      name,
      base: `${baseVal} ${unit}`,
      curr: `${currVal} ${unit}`,
      delta: deltaStr,
      speedup: speedupStr,
    });
  };

  for (const s of COLD_LOAD_SCENARIOS) {
    const b = baseMetrics.coldLoad?.[s.id];
    const c = currMetrics.coldLoad?.[s.id];
    if (b && c) {
      addRow(`Cold ${s.id} firstPaint`, b.firstCanvasPaintMs, c.firstCanvasPaintMs, 'ms', false);
      addRow(`Cold ${s.id} TTI`, b.ttiRenderReadyMs, c.ttiRenderReadyMs, 'ms', false);
    }
  }
  for (const s of PAN_SCENARIOS) {
    const b = baseMetrics.pan?.[s.id];
    const c = currMetrics.pan?.[s.id];
    if (b && c) {
      addRow(`Pan ${s.id} FPS`, b.avgFps, c.avgFps, 'fps', true);
      addRow(`Pan ${s.id} p95`, b.p95FrameMs, c.p95FrameMs, 'ms', false);
      addRow(`Pan ${s.id} maxFrame`, b.maxFrameMs, c.maxFrameMs, 'ms', false);
    }
  }
  for (const s of ZOOM_SCENARIOS) {
    const b = baseMetrics.zoom?.[s.id];
    const c = currMetrics.zoom?.[s.id];
    if (b && c) {
      addRow(`Zoom ${s.id} FPS`, b.avgFps, c.avgFps, 'fps', true);
      addRow(`Zoom ${s.id} p95`, b.p95FrameMs, c.p95FrameMs, 'ms', false);
      addRow(`Zoom ${s.id} maxFrame`, b.maxFrameMs, c.maxFrameMs, 'ms', false);
    }
  }
  for (const k of ['presets_fit', 'presets_z15']) {
    const b = baseMetrics.timeOfDay?.[k];
    const c = currMetrics.timeOfDay?.[k];
    if (b && c) {
      addRow(`ToD ${k} cold avg`, b.cold?.avgWallMs, c.cold?.avgWallMs, 'ms', false);
      addRow(`ToD ${k} warm avg`, b.warm?.avgWallMs, c.warm?.avgWallMs, 'ms', false);
      addRow(`ToD ${k} warm maxFrame`, b.warm?.maxFrameMs, c.warm?.maxFrameMs, 'ms', false);
    }
  }
  if (baseMetrics.timeOfDay?.clock_scrub && currMetrics.timeOfDay?.clock_scrub) {
    addRow('Clock scrub total', baseMetrics.timeOfDay.clock_scrub.totalWallMs, currMetrics.timeOfDay.clock_scrub.totalWallMs, 'ms', false);
    addRow('Clock scrub p95', baseMetrics.timeOfDay.clock_scrub.p95FrameMs, currMetrics.timeOfDay.clock_scrub.p95FrameMs, 'ms', false);
    addRow('Clock scrub maxFrame', baseMetrics.timeOfDay.clock_scrub.maxFrameMs, currMetrics.timeOfDay.clock_scrub.maxFrameMs, 'ms', false);
  }
  if (baseMetrics.timeOfDay?.timelapse_3s && currMetrics.timeOfDay?.timelapse_3s) {
    addRow('Timelapse p95', baseMetrics.timeOfDay.timelapse_3s.p95FrameMs, currMetrics.timeOfDay.timelapse_3s.p95FrameMs, 'ms', false);
    addRow('Timelapse maxFrame', baseMetrics.timeOfDay.timelapse_3s.maxFrameMs, currMetrics.timeOfDay.timelapse_3s.maxFrameMs, 'ms', false);
  }
  for (const zoomKey of ['fit', 'z15']) {
    for (const kind of ['seasons', 'weather']) {
      const b = baseMetrics.seasonWeather?.[zoomKey]?.[kind];
      const c = currMetrics.seasonWeather?.[zoomKey]?.[kind];
      if (b && c) {
        addRow(`${kind} (${zoomKey}) cold avg`, b.cold?.avgWallMs, c.cold?.avgWallMs, 'ms', false);
        addRow(`${kind} (${zoomKey}) warm avg`, b.warm?.avgWallMs, c.warm?.avgWallMs, 'ms', false);
        addRow(`${kind} (${zoomKey}) cold maxFrame`, b.cold?.maxFrameMs, c.cold?.maxFrameMs, 'ms', false);
      }
    }
  }

  return rows;
}

function printSummary(metrics) {
  console.log(`\n=== Kilchberg Perf Benchmark Summary [${metrics.label}] (commit ${metrics.gitHead}) ===`);
  console.log('\n1. Cold Load (1280x800 @2x):');
  for (const [id, m] of Object.entries(metrics.coldLoad)) {
    console.log(
      `   ${id.padEnd(24)} DCL=${m.domContentLoadedMs}ms  firstPaint=${m.firstCanvasPaintMs}ms  TTI=${m.ttiRenderReadyMs}ms`
    );
  }
  console.log('\n2. Pan / Scroll Smoothness (zoom=2, 1280x800 @2x):');
  for (const [id, m] of Object.entries(metrics.pan)) {
    console.log(
      `   ${id.padEnd(24)} FPS=${m.avgFps}  p50=${m.p50FrameMs}ms  p95=${m.p95FrameMs}ms  max=${m.maxFrameMs}ms  dropped=${m.droppedFrames}  upd=${m.engineUpdateMs}ms  draw=${m.engineDrawMs}ms`
    );
  }
  console.log('\n3. Zoom Smoothness (Fit->4x->Fit, 1280x800 @2x):');
  for (const [id, m] of Object.entries(metrics.zoom)) {
    console.log(
      `   ${id.padEnd(24)} FPS=${m.avgFps}  p50=${m.p50FrameMs}ms  p95=${m.p95FrameMs}ms  max=${m.maxFrameMs}ms  dropped=${m.droppedFrames}  peakZ=${m.peakZoom}`
    );
  }
  console.log('\n4. Time-of-Day Switch Latency (1280x800 @2x):');
  for (const k of ['presets_fit', 'presets_z15']) {
    const m = metrics.timeOfDay[k];
    console.log(
      `   ${k.padEnd(24)} coldAvg=${m.cold.avgWallMs}ms (maxFrame=${m.cold.maxFrameMs}ms)  warmAvg=${m.warm.avgWallMs}ms (maxFrame=${m.warm.maxFrameMs}ms)`
    );
  }
  const sc = metrics.timeOfDay.clock_scrub;
  console.log(
    `   ${'clock_scrub (30 ev)'.padEnd(24)} wall=${sc.totalWallMs}ms  p95=${sc.p95FrameMs}ms  maxFrame=${sc.maxFrameMs}ms  dropped=${sc.droppedFrames}`
  );
  const tl = metrics.timeOfDay.timelapse_3s;
  console.log(
    `   ${'timelapse_3s'.padEnd(24)} p95=${tl.p95FrameMs}ms  maxFrame=${tl.maxFrameMs}ms  dropped=${tl.droppedFrames}  endMode=${tl.endMode}`
  );
  console.log('\n5. Season & Weather Switch Latency (1280x800 @2x):');
  for (const zk of ['fit', 'z15']) {
    const sw = metrics.seasonWeather[zk];
    console.log(
      `   seasons (${zk})`.padEnd(27) +
        ` coldAvg=${sw.seasons.cold.avgWallMs}ms (max=${sw.seasons.cold.maxWallMs}ms, maxFrame=${sw.seasons.cold.maxFrameMs}ms)  warmAvg=${sw.seasons.warm.avgWallMs}ms (max=${sw.seasons.warm.maxWallMs}ms)`
    );
    console.log(
      `   weather (${zk})`.padEnd(27) +
        ` coldAvg=${sw.weather.cold.avgWallMs}ms (max=${sw.weather.cold.maxWallMs}ms, maxFrame=${sw.weather.cold.maxFrameMs}ms)  warmAvg=${sw.weather.warm.avgWallMs}ms (max=${sw.weather.warm.maxWallMs}ms)`
    );
  }
  console.log(`\n6. 12-State Visual Parity Captures: ${metrics.parity.length}/12 saved to ${path.join(metrics.outDir, 'parity')}`);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    process.exit(0);
  }

  fs.mkdirSync(opts.out, { recursive: true });
  const parityDir = path.join(opts.out, 'parity');

  const harness = new BrowserHarness();
  const tAll0 = performance.now();

  const metrics = {
    label: opts.label,
    timestamp: new Date().toISOString(),
    gitHead: getGitHead(),
    nodeVersion: process.version,
    outDir: opts.out,
    coldLoad: {},
    pan: {},
    zoom: {},
    timeOfDay: {},
    seasonWeather: {},
    parity: [],
    totalElapsedMs: 0,
  };

  try {
    await harness.start();

    console.log(`[1/6] Running Cold Load Latency scenarios (3)...`);
    for (const sc of COLD_LOAD_SCENARIOS) {
      metrics.coldLoad[sc.id] = await measureColdLoadScenario(harness, sc);
    }

    console.log(`[2/6] Running Pan / Scroll Smoothness scenarios (3)...`);
    for (const sc of PAN_SCENARIOS) {
      metrics.pan[sc.id] = await measurePanScenario(harness, sc);
    }

    console.log(`[3/6] Running Zoom Smoothness scenarios (2)...`);
    for (const sc of ZOOM_SCENARIOS) {
      metrics.zoom[sc.id] = await measureZoomScenario(harness, sc);
    }

    console.log(`[4/6] Running Time-of-Day Switch Latency suite...`);
    metrics.timeOfDay = await measureTimeOfDaySuite(harness);

    console.log(`[5/6] Running Season & Weather Switch Latency suite...`);
    metrics.seasonWeather = await measureSeasonWeatherSuite(harness);

    console.log(`[6/6] Capturing 12-State Deterministic Visual Pixel-Parity PNGs...`);
    metrics.parity = await captureParitySuite(harness, parityDir);
  } finally {
    await harness.close();
  }

  metrics.totalElapsedMs = round(performance.now() - tAll0, 1);
  const metricsPath = path.join(opts.out, 'metrics.json');
  fs.writeFileSync(metricsPath, JSON.stringify(metrics, null, 2), 'utf8');
  printSummary(metrics);
  console.log(`\nMetrics saved: ${metricsPath} (total elapsed: ${(metrics.totalElapsedMs / 1000).toFixed(1)}s)`);

  if (opts.compare) {
    const baseMetricsPath = path.join(opts.compare, 'metrics.json');
    if (!fs.existsSync(baseMetricsPath)) {
      throw new Error(`Baseline metrics.json not found at ${baseMetricsPath}`);
    }
    const baseMetrics = JSON.parse(fs.readFileSync(baseMetricsPath, 'utf8'));
    const perfRows = formatMetricComparison(baseMetrics, metrics);

    console.log(`\n=== Performance Comparison: ${baseMetrics.label} -> ${metrics.label} ===`);
    console.log(
      `${'Metric'.padEnd(32)} | ${'Baseline'.padStart(14)} | ${'Current'.padStart(14)} | ${'Delta'.padStart(9)} | ${'Speedup'.padStart(8)}`
    );
    console.log('-'.repeat(88));
    for (const r of perfRows) {
      console.log(
        `${r.name.padEnd(32)} | ${r.base.padStart(14)} | ${r.curr.padStart(14)} | ${r.delta.padStart(9)} | ${r.speedup.padStart(8)}`
      );
    }

    const parityDiffs = runPillowParityDiff(path.join(opts.compare, 'parity'), parityDir);
    console.log(`\n=== 12-State Visual Pixel-Parity Diff (${opts.compare} vs ${opts.out}) ===`);
    console.log(
      `${'State'.padEnd(28)} | ${'maxAbs'.padStart(6)} | ${'meanAbs'.padStart(8)} | ${'changed%'.padStart(9)} | ${'Status'.padStart(6)}`
    );
    console.log('-'.repeat(69));
    let allPass = true;
    for (const d of parityDiffs) {
      if (!d.pass) allPass = false;
      if (d.error) {
        console.log(`${d.id.padEnd(28)} | ERROR: ${d.error}`);
      } else {
        console.log(
          `${d.id.padEnd(28)} | ${String(d.maxAbsDiff).padStart(6)} | ${String(d.meanAbsDiff).padStart(8)} | ${(d.changedPct + '%').padStart(9)} | ${(d.pass ? 'PASS' : 'FAIL').padStart(6)}`
        );
      }
    }

    const compPath = path.join(opts.out, 'comparison.json');
    fs.writeFileSync(
      compPath,
      JSON.stringify({ baselineDir: opts.compare, perfRows, parityDiffs, allParityPass: allPass }, null, 2),
      'utf8'
    );
    console.log(`\nComparison saved: ${compPath} (parity: ${allPass ? 'ALL PASS' : 'FAILED'})`);
    process.exit(allPass ? 0 : 1);
  }
}

main().catch((err) => {
  console.error(`[perf_benchmark] ERROR: ${err?.stack || err}`);
  process.exit(1);
});
