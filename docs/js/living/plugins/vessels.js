/**
 * Lake Zurich Vessels & Watercraft Plugin (Kilchberg v14.0).
 *
 * Layer: 'water' (Y-sorted, 100% isWaterUV-strict for micro-craft):
 *   - Consumes unified stateful `VesselSim` (`docs/js/sim/vessel_sim.js`) with
 *     COLREGs priority, 15 s CPA speed yielding, water-masked lateral avoidance,
 *     and static/swimmer exclusion zones.
 *   - Publishes `ctx.shared.vesselSim` for `landmarks.js` (Bendlikon Pier gangplank),
 *     `wildlife.js` (swan/duck vessel avoidance), and `audio.js` (single-source boat audio).
 *   - Preserves opaque ship depth masking (`extraVertPx = 6.0` in `drawShipEntity`),
 *     5 moored sailboats, 2 slow SUPs (~1.6 m/s, >= 2 in day, 0 at night), and rowing skiff.
 *
 * ALL vessels are inspectable via getInspectables().
 */

import { drawShipEntity, shadeHex } from '../../render/vehicles.js?v=20.0';
import { samplePathAt } from '../../sim/schedule.js?v=20.0';
import { createVesselSim, MOORED_BOATS } from '../../sim/vessel_sim.js?v=20.0';
import { blitGlow, drawMiniPersonV2, drawWaterRipples } from '../draw.js?v=20.0';

function drawFerryPixelWake(targetCtx, drawCam, pos, speedMps, speedRatio, wScale, mode, tSec) {
  const safeSpeedMps = Number.isFinite(speedMps) ? speedMps : 0;
  const safeSpeedRatio = Number.isFinite(speedRatio) ? speedRatio : 0;
  const safeTSec = Number.isFinite(tSec) ? tSec : 0;
  if (!pos || !(safeSpeedMps > 0.4)) return;
  const wakeStrength = Math.min(1, (safeSpeedMps - 0.4) / 3.0) * Math.min(1, Math.max(0, safeSpeedRatio));
  if (!(wakeStrength >= 0.04)) return;

  const isNight = mode === 'night';
  const isSunset = mode === 'sunset';
  const { scale, offsetX, offsetY } = drawCam;
  const sPx = Math.max(0.85, scale * wScale);
  const nx = -pos.ty * 0.72;
  const ny = pos.tx * 0.52;
  const sternWx = pos.wx - pos.tx * 33.0 * wScale;
  const sternWy = pos.wy - pos.ty * 33.0 * wScale;
  const driftPhase = (((safeTSec * 2.4 * Math.max(0.35, safeSpeedRatio)) % 1) + 1) % 1;

  targetCtx.save();
  for (let k = 0; k < 7; k++) {
    const prog = (k + driftPhase) / 7;
    const aft = (4.0 + prog * 46.0) * wScale;
    const spread = (6.8 + prog * 18.5) * wScale;
    const fade = Math.pow(1 - prog, 1.25) * wakeStrength;
    const alpha = (isNight ? 0.32 : (isSunset ? 0.54 : 0.68)) * fade;
    if (alpha < 0.03) continue;

    targetCtx.fillStyle = isNight
      ? `rgba(170, 206, 244, ${alpha.toFixed(2)})`
      : (isSunset ? `rgba(255, 232, 206, ${alpha.toFixed(2)})` : `rgba(244, 253, 255, ${alpha.toFixed(2)})`);

    const bw = Math.max(2, Math.round((3.4 - prog * 1.4) * sPx));
    const bh = Math.max(1, Math.round((1.7 - prog * 0.5) * sPx));

    // Port & starboard V-wake chevron pixels
    for (const side of [-1, 1]) {
      const wx = sternWx - pos.tx * aft + nx * side * spread;
      const wy = sternWy - pos.ty * aft + ny * side * spread;
      const sx = Math.round(wx * scale + offsetX - bw * 0.5);
      const sy = Math.round(wy * scale + offsetY - bh * 0.5);
      targetCtx.fillRect(sx, sy, bw, bh);
    }

    // Center stern foam churn pixels
    if (k < 5) {
      const cw = Math.max(2, Math.round((4.2 - prog * 1.8) * sPx));
      const ch = Math.max(1, Math.round(1.4 * sPx));
      const cWx = sternWx - pos.tx * (aft * 0.72);
      const cWy = sternWy - pos.ty * (aft * 0.72);
      targetCtx.fillRect(
        Math.round(cWx * scale + offsetX - cw * 0.5),
        Math.round(cWy * scale + offsetY - ch * 0.5),
        cw,
        ch,
      );
    }
  }
  targetCtx.restore();
}

