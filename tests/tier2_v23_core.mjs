#!/usr/bin/env node
/**
 * Tapping, following, the closest zoom, the bells by hand, the album, and that houses tell nothing.
 *
 *   node tests/tier2_v23_core.mjs
 */
import { assert, runNodeSuite } from './lib/cdp_harness.mjs';

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const LIVE = '/?weather=sunny&sidebar=0&date=2026-09-08';

/** Where something of a kind is in the window, the one next to the middle. */
const NEAR = (test) => `(() => { const { engine, cam } = window.__dioramaDebug.probe(); let best = null, bd = 1e9;
  for (const e of engine._inspectables) { if (!(${test})(e)) continue; const x = (cam.offsetX + e.wx * cam.scale) / cam.dpr, y = (cam.offsetY + e.wy * cam.scale) / cam.dpr;
    if (x < 390 || x > 1200 || y < 90 || y > 690) continue; const d = Math.hypot(x - 640, y - 400); if (d < bd) { bd = d; best = { x, y, id: e.id, kind: e.kind }; } } return best; })()`;
/** Taps it in the same moment: a bird does not wait until the message has gone to the browser and back. */
const TAP = (test) => `(() => { const at = ${NEAR(test).replace(/;$/, '')}; if (!at) return null; const v = document.elementFromPoint(at.x, at.y - 2), o = { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: at.x, clientY: at.y - 2, button: 0, buttons: 1 };
  v.dispatchEvent(new PointerEvent('pointerdown', o)); v.dispatchEvent(new PointerEvent('pointerup', { ...o, buttons: 0 })); return at; })()`;
const until = async (tab, code, ms = 15000) => { const end = Date.now() + ms; let v = null; while (!v && Date.now() < end) { v = await tab.evaluate(code); if (!v) await sleep(250); } return v; };

