/**
 * Lake Zurich Vessels & Watercraft Plugin (Kilchberg v14.0).
 *
 * Layer: 'water' (Y-sorted, 100% isWaterUV-strict for micro-craft):
 *   - Consumes unified stateful `VesselSim` (`docs/js/sim/vessel_sim.js`) with
 *     COLREGs priority, 15 s CPA speed yielding, water-masked lateral avoidance,
 *     and static/swimmer exclusion zones.
 *   - Publishes `ctx.shared.vesselSim` for `landmarks.js` (Bendlikon Pier gangplank),
 *     `wildlife.js` (swan/duck vessel avoidance), and `audio.js` (single-source boat audio).
 *   - Boats are drawn by render/boats.js and hide behind the shore (`extraVertPx = 6.0`):
 *     the boats at their berths and buoys as surveyed (render/berths.js), 2 slow SUPs (~1.6 m/s, >= 2 in day, 0 at night), and rowing skiff.
 *
 * ALL vessels are inspectable via getInspectables().
 */

import { drawBerthed, readBerths, TINY } from '../../render/berths.js?v=22.8';
import { UNIT } from '../../render/solid.js?v=22.8';
import { drawBoat, drawPaddleBoard, drawSkiff } from '../../render/boats.js?v=22.8';
import { shadeHex } from '../../render/vehicles.js?v=22.8';
import { HARBOUR_BOATS } from '../../sim/harbour_boats.js?v=22.8';
import { createVesselSim } from '../../sim/vessel_sim.js?v=22.8';
import { blitGlow, drawMiniPersonV2, drawWaterRipples } from '../draw.js?v=22.8';

const BERTHS = readBerths(HARBOUR_BOATS);
const berthCards = [];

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
            reach: isSteamer ? [16, 6] : [4, 3],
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
            depthMasked: false,                                        // drawBoat hides itself behind the shore
            draw(targetCtx, drawCam) {
              const kind = isSteamer ? (isPaddle ? 'paddle' : 'ship') : (isMotor ? 'runabout' : 'yacht');
              drawBoat(targetCtx, depthMgr, drawCam, shipForDraw, kind, stSnap, sIdx, worldW, worldH, wScale, mode, safeTSec);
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
              const px = Math.max(1.0, 1.15 * s);
              drawPaddleBoard(targetCtx, drawCam, wx, wy, tx, ty, wScale, mode, safeTSec, speedMag, mySupIdx);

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
              if (!ctx.inView(ctx.toX(ru), ctx.toY(rv), 60)) return;
              // heading in metres on the ground -> direction on the screen
              const dx = (0.0000674436 * dirX + 0.0003172971 * dirY) * worldW;
              const dy = (0.0003593489 * dirX - 0.0000763820 * dirY) * worldH;
              drawSkiff(targetCtx, drawCam, wx, wy, dx, dy, wScale, mode, safeTSec, rSpeed);
            },
          });
        }
      }

      // 2. Boats at their berths and buoys. In winter those that lie there in spring as well; the others are ashore.
      const winter = !!ctx.weather && ctx.weather.season === 'winter';
      const snow = !!(ctx.weather && (Number(ctx.weather.snowCover) > 0.35 || ctx.weather.condition === 'snow'));
      const pad = 90 * (cam.dpr > 0 ? cam.dpr : 1);
      const zoom = cam.scale / (cam.dpr > 0 ? cam.dpr : 1); const looking = !cam.moving && zoom >= 0.3;
      const tiny = (cam.scale * wScale) / UNIT < TINY; const small = [];   // seen from far away they are painted together
      for (let i = 0; i < BERTHS.length; i++) {
        const b = BERTHS[i];
        if (winter && !b.allYear) continue;
        const wx = b.u * worldW;
        const wy = b.v * worldH;
        const x = cam.offsetX + wx * cam.scale; const y = cam.offsetY + wy * cam.scale;
        if (x < -pad || x > cam.width + pad || y < -pad || y > cam.height + pad * 2) continue;
        if (looking) {
          const card = berthCards[i] || (berthCards[i] = {
            kind: 'boat',
            id: `berth:${i}`,
            still: true,
            wx,
            wy,
            radiusCss: 8,
            title: b.kind === 'sail' ? 'Sailing Boat · Sails Stowed' : (b.kind === 'open' ? 'Motorboat' : 'Boat under its Cover'),
            sub: b.berth ? 'At its berth in the harbour' : 'At its buoy on the lake',
            specs: [
              ['Length', `${b.length.toFixed(1)} m`],
              ['Place', b.berth ? 'Harbour berth' : 'Buoy field'],
              ['Season', b.allYear ? 'All year' : 'April to October'],
              ['Waters', 'Lake Zurich'],
            ],
          });
          card.wx = wx; card.wy = wy;
          inspectables.push(card);
        }
        if (tiny) { small.push(b, wx, wy); continue; }
        const d16 = depthMgr && depthMgr.evalWalkerD16 ? depthMgr.evalWalkerD16(wx, wy, 406.2, worldW, worldH, false) : 0;
        drawables.push({
          layer: 'water',
          sortY: wy,
          draw(targetCtx, drawCam) {
            drawBerthed(targetCtx, depthMgr, drawCam, b, wx, wy, d16, worldW, worldH, wScale, mode, safeTSec, windStrength, snow);
          },
        });
      }
      if (small.length) {
        drawables.push({
          layer: 'water',
          sortY: small[2],
          draw(targetCtx, drawCam) {
            for (let i = 0; i < small.length; i += 3) drawBerthed(targetCtx, depthMgr, drawCam, small[i], small[i + 1], small[i + 2], 0, worldW, worldH, wScale, mode, safeTSec, windStrength, snow);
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
      // Fallback to the first boat at a berth so that following a boat always works
      if (BERTHS.length > 0) {
        return { wx: BERTHS[0].u * ctx.worldW, wy: BERTHS[0].v * ctx.worldH };
      }
      return null;
    },

    getAudioSignals(ctx) {
      if (!ctx) return [];
      return ensureSim(ctx).getVessels().filter((v) => v.visible).map((v) => ({
        what: 'boat', id: v.id, kind: v.kind, u: v.u, v: v.v, ratio: v.isDocked || !Number.isFinite(v.speedRatio) ? 0 : v.speedRatio, docked: !!v.isDocked, approaching: !!v.approaching,
      }));
    },

    getLivingCounts() {
      return { ...counts };
    },

    getCounts() {
      return { ...counts };
    },
  };
}
