#!/usr/bin/env node
/**
 * Tier 2 (4-Tier Opaque-Box E2E) — Kilchberg World Loading Progress Bar, Deterministic Parity & Guardrails.
 * (24h directed timelapse tests removed along with the timelapse feature in v33.8.)
 *
 *   T2.V18.01 Initial World Loading Progress Bar Lifecycle (#boot-loader 0->100%, monotonic, dismiss)
 *   T2.V18.02 Deterministic /?t=10 Parity, Layout Non-Regression & Timelapse Removal Check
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
  await test('T2.V18.02', 'Deterministic /?t=10 Parity, Layout Non-Regression & Timelapse Removal', async () => {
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
          const clock = document.getElementById('kilchberg-clock')?.getBoundingClientRect();
          const nav = document.querySelector('.nav-overlay')?.getBoundingClientRect();
          return {
            loaderDisplay: loader ? getComputedStyle(loader).display : null,
            loading: window.__dioramaDebug?.loading || null,
            hasDeterministicClass: document.documentElement.classList.contains('deterministic-boot'),
            hasBtnTimelapse: !!document.getElementById('btn-timelapse'),
            hasDebugTimelapse: 'timelapse' in (window.__dioramaDebug || {}),
            clock: clock ? { left: clock.left, right: clock.right, top: clock.top, bottom: clock.bottom, width: clock.width, height: clock.height } : null,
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
    assert(runA.info.hasBtnTimelapse === false, 'Expected #btn-timelapse removed');
    assert(runA.info.hasDebugTimelapse === false, 'Expected window.__dioramaDebug.timelapse removed');
    assert(!rectsOverlap(runA.info.clock, runA.info.nav), 'Expected zero overlap between #kilchberg-clock and .nav-overlay');
    const diff = diffCanvasSamples(runA.sample, runB.sample);
    assert(diff.maxDiff === 0, `Expected exact 0-diff /?t=10 canvas parity, got maxDiff=${diff.maxDiff}`);
    return '0-diff /?t=10 parity verified, deterministic-boot active, timelapse removed, 0 HUD overlap';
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