async function runTests(harness, test) {
  await test('T2.V23.01', 'A tap on something that moves: the camera follows it at once and keeps it in view', async () => {
    const tab = await harness.openTab(`${LIVE}&time=08:00&u=0.45&v=0.38&zoom=0.4`, { width: 1280, height: 800, dpr: 1, waitReady: true });
    try {
      for (const [name, kinds, u, v] of [['animal', ['wildlife'], 0.45, 0.38], ['vehicle', ['car', 'postal', 'cyclist'], 0.583, 0.547]]) {      // vehicles on the Seestrasse: the animal may have led us to a quiet corner
        await tab.evaluate(`window.__dioramaDebug.view.go(${u}, ${v}, 0.4)`); await sleep(1500);
        const at = await until(tab, TAP(`(e) => ${JSON.stringify(kinds)}.includes(e.kind) && !/^(heron|cormorant|frog):/.test(e.id)`));
        assert(at, `no ${name} in view`);
        const mode = await tab.evaluate('window.__dioramaDebug.followTarget');
        assert(mode && mode.startsWith('ent:'), `${name}: nothing is followed after the tap on ${JSON.stringify(at)}, got ${mode}, card ${await tab.evaluate("document.getElementById(\"insp-title\").textContent")}`);
        await sleep(2600);
        const q = await tab.evaluate('(() => { const d = window.__dioramaDebug, { cam, engine } = d.probe(), p = engine.find(d.followTarget.slice(4)); return p && { x: (cam.offsetX + p.wx * cam.scale) / cam.dpr, y: (cam.offsetY + p.wy * cam.scale) / cam.dpr, card: !document.getElementById("life-card").classList.contains("hidden") }; })()');
        assert(q && q.x > 420 && q.x < 1100 && q.y > 200 && q.y < 600, `${name}: not kept in view, ${JSON.stringify(q)}`);
        assert(q.card, `${name}: no card`);
        await tab.evaluate("window.__dioramaDebug.view.follow(null); document.querySelector('.lc-close').click(); window.__dioramaDebug.view.zoom(0.4)");
        await sleep(700);
      }
      assert(tab.exceptions.length === 0, tab.exceptions.join('; '));
    } finally { await harness.closeTab(tab); }
  });

  await test('T2.V23.01b', 'A real finger stays down for a moment and slips a little: people, cars and boats are followed all the same, steadily, and nobody is followed home', async () => {
    const tab = await harness.openTab('/?weather=sunny&sidebar=0&date=2026-06-24&time=12:10', { width: 1280, height: 800, dpr: 1, waitReady: true });
    try {
      // to where a resident is walking, then a tap that takes 120 ms while the picture is drawn on
      const go = (n) => `(() => { const D = window.__dioramaDebug, { engine } = D.probe(), c = engine._ctx, L = c.shared.town.life.people.filter((me) => me.walker && !me.walker.gone && !me.walker.hidden); if (L.length < 6) return null;
        D.view.follow(null); D.view.card.close(); const g = engine.getFollowTarget('citizen:' + L[${n}].c.id, c.worldW, c.worldH); D.view.go(g.wx / c.worldW, g.wy / c.worldH, 1); return L[${n}].c.id; })()`;
      const slow = (test) => `(async () => { const at = ${NEAR(test).replace(/;$/, '')}; if (!at) return null; const v = document.elementFromPoint(at.x, at.y - 3), o = { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: at.x, clientY: at.y - 3, button: 0, buttons: 1 }, wait = (ms) => new Promise((r) => setTimeout(r, ms));
        v.dispatchEvent(new PointerEvent('pointerdown', o)); await wait(60); for (const d of [3, 0, 3]) { v.dispatchEvent(new PointerEvent('pointermove', { ...o, clientX: at.x + d })); await wait(20); } v.dispatchEvent(new PointerEvent('pointerup', { ...o, buttons: 0 })); return { ...at, mode: window.__dioramaDebug.followTarget }; })()`;
      for (const n of [1, 3, 5]) {
        const who = await until(tab, go(n)); await sleep(700);
        const got = await until(tab, slow("(e) => e.kind === 'citizen'"));
        assert(got && got.mode === `citizen:${await tab.evaluate(`window.__dioramaDebug.probe().engine._inspectables.find((e) => e.id === '${got && got.id}').citizenId`)}`, `person ${n} (${who}): ${JSON.stringify(got)}`);
      }
      // the camera and the person go on together: from picture to picture the person hardly moves in the window
      await sleep(1800);
      const shake = await tab.evaluate(`new Promise((done) => { const D = window.__dioramaDebug, { engine } = D.probe(), c = engine._ctx, A = []; const f = () => { const { cam } = D.probe(), q = engine.getFollowTarget(D.followTarget, c.worldW, c.worldH); if (q) A.push([cam.offsetX + q.wx * cam.scale, cam.offsetY + q.wy * cam.scale]); if (A.length < 60) requestAnimationFrame(f); else done(Math.max(...A.slice(1).map((a, i) => Math.hypot(a[0] - A[i][0], a[1] - A[i][1])))); }; f(); setTimeout(() => done(-1), 20000); })`);
      assert(shake >= 0 && shake < 1, `the followed person jumps by ${shake} px`);
      const home = await tab.evaluate("(() => { const T = window.__dioramaDebug.probe().engine._ctx.shared.town, me = T.life.people.find((q) => q.state === 'home' || (q.state === 'indoor' && q.place === 'home')); return me ? { at: T.citizenSim.whereIs(me.c.id), seen: T.citizenSim.getCitizenById(me.c.id).seen } : null; })()");
      assert(home && home.at === null && home.seen === false, `somebody at home has a place: ${JSON.stringify(home)}`);
      await tab.evaluate("window.__dioramaDebug.view.follow(null); window.__dioramaDebug.view.card.close(); window.__dioramaDebug.view.go(0.62, 0.60, 0.6)"); await sleep(700);
      const boat = await until(tab, slow("(e) => e.kind === 'boat' && !e.still"));
      assert(boat && boat.mode === `ent:${boat.id}`, `boat: ${JSON.stringify(boat)}`);
      assert(tab.exceptions.length === 0, tab.exceptions.join('; '));
    } finally { await harness.closeTab(tab); }
  });

  await test('T2.V23.01c', 'Whoever is followed stays behind buildings and trees like everybody else', async () => {
    const tab = await harness.openTab('/?weather=sunny&sidebar=0&date=2026-06-24&time=12:10', { width: 1280, height: 800, dpr: 1, waitReady: true });
    try {
      const hidden = await until(tab, `(async () => { const D = window.__dioramaDebug, { engine } = D.probe(), c = engine._ctx, T = c.shared.town, P = {}, v = [...document.scripts].map((s) => s.src).find((s) => s.includes('app.js')).split('?')[1];
        const { project } = await import(new URL('js/town/net.js?' + v, location.href.split('?')[0]).href);
        for (const me of T.life.people) { if (!me.walker || me.walker.gone || me.walker.hidden) continue; const g = engine.getFollowTarget('citizen:' + me.c.id, c.worldW, c.worldH); if (!g) continue;
          const at = c.depthMgr.isOccludedAt.bind(c.depthMgr), k = 4 * c.wScale, d16 = project(me.walker.x, me.walker.y, me.walker.z, P).d16;
          if ([[0, 0], [0, 1], [0, 1.7], [-0.4, 1], [0.4, 1]].every(([dx, up]) => at(g.wx + dx * k, g.wy - up * k, d16, c.worldW, c.worldH))) { D.view.go(g.wx / c.worldW, g.wy / c.worldH, 1.5); D.view.follow('citizen:' + me.c.id); return me.c.id; } } return null; })()`);
      assert(hidden, 'nobody walks behind a building');
      await sleep(1500);
      const drawn = await tab.evaluate("(() => { const { engine, cam } = window.__dioramaDebug.probe(), p = engine._plugins.map((q) => q.plugin || q).find((q) => q.id === 'pedestrians'), L = p.getDrawables(cam, engine._ctx); return { all: L.length, free: L.filter((d) => !d.depthMasked || d.layer !== 'ground_y').length, followed: engine._ctx.shared.followedId }; })()");
      assert(drawn.followed === hidden && drawn.all > 0 && drawn.free === 0, `drawn over the buildings: ${JSON.stringify(drawn)}`);
      assert(tab.exceptions.length === 0, tab.exceptions.join('; '));
    } finally { await harness.closeTab(tab); }
  });

  await test('T2.V23.02', 'The closest zoom is 2x, by the button and by the address of the page', async () => {
    const tab = await harness.openTab('/?t=10&zoom=9&u=0.45&v=0.38', { width: 1000, height: 700, dpr: 1, waitReady: true });
    try {
      assert(Math.abs((await tab.getDebug()).scale - 2) < 0.01, 'zoom=9 does not end at 2x');
      await tab.clickSelector('#btn-zoom-1x'); await tab.waitForCameraSettled();
      assert(Math.abs((await tab.getDebug()).scale - 1) < 0.02, 'button 1x');
      await tab.clickSelector('#btn-zoom-2x'); await tab.waitForCameraSettled();
      const text = await tab.evaluate("document.getElementById('zoom-readout').textContent");
      assert(Math.abs((await tab.getDebug()).scale - 2) < 0.02 && text === '2×', `button 2x, shown as ${text}`);
    } finally { await harness.closeTab(tab); }
  });

  await test('T2.V23.03', 'A tap on a church tower rings the bells of that church only; a house tells nothing', async () => {
    const tab = await harness.openTab(`${LIVE}&time=14:07&u=0.29&v=0.305&zoom=0.8`, { width: 1280, height: 800, dpr: 1, waitReady: true });
    try {
      const at = await until(tab, NEAR("(e) => e.id === 'tower:reformierte'"));
      assert(at, 'the tower is not there');
      await tab.clickPoint(at.x, at.y - 40);
      const pulls = await tab.evaluate('Object.keys(window.__dioramaDebug.probe().engine._ctx.shared.bellPulls || {}).join()');
      assert(pulls === 'reformierte', `rings: ${pulls}`);
      assert(await tab.evaluate('/"bells"/.test(localStorage.getItem("kilchberg.album") || "")'), 'no stamp for the bells');
      const towers = await tab.evaluate("window.__dioramaDebug.probe().engine._inspectables.filter((e) => e.kind === 'tower').length");
      assert(towers >= 1, 'no towers');
      const quiet = await tab.evaluate(`(() => { const { engine, cam } = window.__dioramaDebug.probe(), r = { left: 0, top: 0, width: 1280, height: 800 }; let n = 0, moving = 0; for (let x = 400; x < 1200; x += 40) for (let y = 120; y < 680; y += 40) { const e = engine.hitTest(x, y, r, cam, null, false); if (e && !e.kind) n++; if (e && /house|building/.test(e.kind)) moving++; } return n + moving; })()`);
      assert(quiet === 0, 'a house can be tapped');
      assert(await tab.evaluate("!document.getElementById('search-input') && !('selectedBuilding' in window.__dioramaDebug)"), 'search or house card left over');
    } finally { await harness.closeTab(tab); }
  });

  await test('T2.V23.04', 'The album: what is seen or tapped earns its stamp once, and it can be opened', async () => {
    const tab = await harness.openTab('/?weather=sunny&sidebar=0&date=2026-08-01&time=21:40&u=0.5&v=0.52&zoom=0.12', { width: 1000, height: 800, dpr: 1, waitReady: true });
    try {
      assert(await until(tab, '/"national_day"/.test(localStorage.getItem("kilchberg.album") || "")', 12000), 'no stamp for the fireworks');
      await tab.clickSelector('#btn-album');
      const page = await tab.evaluate("({ all: document.querySelectorAll('.stamp').length, got: document.querySelectorAll('.stamp.is-got').length, drawn: [...document.querySelectorAll('.stamp-art')].every((s) => s.childElementCount > 3), text: document.getElementById('album-count').textContent })");
      assert(page.all >= 20 && page.got >= 1 && page.drawn && page.text === `${page.got}/${page.all}`, JSON.stringify(page));
      await tab.evaluate("document.querySelector('[data-stamp=national_day]').click()");
      assert(await tab.evaluate("/Take me there/.test(document.querySelector('.lc-foot').textContent)"), 'no way back to a found one');
      await tab.evaluate("document.querySelector('.lc-back').click(); document.querySelector('[data-stamp=minerva]').click()");
const open = await tab.evaluate("({ title: document.getElementById('insp-title').textContent, sub: document.getElementById('insp-sub').textContent, text: document.getElementById('insp-specs').textContent, foot: document.querySelector('.lc-foot').classList.contains('hidden') })");
      assert(/Not found yet/.test(open.sub) && open.foot, `a stamp that is not found: ${JSON.stringify(open)}`);
      assert(!/Minerva|1835|20 June|19 July|09:20/.test(open.title + open.sub + open.text) && /ghost/.test(open.text) && /launched/.test(open.text) && /far from the shore of Bendlikon/.test(open.text), `the riddle says too much or too little: ${JSON.stringify(open)}`);
      const hints = []; for (let i = 0; i < 2; i++) { await tab.evaluate("document.querySelector('[data-hint]').click()"); hints.push(await tab.evaluate("document.getElementById('insp-specs').textContent")); }
      assert(/Minerva/.test(hints[0]) && !/20 June/.test(hints[0]) && /20 June/.test(hints[1]) && /19 July/.test(hints[1]) && await tab.evaluate("!document.querySelector('[data-hint]')"), `the hints: ${JSON.stringify(hints)}`);
      assert(await tab.evaluate("!document.querySelector('[data-stamp=mx5], [data-stamp=cyclist], [data-stamp=fox], [data-stamp=owl], [data-stamp=heron], [data-stamp=hedgehog], [data-stamp=snowman], [data-stamp=umbrellas]')"), 'something is listed that has nothing to do with Kilchberg');
      await tab.evaluate("document.querySelector('.lc-back').click(); document.querySelector('[data-stamp=national_day]').click()");
      const told = await tab.evaluate("document.getElementById('insp-title').textContent + ' | ' + document.getElementById('insp-specs').textContent");
      assert(/1 August fireworks/.test(told) && /1291/.test(told) && /Breitloo/.test(told), `no story after finding: ${told}`);
      const thin = await tab.evaluate("import(new URL('js/ui/album.js' + new URL([...document.scripts].map((s) => s.src).find((s) => /app\\.js/.test(s))).search, location.href.split('?')[0]).href).then((m) => m.FINDS.filter((f) => !(f.riddle.length > 60 && !(/\d\d:\d\d/.test(f.riddle) && /Bendlikon|Seebad|Naville|Sulzergut|Stockengut|Morfanlage|Dorfplatz|Schulhaus|Gemeindehaus|Broelberg|Tannenweg|Elisabeth/.test(f.riddle)) && f.hint.length === 2 && f.hint.every(Boolean) && f.story.length > 90 && f.when && f.where) || f.riddle.toLowerCase().includes(f.name.toLowerCase())).map((f) => f.id).join())");
      assert(thin === '', `without riddle, hints or story, or the riddle gives the name away: ${thin}`);
      assert(tab.exceptions.length === 0, tab.exceptions.join('; '));
    } finally { await harness.closeTab(tab); }
  });

  await test('T2.V23.05', 'The cyclist really rides: out in the evening and home again', async () => {
    const ME = "((o, x) => o ? [o.wx / x.worldW, o.wy / x.worldH] : null)(window.__dioramaDebug.probe().engine._inspectables.find((e) => e.id === 'own_cyclist'), window.__dioramaDebug.probe().engine._ctx)";
    for (const time of ['17:00:10', '18:59']) {
      const tab = await harness.openTab(`/?weather=sunny&sidebar=0&date=2026-06-12&time=${time}&u=0.33&v=0.6&zoom=0.4`, { width: 800, height: 700, dpr: 1, waitReady: true });
      try {
        const a = await until(tab, ME, 9000); assert(a, `${time}: there is no cyclist`);
        const b = await until(tab, `((p) => p && Math.hypot(p[0] - ${a[0]}, p[1] - ${a[1]}) > 0.004 ? p : null)(${ME})`, 9000); assert(b, `${time}: the cyclist does not move`);
      } finally { await harness.closeTab(tab); }
    }
  });
}

runNodeSuite({ tier: 2, suiteName: 'tier2_v23_core', runTests });
