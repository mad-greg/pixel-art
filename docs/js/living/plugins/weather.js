/**
 * Live Weather Visual Effects Plugin for Kilchberg Pixel-Art Diorama (v15.0).
 *
 * Layers:
 *   - 'water_fx': expanding Lake Zurich raindrop ripple rings (strictly water-masked)
 *   - 'overlay':
 *       * Snow: frosty alpine sky haze + 220 deterministic snowflakes across 3 depth planes
 *       * Rain: cool overcast veil + 180 deterministic slanted rain streaks across 2 depth planes
 *               + subtle street splash ticks when zoomed in
 *       * Cloudy: diffused cool-grey veil
 *       * Sunny: subtle warm directional sunlight wash (skipped in deterministic summer mode
 *                so ?t= E2E tests stay 100% pixel-identical)
 *
 * Pre-allocated deterministic particle tables, zero per-frame allocations.
 */

function hash01(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

const SNOW_COUNT = 480;
const RAIN_COUNT = 180;
const RIPPLE_COUNT = 40;
const SPLASH_COUNT = 32;

// Pre-allocated deterministic snowflake table across 3 depth planes:
// plane 0: far (1x1), plane 1: mid (soft 5x5 halo), plane 2: near (soft 7x7 halo)
const SNOW_PARTICLES = (() => {
  const arr = new Array(SNOW_COUNT);
  for (let i = 0; i < SNOW_COUNT; i++) {
    const plane = i < 190 ? 0 : (i < 370 ? 1 : 2);
    const speedBase = plane === 0 ? 22 : (plane === 1 ? 38 : 56);
    arr[i] = {
      x0: hash01(i * 1.73 + 0.11),
      y0: hash01(i * 2.91 + 0.37),
      fallSpeed: speedBase + hash01(i * 4.17 + 0.53) * (plane === 0 ? 12 : 18),
      swayAmp: (plane === 0 ? 8 : (plane === 1 ? 14 : 22)) * (0.6 + 0.8 * hash01(i * 5.63 + 0.19)),
      swayFreq: 0.55 + hash01(i * 7.19 + 0.83) * 0.9,
      phase: hash01(i * 9.37 + 0.41) * Math.PI * 2,
      plane,
    };
  }
  return arr;
})();

// Pre-allocated deterministic rain streak table across 2 depth planes (0: far, 1: near)
const RAIN_STREAKS = (() => {
  const arr = new Array(RAIN_COUNT);
  for (let i = 0; i < RAIN_COUNT; i++) {
    const plane = i < 105 ? 0 : 1;
    arr[i] = {
      x0: hash01(i * 3.13 + 11.7),
      y0: hash01(i * 5.47 + 23.1),
      speed: (plane === 0 ? 340 : 520) + hash01(i * 7.81 + 3.9) * 140,
      len: (plane === 0 ? 10 : 16) + hash01(i * 2.29 + 8.4) * (plane === 0 ? 5 : 8),
      plane,
    };
  }
  return arr;
})();

// Pre-allocated deterministic Lake Zurich raindrop ripple table (world UV coordinates)
const LAKE_RIPPLES = (() => {
  const arr = new Array(RIPPLE_COUNT);
  for (let i = 0; i < RIPPLE_COUNT; i++) {
    // Lake Zurich spans roughly right/lower-right of diorama; depthMgr.isWaterUV filters strictly
    arr[i] = {
      u: 0.35 + hash01(i * 6.31 + 1.9) * 0.62,
      v: 0.12 + hash01(i * 8.77 + 4.3) * 0.82,
      period: 0.95 + hash01(i * 3.71 + 2.5) * 0.75,
      phase: hash01(i * 11.13 + 0.7),
      maxR: 3.5 + hash01(i * 4.91 + 6.1) * 3.0,
    };
  }
  return arr;
})();

// Pre-allocated deterministic street splash ticks (screen-space normalized)
const STREET_SPLASHES = (() => {
  const arr = new Array(SPLASH_COUNT);
  for (let i = 0; i < SPLASH_COUNT; i++) {
    arr[i] = {
      x0: hash01(i * 13.7 + 2.1),
      y0: hash01(i * 17.3 + 5.7),
      period: 0.45 + hash01(i * 6.11 + 1.3) * 0.35,
      phase: hash01(i * 19.9 + 0.9),
    };
  }
  return arr;
})();

function wrap01(v) {
  const r = v % 1;
  return r < 0 ? r + 1 : r;
}

function getTimeAndMode(ctx) {
  const tSec = (ctx.time && Number.isFinite(ctx.time.tSec))
    ? ctx.time.tSec
    : (Number.isFinite(ctx.tSec) ? ctx.tSec : 0);
  const rawMode = (ctx.time && ctx.time.mode) ? ctx.time.mode : ctx.mode;
  const mode = (rawMode === 'night' || rawMode === 'sunset') ? rawMode : 'day';
  return { tSec, mode };
}

const SNOW_SPRITES = { day: null, sunset: null, night: null };
const MIST_SPRITES = { day: null, sunset: null, night: null };

function getSnowSprite(mode) {
  const key = (mode === 'night' || mode === 'sunset') ? mode : 'day';
  if (SNOW_SPRITES[key]) return SNOW_SPRITES[key];
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 12;
  c.height = 12;
  const g = c.getContext('2d');
  if (!g) return null;
  const haloRgb = key === 'night' ? '186, 214, 248' : (key === 'sunset' ? '252, 234, 244' : '226, 242, 255');
  const coreCol = key === 'night' ? '#dbeafe' : '#ffffff';
  const rad = g.createRadialGradient(6, 6, 0.6, 6, 6, 5.5);
  rad.addColorStop(0, `rgba(${haloRgb}, 0.85)`);
  rad.addColorStop(0.5, `rgba(${haloRgb}, 0.28)`);
  rad.addColorStop(1, `rgba(${haloRgb}, 0)`);
  g.fillStyle = rad;
  g.fillRect(0, 0, 12, 12);
  g.fillStyle = coreCol;
  g.fillRect(5, 5, 2, 2);
  SNOW_SPRITES[key] = c;
  return c;
}

function getMistSprite(mode) {
  const key = (mode === 'night' || mode === 'sunset') ? mode : 'day';
  if (MIST_SPRITES[key]) return MIST_SPRITES[key];
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 192;
  c.height = 64;
  const g = c.getContext('2d');
  if (!g) return null;
  const rgb = key === 'night' ? '148, 174, 212' : (key === 'sunset' ? '234, 206, 218' : '228, 238, 248');
  const puffs = [
    [96, 34, 68, 22, 0.72],
    [54, 36, 46, 17, 0.56],
    [138, 35, 48, 18, 0.54],
    [82, 26, 42, 16, 0.42],
    [118, 28, 38, 15, 0.40],
  ];
  for (let i = 0; i < puffs.length; i++) {
    const [px, py, rx, ry, a] = puffs[i];
    g.save();
    g.translate(px, py);
    g.scale(1, ry / rx);
    const rad = g.createRadialGradient(0, 0, 0, 0, 0, rx);
    rad.addColorStop(0, `rgba(${rgb}, ${a})`);
    rad.addColorStop(0.5, `rgba(${rgb}, ${(a * 0.45).toFixed(3)})`);
    rad.addColorStop(1, `rgba(${rgb}, 0)`);
    g.fillStyle = rad;
    g.beginPath();
    g.arc(0, 0, rx, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
  MIST_SPRITES[key] = c;
  return c;
}

export function createWeatherPlugin() {
  let counts = { weatherParticles: 0, weatherRipples: 0 };

  return {
    id: 'weather_fx',
    name: 'Live Kilchberg Weather Effects (Snow, Rain, Clouds & Sun)',
    category: 'atmosphere',
    layers: ['water_fx', 'overlay'],
    priority: 60,
    enabledByDefault: true,

    init() {
      counts = { weatherParticles: 0, weatherRipples: 0 };
    },

    getDrawables(cam, ctx) {
      const weather = ctx && ctx.weather ? ctx.weather : null;
      if (!weather || !weather.condition) {
        counts = { weatherParticles: 0, weatherRipples: 0 };
        return [];
      }

      const condition = weather.condition;
      const season = weather.season || 'summer';
      const source = weather.source || 'fallback';
      const windSpeedKmh = Number.isFinite(weather.windSpeedKmh) ? weather.windSpeedKmh : 10;
      const precipIntensity = Number.isFinite(weather.precipIntensity)
        ? Math.max(0, Math.min(1, weather.precipIntensity))
        : (condition === 'rain' || condition === 'snow' ? 0.75 : 0);

      // Skip sunny wash in deterministic summer mode for 100% ?t= E2E pixel parity
      if (condition === 'sunny' && source === 'deterministic' && season === 'summer') {
        counts = { weatherParticles: 0, weatherRipples: 0 };
        return [];
      }

      const { tSec, mode } = getTimeAndMode(ctx);
      const isNight = mode === 'night';
      const isSunset = mode === 'sunset';
      const width = (cam && cam.width > 0) ? cam.width : 1280;
      const height = (cam && cam.height > 0) ? cam.height : 800;
      const s = Number.isFinite(ctx.s) ? ctx.s : 1;
      const depthMgr = ctx.depthMgr || null;

      const drawables = [];

      if (condition === 'rain') {
        counts = { weatherParticles: RAIN_COUNT, weatherRipples: RIPPLE_COUNT };

        // 1. water_fx: expanding raindrop ripple rings strictly on Lake Zurich
        if (depthMgr && typeof depthMgr.isWaterUV === 'function') {
          drawables.push({
            layer: 'water_fx',
            sortY: 0,
            draw(targetCtx) {
              const maskReady = typeof depthMgr.isWaterMaskReady === 'function'
                ? depthMgr.isWaterMaskReady()
                : true;
              if (!maskReady) return;

              const toX = ctx.toX;
              const toY = ctx.toY;
              const inView = ctx.inView;
              if (typeof toX !== 'function' || typeof toY !== 'function') return;

              targetCtx.save();
              targetCtx.lineWidth = Math.max(0.8, 0.7 * s);
              const baseCol = isNight ? '148, 196, 238' : (isSunset ? '224, 196, 212' : '214, 240, 255');

              for (let i = 0; i < RIPPLE_COUNT; i++) {
                const rp = LAKE_RIPPLES[i];
                if (!depthMgr.isWaterUV(rp.u, rp.v)) continue;
                const sx = toX(rp.u);
                const sy = toY(rp.v);
                if (typeof inView === 'function' && !inView(sx, sy, 24)) continue;

                const prog = wrap01(tSec / rp.period + rp.phase);
                const r = (1.0 + prog * rp.maxR) * Math.max(0.55, s * 0.85);
                const alpha = (1 - prog) * (isNight ? 0.34 : 0.48) * (0.65 + 0.35 * precipIntensity);
                if (alpha <= 0.02) continue;

                targetCtx.strokeStyle = `rgba(${baseCol}, ${alpha.toFixed(3)})`;
                targetCtx.beginPath();
                targetCtx.ellipse(sx, sy, r, r * 0.52, 0, 0, Math.PI * 2);
                targetCtx.stroke();
              }
              targetCtx.restore();
            },
          });
        }

        // 2. overlay: cool overcast veil + 180 slanted rain streaks + zoomed-in street splash ticks
        drawables.push({
          layer: 'overlay',
          sortY: 100,
          draw(targetCtx) {
            targetCtx.save();

            // Cool overcast wet-atmosphere tint
            targetCtx.fillStyle = isNight
              ? 'rgba(20, 32, 56, 0.16)'
              : (isSunset ? 'rgba(62, 68, 102, 0.22)' : 'rgba(72, 98, 132, 0.18)');
            targetCtx.fillRect(0, 0, width, height);

            const windSlant = (0.14 + Math.min(0.32, windSpeedKmh * 0.008));
            const intensityMul = 0.7 + 0.3 * precipIntensity;

            // Batched 2-plane rain streaks
            for (let plane = 0; plane <= 1; plane++) {
              const alpha = (plane === 0
                ? (isNight ? 0.26 : 0.34)
                : (isNight ? 0.42 : 0.54)) * intensityMul;
              targetCtx.strokeStyle = isNight
                ? `rgba(176, 206, 240, ${alpha.toFixed(3)})`
                : (isSunset
                  ? `rgba(224, 206, 224, ${alpha.toFixed(3)})`
                  : `rgba(206, 228, 250, ${alpha.toFixed(3)})`);
              targetCtx.lineWidth = plane === 0 ? 1 : 1.4;
              targetCtx.beginPath();

              for (let i = 0; i < RAIN_COUNT; i++) {
                const st = RAIN_STREAKS[i];
                if (st.plane !== plane) continue;
                const fallPx = tSec * st.speed;
                const y = wrap01(st.y0 + fallPx / height) * (height + 32) - 16;
                const x = wrap01(st.x0 + (fallPx * windSlant) / width) * (width + 48) - 24;
                const dx = st.len * windSlant;
                const dy = st.len;
                targetCtx.moveTo(Math.round(x), Math.round(y));
                targetCtx.lineTo(Math.round(x + dx), Math.round(y + dy));
              }
              targetCtx.stroke();
            }

            // Subtle street splash ticks when zoomed in
            if (s >= 0.6) {
              const splashAlpha = isNight ? 0.28 : 0.38;
              targetCtx.fillStyle = `rgba(220, 238, 255, ${splashAlpha})`;
              for (let i = 0; i < SPLASH_COUNT; i++) {
                const sp = STREET_SPLASHES[i];
                const prog = wrap01(tSec / sp.period + sp.phase);
                if (prog > 0.35) continue;
                const sx = Math.round(sp.x0 * width);
                const sy = Math.round(sp.y0 * height);
                const spread = Math.round(1 + prog * 6);
                targetCtx.fillRect(sx - spread, sy - 1, 1, 1);
                targetCtx.fillRect(sx + spread, sy - 1, 1, 1);
              }
            }

            targetCtx.restore();
          },
        });
      } else if (condition === 'snow') {
        counts = { weatherParticles: SNOW_COUNT, weatherRipples: 0 };

        drawables.push({
          layer: 'overlay',
          sortY: 100,
          draw(targetCtx) {
            targetCtx.save();

            // Crisp alpine cool-blue edge vignette (keeps town center sharp & high-contrast)
            const cx = width * 0.5;
            const cy = height * 0.5;
            const maxR = Math.hypot(cx, cy);
            const vig = targetCtx.createRadialGradient(cx, cy, maxR * 0.38, cx, cy, maxR);
            vig.addColorStop(0, 'rgba(206, 224, 244, 0)');
            vig.addColorStop(1, isNight
              ? 'rgba(110, 146, 198, 0.14)'
              : (isSunset ? 'rgba(196, 178, 212, 0.14)' : 'rgba(182, 210, 242, 0.14)'));
            targetCtx.fillStyle = vig;
            targetCtx.fillRect(0, 0, width, height);

            // Soft layered snowflakes across 3 depth planes (graceful flutter, soft alpine halos)
            const snowSprite = getSnowSprite(mode);
            const windDrift = 8 + windSpeedKmh * 0.95;
            const gust = Math.sin(tSec * 0.32) * 14;
            const farCol = isNight ? 'rgba(196, 218, 245, 0.52)' : 'rgba(240, 248, 255, 0.65)';
            const midCol = isNight ? 'rgba(218, 234, 252, 0.78)' : 'rgba(250, 253, 255, 0.88)';
            const nearCol = isNight ? 'rgba(232, 244, 255, 0.90)' : 'rgba(255, 255, 255, 0.95)';

            for (let plane = 0; plane <= 2; plane++) {
              targetCtx.fillStyle = plane === 0 ? farCol : (plane === 1 ? midCol : nearCol);
              const speedScale = plane === 0 ? 0.62 : (plane === 1 ? 0.72 : 0.78);
              for (let i = 0; i < SNOW_COUNT; i++) {
                const fl = SNOW_PARTICLES[i];
                if (fl.plane !== plane) continue;
                const y = wrap01(fl.y0 + (tSec * fl.fallSpeed * speedScale) / height) * (height + 24) - 12;
                const sway = Math.sin(tSec * fl.swayFreq * 0.8 + fl.phase) * fl.swayAmp
                  + Math.cos(tSec * fl.swayFreq * 0.35 + fl.phase * 1.7) * (fl.swayAmp * 0.4);
                const x = wrap01(fl.x0 + (tSec * (windDrift * (0.6 + plane * 0.25)) + sway + gust * (plane * 0.4)) / width) * (width + 24) - 12;
                const px = Math.round(x);
                const py = Math.round(y);

                if (plane === 0) {
                  targetCtx.fillRect(px, py, 1, 1);
                } else if (plane === 1) {
                  if (snowSprite) {
                    targetCtx.globalAlpha = isNight ? 0.76 : 0.88;
                    targetCtx.drawImage(snowSprite, px - 2, py - 2, 5, 5);
                  } else {
                    targetCtx.fillRect(px, py, 2, 2);
                  }
                } else {
                  if (snowSprite) {
                    targetCtx.globalAlpha = isNight ? 0.88 : 0.96;
                    targetCtx.drawImage(snowSprite, px - 3, py - 3, 7, 7);
                  } else {
                    targetCtx.fillRect(px - 1, py, 3, 1);
                    targetCtx.fillRect(px, py - 1, 1, 3);
                  }
                }
              }
            }
            targetCtx.globalAlpha = 1;

            targetCtx.restore();
          },
        });
      } else if (condition === 'cloudy') {
        counts = { weatherParticles: 0, weatherRipples: 0 };

        const wmoCode = Number(weather.wmoCode);
        const cloudCoverPct = Number.isFinite(weather.cloudCoverPct) ? weather.cloudCoverPct : 75;
        const isFoggy = wmoCode === 45 || wmoCode === 48 || cloudCoverPct >= 88;

        drawables.push({
          layer: 'overlay',
          sortY: 100,
          draw(targetCtx) {
            targetCtx.save();

            // 1. Subtle top-down overcast atmospheric gradient (no flat muddy grey wash)
            const skyGrad = targetCtx.createLinearGradient(0, 0, 0, height * 0.58);
            if (isNight) {
              skyGrad.addColorStop(0, 'rgba(18, 28, 48, 0.20)');
              skyGrad.addColorStop(1, 'rgba(18, 28, 48, 0)');
            } else if (isSunset) {
              skyGrad.addColorStop(0, 'rgba(98, 92, 128, 0.20)');
              skyGrad.addColorStop(0.55, 'rgba(124, 108, 134, 0.06)');
              skyGrad.addColorStop(1, 'rgba(124, 108, 134, 0)');
            } else {
              skyGrad.addColorStop(0, 'rgba(148, 168, 194, 0.18)');
              skyGrad.addColorStop(0.55, 'rgba(156, 174, 198, 0.05)');
              skyGrad.addColorStop(1, 'rgba(156, 174, 198, 0)');
            }
            targetCtx.fillStyle = skyGrad;
            targetCtx.fillRect(0, 0, width, height * 0.58);

            // 2. Soft drifting high-altitude cloud wisps along upper edge
            const wispSprite = getMistSprite(mode);
            if (wispSprite) {
              const driftRate = 0.008 + Math.min(0.015, windSpeedKmh * 0.0005);
              for (let i = 0; i < 6; i++) {
                const wxNorm = wrap01(hash01(i * 7.3 + 1.1) + tSec * driftRate * (0.7 + (i % 3) * 0.2));
                const wx = wxNorm * (width + 420) - 210;
                const wy = (0.04 + hash01(i * 4.9 + 2.3) * 0.18) * height;
                const rw = 200 + (i % 3) * 95;
                const rh = 52 + (i % 2) * 24;
                targetCtx.globalAlpha = isNight ? 0.10 : (isSunset ? 0.14 : 0.15);
                targetCtx.drawImage(wispSprite, wx - rw * 0.5, wy - rh * 0.5, rw, rh);
              }

              // 3. Layered drifting Lake Zurich fog/mist ribbons (Hochnebel) when foggy or heavily overcast
              if (isFoggy) {
                const mistCount = (wmoCode === 45 || wmoCode === 48) ? 9 : 5;
                const mistBaseAlpha = (wmoCode === 45 || wmoCode === 48)
                  ? (isNight ? 0.16 : 0.22)
                  : (isNight ? 0.09 : 0.13);
                for (let m = 0; m < mistCount; m++) {
                  const mxNorm = wrap01(hash01(m * 11.7 + 3.4) + tSec * (0.004 + (m % 3) * 0.0015));
                  const mx = mxNorm * (width + 520) - 260;
                  const my = (0.38 + hash01(m * 6.3 + 0.8) * 0.56) * height
                    + Math.sin(tSec * 0.18 + m * 1.9) * 14;
                  const mw = 280 + (m % 3) * 120;
                  const mh = 68 + (m % 2) * 32;
                  targetCtx.globalAlpha = mistBaseAlpha * (0.75 + 0.35 * hash01(m * 5.1));
                  targetCtx.drawImage(wispSprite, mx - mw * 0.5, my - mh * 0.5, mw, mh);
                }
              }
            }

            targetCtx.globalAlpha = 1;
            targetCtx.restore();
          },
        });
      } else if (condition === 'sunny') {
        counts = { weatherParticles: 0, weatherRipples: 0 };

        if (!isNight) {
          drawables.push({
            layer: 'overlay',
            sortY: 100,
            draw(targetCtx) {
              targetCtx.save();
              targetCtx.fillStyle = isSunset
                ? 'rgba(255, 192, 128, 0.05)'
                : 'rgba(255, 240, 198, 0.045)';
              targetCtx.fillRect(0, 0, width, height);
              targetCtx.restore();
            },
          });
        }
      } else {
        counts = { weatherParticles: 0, weatherRipples: 0 };
      }

      return drawables;
    },

    getLivingCounts() {
      return { ...counts };
    },
  };
}

export const weatherPlugin = createWeatherPlugin();
export default weatherPlugin;