function drawPaddleSteamerOverlay(targetCtx, drawCam, depthMgr, pos, speedMps, speedRatio, isDocked, worldW, worldH, wScale, mode, tSec, sIdx, wind) {
  if (!pos) return;
  const safeTSec = Number.isFinite(tSec) ? tSec : 0;
  const safeSpeedMps = Number.isFinite(speedMps) ? speedMps : 0;
  const safeSpeedRatio = Number.isFinite(speedRatio) ? speedRatio : 0;
  const isNight = mode === 'night';
  const isSunset = mode === 'sunset';
  const { scale, offsetX, offsetY } = drawCam;
  const sPx = Math.max(0.9, scale * wScale);
  const bobY = Math.sin(safeTSec * 1.8 + sIdx * 1.9) * 0.55 * wScale;
  const nx = -pos.ty * 0.72;
  const ny = pos.tx * 0.52;
  const wheelAngle = safeTSec * (isDocked ? 0.0 : (2.4 + 6.4 * Math.max(0, safeSpeedRatio)));
  const shipBounds = { ex: 108 * wScale, eyUp: 92 * wScale, eyDn: 74 * wScale };

  const renderDetails = (dc) => {
    dc.save();
    // 1. Port & starboard paddlewheel sponsons with rotating brass/cream spokes & paddlewash
    for (const side of [-1, 1]) {
      const spWx = pos.wx + (pos.tx * 1.5 + nx * side * 11.4) * wScale;
      const spWy = pos.wy + bobY + (pos.ty * 1.5 + ny * side * 11.4 - 4.2) * wScale;
      const sx = spWx * scale + offsetX;
      const sy = spWy * scale + offsetY;
      const boxW = Math.max(4, Math.round(8.2 * sPx));
      const boxH = Math.max(3, Math.round(5.4 * sPx));

      // Churning white paddlewash foam around submerged blades when underway
      if (!isDocked && safeSpeedMps > 0.4) {
        const churnStrength = Math.min(1, (safeSpeedMps - 0.4) / 2.6);
        for (let p = 0; p < 4; p++) {
          const prog = (((safeTSec * (3.6 + 2.4 * safeSpeedRatio) + p * 0.25 + (side > 0 ? 0.12 : 0)) % 1) + 1) % 1;
          const fWx = spWx - pos.tx * (prog * 14.0 * wScale) + nx * side * (1.8 + prog * 3.0) * wScale;
          const fWy = spWy + 4.4 * wScale - pos.ty * (prog * 14.0 * wScale) + ny * side * (1.4 + prog * 2.2) * wScale;
          const fa = (1 - prog) * churnStrength * (isNight ? 0.48 : 0.86);
          dc.fillStyle = isNight
            ? `rgba(182, 214, 248, ${fa.toFixed(2)})`
            : (isSunset ? `rgba(255, 238, 214, ${fa.toFixed(2)})` : `rgba(248, 254, 255, ${fa.toFixed(2)})`);
          const fw = Math.max(2, Math.round((2.6 - prog * 1.1) * sPx));
          const fh = Math.max(1, Math.round(1.5 * sPx));
          dc.fillRect(Math.round(fWx * scale + offsetX - fw * 0.5), Math.round(fWy * scale + offsetY - fh * 0.5), fw, fh);
        }
      }

      // Paddlewheel arch housing (historic cream with dark trim)
      dc.fillStyle = shadeHex('#2b3644', 1.0, mode);
      dc.fillRect(Math.round(sx - boxW * 0.5 - 1), Math.round(sy - boxH * 0.5 - 1), boxW + 2, boxH + 2);
      dc.fillStyle = shadeHex('#f3efe4', 1.02, mode);
      dc.fillRect(Math.round(sx - boxW * 0.5), Math.round(sy - boxH * 0.5), boxW, boxH);
      // Crimson-gold historic paddlebox medallion stripe
      dc.fillStyle = shadeHex('#b8322a', 1.0, mode);
      dc.fillRect(Math.round(sx - boxW * 0.42), Math.round(sy - boxH * 0.14), Math.max(2, Math.round(boxW * 0.84)), Math.max(1, Math.round(1.2 * sPx)));

      // Rotating brass spokes visible at the lower wheel arc
      const spokeR = Math.max(1.8, 2.8 * sPx);
      dc.strokeStyle = shadeHex('#d4a64a', 1.05, mode);
      dc.lineWidth = Math.max(1.0, 0.9 * sPx);
      dc.beginPath();
      for (let spk = 0; spk < 4; spk++) {
        const a = wheelAngle * side + (spk * Math.PI) / 2;
        dc.moveTo(sx, sy + boxH * 0.12);
        dc.lineTo(sx + Math.cos(a) * spokeR, sy + boxH * 0.12 + Math.sin(a) * spokeR * 0.65);
      }
      dc.stroke();
    }

    // 2. Warm historic coal/steam funnel plume drifting with Lake Zurich wind
    const funWx = pos.wx + pos.tx * 2.0 * wScale;
    const funWy = pos.wy + bobY + pos.ty * 2.0 * wScale - 30.0 * wScale;
    const plumeMul = isDocked ? 0.62 : 0.95;
    const windWx = (wind && Number.isFinite(wind.wx)) ? wind.wx : 0;
    const windWy = (wind && Number.isFinite(wind.wy)) ? wind.wy : 0;
    for (let p = 0; p < 7; p++) {
      const age = (((safeTSec * 0.36 + p / 7) % 1) + 1) % 1;
      const pWx = funWx + (-pos.tx * (5 + 14 * safeSpeedRatio) + windWx * 11.0) * age * wScale + Math.sin(age * 4.5 + p * 1.9) * 1.6 * wScale;
      const pWy = funWy - age * 21.0 * wScale + (-pos.ty * (2 + 6 * safeSpeedRatio) + windWy * 5.0) * age * wScale;
      const pa = (1 - age) * (age < 0.15 ? age / 0.15 : 1.0) * plumeMul * (isNight ? 0.46 : 0.72);
      const sz = Math.max(2, Math.round(((isDocked ? 2.2 : 2.8) + age * 5.2) * sPx));
      dc.fillStyle = isNight
        ? `rgba(196, 198, 214, ${pa.toFixed(2)})`
        : (isSunset ? `rgba(255, 224, 192, ${pa.toFixed(2)})` : `rgba(248, 242, 232, ${pa.toFixed(2)})`);
      dc.fillRect(
        Math.round(pWx * scale + offsetX - sz * 0.5),
        Math.round(pWy * scale + offsetY - sz * 0.4),
        sz,
        Math.max(2, Math.round(sz * 0.72)),
      );
    }
    dc.restore();
  };

  if (depthMgr && typeof depthMgr.drawDepthMasked === 'function') {
    depthMgr.drawDepthMasked(targetCtx, drawCam, pos.wx, pos.wy, shipBounds, pos.d16, worldW, worldH, renderDetails, 6.0);
  } else {
    renderDetails(targetCtx);
  }
}

