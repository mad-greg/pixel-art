/**
 * The sound of the diorama: on and off, the device, and ten times a second the question what is to be heard now.
 *
 * Browsers allow sound only after a click, a touch or a key. Until then nothing is fetched and nothing computed.
 */
import { createBank } from './bank.js?v=33.13';
import { earOf } from './ear.js?v=33.13';
import { GROUPS } from './kinds.js?v=33.13';
import { createMixer } from './mixer.js?v=33.13';
import { createWorld } from './world.js?v=33.13';

const BEAT = 90, LOUD = 2;

export function createAudioEngine({ assetVer = '', defaultEnabled = true, getCamera, getWorldSize, getScene, getFacts } = {}) {
  let on = !!defaultEnabled, pending = false, tried = false, heard = false, waiting = false, bound = false;
  let ctx = null, bank = null, mixer = null, world = null, timer = null, sleep = null, last = 0, lastTidy = 0, cost = 0;
  const gains = Object.fromEntries(GROUPS.map((g) => [g, 0]));
  const small = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const button = () => (typeof document === 'undefined' ? null : document.getElementById('btn-toggle-sound'));

  function show() {
    const b = button(); if (!b) return;
    const lbl = typeof document === 'undefined' ? null : document.getElementById('sound-state-label');
    if (lbl && b.contains(lbl)) lbl.textContent = on ? 'On' : 'Off';
    else b.textContent = on ? 'Sound: On' : 'Sound: Off';
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  function open() {
    if (ctx) return true;
    const A = window.AudioContext || window.webkitAudioContext; if (!A) return false;
    try { ctx = new A({ latencyHint: 'balanced' }); } catch { try { ctx = new A(); } catch { return false; } }
    bank = createBank(ctx, { ver: assetVer, room: small ? 40e6 : 90e6 });
    mixer = createMixer(ctx, bank, { most: small ? 15 : 26 });
    world = createWorld();
    mixer.out.gain.value = 0; mixer.end.connect(ctx.destination);
    ctx.onstatechange = () => { if (ctx.state === 'running') { pending = false; if (on) { fade(LOUD, 0.35); update(true); } } else if (ctx.state === 'interrupted' && on) listenForGesture(); };
    return true;
  }
  const fade = (to, t) => { const n = ctx.currentTime, g = mixer.out.gain; g.cancelScheduledValues(n); g.setTargetAtTime(to, n, t); };

  function wake() {
    if (sleep) { clearTimeout(sleep); sleep = null; }
    if (!open()) { pending = true; return; }
    bank.start();
    if (ctx.state === 'running') { pending = false; fade(LOUD, 0.25); update(true); return; }
    pending = true;
    const p = ctx.resume(); if (p && p.catch) p.catch(() => {});
  }
  function gesture(ev) {
    const a = typeof navigator !== 'undefined' ? navigator.userActivation : null;
    if (ev.type === 'wheel' && a && !a.hasBeenActive) return;           // turning the wheel alone does not permit sound yet
    const b = button();
    if ((b && ev.target && b.contains(ev.target)) || (ev.type === 'keydown' && /^m$/i.test(ev.key))) return;      // the sound button itself: its own click decides
    stopGesture();
    if (!on) return;
    wake();
  }
  const events = [['pointerup', { passive: true }], ['keydown', { capture: true, passive: true }], ['wheel', { capture: true, passive: true }]];
  function listenForGesture() { if (waiting || typeof window === 'undefined') return; waiting = true; for (const [n, o] of events) window.addEventListener(n, gesture, o); }
  function stopGesture() { if (!waiting) return; waiting = false; for (const [n, o] of events) window.removeEventListener(n, gesture, o); }

  function begin() {
    if (tried || !on) return;
    tried = true;
    const a = typeof navigator !== 'undefined' ? navigator.userActivation : null;
    if (a && a.hasBeenActive) wake(); else pending = true;
    if (pending) listenForGesture();
  }
  /** Sound is on but the browser has not let it start yet: the first press starts it, the next one turns it off. */
  const press = () => setEnabled(on && waiting ? true : !on);
  function setEnabled(v) {
    on = !!v; show();
    stopGesture();
    if (on) { tried = true; wake(); return; }
    pending = false;
    if (!ctx) return;
    fade(0, 0.03);
    sleep = setTimeout(() => { sleep = null; if (!on && ctx.state === 'running') { mixer.silence(); const p = ctx.suspend(); if (p && p.catch) p.catch(() => {}); } }, 130);
  }

  function update(force = false) {
    if (!on || !ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime, dt = Math.min(0.5, now - last);
    if (!force && dt < 0.06) return;
    const scene = getScene(), cam = getCamera(), size = getWorldSize();
    if (!scene || !size.width) return;
    const t0 = performance.now(); last = now;
    const W = size.width * cam.scale, H = size.height * cam.scale, c = (x) => Math.max(0, Math.min(1, x));
    const view = [c(-cam.offsetX / W), c(-cam.offsetY / H), c((cam.width - cam.offsetX) / W), c((cam.height - cam.offsetY) / H)];
    view.push(earOf(...view).aloft);
    const { sources, still, jumped } = world.listen(scene, getFacts(), view, now);
    if (jumped) mixer.endCalls();
    mixer.update(view, sources, { still, now, dt, land: scene.shared && scene.shared.land });
    for (const g of GROUPS) gains[g] = Math.min(1, mixer.told[g] || 0);
    if (now - lastTidy > 10) { lastTidy = now; bank.tidy(); }
    heard = true; cost = cost * 0.95 + (performance.now() - t0) * 0.05;
  }

  return {
    setEnabled, toggle() { press(); return on; }, isEnabled: () => on, isAutoplayPending: () => pending, isReady: () => heard, update,
    getStateName: () => (ctx ? ctx.state : 'uninitialized'), getGainReport: () => ({ ...gains }),
    forceUpdate() { update(true); },
    handleVisibilityChange(hidden) { if (!ctx || !on) return; if (hidden) fade(0, 0.15); else { fade(LOUD, 0.3); if (ctx.state !== 'running') wake(); } },
    getDebugState() {
      const s = getScene ? getScene() : null, w = (s && s.weather) || {};
      return { enabled: on, autoplayPending: pending, weatherCondition: w.condition || 'sunny', season: w.season || 'summer', voices: mixer ? mixer.voices : 0, loaded: bank ? bank.loaded : 0, bytes: bank ? bank.bytes : 0, msPerBeat: +cost.toFixed(3),
        observer: mixer && mixer.ear ? { x: Math.round(mixer.ear.x), y: Math.round(mixer.ear.y), z: Math.round(mixer.ear.z + 400), up: Math.round(mixer.ear.up) } : null,      // metres east and north of the middle of the model, above the sea, above the ground
        playing: mixer ? [...mixer.loops.values(), ...mixer.shots].map((v) => ({ sound: v.sound, id: v.id, gain: +(v.g || 0).toFixed(4) })).sort((a, b) => b.gain - a.gain) : [] };
    },
    bindUI() {
      if (bound || typeof document === 'undefined') return; bound = true; show();
      const b = button();
      if (b) b.addEventListener('click', press);
      begin();
    },
    /** The sound follows the view on its own clock, so that it also does when the scene stands still. */
    startClock() { begin(); if (!timer) timer = setInterval(() => { if (on && !document.hidden) update(); }, BEAT); },
  };
}
