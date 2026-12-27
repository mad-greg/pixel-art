/**
 * Tier 2 (Node CDP): v12 60fps Camera Kinematics, Sub-50ms Interpolation,
 * Frame-Pacing Telemetry (T2.SM.01–T2.SM.05).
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

function loadMasterDims() {
  const manifestPath = path.join(DOCS_DIR, 'assets', 'tiles', 'day', 'manifest.json');
  const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  return {
    masterW: Number(m.width),
    masterH: Number(m.height),
  };
}

function worldUVUnderPoint(dbg, cx, cy, canvasRect, masterW, masterH) {
  const dxCss = cx - (canvasRect.left + canvasRect.width * 0.5);
  const dyCss = cy - (canvasRect.top + canvasRect.height * 0.5);
  return {
    u: dbg.u + dxCss / (masterW * dbg.scale),
    v: dbg.v + dyCss / (masterH * dbg.scale),
  };
}

async function dispatchFastDrag(tab, startX, startY, totalDx, totalDy, steps = 7, stepMs = 12) {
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

  let curX = startX;
  let curY = startY;
  for (let i = 1; i < steps; i++) {
    curX = startX + (totalDx * i) / steps;
    curY = startY + (totalDy * i) / steps;
    await sleep(stepMs);
    await tab.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: curX,
      y: curY,
      button: 'left',
      buttons: 1,
    });
  }

  // Pipeline the final mouseMoved and mouseReleased with zero sleep gap so Chromium
  // dispatches pointermove -> pointerup back-to-back (< 2 ms << GLIDE_RELEASE_MAX_GAP_MS).
  curX = startX + totalDx;
  curY = startY + totalDy;
  await sleep(stepMs);
  await Promise.all([
    tab.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: curX,
      y: curY,
      button: 'left',
      buttons: 1,
    }),
    tab.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: curX,
      y: curY,
      button: 'left',
      buttons: 0,
      clickCount: 1,
    }),
  ]);
}

async function runTests(harness, test) {
  const { masterW, masterH } = loadMasterDims();

  // ── Shared desktop tab (1280x800@2x); at most one dpr=2 tab is ever open at a time ──
  let tab = await harness.openTab('/?mode=day&zoom=2&u=0.50&v=0.50', {
    width: 1280,
    height: 800,
    dpr: 2,
    blockFonts: true,
    waitReady: true,
  });

  try {
    await test('T2.SM.01', 'Inertial pan glide continues after pointerup & settles within <950ms', async () => {
      await tab.waitForCameraSettled({ maxWaitMs: 950, settleMs: 140, pollMs: 60 });
      const vp = await tab.evaluate(`(() => {
        const r = document.getElementById('viewport').getBoundingClientRect();
        return { left: r.left, top: r.top, width: r.width, height: r.height };
      })()`);
      assert(vp && vp.width > 200 && vp.height > 200, 'Invalid #viewport dimensions');

      const startX = vp.left + vp.width * 0.62;
      const startY = vp.top + vp.height * 0.60;
      const before = await tab.getDebug();
      assert(before && typeof before.u === 'number' && typeof before.v === 'number', 'window.__dioramaDebug u/v missing');

      // Capture exact release-instant camera coordinates synchronously on pointerup
      // (eliminates CDP round-trip latency before post-release exponential decay).
      await tab.evaluate(`(() => {
        window.__sm01Release = null;
        window.addEventListener('pointerup', () => {
          const d = window.__dioramaDebug;
          if (d && typeof d.u === 'number' && typeof d.v === 'number') {
            window.__sm01Release = { u: d.u, v: d.v, t: performance.now() };
          }
        }, { once: true, capture: true });
      })()`);

      // Crisp fast flick drag (left/up pointer motion pans camera toward larger u/v)
      await dispatchFastDrag(tab, startX, startY, -320, -180, 5, 10);

      const fallbackRelease = await tab.getDebug();

      // Sample ~120ms later to confirm active inertial coasting in the drag direction
      await sleep(120);
      const sample1 = await tab.getDebug();

      // Assert bounded settle within < 950 ms
      const tSettle0 = Date.now();
      const settled = await tab.waitForCameraSettled({ maxWaitMs: 950, settleMs: 140, pollMs: 60 });
      const settleElapsed = Date.now() - tSettle0;

      const releaseSnap = (await tab.evaluate(`(() => {
        const r = window.__sm01Release;
        delete window.__sm01Release;
        return r;
      })()`)) || fallbackRelease;

      const dragDu = releaseSnap.u - before.u;
      const dragDv = releaseSnap.v - before.v;
      const dragDist = Math.hypot(dragDu, dragDv);
      assert(
        dragDist > 0.002,
        `Fast drag did not pan camera meaningfully (dragDist=${dragDist.toFixed(6)})`,
      );

      const sample1CoastDu = sample1.u - releaseSnap.u;
      const sample1CoastDv = sample1.v - releaseSnap.v;
      const sample1CoastDist = Math.hypot(sample1CoastDu, sample1CoastDv);
      const sample1Dot = sample1CoastDu * dragDu + sample1CoastDv * dragDv;
      assert(
        sample1CoastDist > 0.0005,
        `Camera stopped dead after pointerup with no inertial pan glide at 120ms (coastDist=${sample1CoastDist.toFixed(6)} <= 0.0005; du=${sample1CoastDu.toFixed(6)}, dv=${sample1CoastDv.toFixed(6)})`,
      );
      assert(
        sample1Dot > 0,
        `Inertial coast direction at 120ms opposed drag vector (dot=${sample1Dot.toExponential(2)}, drag=(${dragDu.toFixed(5)},${dragDv.toFixed(5)}), coast=(${sample1CoastDu.toFixed(5)},${sample1CoastDv.toFixed(5)}))`,
      );

      const coastDu = settled.u - releaseSnap.u;
      const coastDv = settled.v - releaseSnap.v;
      const coastDist = Math.hypot(coastDu, coastDv);
      const dot = coastDu * dragDu + coastDv * dragDv;
      assert(
        coastDist > 0.0005,
        `Settled camera showed no inertial pan glide after pointerup (coastDist=${coastDist.toFixed(6)} <= 0.0005; du=${coastDu.toFixed(6)}, dv=${coastDv.toFixed(6)})`,
      );
      assert(
        dot > 0,
        `Settled inertial coast direction opposed drag vector (dot=${dot.toExponential(2)}, drag=(${dragDu.toFixed(5)},${dragDv.toFixed(5)}), coast=(${coastDu.toFixed(5)},${coastDv.toFixed(5)}))`,
      );

      assert(
        settleElapsed < 1100,
        `Camera inertial settle exceeded budget (${settleElapsed} ms)`,
      );

      await sleep(120);
      const afterRest = await tab.getDebug();
      const residual = Math.hypot(afterRest.u - settled.u, afterRest.v - settled.v);
      assert(
        residual < 0.0008,
        `Camera still drifting after waitForCameraSettled() (residual=${residual.toFixed(6)} >= 0.0008)`,
      );
    });

    await test('T2.SM.02', 'Focal-point-locked smooth wheel zoom interpolates across frames with <0.0025 UV drift', async () => {
      await tab.navigate('/?mode=day&zoom=0.4&u=0.50&v=0.50', { waitReady: true });
      await tab.waitForCameraSettled({ maxWaitMs: 950, settleMs: 140, pollMs: 60 });

      const canvasRect = await tab.evaluate(`(() => {
        const r = document.getElementById('diorama-canvas').getBoundingClientRect();
        return { left: r.left, top: r.top, width: r.width, height: r.height };
      })()`);
      assert(canvasRect && canvasRect.width > 200 && canvasRect.height > 200, 'Invalid #diorama-canvas rect');

      // Off-center focal point (~25% from left, ~30% from top)
      const cx = canvasRect.left + canvasRect.width * 0.25;
      const cy = canvasRect.top + canvasRect.height * 0.30;

      const before = await tab.getDebug();
      const uv0 = worldUVUnderPoint(before, cx, cy, canvasRect, masterW, masterH);

      // Start an in-page rAF sampler to capture every rendered frame cleanly during wheel zoom
      await tab.evaluate(`(() => {
        window.__smZoomSamples = [];
        window.__smZoomActive = true;
        const tick = () => {
          if (!window.__smZoomActive) return;
          const d = window.__dioramaDebug;
          if (d && typeof d.scale === 'number') {
            window.__smZoomSamples.push({ t: performance.now(), scale: d.scale, u: d.u, v: d.v });
          }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      })()`);

      await tab.wheelAt(cx, cy, -240);
      await tab.waitForCameraSettled({ maxWaitMs: 950, settleMs: 140, pollMs: 60 });

      const samples = await tab.evaluate(`(() => {
        window.__smZoomActive = false;
        const out = window.__smZoomSamples || [];
        delete window.__smZoomSamples;
        return out;
      })()`);
      const after = await tab.getDebug();

      assert(
        after.scale > before.scale * 1.12,
        `Wheel zoom (-240) did not zoom in meaningfully (scale ${before.scale.toFixed(3)} -> ${after.scale.toFixed(3)})`,
      );

      // Verify smooth multi-frame scale interpolation (at least 2 distinct intermediate scales)
      const span = after.scale - before.scale;
      const lo = before.scale + span * 0.02;
      const hi = after.scale - span * 0.02;
      const intermediates = [];
      for (const s of samples) {
        if (s.scale > lo && s.scale < hi) {
          if (intermediates.length === 0 || Math.abs(s.scale - intermediates[intermediates.length - 1]) > 1e-4) {
            intermediates.push(s.scale);
          }
        }
      }
      assert(
        intermediates.length >= 2,
        `Wheel zoom snapped instead of smoothly interpolating across frames (found ${intermediates.length} intermediate scales between ${before.scale.toFixed(3)} and ${after.scale.toFixed(3)} across ${samples.length} rAF samples)`,
      );

      // Verify focal-point world UV invariance throughout animation & after settle
      let maxDriftU = 0;
      let maxDriftV = 0;
      const allChecks = [...samples, after];
      for (const s of allChecks) {
        const uv = worldUVUnderPoint(s, cx, cy, canvasRect, masterW, masterH);
        maxDriftU = Math.max(maxDriftU, Math.abs(uv.u - uv0.u));
        maxDriftV = Math.max(maxDriftV, Math.abs(uv.v - uv0.v));
      }
      assert(
        maxDriftU < 0.0025 && maxDriftV < 0.0025,
        `Focal-point world UV drifted during wheel zoom (maxDriftU=${maxDriftU.toFixed(5)}, maxDriftV=${maxDriftV.toFixed(5)}, limit=0.0025)`,
      );
    });

    await test('T2.SM.03', 'Sub-50ms pedestrian/vehicle interpolation active & ?t=10 determinism preserved', async () => {
      // Part A: Deterministic intra-50ms-bucket visual canvas motion (t=10.005 vs t=10.040).
      // Both timestamps lie inside the exact same 50 ms FIXED_DT (20 Hz) bucket:
      //   Math.floor(10.005 * 20) === 200 === Math.floor(10.040 * 20)
      const tA = 10.005;
      const tB = 10.040;
      assert(
        Math.floor(tA * 20) === Math.floor(tB * 20),
        `Test timestamps ${tA} and ${tB} must lie in the same 50ms bucket`,
      );

      await tab.navigate(`/?mode=day&zoom=2&u=0.52&v=0.55&t=${tA}`, { waitReady: true });
      await tab.waitForCameraSettled({ maxWaitMs: 950, settleMs: 140, pollMs: 60 });
      await sleep(180);
      const dbgA = await tab.getDebug();
      assert(dbgA && dbgA.showAnimations === true, 'Animations not active at t=10.005 for T2.SM.03');
      assert(
        dbgA.simStats && dbgA.simStats.pedestrians > 0 && dbgA.simStats.vehicles > 0,
        `Expected active pedestrians & vehicles, got ${JSON.stringify(dbgA.simStats)}`,
      );
      const snapA = await tab.captureCanvasSample('#diorama-canvas', 160, 100);

      await tab.navigate(`/?mode=day&zoom=2&u=0.52&v=0.55&t=${tB}`, { waitReady: true });
      await tab.waitForCameraSettled({ maxWaitMs: 950, settleMs: 140, pollMs: 60 });
      await sleep(180);
      const snapB = await tab.captureCanvasSample('#diorama-canvas', 160, 100);

      const intraDiff = diffCanvasSamples(snapA, snapB);
      assert(
        intraDiff.maxDiff > 0 && intraDiff.changedFrac > 0,
        `Rendered canvas did not visibly advance inside the same 50ms bucket (t=${tA} vs t=${tB}: maxDiff=${intraDiff.maxDiff}, changedFrac=${intraDiff.changedFrac.toFixed(5)})`,
      );

      // Part B: Direct sub-50ms pedestrian AND vehicle interpolation verification in-page.
      // Use t1=2.005, t2=2.040 (both inside bucket 40, 5x fewer fixed steps than t=10.005)
      // so the evaluation stays well below CDP's 15s timeout even under heavy parallel CPU load.
      const simT1 = 2.005;
      const simT2 = 2.040;
      assert(
        Math.floor(simT1 * 20) === Math.floor(simT2 * 20),
        `Part B timestamps ${simT1} and ${simT2} must lie in the same 50ms bucket`,
      );

      const simInterp = await tab.evaluate(`(async () => {
        const version = new URL(document.querySelector('script[type="module"][src]').src).search;
        const load = async (f) => { const r = await fetch('./data/' + f); if (!r.ok) throw new Error('Failed to fetch ' + f + ': ' + r.status); return r.json(); };
        const [{ createTown }, { openResidents }, { ZVV_KILCHBERG_ROUTES }, raw, people] = await Promise.all([
          import('./js/town/town.js' + version),
          import('./js/town/residents.js' + version),
          import('./js/specs/zvv_kilchberg.js' + version),
          load('kilchberg_town.json'),
          load('kilchberg_citizens.json'),
        ]);

        const masterW = ${masterW};
        const masterH = ${masterH};
        const t1 = ${simT1};
        const t2 = ${simT2};

        // the town by itself, without the page: what it hands out for drawing must move between two of its steps
        const town = createTown(raw);
        town.citizenSim.setCitizens(openResidents(people));
        town.trafficSim.setBusRouteSpecs(ZVV_KILCHBERG_ROUTES);
        const at = (t) => town.update(t, { mode: 'day', weather: { condition: 'sunny', season: 'summer', temperatureC: 22 }, clock: { clockMode: 'deterministic', zurichSecOfDay: 51720 + t, dayOfWeek: 3, jumpNonce: 0 } });
        const cam = { scale: 1, offsetX: 0, offsetY: 0, width: masterW, height: masterH };
        const look = () => {
          const d = town.trafficSim.getDrawableVehicles(masterW, masterH, 1.0);
          const p = [...town.pedSim.getDrawablePedestrians(masterW, masterH, 1.0, cam, null), ...town.citizenSim.getDrawableCitizens(masterW, masterH, 1.0, cam, null)];
          return [p.map((q) => ({ id: q.id, u: q.pos.u, v: q.pos.v })), [...d.cars, ...d.citizenCars, ...d.buses].map((v) => ({ id: v.id, pos: { wx: v.pos.wx, wy: v.pos.wy } }))];
        };
        at(t1);
        const [peds1, vehs1] = look();
        at(t2);
        const [peds2, vehs2] = look();

        const p1Map = new Map(peds1.map((p) => [p.id, p]));
        let pedMoved = 0;
        for (const p2 of peds2) {
          const p1 = p1Map.get(p2.id);
          if (!p1) continue;
          if (Math.hypot(p2.u - p1.u, p2.v - p1.v) > 1e-7) pedMoved++;
        }

        const v1Map = new Map(vehs1.map((v) => [v.id, v]));
        let vehMoved = 0;
        for (const v2 of vehs2) {
          const v1 = v1Map.get(v2.id);
          if (!v1 || !v1.pos || !v2.pos) continue;
          if (Math.hypot(v2.pos.wx - v1.pos.wx, v2.pos.wy - v1.pos.wy) > 1e-4) vehMoved++;
        }

        return {
          bucket1: Math.floor(t1 * 20),
          bucket2: Math.floor(t2 * 20),
          pedTotal: peds2.length,
          pedMoved,
          vehTotal: vehs2.length,
          vehMoved,
        };
      })()`);

      assert(
        simInterp && simInterp.bucket1 === simInterp.bucket2,
        `Sub-50ms sim check buckets diverged: ${JSON.stringify(simInterp)}`,
      );
      assert(
        simInterp.pedMoved >= 5,
        `Pedestrians did not interpolate inside the same 50ms bucket (pedMoved=${simInterp.pedMoved}/${simInterp.pedTotal}; expected >= 5)`,
      );
      assert(
        simInterp.vehMoved >= 5,
        `Vehicles did not interpolate inside the same 50ms bucket (vehMoved=${simInterp.vehMoved}/${simInterp.vehTotal}; expected >= 5)`,
      );

      // Part C: Verify deterministic ?t=10 rendering remains byte-identical across two fresh loads.
      // Close main tab first and open detTab1 -> detTab2 strictly sequentially so at most ONE
      // dpr=2 software-rendered tab is ever open at a time.
      if (tab) {
        await harness.closeTab(tab);
        tab = null;
      }

      let snap1;
      const detTab1 = await harness.openTab('/?mode=day&zoom=2&u=0.52&v=0.55&t=10', {
        width: 1280,
        height: 800,
        dpr: 2,
        blockFonts: true,
        waitReady: true,
      });
      try {
        await detTab1.waitForCameraSettled({ maxWaitMs: 950, settleMs: 140, pollMs: 60 });
        await sleep(250);
        snap1 = await detTab1.captureCanvasSample('#diorama-canvas', 96, 54);
      } finally {
        await harness.closeTab(detTab1);
      }

      let snap2;
      const detTab2 = await harness.openTab('/?mode=day&zoom=2&u=0.52&v=0.55&t=10', {
        width: 1280,
        height: 800,
        dpr: 2,
        blockFonts: true,
        waitReady: true,
      });
      try {
        await detTab2.waitForCameraSettled({ maxWaitMs: 950, settleMs: 140, pollMs: 60 });
        await sleep(250);
        snap2 = await detTab2.captureCanvasSample('#diorama-canvas', 96, 54);
      } finally {
        await harness.closeTab(detTab2);
      }

      const diff = diffCanvasSamples(snap1, snap2);
      assert(
        diff.maxDiff === 0,
        `Deterministic ?t=10 canvas snapshots diverged (maxDiff=${diff.maxDiff}, meanAbsDiff=${diff.meanAbsDiff.toFixed(3)})`,
      );
    });

    await test('T2.SM.06', 'Zooming never paints the whole ground in one picture and ends as finely as a view opened there', async () => {
      if (!tab) tab = await harness.openTab('/?mode=day&zoom=1&u=0.35&v=0.40&weather=sunny', { width: 1280, height: 800, dpr: 2, blockFonts: true, waitReady: true });
      else await tab.navigate('/?mode=day&zoom=1&u=0.35&v=0.40&weather=sunny', { waitReady: true });
      await tab.waitForCameraSettled({ maxWaitMs: 950, settleMs: 140, pollMs: 60 });
      await sleep(600);
      const before = (await tab.getDebug()).ground;
      await tab.evaluate(`(async () => {
        const vp = document.getElementById('viewport');
        const r = vp.getBoundingClientRect();
        for (let i = 0; i < 24; i++) {
          vp.dispatchEvent(new WheelEvent('wheel', { deltaY: i < 14 ? -60 : 45, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, cancelable: true }));
          await new Promise((done) => setTimeout(done, 40));
        }
      })()`);
      const settled = await tab.waitFor('window.__dioramaDebug.ground.exact === true', { timeoutMs: 6000, intervalMs: 60 });
      const after = (await tab.getDebug()).ground;
      assert(after.zooms > before.zooms, `The zoom was not drawn from the kept ground (${JSON.stringify(after)})`);
      assert(after.slices > before.slices, 'No ground was painted for the new scale');
      assert(after.full === before.full, `The whole ground was painted at once ${after.full - before.full} times during a zoom`);
      assert(settled, 'The ground stayed coarse after the zoom had come to rest');
    });

    await test('T2.SM.07', 'A device too slow for the finest picture gets a coarser one, but only while that helps', async () => {
      const seen = await tab.evaluate(`(async () => {
        const src = performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('/render/pace.js'));
        const { createPace } = await import(src);
        const run = (ms) => {
          const set = [];
          const p = createPace((share) => set.push(share));
          for (let k = 0; k < 12; k++) {
            const had = set.length;
            for (let i = 0; i < 60; i++) p.note(ms(p.share()), true);
            if (set.length !== had) set.push('changed while moving');
            for (let i = 0; i < 60; i++) p.note(ms(p.share()), false);
          }
          return set;
        };
        return { quick: run(() => 16.7), slow: run((s) => 34 * s * s), capped: run(() => 33.3) };
      })()`);
      assert(seen.quick.length === 0, `A quick device was changed: ${seen.quick}`);
      assert(JSON.stringify(seen.slow) === '[0.8]', `A slow device should settle at 0.8, got ${JSON.stringify(seen.slow)}`);
      assert(JSON.stringify(seen.capped) === '[0.8,1]', `Where it does not help the fine picture must return, got ${JSON.stringify(seen.capped)}`);
    });

    await test('T2.SM.08', 'Small figures are painted once and then only placed; what is placed does not depend on what came before', async () => {
      const seen = await tab.evaluate(`(async () => {
        const src = performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('/render/stamps.js'));
        const { place, newStamps, forgetStamps, stampStats } = await import(src);
        const show = (first) => {
          forgetStamps(); newStamps(Infinity);
          const c = document.createElement('canvas'); c.width = 60; c.height = 60; const g = c.getContext('2d', { willReadFrequently: true });
          const ball = (name, colour, x, k) => place(g, name, x, 30.4, k, (q) => [q, q, q, q], (s, q) => { s.fillStyle = colour; s.beginPath(); s.arc(0, 0, q, 0, 7); s.fill(); });
          if (first) for (let i = 0; i < 300; i++) ball('other' + i, '#248', 200, 3 + (i % 9));
          return [ball('ball', '#c42', 20.3, 7.7), ball('ball', '#c42', 40.6, 7.7), ball('huge', '#c42', 30, 200), c.toDataURL()];
        };
        const a = show(false); const b = show(true);
        forgetStamps(); newStamps(0);
        const g = document.createElement('canvas').getContext('2d');
        const late = place(g, 'late', 5, 5, 4, () => [4, 4, 4, 4], () => {});
        return { same: a[3] === b[3], small: a[0] && a[1], huge: a[2], late, sheets: stampStats().sheets };
      })()`);
      assert(seen.same, 'A figure looks different after others were painted');
      assert(seen.small && !seen.huge, `Small figures come from the sheet, huge ones do not: ${JSON.stringify(seen)}`);
      assert(!seen.late, 'A picture without time to spare painted a new figure all the same');
    });

    await test('T2.SM.05', 'Frame-pacing telemetry (frameStats) & non-stalling multi-tile pan at zoom=2', async () => {
      if (!tab) tab = await harness.openTab('/?mode=day&zoom=2&u=0.35&v=0.40', { width: 1280, height: 800, dpr: 2, blockFonts: true, waitReady: true });
      else await tab.navigate('/?mode=day&zoom=2&u=0.35&v=0.40', { waitReady: true });
      await tab.waitForCameraSettled({ maxWaitMs: 950, settleMs: 140, pollMs: 60 });

      const prevExc = tab.exceptions.length;
      const prevErr = tab.consoleErrors.length;
      const prevHttp = tab.localHttpErrors.length;
      const prevFail = tab.localLoadFailures.length;

      const dbg0 = await tab.getDebug();
      assert(dbg0 && typeof dbg0 === 'object', 'window.__dioramaDebug missing');

      // Preserve all 13 existing Contract #5 keys
      const missingKeys = REQUIRED_DEBUG_KEYS.filter((k) => !(k in dbg0));
      assert(
        missingKeys.length === 0,
        `window.__dioramaDebug missing existing Contract #5 keys: ${missingKeys.join(', ')}`,
      );

      // Verify additive frameStats object
      const fs0 = dbg0.frameStats;
      assert(
        fs0 && typeof fs0 === 'object',
        'window.__dioramaDebug.frameStats missing (required v12 frame-pacing telemetry)',
      );
      for (const k of ['fps', 'p95FrameMs', 'tileInflight', 'tileCacheSize']) {
        assert(
          typeof fs0[k] === 'number' && Number.isFinite(fs0[k]) && fs0[k] >= 0,
          `frameStats.${k} must be a finite non-negative number, got ${fs0[k]}`,
        );
      }
      assert(
        typeof fs0.rafActive === 'boolean',
        `frameStats.rafActive must be boolean, got ${typeof fs0.rafActive} (${fs0.rafActive})`,
      );

      // Pan across 4+ tiles at zoom=2: 6 drags of (-580, -240) CSS px = 1883 direct master px
      // (mathematically guarantees >= 1500 master px even with zero inertial coasting).
      const vp = await tab.evaluate(`(() => {
        const r = document.getElementById('viewport').getBoundingClientRect();
        return { x: r.left + r.width * 0.78, y: r.top + r.height * 0.70 };
      })()`);

      for (let i = 0; i < 6; i++) {
        await dispatchFastDrag(tab, vp.x, vp.y, -580, -240, 6, 12);
        await sleep(140);
      }
      await tab.waitForCameraSettled({ maxWaitMs: 950, settleMs: 140, pollMs: 60 });

      // What is in view must be complete within 2 s; the tiles fetched ahead around it come to an end after that
      const complete = await tab.waitFor(
        `(() => {
          const t = window.__dioramaDebug?.frameStats?.tiles;
          return Boolean(t && t.visible > 0 && t.loaded >= t.visible);
        })()`,
        { timeoutMs: 2000, intervalMs: 80 },
      );
      assert(complete, 'tiles in view still missing 2 s after the pan');
      const drained = await tab.waitFor(
        `(() => {
          const d = window.__dioramaDebug;
          return Boolean(d && d.frameStats && d.frameStats.tileInflight === 0);
        })()`,
        { timeoutMs: 10000, intervalMs: 80 },
      );

      const dbg1 = await tab.getDebug();
      const fs1 = dbg1.frameStats;
      const worldMovedPx = Math.hypot((dbg1.u - dbg0.u) * masterW, (dbg1.v - dbg0.v) * masterH);

      assert(
        worldMovedPx >= 1500,
        `Multi-tile pan moved only ${worldMovedPx.toFixed(0)} master px (expected >= 1500 px across 4+ tiles)`,
      );
      assert(
        fs1.tileCacheSize <= 128,
        `frameStats.tileCacheSize=${fs1.tileCacheSize} exceeded LRU cap of 128`,
      );
      assert(
        drained, // the next batch fetched ahead may already have begun
        `frameStats.tileInflight did not drain to 0 after pan settle (got ${fs1.tileInflight})`,
      );
      assert(
        typeof fs1.rafActive === 'boolean' &&
          Number.isFinite(fs1.fps) && fs1.fps >= 0 &&
          Number.isFinite(fs1.p95FrameMs) && fs1.p95FrameMs >= 0,
        `Invalid post-pan frameStats: ${JSON.stringify(fs1)}`,
      );

      assert(tab.exceptions.length === prevExc, `JS exceptions during multi-tile pan: ${tab.exceptions.slice(prevExc).join('; ')}`);
      assert(tab.consoleErrors.length === prevErr, `Console errors during multi-tile pan: ${tab.consoleErrors.slice(prevErr).join('; ')}`);
      assert(tab.localHttpErrors.length === prevHttp, `HTTP >=400 errors during multi-tile pan: ${tab.localHttpErrors.slice(prevHttp).map((e) => `${e.status} ${e.url}`).join('; ')}`);
      assert(tab.localLoadFailures.length === prevFail, `Local load failures during multi-tile pan: ${tab.localLoadFailures.slice(prevFail).map((e) => `${e.errorText} ${e.url}`).join('; ')}`);
    });
  } finally {
    if (tab) await harness.closeTab(tab);
  }
}

runNodeSuite({
  tier: 2,
  suiteName: 'tier2_smoothness',
  runTests,
});
