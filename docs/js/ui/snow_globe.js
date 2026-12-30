/**
 * The snow globe: shake the phone, or drag the map quickly to and fro, and snow whirls through the village, sinks slowly and stays for a while.
 *
 *   createShake   tells from the movement of the phone or of the finger that somebody shakes, and how hard
 *   createSnowGlobe   the flakes, the glass, the wobble of the picture, and how white the village is
 *
 * The flakes go along with the map when it is moved or zoomed. While nobody shakes, nothing of this costs anything.
 */
const clamp01 = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x), smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const RGB = { day: ['255,255,255', '255,238,176'], sunset: ['255,244,238', '255,214,140'], night: ['214,226,248', '255,232,170'] };

/** Shaking is going to and fro: several turns shortly after each other. A step, a bump or a phone that is put down is not enough. */
export function createShake(onShake) {
  let turns = [], side = 0, axis = null, quiet = -1e9, slow = null, drag = null;
  const turned = (now, strength, need, within) => {
    turns = turns.filter((t) => now - t.at < within); turns.push({ at: now, strength });
    if (turns.length < need || now - quiet < 500) return;
    quiet = now; const hard = turns.reduce((s, t) => s + t.strength, 0) / turns.length; turns = []; onShake(clamp01(hard));
  };
  return {
    /** From `devicemotion`, in m/s². `raw`: gravity is still in it. */
    motion(x, y, z, now, raw = false) {
      if (![x, y, z].every(Number.isFinite)) return;
      if (raw) { if (!slow) slow = [x, y, z]; slow = slow.map((s, i) => s + ([x, y, z][i] - s) * 0.08); x -= slow[0]; y -= slow[1]; z -= slow[2]; }
      const a = Math.hypot(x, y, z); if (a < 11) { if (turns.length && now - turns[turns.length - 1].at > 700) { turns = []; axis = null; side = 0; } return; }
      if (!axis) { axis = [x / a, y / a, z / a]; side = 1; turned(now, (a - 8) / 22, 4, 1300); return; }
      const along = x * axis[0] + y * axis[1] + z * axis[2], next = along > 0 ? 1 : -1; if (Math.abs(along) < 8 || next === side) return;
      side = next; turned(now, (a - 8) / 22, 4, 1300);
    },
    /** A finger or the mouse that drags the map, in points of the screen. */
    press(x) { drag = { x, from: x, way: 0 }; turns = []; },
    drag(x, now) {
      if (!drag) return; const way = Math.sign(x - drag.x); if (way === 0) return;
      if (way !== drag.way) { if (drag.way && Math.abs(drag.x - drag.from) >= 45) turned(now, Math.min(1, 0.45 + Math.abs(drag.x - drag.from) / 500), 4, 1200); drag.from = drag.x; drag.way = way; }
      drag.x = x;
    },
    release() { drag = null; },
  };
}

const FLY = 0, LIE = 1, GONE = 2, WHITE = [[1.8, 1], [19, 0.5], [23.5, 0]];

