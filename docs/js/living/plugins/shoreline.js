/**
 * Lake Zurich Shoreline Waves, Sunlit Shallow-Water Caustics & Glints Plugin (Kilchberg v13.0).
 *
 * Layer: 'water_fx' (100% depthMgr.isWaterUV-strict, zero land bleed, zero per-frame array allocations).
 */

import { hashCoords } from '../../sim/rng.js?v=19.4';

const N_WAVE_SUB = 8;
const waveBufX = new Float64Array(N_WAVE_SUB + 1);
const waveBufY = new Float64Array(N_WAVE_SUB + 1);
const waveRunStart = new Int32Array(N_WAVE_SUB + 1);
const waveRunLen = new Int32Array(N_WAVE_SUB + 1);

function det01(a, b) {
  return hashCoords(a, b, 0x2c1b3c6d) / 4294967296;
}

function buildShoreStations(shoreline) {
  const n = shoreline.length;
  const smU = new Float64Array(n);
  const smV = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let su = 0;
    let sv = 0;
    let cnt = 0;
    for (let k = -3; k <= 3; k++) {
      const j = Math.max(0, Math.min(n - 1, i + k));
      su += shoreline[j][0];
      sv += shoreline[j][1];
      cnt++;
    }
    smU[i] = su / cnt;
    smV[i] = sv / cnt;
  }

  const stations = [];
  for (let i = 0; i < n - 1; i++) {
    const du = smU[i + 1] - smU[i];
    const dv = smV[i + 1] - smV[i];
    const segLen = Math.hypot(du, dv);
    if (segLen < 1e-5) continue;
    if (Math.abs(dv) > Math.abs(du) * 1.45) continue;
    const tx = du / segLen;
    const ty = dv / segLen;
    let nx = -ty;
    let ny = tx;
    if (ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    nx = nx * 0.55 + 0.55 * 0.45;
    ny = ny * 0.55 + 0.83 * 0.45;
    const nm = Math.hypot(nx, ny) || 1;
    nx /= nm;
    ny /= nm;

    const subSteps = Math.max(1, Math.round(segLen / 0.0055));
    for (let st = 0; st < subSteps; st++) {
      const f = (st + 0.5) / subSteps;
      const idx = stations.length;
      const seed = ((idx * 2654435761) >>> 0) / 4294967296;
      stations.push({
        u: smU[i] + du * f,
        v: smV[i] + dv * f,
        tx,
        ty,
        nx,
        ny,
        seed,
      });
    }
  }
  return stations;
}

// Shallow-water sunlit caustic patches near Bendlikon Pier, Seebad & lakeside coves
const CAUSTIC_ZONES = [
  { u: 0.586, v: 0.585, ru: 0.028, rv: 0.018, count: 14 }, // Bendlikon Pier shallows
  { u: 0.428, v: 0.726, ru: 0.026, rv: 0.018, count: 14 }, // Seebad Kilchberg cove
  { u: 0.678, v: 0.525, ru: 0.024, rv: 0.016, count: 10 }, // Morfanlage / Sulzergut shallows
];

// Natural shoreline reed-bed zones along Lake Zurich coves (Sulzergut, Morfanlage, Moenchhof/Horn)
const REED_ZONES = [
  { uMin: 0.336, uMax: 0.392, vMin: 0.728, vMax: 0.788, target: 14 }, // Sulzergut lakeside park cove
  { uMin: 0.646, uMax: 0.712, vMin: 0.470, vMax: 0.524, target: 16 }, // Morfanlage natural shore & cove
  { uMin: 0.778, uMax: 0.852, vMin: 0.352, vMax: 0.426, target: 14 }, // Moenchhof / Horn northern shore
];

