#!/usr/bin/env node
// v33.13 verification: Look 1 (Frosted Arctic Ice) top-corner Eggs & Cinema,
// collapsible unified bottom dock above full-width expandable credits,
// upward time popover, always-crisp opacity:1 controls, and zero errors/clipping
// across Desktop (1280x800), Mobile (390x844), and Compact Mobile (360x800).

import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(REPO_ROOT, 'docs');
const CHROME_BIN = process.env.CHROME_BIN || '/home/greg/.cache/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
};

const server = http.createServer((req, res) => {
  let u = decodeURIComponent((req.url || '/').split('?')[0]);
  if (u === '/') u = '/index.html';
  const fp = path.join(DOCS_DIR, u);
  if (!fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream' });
  fs.createReadStream(fp).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kc-v3313-'));
const proc = spawn(
  CHROME_BIN,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--js-flags=--max-old-space-size=256',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDir}`,
    'about:blank',
  ],
  { stdio: ['ignore', 'ignore', 'pipe'] },
);

let ws;
let passed = 0;
try {
  const pf = path.join(userDir, 'DevToolsActivePort');
  const t0 = Date.now();
  while (!fs.existsSync(pf) || !fs.readFileSync(pf, 'utf8').trim()) {
    if (Date.now() - t0 > 15000) throw new Error('Timed out waiting for DevToolsActivePort');
    await sleep(80);
  }
  const [dp, wp] = fs.readFileSync(pf, 'utf8').trim().split('\n');
  ws = new WebSocket(`ws://127.0.0.1:${dp.trim()}${wp.trim()}`);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));

  let id = 0;
  const pend = new Map();
  const exceptions = [];
  const consoleErrors = [];
  const localErrors = [];
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) {
      const { res, rej } = pend.get(m.id);
      pend.delete(m.id);
      m.error ? rej(new Error(m.error.message)) : res(m.result);
    } else if (m.method === 'Runtime.exceptionThrown') {
      exceptions.push(m.params?.exceptionDetails?.text || 'Exception');
    } else if (m.method === 'Runtime.consoleAPICalled' && m.params?.type === 'error') {
      consoleErrors.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
    } else if (m.method === 'Network.responseReceived') {
      const r = m.params?.response;
      if (r && r.url.startsWith(`http://127.0.0.1:${port}`) && r.status >= 400) {
        localErrors.push(`${r.status} ${r.url}`);
      }
    }
  });
  const send = (m, p = {}, s) => new Promise((res, rej) => {
    const mid = ++id;
    pend.set(mid, { res, rej });
    ws.send(JSON.stringify(s ? { id: mid, method: m, params: p, sessionId: s } : { id: mid, method: m, params: p }));
  });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Page.enable', {}, sessionId);
  await send('Runtime.enable', {}, sessionId);
  await send('Network.enable', {}, sessionId);

  const evalJs = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text || 'Eval error');
    return r.result?.value;
  };
  const test = async (name, fn) => {
    await fn();
    passed++;
    console.log(`PASS: ${name}`);
  };
  const waitReady = async () => {
    const deadline = Date.now() + 25000;
    while (Date.now() < deadline) {
      const ok = await evalJs('Boolean(window.__dioramaDebug && window.__dioramaDebug.livingInitialized)');
      if (ok) { await sleep(350); return; }
      await sleep(150);
    }
    throw new Error('Timed out waiting for __dioramaDebug.livingInitialized');
  };
  const rectFn = `const rect = (id) => { const el = document.getElementById(id); if (!el) return null; const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') return null; const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: r.width, h: r.height, sw: el.scrollWidth, cw: el.clientWidth, op: Number(cs.opacity) }; };`;

  const viewports = [
    { label: 'Desktop 1280x800', width: 1280, height: 800, mobile: false },
    { label: 'Mobile 390x844', width: 390, height: 844, mobile: true },
    { label: 'Compact 360x800', width: 360, height: 800, mobile: true },
  ];

  for (const vp of viewports) {
    await send('Emulation.setDeviceMetricsOverride', { width: vp.width, height: vp.height, deviceScaleFactor: 2, mobile: vp.mobile }, sessionId);
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/?t=10` }, sessionId);
    await waitReady();

    await test(`${vp.label}: top corners, open dock, full-width credits, gap >= 6px, zero overflow/clipping`, async () => {
      const m = await evalJs(`(() => {
        ${rectFn}
        const rows = [...document.querySelectorAll('#bottom-dock .dock-row')].map((el) => ({ sw: el.scrollWidth, cw: el.clientWidth, r: el.getBoundingClientRect() }));
        return {
          vw: window.innerWidth, vh: window.innerHeight,
          eggs: rect('btn-album'),
          cinema: rect('btn-cinema'),
          dock: rect('bottom-dock'),
          handle: rect('bottom-dock-handle'),
          attr: rect('data-attribution'),
          rows: rows.map((x) => ({ sw: x.sw, cw: x.cw, left: x.r.left, right: x.r.right })),
          dockHasEggs: !!document.querySelector('#bottom-dock #btn-album'),
          dockHasCinema: !!document.querySelector('#bottom-dock #btn-cinema'),
        };
      })()`);
      assert.ok(m.eggs && m.cinema && m.dock && m.attr, `Missing expected visible controls: ${JSON.stringify(m)}`);
      assert.equal(m.handle, null, 'Handle should be hidden while dock is open');
      assert.equal(m.dockHasEggs, false, '#btn-album must not be inside #bottom-dock');
      assert.equal(m.dockHasCinema, false, '#btn-cinema must not be inside #bottom-dock');
      assert.ok(m.eggs.left <= 16 && m.eggs.top <= 16, `Eggs not top-left: ${JSON.stringify(m.eggs)}`);
      assert.ok(m.cinema.right >= m.vw - 16 && m.cinema.top <= 16, `Cinema not top-right: ${JSON.stringify(m.cinema)}`);
      assert.ok(m.attr.w >= m.vw - 29, `Credits strip not full width: ${m.attr.w} vs vw=${m.vw}`);
      const gap = m.attr.top - m.dock.bottom;
      assert.ok(gap >= 6, `Dock/credits gap < 6px: ${gap.toFixed(1)}px`);
      assert.ok(m.attr.bottom <= m.vh + 1 && m.dock.left >= -1 && m.dock.right <= m.vw + 1, `Clipped viewport: ${JSON.stringify(m)}`);
      for (const [idx, r] of m.rows.entries()) {
        assert.ok(r.sw <= r.cw + 1, `Row ${idx + 1} overflow: sw=${r.sw} > cw=${r.cw}`);
      }
      assert.equal(m.dock.op, 1, `Expected dock opacity=1, got ${m.dock.op}`);
      assert.equal(m.eggs.op, 1, `Expected eggs opacity=1, got ${m.eggs.op}`);
      assert.equal(m.cinema.op, 1, `Expected cinema opacity=1, got ${m.cinema.op}`);
      assert.equal(m.attr.op, 1, `Expected credits opacity=1, got ${m.attr.op}`);
    });

    await test(`${vp.label}: dock collapse/expand toggle keeps credits full-width & live handle populated`, async () => {
      await evalJs(`document.getElementById('btn-dock-collapse').click()`);
      await sleep(100);
      const col = await evalJs(`(() => {
        ${rectFn}
        return {
          vw: window.innerWidth,
          dock: rect('bottom-dock'),
          handle: rect('bottom-dock-handle'),
          attr: rect('data-attribution'),
          handleTime: document.getElementById('dock-handle-time')?.textContent?.trim(),
          handleHasSvg: !!document.querySelector('#dock-handle-weather svg'),
        };
      })()`);
      assert.equal(col.dock, null, 'Dock should hide when collapsed');
      assert.ok(col.handle && col.attr, 'Handle and credits should remain visible');
      assert.ok(col.attr.w >= col.vw - 29, `Credits shrunk when dock collapsed: ${col.attr.w} vs vw=${col.vw}`);
      assert.ok(col.attr.top - col.handle.bottom >= 6, `Handle/credits gap too small: ${(col.attr.top - col.handle.bottom).toFixed(1)}px`);
      assert.match(col.handleTime || '', /^\d{2}:\d{2}$/, `Expected HH:MM in handle, got ${col.handleTime}`);
      assert.equal(col.handleHasSvg, true, 'Expected live weather SVG in collapsed handle');
      assert.ok(Math.abs(((col.handle.left + col.handle.right) / 2) - col.vw / 2) < 2, 'Collapsed handle should be centered');

      await evalJs(`document.getElementById('bottom-dock-handle').click()`);
      await sleep(100);
      const exp = await evalJs(`(() => { ${rectFn} return { dock: rect('bottom-dock'), handle: rect('bottom-dock-handle') }; })()`);
      assert.ok(exp.dock && exp.handle === null, 'Dock did not reopen on handle click');
    });

    await test(`${vp.label}: time popover opens upward cleanly inside viewport`, async () => {
      await evalJs(`document.getElementById('btn-time-picker').click()`);
      await sleep(100);
      const pop = await evalJs(`(() => {
        ${rectFn}
        return { vw: window.innerWidth, vh: window.innerHeight, dock: rect('bottom-dock'), pop: rect('clock-time-popover') };
      })()`);
      assert.ok(pop.pop, 'Time popover did not open');
      assert.ok(pop.pop.top >= 0 && pop.pop.left >= 0 && pop.pop.right <= pop.vw + 1, `Time popover clipped: ${JSON.stringify(pop)}`);
      assert.ok(pop.pop.bottom <= pop.dock.top + 1, `Time popover should open upward above dock: pop.bottom=${pop.pop.bottom.toFixed(1)} vs dock.top=${pop.dock.top.toFixed(1)}`);
      await evalJs(`document.getElementById('btn-time-picker').click()`);
      await sleep(80);
    });

    await test(`${vp.label}: credits expand full-width upward, hide dock behind it, and close cleanly`, async () => {
      await evalJs(`document.getElementById('data-attr-toggle').click()`);
      await sleep(120);
      const open = await evalJs(`(() => {
        ${rectFn}
        return { vw: window.innerWidth, vh: window.innerHeight, dock: rect('bottom-dock'), attr: rect('data-attribution'), expanded: document.getElementById('data-attribution').classList.contains('is-expanded') };
      })()`);
      assert.equal(open.expanded, true, 'Credits did not expand');
      assert.equal(open.dock, null, 'Dock should hide behind expanded credits drawer');
      assert.ok(open.attr.w >= open.vw - 29, `Expanded credits not full width: ${open.attr.w} vs ${open.vw}`);
      assert.ok(open.attr.top >= 0 && open.attr.bottom <= open.vh + 1, `Expanded credits clipped: ${JSON.stringify(open.attr)}`);

      await evalJs(`document.getElementById('data-attr-close').click()`);
      await sleep(100);
      const closed = await evalJs(`(() => { ${rectFn} return { dock: rect('bottom-dock'), expanded: document.getElementById('data-attribution').classList.contains('is-expanded') }; })()`);
      assert.equal(closed.expanded, false, 'Credits close button failed');
      assert.ok(closed.dock, 'Dock did not reappear after closing credits');

      await evalJs(`document.getElementById('data-attr-toggle').click()`);
      await sleep(80);
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, sessionId);
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }, sessionId);
      await sleep(80);
      const escClosed = await evalJs(`document.getElementById('data-attribution').classList.contains('is-expanded')`);
      assert.equal(escClosed, false, 'Escape failed to close expanded credits');
    });
  }

  await test('Live mode: controls remain at opacity 1 after map scroll and wait (no auto-fade)', async () => {
    await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/` }, sessionId);
    await waitReady();
    await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 195, y: 400, deltaX: 0, deltaY: -120 }, sessionId);
    await sleep(600);
    const ops = await evalJs(`({
      dock: Number(getComputedStyle(document.getElementById('bottom-dock')).opacity),
      eggs: Number(getComputedStyle(document.getElementById('btn-album')).opacity),
      cinema: Number(getComputedStyle(document.getElementById('btn-cinema')).opacity),
      attr: Number(getComputedStyle(document.getElementById('data-attribution')).opacity),
      varOp: getComputedStyle(document.body).getPropertyValue('--chrome-opacity').trim(),
    })`);
    assert.deepEqual(ops, { dock: 1, eggs: 1, cinema: 1, attr: 1, varOp: '1' }, `Controls unexpectedly faded: ${JSON.stringify(ops)}`);
  });

  await test('Zero JS exceptions, console errors, or local HTTP 4xx/5xx responses', async () => {
    assert.deepEqual(exceptions, [], `JS exceptions: ${exceptions.join('; ')}`);
    assert.deepEqual(consoleErrors, [], `console.error: ${consoleErrors.join('; ')}`);
    assert.deepEqual(localErrors, [], `Local HTTP errors: ${localErrors.join('; ')}`);
  });

  console.log(`\nALL ${passed}/${passed} v33.13 Frosted Arctic Ice dock checks PASSED`);
} finally {
  try { ws?.close(); } catch {}
  try { proc.kill('SIGKILL'); } catch {}
  try { server.close(); } catch {}
  try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {}
}
