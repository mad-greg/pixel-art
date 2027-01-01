/**
 * Village life in the air and on the slopes: people working in the vines, flags, smoke from chimneys on cold days, steam of
 * the chocolate factory, fireflies and moths on warm nights, and the lights on the landing stage and the jetty.
 *
 * Everything follows from the time alone. Counts go to livingCounts (vineyardWorkers, fireflies), never to
 * simStats.pedestrians.
 */

import { townLights } from '../town_lights.js?v=33.12';
import { dayNumber } from '../../town/buses.js?v=33.12';
import { dayInfo } from '../../town/calendar.js?v=33.12';
import { shadeHex } from '../../render/vehicles.js?v=33.12';
import {
  blitGlow,
  drawMiniPersonV2,
  drawSmokePuffs,
  drawSwissOrMuniFlag,
} from '../draw.js?v=33.12';

const depthTo16 = (d) => Math.round(((d + 2400) / 4800) * 65535);

function hash01(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

const FIREFLY_GROVES = [
  [0.24, 0.42], [0.27, 0.34], [0.33, 0.48], [0.39, 0.65],
  [0.44, 0.63], [0.51, 0.56], [0.56, 0.53], [0.64, 0.49],
  [0.71, 0.43], [0.77, 0.37], [0.47, 0.41], [0.35, 0.32],
];

// People at work in the lanes of the two vineyards (day and sunset)
const VINEYARD_WORKERS = [
  { id: 'vineyard:alte_landstrasse_1', u0: 0.45162, v0: 0.54320, u1: 0.44651, v1: 0.54653, z: 430.0, spd: 0.009, ph: 0.12, coat: '#4d7c0f', hat: '#d6b87c' },
  { id: 'vineyard:alte_landstrasse_2', u0: 0.44102, v0: 0.55007, u1: 0.43592, v1: 0.55340, z: 429.9, spd: 0.008, ph: 0.56, coat: '#b45309', hat: '#e2c98d' },
  { id: 'vineyard:stocken', u0: 0.54566, v0: 0.29118, u1: 0.54056, v1: 0.29474, z: 499.1, spd: 0.010, ph: 0.81, coat: '#2563eb', hat: '#d6b87c' },
];

const BEACONS = [
  { u: 0.58875, v: 0.58028, water: 3.0, col: '#ffb84d', glow: '255,184,77', freq: 1.4 },
  { u: 0.42419, v: 0.72645, water: 1.1, col: '#6ee7b7', glow: '110,231,183', freq: 1.9 },
];

export function createAtmospherePlugin() {
  let counts = { vineyardWorkers: 0, fireflies: 0 };
  let cachedInspectables = [];

  return {
    id: 'atmosphere',
    name: 'Village Atmosphere, Vineyards & Night Sky',
    category: 'atmosphere',
    layers: ['ground_y', 'air', 'overlay'],
    priority: 50,
    enabledByDefault: true,

    init(ctx) {
      counts = { vineyardWorkers: 0, fireflies: 0 };
      cachedInspectables = [];
    },

    getDrawables(cam, ctx) {
      const { animData, depthMgr, worldW, worldH, wScale, tSec, mode, isNight, isSunset, s, wind } = ctx;
      const amb = (animData && animData.ambient) || {};
      const walkerBounds = { ex: 4.5 * wScale, eyUp: 9.5 * wScale, eyDn: 3.5 * wScale };

      const weather = ctx.weather || null;
      const weatherActive = !!(weather && !(weather.season === 'summer' && weather.condition === 'sunny'));
      const wSeason = weatherActive ? (weather.season || 'summer') : 'summer';
      const wCond = weatherActive ? (weather.condition || 'sunny') : 'sunny';
      const wTemp = (weatherActive && Number.isFinite(weather.temperatureC)) ? weather.temperatureC : null;

      const showVineyard = (() => {
        if (isNight || (weatherActive && (wSeason === 'winter' || wCond === 'snow' || Number(weather.snowCover) > 0.10))) return false;
        const c = ctx.clock;
        if (c && c.clockMode !== 'deterministic') {
          const hasExplicitSeason = !!(weather && typeof weather.seasonMode === 'string' && weather.seasonMode !== 'auto');
          if (!hasExplicitSeason && Number.isInteger(c.month) && (c.month < 3 || c.month > 10)) return false;
          if (c.dayOfWeek === 0) return false;
          if (Number.isInteger(c.year) && Number.isInteger(c.month) && Number.isInteger(c.dayOfMonth)
            && dayInfo(dayNumber(c.year, c.month, c.dayOfMonth)).holiday) return false;
          if (Number.isFinite(c.zurichSecOfDay) && (c.zurichSecOfDay < 7.5 * 3600 || c.zurichSecOfDay > 18 * 3600)) return false;
          if (weatherActive && wCond === 'rain') {
            const intensity = Number.isFinite(weather.precipIntensity) ? weather.precipIntensity : 0.72;
            if (intensity >= 0.35) return false;
          }
        }
        return true;
      })();
      const cold = wSeason === 'winter' || wCond === 'snow' || (wTemp !== null && wTemp <= 8);
      const showChimneys = cold || ((isSunset || isNight) && wSeason !== 'summer');
      const snowy = weatherActive && weather.snowCover > 0.3;
      const fireflyMonthOk = !ctx.clock || ctx.clock.clockMode === 'deterministic'
        || !Number.isInteger(ctx.clock.month)
        || (weather && typeof weather.seasonMode === 'string' && weather.seasonMode !== 'auto')
        || (ctx.clock.month >= 6 && ctx.clock.month <= 8);
      const showFireflies = isNight && fireflyMonthOk && (!weatherActive || (wSeason === 'summer' && wCond !== 'rain' && wCond !== 'snow' && wCond !== 'fog' && (wTemp === null || wTemp >= 13)));

      const drawables = [];
      const inspectables = [];
      counts = {
        vineyardWorkers: showVineyard ? VINEYARD_WORKERS.length : 0,
        fireflies: showFireflies ? 36 : 0,
      };

      // ── 1. GROUND_Y: Terraced Vineyard Workers (Day & Sunset, depth-masked, inspectable) ──
      if (showVineyard && s >= 0.35) {
        for (let vi = 0; vi < VINEYARD_WORKERS.length; vi++) {
          const vw = VINEYARD_WORKERS[vi];
          const p = 0.5 + 0.5 * Math.sin(tSec * vw.spd * Math.PI * 2 + vw.ph * Math.PI * 2);
          const u = vw.u0 + (vw.u1 - vw.u0) * p;
          const v = vw.v0 + (vw.v1 - vw.v0) * p;
          const wx = u * worldW;
          const wy = v * worldH;

          inspectables.push({
            kind: 'vignette',
            id: vw.id,
            wx,
            wy,
            radiusCss: 10,
            title: 'Working in the vineyard',
            sub: 'Taking care of the vines',
            specs: [
              ['Doing', 'Tying up the vines'],
              ['Wine', 'Grown here in Kilchberg'],
            ],
          });

          if (!ctx.boxInView(u - 0.004, v - 0.004, u + 0.004, v + 0.004)) continue;
          const d16 = depthMgr && depthMgr.evalWalkerD16
            ? depthMgr.evalWalkerD16(wx, wy, vw.z, worldW, worldH, false)
            : 0;
          const coat = shadeHex(vw.coat, 1.0, mode);
          const hat = shadeHex(vw.hat, 1.0, mode);
          drawables.push({
            layer: 'ground_y',
            sortY: wy,
            depthMasked: !!(depthMgr && d16),
            wx,
            wy,
            bounds: walkerBounds,
            d16,
            extraVertPx: 2.0,
            draw(targetCtx) {
              drawMiniPersonV2(targetCtx, ctx.toX(u), ctx.toY(v), s * 0.88, {
                coatCol: coat,
                pantsCol: '#334155',
                hairCol: '#3a3430',
                hatCol: hat,
                bagCol: '#854d0e',
                isNight: false,
                phase: tSec * 3.8 + vi * 2.1,
                canvasW: cam.width,
                canvasH: cam.height,
              });
            },
          });
        }
      }

      // ── 3. AIR: Swiss Flags (skipping fIdx === 3 Gemeindehaus duplicate), steam, chimneys and fireflies ──
      drawables.push({
        layer: 'air',
        sortY: 0.5 * worldH,
        draw(targetCtx) {
          // 3a. Swiss flags (skip fIdx === 3; Gemeindehaus dual flags render in landmarks.js)
          const flags = amb.swiss_flags || [];
          for (let fIdx = 0; fIdx < flags.length; fIdx++) {
            if (fIdx === 3) continue;
            const fl = flags[fIdx];
            const fx = ctx.toX(fl.uv[0]);
            const fy = ctx.toY(fl.uv[1]);
            if (!ctx.inView(fx, fy, 36)) continue;
            drawSwissOrMuniFlag(targetCtx, fx, fy, s, tSec, wind, 'swiss', { isNight, phaseIdx: fIdx });
          }

          // 3b. steam of the Lindt chimney, 43.6 m high
          if (amb.chimney_steam) {
            const [su, sv] = amb.chimney_steam.uv;
            const sx = ctx.toX(su);
            const sy = ctx.toY(sv);
            if (ctx.inView(sx, sy, 160)) {
              drawSmokePuffs(targetCtx, sx, sy, s, tSec, wind, {
                count: 14, rate: 0.085, phaseOff: 0.17, drift: 62, rise: 46, baseSz: 5, growSz: 17, isNight, isSunset, alpha: isNight ? 0.34 : 0.62,
              });
            }
          }

          // 3c. Village chimney smoke curls (cold days, and cool evenings outside summer)
          if (showChimneys && s >= 0.22 && Array.isArray(amb.village_chimneys)) {
            const chimneys = amb.village_chimneys;
            for (let ci = 0; ci < chimneys.length; ci++) {
              const c = chimneys[ci];
              const sx = ctx.toX(c.u);
              const sy = ctx.toY(c.v);
              if (!ctx.inView(sx, sy, 48)) continue;
              drawSmokePuffs(targetCtx, sx, sy, s, tSec, wind, {
                count: 9,
                rate: 0.11,
                phaseOff: c.phase || 0,
                drift: 24,
                rise: 20,
                baseSz: 2,
                growSz: 6.5,
                isNight,
                isSunset,
                alpha: isNight ? 0.30 : 0.55,
                ...(snowy && !isNight ? { colRgb: '186,194,208' } : null),      // white smoke would vanish before the snow
              });
            }
          }

          // 3e. Nighttime Park Fireflies (peaking warm summer nights, suppressed in winter/rain/snow)
          if (showFireflies) {
            const dot = Math.max(1.5, 1.4 * s);
            const ffSeasonMul = wSeason === 'summer' ? 1.0 : (wSeason === 'spring' ? 0.72 : 0.55);
            const haloSz = Math.max(3, Math.round(dot * 2.2));
            const haloOff = Math.round((haloSz - dot) * 0.5);
            targetCtx.save();
            for (let i = 0; i < 36; i++) {
              const g = FIREFLY_GROVES[i % FIREFLY_GROVES.length];
              const baseU = g[0] + (hash01(i * 4.3 + 7) - 0.5) * 0.045;
              const baseV = g[1] + (hash01(i * 6.1 + 3) - 0.5) * 0.045;
              const fu = baseU + Math.sin(tSec * 0.35 + i * 2.1) * 0.0045;
              const fv = baseV + Math.cos(tSec * 0.42 + i * 1.7) * 0.0038;
              const sx = ctx.toX(fu);
              const sy = ctx.toY(fv);
              if (!ctx.inView(sx, sy, 12)) continue;
              const glow = Math.pow(0.5 + 0.5 * Math.sin(tSec * (1.5 + hash01(i * 2.9) * 1.6) + i * 3.7), 3.0);
              if (glow < 0.15) continue;
              const rx = Math.round(sx);
              const ry = Math.round(sy);
              targetCtx.fillStyle = (i & 1) === 0 ? '#d8ff72' : '#ffe57f';
              targetCtx.globalAlpha = glow * 0.24 * ffSeasonMul;
              targetCtx.fillRect(rx - haloOff, ry - haloOff, haloSz, haloSz);
              targetCtx.globalAlpha = glow * 0.88 * ffSeasonMul;
              targetCtx.fillRect(rx, ry, Math.max(1.5, Math.round(dot)), Math.max(1.5, Math.round(dot)));
            }
            targetCtx.restore();
          }
        },
      });

      // ── 4. OVERLAY: moths, lights on the water's edge ──
      drawables.push({
        layer: 'overlay',
        sortY: 0,
        draw(targetCtx) {
          targetCtx.save();

          // 4a. Moths around the street lamps on mild, dry nights, when the lamp is near enough to see them
          const showMoths = isNight && s >= 0.8 && !(weatherActive && (wSeason === 'winter' || wCond === 'rain' || wCond === 'snow' || (wTemp !== null && wTemp < 8)));
          const lights = showMoths ? townLights() : null;
          if (lights) {
            const mSz = Math.max(1, Math.round(0.75 * s));
            targetCtx.fillStyle = 'rgba(248, 244, 224, 0.72)';
            for (let i = 0; i < lights.lamps.length; i++) {
              const lamp = lights.lamps[i];
              const sx = ctx.toX(lamp[0] / lights.W);
              const sy = ctx.toY(lamp[1] / lights.H);
              if (!ctx.inView(sx, sy, 12)) continue;
              if (depthMgr && depthMgr.isOccludedAt((lamp[0] / lights.W) * worldW, (lamp[1] / lights.H) * worldH, depthTo16(lamp[2]), worldW, worldH)) continue;
              for (let m = 0; m < 2; m++) {
                const mAng = tSec * (3.6 + m * 1.7) + i * 0.9;
                const mx = sx + Math.cos(mAng) * (2.2 + m * 1.1) * s;
                const my = sy + Math.sin(mAng * 1.4) * (1.2 + m * 0.6) * s;
                targetCtx.fillRect(Math.round(mx), Math.round(my), mSz, mSz);
              }
            }
          }

          // 4b. Lights on the landing stage and at the end of the Seebad jetty: dusk, night and thick fog. Each sits on the
          //     head of a post; `water` is how far below it the surface lies (metres on the picture).
          const isFogBeacon = weatherActive && wCond === 'fog';
          if (isNight || isSunset || isFogBeacon) {
            const k = 4 * s;
            const dot = Math.max(2, 0.5 * k);
            for (const b of BEACONS) {
              const sx = ctx.toX(b.u);
              const sy = ctx.toY(b.v);
              if (!ctx.inView(sx, sy, 32 * s + 20)) continue;
              const blink = 0.45 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(tSec * b.freq), 2.5);
              const x = Math.round(sx - dot * 0.5);
              const y = Math.round(sy - dot * 0.5);
              targetCtx.globalAlpha = 1;
              blitGlow(targetCtx, sx, sy, (isNight ? 2.6 : 2.0) * k, b.glow, (isNight ? 0.52 : (isSunset ? 0.30 : 0.24)) * blink);
              targetCtx.fillStyle = b.col;
              targetCtx.globalAlpha = (isNight ? 0.98 : (isSunset ? 0.68 : 0.60)) * blink;
              targetCtx.fillRect(x, y, dot, dot);
              if (isSunset) continue;
              for (let i = 1; i <= 4; i++) {
                const sway = Math.sin(tSec * 3.1 + i * 1.7) * 0.3 * k;
                targetCtx.globalAlpha = (0.38 - i * 0.07) * blink * (isNight ? 1.0 : 0.55);
                targetCtx.fillRect(Math.round(x + sway), Math.round(sy + (b.water + i * 0.7) * k), dot, Math.max(1, 0.25 * k));
              }
            }
            targetCtx.globalAlpha = 1.0;
          }

          targetCtx.restore();
        },
      });

      cachedInspectables = inspectables;
      return drawables;
    },

    getInspectables() {
      return cachedInspectables;
    },

    getLivingCounts() {
      return { ...counts };
    },
  };
}