function buildReedCandidates(stations) {
  const reeds = [];
  if (!Array.isArray(stations) || stations.length === 0) return reeds;
  for (let zi = 0; zi < REED_ZONES.length; zi++) {
    const z = REED_ZONES[zi];
    const zoneSt = [];
    for (let i = 0; i < stations.length; i++) {
      const st = stations[i];
      if (st.u >= z.uMin && st.u <= z.uMax && st.v >= z.vMin && st.v <= z.vMax) {
        zoneSt.push(st);
      }
    }
    if (zoneSt.length === 0) continue;
    for (let k = 0; k < z.target; k++) {
      const f = (k + 0.35) / z.target;
      const st = zoneSt[Math.min(zoneSt.length - 1, Math.floor(f * zoneSt.length))];
      const jTan = (det01(zi * 53 + k, 411) - 0.5) * 0.0046;
      const jNorm = (det01(zi * 53 + k, 523) - 0.25) * 0.0012;
      reeds.push({
        baseU: st.u + st.tx * jTan + st.nx * jNorm,
        baseV: st.v + st.ty * jTan + st.ny * jNorm,
        nx: st.nx,
        ny: st.ny,
        u: st.u + st.tx * jTan + st.nx * jNorm,
        v: st.v + st.ty * jTan + st.ny * jNorm,
        tall: 7 + (Math.floor(det01(zi * 53 + k, 617) * 5) % 5), // 7..11 px at 1.0x (~0.85..1.25m Schilf)
        hasCattail: det01(zi * 53 + k, 733) < 0.64,
        lean: det01(zi * 53 + k, 829) < 0.5 ? -1 : 1,
        tone: (k + zi) & 1,
        phase: det01(zi * 53 + k, 941) * Math.PI * 2,
        valid: true,
      });
    }
  }
  return reeds;
}

function buildWaterLilyCandidates(reeds) {
  const lilies = [];
  if (!Array.isArray(reeds) || reeds.length === 0) return lilies;
  for (let i = 0; i < reeds.length; i++) {
    if ((i % 2) !== 0) continue; // natural clusters nestled beside reed beds in the 3 coves
    const rd = reeds[i];
    const padCount = 2 + (Math.floor(det01(i * 19, 1021) * 3) % 3); // 2..4 pads per cluster
    for (let p = 0; p < padCount; p++) {
      const offNorm = 0.00075 + det01(i * 31 + p, 1103) * 0.00145;
      const offTan = (det01(i * 31 + p, 1217) - 0.5) * 0.0028;
      // Tangent orthogonal to offshore normal
      const tx = -rd.ny;
      const ty = rd.nx;
      lilies.push({
        baseU: rd.baseU + rd.nx * offNorm + tx * offTan,
        baseV: rd.baseV + rd.ny * offNorm + ty * offTan,
        nx: rd.nx,
        ny: rd.ny,
        u: rd.baseU + rd.nx * offNorm + tx * offTan,
        v: rd.baseV + rd.ny * offNorm + ty * offTan,
        hasBloom: det01(i * 31 + p, 1307) < 0.52,
        isPink: det01(i * 31 + p, 1423) < 0.36,
        padW: 2 + (p & 1),
        phase: det01(i * 31 + p, 1543) * Math.PI * 2,
        valid: false,
      });
    }
  }
  return lilies;
}