export function createVesselsPlugin() {
  let counts = { ships: 0, sups: 0 };
  let cachedInspectables = [];
  let vesselSim = null;
  let boundAnimData = null;

  function ensureSim(ctx) {
    if (!vesselSim || boundAnimData !== ctx.animData) {
      vesselSim = createVesselSim(ctx.animData, ctx.specs);
      boundAnimData = ctx.animData;
    }
    if (ctx.shared) {
      ctx.shared.vesselSim = vesselSim;
    }
    if (vesselSim._lastUpdT !== ctx.tSec || vesselSim._lastUpdMode !== ctx.mode
      || vesselSim._lastUpdClock !== ctx.clock || vesselSim._lastUpdWeather !== ctx.weather) {
      vesselSim.updateToTime(ctx.tSec, ctx.mode, ctx.depthMgr, ctx.clock, ctx.specs, ctx.weather);
      vesselSim._lastUpdT = ctx.tSec;
      vesselSim._lastUpdMode = ctx.mode;
      vesselSim._lastUpdClock = ctx.clock;
      vesselSim._lastUpdWeather = ctx.weather;
    }
    return vesselSim;
  }

  function syncCountsFromSim(sim, ctx) {
    const { isNight, depthMgr } = ctx;
    const isWater = (u, v) => (!depthMgr || !depthMgr.isWaterUV || depthMgr.isWaterUV(u, v));
    const activeVessels = sim.getVessels();
    let ships = 0;
    let sups = 0;
    for (let vi = 0; vi < activeVessels.length; vi++) {
      const v = activeVessels[vi];
      if (!v.visible) continue;
      if (v.animShip) {
        ships++;
      } else if (v.kind === 'sup') {
        if (!isNight && isWater(v.u, v.v)) sups++;
      }
    }
    counts = { ships, sups };
  }

  return {
    id: 'vessels',
    name: 'Lake Zurich Fleet, Moored Boats, SUPs & Skiff',
    category: 'water',
    layers: ['water'],
    priority: 20,
    enabledByDefault: true,

    init(ctx) {
      counts = { ships: 0, sups: 0 };
      cachedInspectables = [];
      if (ctx) {
        vesselSim = createVesselSim(ctx.animData, ctx.specs);
        boundAnimData = ctx.animData;
        if (ctx.shared) {
          ctx.shared.vesselSim = vesselSim;
        }
      }
    },

    update(_dt, ctx) {
      if (!ctx) return;
      const sim = ensureSim(ctx);
      syncCountsFromSim(sim, ctx);
    },

    getDrawables(cam, ctx) {
      const sim = ensureSim(ctx);
      const { worldW, worldH, wScale, tSec, mode, isNight, isSunset, s, wind, depthMgr } = ctx;
      const safeTSec = Number.isFinite(tSec) ? tSec : 0;
      const windStrength = (wind && Number.isFinite(wind.strength)) ? wind.strength : 0;
      const windWx = (wind && Number.isFinite(wind.wx)) ? wind.wx : 0;
      const windWavePhase = (wind && Number.isFinite(wind.wavePhase)) ? wind.wavePhase : 0;
      const isWater = (u, v) => {
        if (!depthMgr || !depthMgr.isWaterUV) return true;
        if (depthMgr.isWaterUV(u, v)) return true;
        // 4-neighbor tolerance so a 1px buoy/foam speck never blinks out a moving boat
        const epsU = 0.00055;
        const epsV = 0.0012;
        return depthMgr.isWaterUV(u + epsU, v)
          || depthMgr.isWaterUV(u - epsU, v)
          || depthMgr.isWaterUV(u, v + epsV)
          || depthMgr.isWaterUV(u, v - epsV);
      };

      const drawables = [];
      const inspectables = [];
      counts = { ships: 0, sups: 0 };

      const activeVessels = sim.getVessels();
      let supIndex = 0;

      // 1. Active Lake Zurich Fleet + SUPs + Skiff from stateful VesselSim
      for (let vi = 0; vi < activeVessels.length; vi++) {
        const v = activeVessels[vi];
        if (!v.visible) continue;

        if (v.animShip) {
          counts.ships++;
          const wx = v.u * worldW;
          const wy = v.v * worldH;
          const isSteamer = v.kind === 'zsg_steamer';
          const isPaddle = !!v.isPaddleSteamer;
          const isMotor = v.kind === 'motorboat';
          const steamerTitle = isPaddle
            ? `${v.name}${v.builtYear ? ` (${v.builtYear})` : ''} → Bendlikon Pier`
            : 'ZSG MS Helvetia → Bendlikon Pier';
          const steamerSub = v.isDocked
            ? 'Docked at Kilchberg (See) · Bendlikon Pier (gangplank deployed)'
            : (isPaddle ? 'Historic ZSG paddle steamer cruising Lake Zurich' : 'Cruising Lake Zurich shoreline');

          inspectables.push({
            kind: 'boat',
            id: v.id,
            wx,
            wy,
            radiusCss: isSteamer ? 18 : 13,
            title: isSteamer ? steamerTitle : (v.name || 'Lake Zurich Vessel'),
            sub: isSteamer
              ? steamerSub
              : (isMotor ? 'Boesch mahogany runabout on Lake Zurich' : 'Tacking sailboat on Lake Zurich'),
            specs: isSteamer
              ? [
                ['Vessel', isPaddle ? `Historic Paddle Steamer (${v.builtYear || 1909})` : 'ZSG Motor Vessel'],
                ['Service', 'ZSG Zürichsee'],
                ['Status', v.isDocked ? 'Docked · Boarding' : 'Underway'],
                ['Route', 'Zürich Bürkliplatz – Bendlikon – Thalwil'],
                ['Speed', `${Math.round((Number.isFinite(v.speedMps) ? v.speedMps : 0) * 3.6)} km/h`],
              ]
              : [
                ['Service', isMotor ? 'Boesch Runabout' : 'Private Sailboat'],
                ['Status', 'Underway'],
                ['Route', 'Lake Zurich'],
                ['Speed', `${Math.round((Number.isFinite(v.speedMps) ? v.speedMps : 0) * 3.6)} km/h`],
              ],
          });

          const shipForDraw = (Math.abs(v.latOffsetM) >= 0.05 && v.renderShip) ? v.renderShip : v.animShip;
          const stSnap = {
            visible: true,
            frac: v.frac,
            speedRatio: Number.isFinite(v.speedRatio) ? v.speedRatio : 0,
            isDocked: v.isDocked,
            dwellProgress: v.dwellProg,
          };
          const sIdx = v.sIdx;
          const speedMps = Number.isFinite(v.speedMps) ? v.speedMps : 0;

          drawables.push({
            layer: 'water',
            sortY: wy,
            depthMasked: false, // drawShipEntity invokes depthMgr.drawDepthMasked(..., 6.0) internally
            draw(targetCtx, drawCam) {
              const pos = isSteamer ? samplePathAt(shipForDraw.pts, stSnap.frac, worldW, worldH, 3) : null;
              if (isSteamer && !stSnap.isDocked && speedMps > 0.4) {
                drawFerryPixelWake(targetCtx, drawCam, pos, speedMps, stSnap.speedRatio, wScale, mode, safeTSec);
              }
              drawShipEntity(targetCtx, depthMgr, drawCam, shipForDraw, stSnap, sIdx, worldW, worldH, wScale, mode, safeTSec);
              if (isPaddle && pos) {
                drawPaddleSteamerOverlay(
                  targetCtx,
                  drawCam,
                  depthMgr,
                  pos,
                  speedMps,
                  stSnap.speedRatio,
                  stSnap.isDocked,
                  worldW,
                  worldH,
                  wScale,
                  mode,
                  safeTSec,
                  sIdx,
                  wind,
                );
              }
            },
          });
        } else if (v.kind === 'sup') {
          if (isNight || !isWater(v.u, v.v)) continue;
          counts.sups++;
          const mySupIdx = supIndex++;
          const su = v.u;
          const sv = v.v;
          const wx = su * worldW;
          const wy = sv * worldH;
          const speedMag = Math.min(1, v.speedRatio);
          const boardCol = (v.appearance && v.appearance.board) || (mySupIdx === 0 ? '#38bdf8' : '#fbbf24');
          const shirtCol = (v.appearance && v.appearance.shirt) || (mySupIdx === 0 ? '#f43f5e' : '#0d9488');
          const hairCol = (v.appearance && v.appearance.hair) || '#2d241c';
          const dirX = v.dirX;
          const dirY = v.dirY;

          inspectables.push({
            kind: 'boat',
            id: v.id,
            wx,
            wy,
            radiusCss: 10,
            title: v.name,
            sub: 'Gliding at a relaxed paddle pace across Lake Zurich',
            specs: [
              ['Craft', 'Stand-Up Paddleboard'],
              ['Pace', `${Math.max(0.4, Number.isFinite(v.speedMps) ? v.speedMps : 0).toFixed(1)} m/s`],
              ['Waters', 'Kilchberg Shoreline'],
              ['Time', isSunset ? 'Alpenglow Paddle' : 'Daytime Session'],
            ],
          });

          drawables.push({
            layer: 'water',
            sortY: wy,
            draw(targetCtx, drawCam) {
              const sx = ctx.toX(su);
              const sy = ctx.toY(sv);
              if (!ctx.inView(sx, sy, 30)) return;

              // Project ground-meter heading into screen tangent
              const du = 0.0000674436 * dirX + 0.0003172971 * dirY;
              const dv = 0.0003593489 * dirX - 0.0000763820 * dirY;
              const rawDx = du * worldW * drawCam.scale;
              const rawDy = dv * worldH * drawCam.scale;
              const len = Math.hypot(rawDx, rawDy) || 1;
              const tx = rawDx / len;
              const ty = rawDy / len;
              const ang = Math.atan2(ty, tx);
              const px = Math.max(1.0, 1.15 * s);

              const snap = !!(ctx.clock && ctx.clock.clockMode === 'deterministic');
              const pxAt = (anchor, off) => (snap ? Math.round(anchor + off) : (anchor + Math.round(off)));
              if (speedMag > 0.08) {
                targetCtx.fillStyle = `rgba(232,248,255,${(0.44 * speedMag).toFixed(2)})`;
                for (let k = 0; k < 2; k++) {
                  const dist = (5.2 + k * 2.4) * px;
                  const wxP = sx - tx * dist;
                  const wyP = sy - ty * dist;
                  const wLen = (2.8 - k * 0.7) * px;
                  targetCtx.fillRect(pxAt(wxP, -wLen * 0.5), pxAt(wyP, -0.5 * px), Math.max(2, Math.round(wLen)), Math.max(1, Math.round(1.0 * px)));
                }
              }

              targetCtx.save();
              targetCtx.translate(sx, sy);
              targetCtx.rotate(ang);
              targetCtx.fillStyle = shadeHex(boardCol, 1.0, mode);
              targetCtx.beginPath();
              targetCtx.moveTo(-3.8 * px, -0.95 * px);
              targetCtx.lineTo(2.4 * px, -0.95 * px);
              targetCtx.lineTo(4.2 * px, 0);
              targetCtx.lineTo(2.4 * px, 0.95 * px);
              targetCtx.lineTo(-3.8 * px, 0.95 * px);
              targetCtx.closePath();
              targetCtx.fill();
              targetCtx.restore();

              drawMiniPersonV2(targetCtx, sx, sy - 0.5 * px, s * 0.88, {
                coatCol: shadeHex(shirtCol, 1.0, mode),
                pantsCol: '#1e293b',
                hairCol,
                isNight: false,
                phase: 0,
                canvasW: drawCam.width,
                canvasH: drawCam.height,
              });

              const strokePhase = safeTSec * 1.35 + mySupIdx * 2.1;
              const stroke = Math.sin(strokePhase);
              const bladeX = sx + tx * (0.9 + stroke * 1.6) * px;
              const bladeY = sy + ty * (0.9 + stroke * 1.6) * px + 1.0 * px;
              targetCtx.strokeStyle = '#334155';
              targetCtx.lineWidth = Math.max(1.0, 0.9 * s);
              targetCtx.beginPath();
              targetCtx.moveTo(sx + tx * 0.5 * px, sy - 4.0 * px);
              targetCtx.lineTo(bladeX, bladeY);
              targetCtx.stroke();

              const dipProg = (((strokePhase / (Math.PI * 2)) % 1) + 1) % 1;
              if (dipProg < 0.60) {
                drawWaterRipples(targetCtx, bladeX, bladeY, px * 0.55, dipProg, {
                  count: 2,
                  speed: 1.0,
                  minR: 1.2,
                  maxR: 4.5,
                  isNight: false,
                  isSunset,
                  alpha: 0.54,
                });
              }
            },
          });
        } else if (v.kind === 'skiff') {
          if (isNight || !isWater(v.u, v.v)) continue;
          const ru = v.u;
          const rv = v.v;
          const wx = ru * worldW;
          const wy = rv * worldH;
          const rSpeed = Math.min(1, v.speedRatio);
          const dirX = v.dirX;
          const dirY = v.dirY;

          inspectables.push({
            kind: 'boat',
            id: v.id,
            wx,
            wy,
            radiusCss: 11,
            title: v.name,
            sub: 'Cedar-wood rowing skiff sweeping past Sulzergut',
            specs: [
              ['Craft', 'Wooden Rowing Skiff'],
              ['Pace', `${Math.max(0.4, Number.isFinite(v.speedMps) ? v.speedMps : 0).toFixed(1)} m/s`],
              ['Propulsion', 'Twin Sculling Oars'],
              ['Waters', 'Bendlikon – Sulzergut'],
            ],
          });

          drawables.push({
            layer: 'water',
            sortY: wy,
            draw(targetCtx, drawCam) {
              const rx = ctx.toX(ru);
              const ry = ctx.toY(rv);
              if (!ctx.inView(rx, ry, 36)) return;

              const du = 0.0000674436 * dirX + 0.0003172971 * dirY;
              const dv = 0.0003593489 * dirX - 0.0000763820 * dirY;
              const rawDx = du * worldW * drawCam.scale;
              const rawDy = dv * worldH * drawCam.scale;
              const len = Math.hypot(rawDx, rawDy) || 1;
              const tx = rawDx / len;
              const ty = rawDy / len;
              const nx = -ty;
              const ny = tx;
              const ang = Math.atan2(ty, tx);
              const px = Math.max(1.0, 1.15 * s);

              const snap = !!(ctx.clock && ctx.clock.clockMode === 'deterministic');
              const pxAt = (anchor, off) => (snap ? Math.round(anchor + off) : (anchor + Math.round(off)));
              if (rSpeed > 0.08) {
                targetCtx.fillStyle = `rgba(232, 248, 255, ${(0.44 * rSpeed).toFixed(2)})`;
                for (let k = 1; k <= 3; k++) {
                  const dist = (4.8 + k * 2.5) * px;
                  const spr = (0.8 + k * 1.1) * px;
                  const sz = Math.max(1.2, Math.round((2.2 - k * 0.4) * px));
                  targetCtx.fillRect(pxAt(rx, -tx * dist + nx * spr), pxAt(ry, -ty * dist + ny * spr), sz, Math.max(1, Math.round(0.9 * px)));
                  targetCtx.fillRect(pxAt(rx, -tx * dist - nx * spr), pxAt(ry, -ty * dist - ny * spr), sz, Math.max(1, Math.round(0.9 * px)));
                }
              }

              const oarCycle = safeTSec * 1.9;
              const oarAng = Math.sin(oarCycle) * 0.55;
              targetCtx.save();
              targetCtx.translate(rx, ry);
              targetCtx.rotate(ang);

              targetCtx.fillStyle = shadeHex('#5c3318', 1.0, mode);
              targetCtx.beginPath();
              targetCtx.moveTo(6.0 * px, 0);
              targetCtx.lineTo(2.4 * px, -1.9 * px);
              targetCtx.lineTo(-4.6 * px, -1.6 * px);
              targetCtx.lineTo(-5.8 * px, 0);
              targetCtx.lineTo(-4.6 * px, 1.6 * px);
              targetCtx.lineTo(2.4 * px, 1.9 * px);
              targetCtx.closePath();
              targetCtx.fill();

              targetCtx.fillStyle = shadeHex('#a3683b', 1.02, mode);
              targetCtx.beginPath();
              targetCtx.moveTo(5.0 * px, 0);
              targetCtx.lineTo(2.0 * px, -1.3 * px);
              targetCtx.lineTo(-4.0 * px, -1.1 * px);
              targetCtx.lineTo(-4.8 * px, 0);
              targetCtx.lineTo(-4.0 * px, 1.1 * px);
              targetCtx.lineTo(2.0 * px, 1.3 * px);
              targetCtx.closePath();
              targetCtx.fill();

              targetCtx.strokeStyle = shadeHex('#d4a373', 1.0, mode);
              targetCtx.lineWidth = Math.max(0.9, 0.85 * px);
              const oarTipX = (-1.6 + oarAng * 3.8) * px;
              const oarTipY = 5.4 * px;
              targetCtx.beginPath();
              targetCtx.moveTo(0, -1.4 * px);
              targetCtx.lineTo(oarTipX, -oarTipY);
              targetCtx.moveTo(0, 1.4 * px);
              targetCtx.lineTo(oarTipX, oarTipY);
              targetCtx.stroke();
              targetCtx.restore();

              drawMiniPersonV2(targetCtx, rx, ry - 0.6 * px, s * 0.72, {
                coatCol: shadeHex('#f8fafc', 1.0, mode),
                pantsCol: '#1e3a5f',
                hairCol: '#3a3430',
                isNight: false,
                phase: 0,
                canvasW: drawCam.width,
                canvasH: drawCam.height,
              });
            },
          });
        }
      }

      // 2. Moored Sailboats with Wind-Synced Pennants & Night Anchor Lights
      for (let idx = 0; idx < MOORED_BOATS.length; idx++) {
        const mb = MOORED_BOATS[idx];
        if (!isWater(mb.u, mb.v)) continue;
        const wx = mb.u * worldW;
        const wy = mb.v * worldH;

        inspectables.push({
          kind: 'boat',
          id: mb.id,
          wx,
          wy,
          radiusCss: 11,
          title: mb.name,
          sub: isNight ? 'Moored at anchor with masthead anchor light' : 'Moored sailboat bobbing in Lake Zurich breeze',
          specs: [
            ['Class', 'Moored Keelboat'],
            ['Status', isNight ? 'At Anchor · Lit' : 'Moored'],
            ['Wind', `${Math.round(windStrength * 14)} km/h SW`],
            ['Waters', 'Lake Zurich'],
          ],
        });

        drawables.push({
          layer: 'water',
          sortY: wy,
          draw(targetCtx) {
            const bx = ctx.toX(mb.u);
            const by = ctx.toY(mb.v);
            if (!ctx.inView(bx, by, 32)) return;

            const bobPx = Math.sin(safeTSec * (2.1 + idx * 0.23) + idx * 1.7) * 0.75 * windStrength * s;
            const swayPx = (windWx * 0.65 + Math.sin(safeTSec * (1.7 + idx * 0.19) + idx * 2.3) * 0.95 * windStrength) * s;
            const p = Math.max(0.85, s);
            const hy = by + bobPx;

            targetCtx.save();
            targetCtx.strokeStyle = isNight ? 'rgba(130, 175, 224, 0.26)' : 'rgba(226, 246, 255, 0.42)';
            targetCtx.lineWidth = Math.max(0.8, 0.9 * p);
            targetCtx.beginPath();
            targetCtx.ellipse(bx, by + 1.8 * p, 6.4 * p, 2.3 * p, -0.15, 0, Math.PI * 2);
            targetCtx.stroke();

            targetCtx.fillStyle = shadeHex('#2c3a48', 0.9, mode);
            targetCtx.fillRect(Math.round(bx - 5.4 * p), Math.round(hy - 0.8 * p), Math.max(4, Math.round(10.8 * p)), Math.max(2, Math.round(3.6 * p)));
            targetCtx.fillStyle = shadeHex('#eef2f6', 1.04, mode);
            targetCtx.fillRect(Math.round(bx - 5.0 * p), Math.round(hy - 1.4 * p), Math.max(4, Math.round(10.0 * p)), Math.max(2, Math.round(3.0 * p)));
            targetCtx.fillStyle = shadeHex('#26384c', 0.95, mode);
            targetCtx.fillRect(Math.round(bx - 2.4 * p), Math.round(hy - 0.8 * p), Math.max(2, Math.round(4.4 * p)), Math.max(1.5, Math.round(1.6 * p)));

            const mastTopX = bx + swayPx;
            const mastTopY = hy - 18.0 * p;
            targetCtx.strokeStyle = shadeHex('#cbd5e1', 1.0, mode);
            targetCtx.lineWidth = Math.max(1.0, 1.05 * p);
            targetCtx.beginPath();
            targetCtx.moveTo(bx, hy - 1.2 * p);
            targetCtx.lineTo(mastTopX, mastTopY);
            targetCtx.stroke();

            targetCtx.strokeStyle = shadeHex('#f8fafc', 1.0, mode);
            targetCtx.lineWidth = Math.max(1.0, 1.2 * p);
            targetCtx.beginPath();
            targetCtx.moveTo(bx + swayPx * 0.25, hy - 5.0 * p);
            targetCtx.lineTo(bx - 4.8 * p + swayPx * 0.25, hy - 4.2 * p);
            targetCtx.stroke();

            const flutter = Math.sin(windWavePhase * 1.2 + idx * 1.9) * 0.9 * p;
            targetCtx.fillStyle = shadeHex(mb.pen, 1.05, mode);
            targetCtx.fillRect(Math.round(mastTopX), Math.round(mastTopY + flutter * 0.4), Math.max(2, Math.round(3.4 * p)), Math.max(1, Math.round(1.2 * p)));

            if (isNight) {
              const aSz = Math.max(1.5, 1.6 * p);
              blitGlow(targetCtx, mastTopX, mastTopY, Math.max(2.6, 3.6 * p), 'warm', 0.45);
              targetCtx.fillStyle = '#ffe8a3';
              targetCtx.fillRect(Math.round(mastTopX - aSz * 0.5), Math.round(mastTopY - aSz * 0.5), Math.round(aSz), Math.round(aSz));
              targetCtx.fillStyle = 'rgba(255, 224, 140, 0.36)';
              targetCtx.fillRect(Math.round(bx + swayPx * 0.3 - aSz * 0.5), Math.round(by + 4.0 * p), Math.round(aSz), Math.max(1, Math.round(1.0 * p)));
            }
            targetCtx.restore();
          },
        });
      }

      cachedInspectables = inspectables;
      return drawables;
    },

    getInspectables() {
      return cachedInspectables;
    },

    getFollowTarget(kind, ctx) {
      if (kind !== 'boat' || !ctx) return null;
      const sim = ensureSim(ctx);
      const list = sim.getVessels();
      // Prefer active ZSG ferry / historic paddle steamer first
      for (let i = 0; i < list.length; i++) {
        if (list[i].kind === 'zsg_steamer' && list[i].visible) {
          return { wx: list[i].u * ctx.worldW, wy: list[i].v * ctx.worldH };
        }
      }
      // Next prefer any active animated ship
      for (let i = 0; i < list.length; i++) {
        if (list[i].animShip && list[i].visible) {
          return { wx: list[i].u * ctx.worldW, wy: list[i].v * ctx.worldH };
        }
      }
      // Next any active vessel (SUP / skiff)
      for (let i = 0; i < list.length; i++) {
        if (list[i].visible) {
          return { wx: list[i].u * ctx.worldW, wy: list[i].v * ctx.worldH };
        }
      }
      // Resilient fallback to first moored boat so boat follow always resolves
      if (MOORED_BOATS.length > 0) {
        return { wx: MOORED_BOATS[0].u * ctx.worldW, wy: MOORED_BOATS[0].v * ctx.worldH };
      }
      return null;
    },

    getAudioSignals(ctx) {
      if (!ctx) return [];
      const sim = ensureSim(ctx);
      const list = sim.getVessels();
      const signals = [];
      for (let i = 0; i < list.length; i++) {
        const v = list[i];
        if (!v.visible) continue;
        const isSteamer = v.kind === 'zsg_steamer';
        const isMotor = v.kind === 'motorboat';
        if (!isSteamer && !isMotor) continue;
        const safeRatio = Number.isFinite(v.speedRatio) ? v.speedRatio : 0;
        signals.push({
          channel: 'boat',
          u: v.u,
          v: v.v,
          weight: v.isDocked ? 0.22 : (isSteamer ? (0.45 + 0.55 * safeRatio) : 0.42 * safeRatio),
          brightnessMul: isSteamer ? 0.80 : 0.95,
          offscreenRange: 0.35,
          sumMode: 'max',
        });
      }
      return signals;
    },

    getLivingCounts() {
      return { ...counts };
    },

    getCounts() {
      return { ...counts };
    },
  };
}
