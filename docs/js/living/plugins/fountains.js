/**
 * Running water in the fountains of the town.
 *
 * Basins, posts and spouts stand in the picture (pipeline/town_objects.py, from the official survey); this plugin lets
 * the water run from each spout to the surface. In frost the fountains are turned off, as in the real village.
 */

const TINT = {
  day: { thin: 'rgba(226,246,252,0.92)', veil: 'rgba(196,232,242,0.45)', ring: '236,250,255', a: 0.55 },
  sunset: { thin: 'rgba(255,232,208,0.90)', veil: 'rgba(246,206,184,0.42)', ring: '255,232,210', a: 0.45 },
  night: { thin: 'rgba(150,184,232,0.80)', veil: 'rgba(112,148,206,0.36)', ring: '150,184,232', a: 0.36 },
};

export function createFountainsPlugin() {
  let running = 0;
  return {
    id: 'fountains',
    name: 'Village Fountains',
    category: 'nature',
    layers: ['ground_y'],
    priority: 27,
    enabledByDefault: true,

    init() { running = 0; },

    getAudioSignals(ctx) {
      const list = ctx.animData && ctx.animData.ambient && ctx.animData.ambient.fountains, w = ctx.weather || {};
      if (!list || w.condition === 'snow' || Number(w.snowCover) > 0.15 || (Number.isFinite(w.temperatureC) && w.temperatureC <= 1)) return [];
      return list.map((f, i) => (f.jets ? { what: 'fountain', id: i, u: f.u, v: f.v } : null)).filter(Boolean);
    },

    getDrawables(cam, ctx) {
      running = 0;
      const list = ctx.animData && ctx.animData.ambient && ctx.animData.ambient.fountains;
      const { depthMgr, worldW, worldH, wScale, tSec, mode } = ctx;
      const k = 4 * wScale * cam.scale;                                // canvas points per metre
      if (!list || k < 2.2) return [];
      const frost = ctx.weather && (ctx.weather.condition === 'snow' || Number(ctx.weather.snowCover) > 0.15 || (Number.isFinite(ctx.weather.temperatureC) && ctx.weather.temperatureC <= 1));
      if (frost) return [];
      const t = TINT[mode] || TINT.day;
      const drawables = [];
      list.forEach((f, i) => {
        if (!f.jets) return;
        const wx = f.u * worldW; const wy = f.v * worldH;
        const reach = 3.2 * 4 * wScale;
        drawables.push({
          layer: 'ground_y', sortY: wy, depthMasked: true, wx, wy, bounds: { ex: reach, eyUp: reach, eyDn: reach * 0.6 },
          d16: depthMgr && depthMgr.evalWalkerD16 ? depthMgr.evalWalkerD16(wx, wy, f.z + 0.5, worldW, worldH, false) : 0,
          extraVertPx: 6,
          draw(g) {
            f.jets.forEach((j, q) => {
              const x0 = ctx.toX(j[0]); const y0 = ctx.toY(j[1]); const x1 = ctx.toX(j[2]); const y1 = ctx.toY(j[3]);
              const cx = x0 + (x1 - x0) * 0.72; const cy = Math.min(y0, y1) - Math.abs(y1 - y0) * 0.10;
              for (let n = 0; n < 2; n++) {                            // rings where the water falls in
                const p = (((tSec * 0.8 + i * 0.37 + q * 0.21 + n * 0.5) % 1) + 1) % 1;
                g.strokeStyle = `rgba(${t.ring},${((1 - p) * t.a).toFixed(3)})`;
                g.lineWidth = Math.max(0.6, 0.05 * k);
                g.beginPath(); g.ellipse(x1, y1, (0.06 + 0.32 * p) * k, (0.03 + 0.16 * p) * k, 0, 0, 6.2832); g.stroke();
              }
              const stream = (w, style) => { g.strokeStyle = style; g.lineWidth = w; g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(cx, cy, x1, y1); g.stroke(); };
              g.lineCap = 'round';
              stream(Math.max(1, 0.10 * k), t.veil);
              stream(Math.max(0.6, 0.045 * k), t.thin);
              g.fillStyle = t.thin;                                    // beads running down the stream
              for (let n = 0; n < 3; n++) {
                const p = (((tSec * 1.9 + n / 3 + q * 0.17) % 1) + 1) % 1; const o = 1 - p;
                g.beginPath(); g.arc(o * o * x0 + 2 * o * p * cx + p * p * x1, o * o * y0 + 2 * o * p * cy + p * p * y1, Math.max(0.5, 0.045 * k), 0, 6.2832); g.fill();
              }
            });
          },
        });
        running++;
      });
      return drawables;
    },

    getLivingCounts() { return { fountains: running }; },
  };
}