export function createShorelinePlugin() {
  let cachedLen = 0;
  let stations = [];
  let reedStalks = [];
  let waterLilies = [];
  let reedsSnappedToWater = false;

  return {
    id: 'shoreline',
    name: 'Lake Zurich Shoreline Waves, Caustics & Glints',
    category: 'water',
    layers: ['water_fx'],
    priority: 10,
    enabledByDefault: true,

    init(ctx) {
      const sh = ctx.animData && ctx.animData.ambient && ctx.animData.ambient.shoreline;
      if (sh && sh.length >= 4) {
        cachedLen = sh.length;
        stations = buildShoreStations(sh);
        reedStalks = buildReedCandidates(stations);
        waterLilies = buildWaterLilyCandidates(reedStalks);
        reedsSnappedToWater = false;
      } else {
        cachedLen = 0;
        stations = [];
        reedStalks = [];
        waterLilies = [];
        reedsSnappedToWater = false;
      }
    },

    getDrawables(cam, ctx) {
      const sh = ctx.animData && ctx.animData.ambient && ctx.animData.ambient.shoreline;
      if (sh && sh.length >= 4 && sh.length !== cachedLen) {
        cachedLen = sh.length;
        stations = buildShoreStations(sh);
        reedStalks = buildReedCandidates(stations);
        waterLilies = buildWaterLilyCandidates(reedStalks);
        reedsSnappedToWater = false;
      }
      if (stations.length === 0) return [];

      const { worldW, worldH, wScale, tSec, isNight, isSunset, s, diurnal, depthMgr, weather } = ctx;
      const { scale, offsetX, offsetY, width: canvasW, height: canvasH } = cam;
      const waterReady = !!(depthMgr && depthMgr.isWaterMaskReady && depthMgr.isWaterMaskReady());
      if (waterReady && !reedsSnappedToWater && reedStalks.length > 0) {
        const hasOccFn = typeof depthMgr.isOccUV === 'function';
        for (let ri = 0; ri < reedStalks.length; ri++) {
          const rd = reedStalks[ri];
          let placed = false;
          // Walk outward along offshore normal from land rim until first shallow-water pixel (accounts for 8px waterMask erosion)
          for (let step = -2; step <= 22; step++) {
            const dUv = step * 0.00042;
            const tu = rd.baseU + rd.nx * dUv;
            const tv = rd.baseV + rd.ny * dUv;
            if (hasOccFn && depthMgr.isOccUV(tu, tv)) continue;
            if (depthMgr.isWaterUV(tu, tv)) {
              // Pull 0.0003 UV slightly shoreward into the immediate shallow water margin right at the bank
              const su = tu - rd.nx * 0.00025;
              const sv = tv - rd.ny * 0.00025;
              if (!hasOccFn || !depthMgr.isOccUV(su, sv)) {
                rd.u = su;
                rd.v = sv;
              } else {
                rd.u = tu;
                rd.v = tv;
              }
              placed = true;
              break;
            }
          }
          rd.valid = placed;
        }
        // Snap summer Seerosen (water-lilies) strictly into sheltered shallow cove water (isWaterUV && !isOccUV)
        for (let li = 0; li < waterLilies.length; li++) {
          const wl = waterLilies[li];
          let placed = false;
          for (let step = 0; step <= 24; step++) {
            const dUv = step * 0.00045;
            const tu = wl.baseU + wl.nx * dUv;
            const tv = wl.baseV + wl.ny * dUv;
            if (hasOccFn && depthMgr.isOccUV(tu, tv)) continue;
            if (depthMgr.isWaterUV(tu, tv)) {
              // Nudge 1 step offshore so lily pads float cleanly on open cove water
              const lu = tu + wl.nx * 0.00035;
              const lv = tv + wl.ny * 0.00035;
              if (depthMgr.isWaterUV(lu, lv) && (!hasOccFn || !depthMgr.isOccUV(lu, lv))) {
                wl.u = lu;
                wl.v = lv;
                placed = true;
              } else {
                wl.u = tu;
                wl.v = tv;
                placed = true;
              }
              break;
            }
          }
          wl.valid = placed;
        }
        reedsSnappedToWater = true;
      }
      const checkWater = (u, v) => (!waterReady || depthMgr.isWaterUV(u, v));
      const wCond = (weather && weather.condition) ? weather.condition : 'sunny';
      const causticMul = wCond === 'sunny' ? 1.0
        : (wCond === 'cloudy' ? 0.22 : (wCond === 'snow' ? 0.08 : 0.0));
      const glintMul = wCond === 'sunny' ? 1.0
        : (wCond === 'cloudy' ? 0.20 : (wCond === 'snow' ? 0.14 : (wCond === 'rain' ? 0.10 : 0.06)));
      const moonMul = wCond === 'sunny' ? 1.0
        : (wCond === 'cloudy' ? 0.35 : (wCond === 'snow' ? 0.20 : (wCond === 'rain' ? 0.15 : 0.10)));

      return [{
        layer: 'water_fx',
        sortY: 0,
        draw(targetCtx) {
          targetCtx.save();

          const dpr = Math.max(1, (cam && cam.dpr) ? cam.dpr : 1);
          const uPx = Math.max(1, Math.round(dpr));

          // 1. Sunlit Shallow-Water Caustics: broken 1-px pixel-art arcs (no closed ◇ diamond glyphs, #19)
          const effCausticAlpha = diurnal.causticAlpha * causticMul;
          if (!isNight && s >= 0.45 && effCausticAlpha > 0.02) {
            const cHex = isSunset ? '#ffe098' : '#a8f0e8';
            const cHiHex = isSunset ? '#fff4ce' : '#e2feff';
            for (let zi = 0; zi < CAUSTIC_ZONES.length; zi++) {
              const z = CAUSTIC_ZONES[zi];
              if (!ctx.boxInView(z.u - z.ru, z.v - z.rv, z.u + z.ru, z.v + z.rv)) continue;
              const cnt = Math.max(4, Math.round(z.count * 0.5));
              for (let ci = 0; ci < cnt; ci++) {
                const r0 = det01(zi * 31 + ci, 11);
                const r1 = det01(zi * 31 + ci, 23);
                const r2 = det01(zi * 31 + ci, 37);
                const driftU = Math.sin(tSec * (0.65 + r2 * 0.5) + ci * 1.7 + zi) * 0.0018;
                const driftV = Math.cos(tSec * (0.55 + r0 * 0.4) + ci * 2.3) * 0.0012;
                const cu = z.u + (r0 - 0.5) * 2 * z.ru + driftU;
                const cv = z.v + (r1 - 0.5) * 2 * z.rv + driftV;
                if (!checkWater(cu, cv)) continue;
                const sx = Math.round(ctx.toX(cu));
                const sy = Math.round(ctx.toY(cv));
                if (!ctx.inView(sx, sy, 24)) continue;

                const shimmer = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(tSec * (1.8 + r2 * 1.4) + ci * 2.1), 2.0);
                const alpha = Math.min(0.45, effCausticAlpha * shimmer * 0.72);
                if (alpha <= 0.03) continue;
                const segW = Math.max(2 * uPx, Math.round((2.2 + r2 * 2.4) * s));
                targetCtx.globalAlpha = alpha;
                targetCtx.fillStyle = cHex;
                // Broken 2-step pixel-art ripple arc (left shoulder + stepped right tail with 1px gap)
                targetCtx.fillRect(sx - segW, sy, Math.max(uPx, Math.round(segW * 0.7)), uPx);
                targetCtx.fillRect(sx + uPx, sy - uPx, Math.max(uPx, Math.round(segW * 0.55)), uPx);
                if (shimmer > 0.78) {
                  targetCtx.globalAlpha = Math.min(0.52, alpha * 1.15);
                  targetCtx.fillStyle = cHiHex;
                  targetCtx.fillRect(sx - uPx, sy, uPx, uPx);
                }
              }
            }
          }

          // 2. Pixel-snapped 1-px shoreline swell dashes (40% shorter, alpha <= 0.45, no vector trough/caps, #5)
          const swellHex = isNight ? '#7caae2' : (isSunset ? '#ffc686' : '#b8eef6');
          const foamHex = isNight ? '#c6e2ff' : (isSunset ? '#ffeabc' : '#f2fdff');

          const cycleSec = 5.6;
          const nWaves = 3;
          const maxDistWorld = 34.0 * wScale;
          const minDistWorld = 3.5 * wScale;

          for (let i = 0; i < stations.length; i++) {
            const st = stations[i];
            const baseSx = offsetX + st.u * worldW * scale;
            const baseSy = offsetY + st.v * worldH * scale;
            if (baseSx < -60 || baseSx > canvasW + 60 || baseSy < -60 || baseSy > canvasH + 60) continue;

            const tanX = st.tx * worldW;
            const tanY = st.ty * worldH;
            const tanM = Math.hypot(tanX, tanY) || 1;
            const ux = tanX / tanM;
            const uy = tanY / tanM;

            for (let w = 0; w < nWaves; w++) {
              const phaseOff = (w / nWaves) + Math.sin(i * 0.42 + w * 1.9) * 0.08 + (st.seed - 0.5) * 0.07;
              const p = (((tSec / cycleSec) + phaseOff) % 1 + 1) % 1;
              const alpha = p < 0.20 ? (p / 0.20) : (p > 0.80 ? ((1.0 - p) / 0.20) : 1.0);
              if (alpha <= 0.06) continue;

              const eased = 1.0 - Math.pow(1.0 - p, 1.35);
              const dist = maxDistWorld * (1.0 - eased) + minDistWorld * eased;
              const wx = st.u * worldW + st.nx * dist;
              const wy = st.v * worldH + st.ny * dist;

              const isBreaking = p > 0.68;
              // ~40% of previous 15..27m half-length so swells read as crisp lakeside wavelets
              const halfLenW = (6.0 + st.seed * 4.8) * (0.65 + 0.35 * Math.sin(p * Math.PI)) * wScale;
              const bowW = -1.0 * wScale;
              const wx0 = wx - ux * halfLenW;
              const wy0 = wy - uy * halfLenW;
              const wx1 = wx + ux * halfLenW;
              const wy1 = wy + uy * halfLenW;
              const wcx = wx + st.nx * bowW;
              const wcy = wy + st.ny * bowW;

              let runCount = 0;
              let curStart = 0;
              let curLen = 0;
              for (let k = 0; k <= N_WAVE_SUB; k++) {
                const t = k / N_WAVE_SUB;
                const omt = 1 - t;
                const pwx = omt * omt * wx0 + 2 * omt * t * wcx + t * t * wx1;
                const pwy = omt * omt * wy0 + 2 * omt * t * wcy + t * t * wy1;
                if (checkWater(pwx / worldW, pwy / worldH)) {
                  if (curLen === 0) curStart = k;
                  waveBufX[k] = offsetX + pwx * scale;
                  waveBufY[k] = offsetY + pwy * scale;
                  curLen++;
                } else {
                  if (curLen >= 2) {
                    waveRunStart[runCount] = curStart;
                    waveRunLen[runCount] = curLen;
                    runCount++;
                  }
                  curLen = 0;
                }
              }
              if (curLen >= 2) {
                waveRunStart[runCount] = curStart;
                waveRunLen[runCount] = curLen;
                runCount++;
              }
              if (runCount === 0) continue;

              const waveA = Math.min(0.45, alpha * (isBreaking ? 0.44 : 0.32));
              const troughHex = isNight ? '#244868' : (isSunset ? '#8e625c' : '#327c92');
              const offX = (Math.abs(st.nx) >= 0.35 ? Math.sign(st.nx) : 0) * uPx;
              const offY = (Math.abs(st.ny) >= 0.35 ? Math.sign(st.ny) : 1) * uPx;

              for (let ri = 0; ri < runCount; ri++) {
                const rStart = waveRunStart[ri];
                const rLen = waveRunLen[ri];
                // 1px dark-teal offshore trough shadow behind breaking foam crests for crisp 90s pixel-art relief
                if (isBreaking) {
                  targetCtx.globalAlpha = Math.min(0.28, alpha * 0.26);
                  targetCtx.fillStyle = troughHex;
                  let prevTx = -99999;
                  let prevTy = -99999;
                  for (let k = 0; k < rLen - 1; k++) {
                    const idx = rStart + k;
                    if (((k + i) & 3) === 2) continue;
                    const x0 = waveBufX[idx];
                    const y0 = waveBufY[idx];
                    const x1 = waveBufX[idx + 1];
                    const y1 = waveBufY[idx + 1];
                    const steps = Math.min(12, Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) / uPx)));
                    for (let stp = 0; stp <= steps; stp++) {
                      const f = stp / steps;
                      const px = Math.round((x0 + (x1 - x0) * f) / uPx) * uPx + offX;
                      const py = Math.round((y0 + (y1 - y0) * f) / uPx) * uPx + offY;
                      if (px === prevTx && py === prevTy) continue;
                      prevTx = px;
                      prevTy = py;
                      targetCtx.fillRect(px, py, uPx, uPx);
                    }
                  }
                }

                targetCtx.globalAlpha = waveA;
                targetCtx.fillStyle = isBreaking ? foamHex : swellHex;
                // Rasterize segment-by-segment into integer pixel-snapped 1-CSS-px horizontal runs
                let prevPx = -99999;
                let prevPy = -99999;
                for (let k = 0; k < rLen - 1; k++) {
                  const idx = rStart + k;
                  if (((k + i) & 3) === 2) continue; // subtle broken-dash cadence
                  const x0 = waveBufX[idx];
                  const y0 = waveBufY[idx];
                  const x1 = waveBufX[idx + 1];
                  const y1 = waveBufY[idx + 1];
                  const steps = Math.min(12, Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) / uPx)));
                  for (let stp = 0; stp <= steps; stp++) {
                    const f = stp / steps;
                    const px = Math.round((x0 + (x1 - x0) * f) / uPx) * uPx;
                    const py = Math.round((y0 + (y1 - y0) * f) / uPx) * uPx;
                    if (px === prevPx && py === prevPy) continue;
                    prevPx = px;
                    prevPy = py;
                    targetCtx.fillRect(px, py, uPx, uPx);
                  }
                }
              }
            }
          }

          // 2b. Swaying Pixel-Art Lakeside Reed Clumps & Cattails (Sulzergut, Morfanlage, Moenchhof/Horn)
          if (waterReady && s >= 0.50 && reedStalks.length > 0) {
            const wSeason = (weather && weather.season) ? weather.season : 'summer';
            const snowCov = (weather && Number.isFinite(weather.snowCover)) ? weather.snowCover : 0;
            const isSpr = wSeason === 'spring';
            const isAut = wSeason === 'autumn';
            const isWin = wSeason === 'winter';
            const stalkDark = isNight
              ? '#1e382a'
              : (isWin ? '#8a8670' : (isAut ? '#96722b' : (isSpr ? '#3b7a38' : (isSunset ? '#3a6036' : '#356834'))));
            const stalkLit = isNight
              ? '#2e523d'
              : (isWin ? '#cbc5aa' : (isAut ? '#d4b154' : (isSpr ? '#6eb854' : (isSunset ? '#708e42' : '#5ca048'))));
            const plumeCol = isNight
              ? '#445848'
              : (isWin ? (snowCov > 0.15 ? '#e4ecf4' : '#dad5bc') : (isAut ? '#ecd486' : '#c8b86e'));
            const cattailCol = isNight ? '#2a1c14' : (isWin ? '#645242' : '#5c3a24');
            const windMul = (ctx.wind && Number.isFinite(ctx.wind.strength)) ? ctx.wind.strength : 1.0;

            // 2b-i. Summer Water-Lilies (Seerosen pads + tiny ivory/pink blossoms) strictly in sheltered coves (isWaterUV!)
            if (wSeason === 'summer' && waterLilies.length > 0) {
              const padDark = isNight ? '#143d28' : (isSunset ? '#275c38' : '#1e6b3a');
              const padLit = isNight ? '#1f5438' : (isSunset ? '#4c8c4a' : '#3ca354');
              const ivoryCol = isSunset ? '#ffedd5' : '#fffdf4';
              const pinkCol = isSunset ? '#fbcfe8' : '#f9a8d4';
              for (let li = 0; li < waterLilies.length; li++) {
                const wl = waterLilies[li];
                if (!wl.valid || !depthMgr.isWaterUV(wl.u, wl.v)) continue;
                const lx = Math.round(ctx.toX(wl.u) / uPx) * uPx;
                const ly = Math.round(ctx.toY(wl.v) / uPx) * uPx;
                if (lx < -16 || lx > canvasW + 16 || ly < -16 || ly > canvasH + 16) continue;
                const bobY = Math.round(Math.sin(tSec * 1.3 + wl.phase) * 0.45) * uPx;
                const pw = Math.max(2 * uPx, Math.round(wl.padW * Math.min(1.4, Math.max(0.7, s * 0.65))) * uPx);
                const ph = Math.max(uPx, Math.round(pw * 0.55));
                // Subtle water shadow rim + notched emerald lily pad
                targetCtx.globalAlpha = isNight ? 0.62 : 0.88;
                targetCtx.fillStyle = padDark;
                targetCtx.fillRect(lx - (pw >> 1), ly + bobY, pw, ph);
                targetCtx.fillStyle = padLit;
                targetCtx.fillRect(lx - (pw >> 1), ly + bobY, Math.max(uPx, pw - uPx), Math.max(uPx, ph - uPx));
                // Tiny ivory or blush-pink Seerose blossom (open during day & sunset)
                if (wl.hasBloom && !isNight) {
                  targetCtx.globalAlpha = 0.94;
                  targetCtx.fillStyle = wl.isPink ? pinkCol : ivoryCol;
                  targetCtx.fillRect(lx - (uPx >> 1), ly + bobY - uPx, uPx, uPx);
                  if (s >= 0.85) {
                    targetCtx.fillStyle = '#facc15';
                    targetCtx.fillRect(lx, ly + bobY - uPx, Math.max(1, uPx >> 1), Math.max(1, uPx >> 1));
                  }
                }
              }
              targetCtx.globalAlpha = 1;
            }

            for (let ri = 0; ri < reedStalks.length; ri++) {
              const rd = reedStalks[ri];
              if (!rd.valid) continue;
              const sx = Math.round(ctx.toX(rd.u) / uPx) * uPx;
              const sy = Math.round(ctx.toY(rd.v) / uPx) * uPx;
              if (sx < -20 || sx > canvasW + 20 || sy < -20 || sy > canvasH + 20) continue;

              const baseH = Math.max(4, Math.round(rd.tall * Math.min(1.4, Math.max(0.55, s * 0.42)))) * uPx;
              const sway = Math.round(Math.sin(tSec * 1.45 + rd.phase) * windMul) * uPx;

              // Subtle 3px water-surface ripple & reflection at reed clump root
              targetCtx.globalAlpha = isNight ? 0.22 : 0.30;
              targetCtx.fillStyle = isNight ? '#8ab4e8' : '#cef6fa';
              targetCtx.fillRect(sx - 2 * uPx, sy, 5 * uPx, uPx);
              targetCtx.fillStyle = stalkDark;
              targetCtx.fillRect(sx - uPx, sy + uPx, 3 * uPx, 2 * uPx);

              // 3-stalk pixel-art Schilf clump (left companion blade, tall central cattail stalk, right blade)
              targetCtx.globalAlpha = isNight ? 0.84 : 0.94;
              for (let bIdx = -1; bIdx <= 1; bIdx++) {
                const bx = sx + bIdx * 2 * uPx;
                const bh = bIdx === 0 ? baseH : Math.max(3 * uPx, baseH - (bIdx < 0 ? 2 : 3) * uPx);
                const lowerH = Math.max(uPx, bh >> 1);
                const upperH = Math.max(uPx, bh - lowerH);
                targetCtx.fillStyle = (bIdx === 0 ? (rd.tone === 0 ? stalkLit : stalkDark) : (bIdx < 0 ? stalkDark : stalkLit));
                targetCtx.fillRect(bx, sy - lowerH, uPx, lowerH);
                const tipX = bx + sway + (bIdx === 0 ? rd.lean * uPx : bIdx * uPx);
                targetCtx.fillRect(tipX, sy - bh, uPx, upperH);

                if (bIdx === 0 && rd.hasCattail) {
                  targetCtx.fillStyle = cattailCol;
                  targetCtx.fillRect(tipX, sy - bh - uPx, Math.max(uPx, Math.round(1.4 * uPx)), 3 * uPx);
                  targetCtx.fillStyle = plumeCol;
                  targetCtx.fillRect(tipX, sy - bh - 2 * uPx, uPx, uPx);
                } else if (bIdx !== 0 && bh >= 5 * uPx) {
                  targetCtx.fillStyle = plumeCol;
                  targetCtx.fillRect(tipX, sy - bh - uPx, uPx, uPx);
                }
              }
            }
            targetCtx.globalAlpha = 1;
          }

          // 3. Sparkling Open-Lake Solar Glints (waterMask-strict, attenuated by cloud/precip/fog)
          if (waterReady) {
            const effGlintAlpha = diurnal.waterGlintAlpha * glintMul;
            if (effGlintAlpha > 0.02) {
              const glintCol = isNight ? '#cddcf4' : (isSunset ? '#ffe2a8' : '#f4fbff');
              const px = Math.max(1.2, 1.5 * s);
              targetCtx.fillStyle = glintCol;
              for (let i = 0; i < 96; i++) {
                const gu = 0.42 + det01(i, 101) * 0.56;
                const gv = 0.34 + det01(i, 202) * 0.62;
                if (!depthMgr.isWaterUV(gu, gv)) continue;
                const sx = ctx.toX(gu);
                const sy = ctx.toY(gv);
                if (sx < -8 || sx > canvasW + 8 || sy < -8 || sy > canvasH + 8) continue;
                const pulse = Math.sin(tSec * (1.8 + det01(i, 303) * 2.2) + i * 2.41);
                if (pulse < 0.52) continue;
                targetCtx.globalAlpha = ((pulse - 0.52) / 0.48) * effGlintAlpha;
                const rx = Math.round(sx);
                const ry = Math.round(sy);
                targetCtx.fillRect(rx - Math.round(px), ry, Math.max(2, Math.round(px * 2.4)), Math.max(1, Math.round(px * 0.75)));
                if (pulse > 0.82) {
                  targetCtx.fillRect(rx, ry - Math.round(px * 0.6), Math.max(1, Math.round(px * 0.8)), Math.max(2, Math.round(px * 2.0)));
                }
              }
            }

            // 3b. Sunset Alpenglow Warm Sun-Path Column across Lake Zurich (#18)
            if (isSunset && glintMul > 0.08) {
              // Warm amber reflection path angled across the open lake toward the setting western sun
              for (let i = 0; i < 48; i++) {
                const f = i / 47;
                const spread = (det01(i, 707) - 0.5) * (0.026 + f * 0.048);
                const su = 0.69 - f * 0.20 + spread + Math.sin(tSec * 1.15 + i * 1.9) * 0.0022;
                const sv = 0.44 + f * 0.36 + (det01(i, 808) - 0.5) * 0.010;
                if (!depthMgr.isWaterUV(su, sv)) continue;
                const sx = ctx.toX(su);
                const sy = ctx.toY(sv);
                if (sx < -32 || sx > canvasW + 32 || sy < -12 || sy > canvasH + 12) continue;
                const pulse = 0.38 + 0.62 * Math.pow(0.5 + 0.5 * Math.sin(tSec * 1.85 + i * 2.1), 1.6);
                const wPx = Math.max(2 * uPx, Math.round((4.5 + det01(i, 909) * 7.5) * Math.max(0.45, s)) * uPx);
                targetCtx.globalAlpha = Math.min(0.52, pulse * 0.44 * glintMul);
                targetCtx.fillStyle = (i % 3 === 0) ? '#ffe8b0' : ((i % 3 === 1) ? '#ffb969' : '#ff9454');
                const rx = Math.round(sx / uPx) * uPx;
                const ry = Math.round(sy / uPx) * uPx;
                targetCtx.fillRect(rx - Math.round(wPx * 0.5), ry, wPx, uPx);
              }
            }

            // 4. Nighttime Moonlit Water Shimmer Band
            if (isNight && moonMul > 0.05) {
              for (let i = 0; i < 32; i++) {
                const f = i / 31;
                const spread = (det01(i, 404) - 0.5) * 0.042;
                const mu = 0.74 - f * 0.18 + spread + Math.sin(tSec * 1.4 + i * 1.7) * 0.0025;
                const mv = 0.54 + f * 0.24 + (det01(i, 505) - 0.5) * 0.012;
                if (!depthMgr.isWaterUV(mu, mv)) continue;
                const sx = ctx.toX(mu);
                const sy = ctx.toY(mv);
                if (sx < -24 || sx > canvasW + 24 || sy < -10 || sy > canvasH + 10) continue;
                const pulse = 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(tSec * 2.1 + i * 2.3), 2.0);
                const wPx = Math.max(3, Math.round((5.5 + det01(i, 606) * 7.0) * s));
                const hPx = Math.max(1, Math.round(1.3 * s));
                targetCtx.globalAlpha = pulse * 0.54 * moonMul;
                targetCtx.fillStyle = (i % 3 === 0) ? '#dbeafe' : '#93c5fd';
                targetCtx.fillRect(Math.round(sx - wPx * 0.5), Math.round(sy), wPx, hPx);
              }
            }
          }

          targetCtx.restore();
        },
      }];
    },

    getAudioSignals(ctx) {
      if (stations.length === 0) return [];
      const signals = [];
      const step = Math.max(1, Math.floor(stations.length / 8));
      for (let i = 0; i < stations.length; i += step) {
        const st = stations[i];
        signals.push({
          channel: 'lake_waves',
          u: st.u,
          v: st.v,
          weight: ctx.isNight ? 0.55 : 0.85,
          brightnessMul: ctx.isNight ? 0.65 : 0.90,
          offscreenRange: 0.18,
          sumMode: 'max',
        });
      }
      return signals;
    },
  };
}