export function createSnowGlobe({ seed = 1857, calm = false } = {}) {
  let n = 0, x, y, vx, vy, z, own, left, rest, state, power = 0, sinking = false, was = null, t = 0, since = 1e9, held = 0, snow = 0, glass = 0, alive = 0, knock = 0, side = 1, pane = null;
  const random = () => { seed = (seed + 0x6d2b79f5) | 0; let q = Math.imul(seed ^ (seed >>> 15), 1 | seed); q = (q + Math.imul(q ^ (q >>> 7), 61 | q)) ^ q; return ((q ^ (q >>> 14)) >>> 0) / 4294967296; };
  const make = (count) => { n = count; [x, y, vx, vy, z, own, left, rest] = Array.from({ length: 8 }, () => new Float32Array(n)); state = new Uint8Array(n).fill(GONE); };

  /** `strength` 0..1. */
  function shake(strength, view) {
    const want = Math.round(Math.max(700, Math.min(3200, (view.w * view.h) / 130))); if (!alive || !n) make(want);
    for (let i = 0; i < n; i++) if (state[i] !== FLY) {
      if (state[i] === GONE) { x[i] = random() * view.w; y[i] = random() * view.h; own[i] = random(); z[i] = 0.45 + 1.15 * random() ** 1.7; }      // most are far away and small, a few are near and big
      state[i] = FLY; rest[i] = 0; vx[i] = (random() - 0.5) * 260; vy[i] = -(120 + 260 * random()) * (0.5 + strength); left[i] = -0.45 * random();               // they come up from the ground, not all at once
    }
    power = Math.min(1, Math.max(power, 0.25) + 0.35 + 0.4 * strength); sinking = false; alive = n; knock = Math.min(1, 0.5 + strength * 0.6); side = -side;
    held = snow > 0 ? Math.max(held, WHITE[0][0]) : 0; since = 0;
  }

  function step(dt, view, waterAt) {
    if (!running()) return;
    t += dt; since += dt; power = Math.max(0, power - dt * (0.1 + 0.26 * power)); knock *= Math.exp(-dt * 3.4); if (knock < 0.004) knock = 0;
    const at = since + held; snow = 0; for (const [from, v] of WHITE) if (at >= from) snow = v; if (at > 30) held = 0;
    if (was && (was.ox !== view.ox || was.oy !== view.oy || was.k !== view.k)) { const r = view.k / was.k; for (let i = 0; i < n; i++) { x[i] = view.ox + (x[i] - was.ox) * r; y[i] = view.oy + (y[i] - was.oy) * r; } }
    was = { ox: view.ox, oy: view.oy, k: view.k };
    const W = view.w + 24, H = view.h + 24, cx = view.w / 2, cy = view.h / 2, R = Math.hypot(cx, cy) || 1, spin = side * power, wild = power * 330;
    if (!sinking && power < 0.12) { sinking = true; for (let i = 0; i < n; i++) if (state[i] === FLY) left[i] = 20 + random() * view.h * 0.8; }     // from here on each has its own height to fall
    alive = 0;
    for (let i = 0; i < n; i++) {
      if (state[i] === GONE) continue;
      if (state[i] === LIE) { rest[i] -= dt; if (rest[i] <= 0) state[i] = GONE; else alive++; continue; }
      alive++; if (!sinking && left[i] < 0) { left[i] = Math.min(0, left[i] + dt); if (left[i] < 0) continue; }
      const q = z[i], a = x[i], b = y[i], w = own[i] * 6.28;
      // eddies that run through the glass, all of it turning, and the fall
      const ux = wild * (0.75 * Math.cos(b * 0.0085 - t * 1.7 + w * 0.12) + 0.5 * Math.cos(b * 0.019 + a * 0.006 + t * 2.3) - (1.15 * spin * (b - cy)) / R / Math.max(0.2, power)) + 9 * Math.sin(t * 1.3 + w) + 8;
      const uy = wild * (0.75 * Math.sin(a * 0.0095 + t * 1.5 + w * 0.12) + 0.5 * Math.sin(a * 0.021 - t * 2.1) + (1.15 * spin * (a - cx)) / R / Math.max(0.2, power) - 0.12) + 30 + 44 * q;
      const f = Math.min(1, dt * (1.6 + 1.6 / q)); vx[i] += (ux * (0.55 + 0.5 * q) - vx[i]) * f; vy[i] += (uy * (0.55 + 0.5 * q) - vy[i]) * f; x[i] += vx[i] * dt; y[i] += vy[i] * dt;
      if (x[i] < -12 || x[i] > W - 12) x[i] = ((((x[i] + 12) % W) + W) % W) - 12;
      if (y[i] < -12 || y[i] > H - 12) y[i] = ((((y[i] + 12) % H) + H) % H) - 12;
      if (sinking && vy[i] > 0) { left[i] -= vy[i] * dt; if (left[i] <= 0) { const wet = waterAt && waterAt(x[i], y[i]); state[i] = LIE; rest[i] = wet ? 0.25 : 2.5 + 9 * own[i]; } }
    }
    glass = Math.max(0, Math.min(1, since < 0.35 ? Math.max(glass, since / 0.35) : 1 - smooth(8.5, 12, since)));
  }

  /** `g` in pixels of the canvas, `dpr` of them for a point. */
  function draw(g, dpr, mode) {
    if (!running()) return; const tones = RGB[mode] || RGB.day; g.save();
    if (glass > 0.01) { const c = paneFor(g.canvas.width, g.canvas.height); if (c) { g.globalAlpha = glass * (mode === 'night' ? 0.6 : 1); g.imageSmoothingEnabled = true; g.drawImage(c, 0, 0, g.canvas.width, g.canvas.height); } }
    if (alive) for (let layer = 0; layer < 5; layer++) {                 // from the farthest to the nearest, the glittering ones last
      g.fillStyle = `rgb(${tones[layer === 4 ? 1 : 0]})`; g.globalAlpha = [0.62, 0.8, 0.92, 0.96, 1][layer];
      for (let i = 0; i < n; i++) {
        if (state[i] === GONE || (state[i] === FLY && !sinking && left[i] < 0)) continue;
        const q = z[i], gold = state[i] === FLY && own[i] > 0.93 && Math.sin(t * 7 + own[i] * 900) > 0.55; if ((gold ? 4 : q < 0.62 ? 0 : q < 0.85 ? 1 : q < 1.15 ? 2 : 3) !== layer) continue;
        let d = (0.9 + 2.5 * q) * (state[i] === LIE ? 0.85 * Math.min(1, rest[i] / 1.4) : 1) * dpr; if (d < 0.6) continue; d = Math.max(1, Math.round(d));
        const a = Math.round(x[i] * dpr - d / 2), b = Math.round(y[i] * dpr - d / 2); if (d < 3 * dpr) g.fillRect(a, b, d, d); else { const e = Math.round(d * 0.24); g.fillRect(a, b + e, d, d - 2 * e); g.fillRect(a + e, b, d - 2 * e, d); }
      }
    }
    g.restore();
  }

  /** The glass: darker towards the rim, with a long and a short reflection. Painted small and once for each size. */
  function paneFor(w, h) {
    const key = `${w}|${h}`; if (pane && pane.key === key) return pane.c; if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas'), k = 1 / 4; c.width = Math.max(2, Math.round(w * k)); c.height = Math.max(2, Math.round(h * k)); const g = c.getContext('2d'), W = c.width, H = c.height; g.save(); g.scale(W / 2, H / 2); g.translate(1, 1);
    const rim = g.createRadialGradient(0, 0, 0.72, 0, 0, 1.36); rim.addColorStop(0, 'rgba(20,34,66,0)'); rim.addColorStop(0.55, 'rgba(20,34,66,0.20)'); rim.addColorStop(1, 'rgba(12,20,44,0.72)'); g.fillStyle = rim; g.fillRect(-1, -1, 2, 2);
    g.lineCap = 'round'; for (const [r, from, to, width, a] of [[0.93, 3.45, 4.35, 0.05, 0.34], [0.93, 4.5, 4.62, 0.05, 0.3], [0.95, 0.5, 1.0, 0.03, 0.2]]) for (let i = 0; i < 4; i++) { g.strokeStyle = `rgba(255,255,255,${a / 4})`; g.lineWidth = width * (1 + i * 0.6); g.beginPath(); g.arc(0, 0, r, from, to); g.stroke(); }
    g.restore(); pane = { key, c }; return c;
  }

  const running = () => since < 40 || alive > 0;
  /** How the picture shakes, for the style of the canvas; a little larger meanwhile, so that no edge shows. */
  function wobble() { if (calm || !knock) return ''; const s = Math.sin(since * 26) * knock, c = Math.cos(since * 19) * knock; return `translate(${(s * 9 * side).toFixed(1)}px, ${(c * 5 - 5 * knock).toFixed(1)}px) rotate(${(s * 0.55 * side).toFixed(3)}deg) scale(${(1 + 0.035 * Math.min(1, knock * 2)).toFixed(4)})`; }
  return { shake, step, draw, wobble, running, cover: () => (running() ? snow * 0.8 : 0), stats: () => ({ flying: n ? state.reduce((s, v) => s + (v === FLY), 0) : 0, lying: n ? state.reduce((s, v) => s + (v === LIE), 0) : 0, power, snow, since, count: n }) };
}
