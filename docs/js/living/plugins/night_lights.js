/**
 * Night windows: the lit panes of the night picture follow the evening.
 *
 * The picture shows the town at its brightest, around nine. Before that, windows come on one by one; after ten they go
 * dark one by one, until only a few night owls are left; in the morning the early risers switch on again. A window that is
 * out is painted over with a dark pane exactly where it is (town_lights.js knows every pane), so nothing floats on walls.
 * A pure function of the clock and the window's number: the same moment always looks the same.
 *
 * From far away the painted street lamps shrink to nothing, so there each one gets a small warm glow, as the lamps of the
 * towns around have (js/render/towns.js); it goes as one comes closer.
 */

import { hashCoords } from '../../sim/rng.js?v=26.0';
import { eachWindow, townLights } from '../town_lights.js?v=26.0';

const LATEST = { winter: 16.6, spring: 19.2, summer: 20.8, autumn: 18.2 }; // about when the first lights come on
const PRESET_HOUR = { night: 21.25, sunset: 19.6 };
const FADE_H = 0.02; // a window takes about a minute of town time to change

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Share of the evening's windows that are lit at an hour of the day (0..24). */
export function shareLit(hour, dayOfWeek = 1, season = 'spring') {
  const dusk = LATEST[season] ?? LATEST.spring;
  const lateNight = (dayOfWeek === 5 || dayOfWeek === 6) ? 0.9 : 0;
  const h = hour < 12 ? hour + 24 : hour; // the evening runs on past midnight
  if (h < 29) return 0.25 * smooth(dusk - 0.6, dusk, h) + 0.75 * smooth(dusk, dusk + 1.6, h) - 0.95 * smooth(21.8 + lateNight, 24.6 + lateNight, h);
  const morning = 0.05 + 0.4 * smooth(29.3, 30.6, h);
  return morning * (1 - smooth(31.4, 32.6, h));
}

export function createNightLightsPlugin(opts = {}) {
  const minScale = Number.isFinite(opts.minScaleLod) ? opts.minScaleLod : 0.22;
  let share = 1;
  let counts = { lit: 0, out: 0 };

  const drawable = {
    layer: 'overlay',
    sortY: 1e6,
    draw(g, cam, ctx) {
      const L = townLights();
      if (!L) return;
      const sunset = ctx.mode === 'sunset';
      const fade = Math.min(1, (ctx.s - minScale) / 0.15);
      if (fade <= 0) return;
      const kx = (ctx.toX(1) - ctx.toX(0)) / L.W;
      const ky = (ctx.toY(1) - ctx.toY(0)) / L.H;
      const ox = ctx.toX(0);
      const oy = ctx.toY(0);
      const pad = 20;
      const hidden = (ctx.shared && ctx.shared.coveredWindows) || []; // roofs of a festival that stand in front of a house: [u0, v0, u1, v1]
      let lit = 0;
      let out = 0;
      g.save();
      eachWindow(L, ctx.visU0 ?? 0, ctx.visV0 ?? 0, ctx.visU1 ?? 1, ctx.visV1 ?? 1, (w, i) => {
        const x = ox + w[0] * kx;
        const y = oy + w[1] * ky;
        const ww = w[2] * kx;
        const hh = w[3] * ky;
        for (const q of hidden) if (w[0] + w[2] > q[0] * L.W && w[0] < q[2] * L.W && w[1] + w[3] > q[1] * L.H && w[1] < q[3] * L.H) return;
        if (x + ww < -pad || y + hh < -pad || x > cam.width + pad || y > cam.height + pad) return;
        const h = hashCoords(w[4], i, 0x5a17);
        const turn = (h & 0xffff) / 65536; // lit while the share is above this
        const on = Math.min(1, Math.max(0, (share - turn) / FADE_H + 0.5));
        const x0 = Math.round(x);
        const y0 = Math.round(y);
        const x1 = Math.max(x0 + 1, Math.round(x + ww));
        const y1 = Math.max(y0 + 1, Math.round(y + hh));
        if (sunset) {
          // the evening picture has only the first lights: add the ones that have come on since
          if (on <= 0 || turn > 0.55) return;
          lit++;
          g.globalAlpha = 0.8 * on * fade;
          g.fillStyle = (h >>> 18) & 1 ? '#ffd68c' : '#ffc06a';
          g.fillRect(x0, y0, x1 - x0, y1 - y0);
          return;
        }
        if (on < 1) {
          out++;
          g.globalAlpha = (1 - on) * fade;
          g.fillStyle = '#1b2438';
          g.fillRect(x0, y0, x1 - x0, y1 - y0);
          if (hh > 6) {
            g.fillStyle = '#26324a';
            g.fillRect(x0, y0, x1 - x0, Math.max(1, Math.round((y1 - y0) * 0.35)));
          }
        } else {
          lit++;
          if ((h >>> 16) % 37 === 0 && ctx.s > 0.6) { // television: a restless blue light
            const t = ctx.tSec || 0;
            const f = 0.5 + 0.28 * Math.sin(t * 5.3 + i) + 0.22 * Math.sin(t * 13.1 + i * 2.7);
            g.globalAlpha = (0.45 + 0.35 * f) * fade;
            g.fillStyle = '#8fb8f0';
            g.fillRect(x0, y0, x1 - x0, y1 - y0);
          }
        }
      });
      g.restore();
      counts = { lit, out };
    },
  };
  const list = [drawable];

  let glow = null; // { key, c, x, y }: the light of one lamp as a small picture, for the current size
  function lampGlow(k, dot) {
    const key = `${k.toFixed(4)}|${dot}`;
    if (glow && glow.key === key) return glow;
    const c = document.createElement('canvas');
    c.width = Math.ceil(300 * k) + 2;
    c.height = Math.ceil(156 * k) + Math.ceil(48 * k) + 2;
    const x = c.width / 2;
    const y = c.height - 78 * k - 1;
    const q = c.getContext('2d');
    for (const [r, a] of [[150, 0.05], [84, 0.09], [40, 0.20]]) {
      q.fillStyle = `rgba(255,196,112,${a})`;
      q.beginPath();
      q.ellipse(x, y, r * k, r * 0.52 * k, 0, 0, 6.2832);
      q.fill();
    }
    q.fillStyle = '#ffe0a4';
    q.fillRect(Math.round(x - dot / 2), Math.round(y - 48 * k - dot / 2), dot, dot);
    glow = { key, c, x, y };
    return glow;
  }
  const far = (s) => 1 - smooth(0.2, 0.42, s);
  const distant = [{
    layer: 'overlay',
    sortY: 1e6 - 1,
    draw(g, cam, ctx) {
      const L = townLights();
      if (!L) return;
      const ox = ctx.toX(0);
      const oy = ctx.toY(0);
      const kx = (ctx.toX(1) - ox) / L.W;
      const ky = (ctx.toY(1) - oy) / L.H;
      const m = g.getTransform();
      const s = lampGlow(kx * m.a, Math.max(1, Math.round(9 * kx * m.a)));      // drawn in pixels of the screen, so it stays crisp
      g.save();
      g.globalAlpha = far(ctx.s);
      g.globalCompositeOperation = 'lighter';
      g.setTransform(1, 0, 0, 1, 0, 0);
      const w = cam.width * m.a;
      const h = cam.height * m.d;
      for (const lamp of L.lamps) {
        const x = Math.round((ox + lamp[0] * kx) * m.a + m.e - s.x);
        const y = Math.round((oy + lamp[4] * ky) * m.d + m.f - s.y);
        if (x > w || y > h || x + s.c.width < 0 || y + s.c.height < 0) continue;
        g.drawImage(s.c, x, y);
      }
      g.restore();
    },
  }];

  return {
    id: 'night_lights',
    name: 'Night Window Lights',
    category: 'atmosphere',
    layers: ['overlay'],
    priority: 45,
    enabledByDefault: true,

    init() {},
    update() {},

    getDrawables(cam, ctx) {
      if (!ctx || ctx.mode === 'day' || !Number.isFinite(ctx.s)) {
        counts = { lit: 0, out: 0 };
        if (ctx && ctx.shared) ctx.shared.nightLightsTelemetry = { litWindows: 0, darkWindows: 0, share: 0, mode: 'day' };
        return [];
      }
      const c = ctx.clock || {};
      let hour = Number.isFinite(c.zurichSecOfDay) ? c.zurichSecOfDay / 3600 : PRESET_HOUR[ctx.mode];
      // night chosen by hand while the sun is up: show the evening
      if (Number.isFinite(c.solarElevationDeg) ? c.solarElevationDeg > 2 : hour > 8.5 && hour < 16) hour = PRESET_HOUR[ctx.mode];
      share = shareLit(hour, c.dayOfWeek ?? 1, c.season || (ctx.weather && ctx.weather.season) || 'spring');
      if (ctx.mode === 'night') share = Math.max(share, 0.04);
      if (ctx.shared) ctx.shared.nightLightsTelemetry = { litWindows: counts.lit, darkWindows: counts.out, share, mode: ctx.mode };
      if (ctx.mode === 'night' && far(ctx.s) > 0) return ctx.s > minScale ? [...distant, ...list] : distant;
      return ctx.s > minScale ? list : [];
    },

    getLivingCounts() {
      return { nightLitWindows: counts.lit, nightDarkWindows: counts.out };
    },

    destroy() {},
  };
}
