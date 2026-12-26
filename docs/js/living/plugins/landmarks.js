/**
 * What moves at the landmarks of Kilchberg: the running clocks, the waves of the bells, the flags in front of the
 * Gemeindehaus and a little light on the square of the museum.
 *
 * Buildings, windows, lamps, parasols and graves belong to the picture itself; nothing of them is painted here.
 * Emits the 'bells' audio signals.
 */

import {
  blitGlow,
  drawSwissClockDial,
  drawSwissOrMuniFlag,
} from '../draw.js?v=21.0';

export function createLandmarksPlugin() {
  let cachedInspectables = [];

  return {
    id: 'landmarks',
    name: 'Kilchberg Landmarks',
    category: 'landmarks',
    layers: ['landmark', 'air'],
    priority: 40,
    enabledByDefault: true,

    init() {
      cachedInspectables = [];
    },

    getDrawables(cam, ctx) {
      const {
        animData,
        worldW,
        worldH,
        tSec,
        mode,
        isNight,
        isSunset,
        s,
        detailAlpha,
        wind,
        bell,
      } = ctx;
      const vig = (animData && animData.ambient && animData.ambient.vignettes) || {};
      // Smooth detail ramp visible from 0.5x through 1.0x zoom (since max zoom is capped at 1.0x)
      const fineAlpha = Math.max(detailAlpha, Math.min(1, (s - 0.90) / 0.45));

      const drawables = [];
      const inspectables = [];

      // ── 1. REFORMIERTE KIRCHE KILCHBERG ──
      const rkClock = (vig.reformierte_kirche && vig.reformierte_kirche.clock) || [0.29037, 0.31779];
      const rkSpire = (vig.reformierte_kirche && vig.reformierte_kirche.spire) || [0.29037, 0.30554];
      if (ctx.boxInView(rkClock[0] - 0.010, rkSpire[1] - 0.008, rkClock[0] + 0.006, rkClock[1] + 0.020)) {
        inspectables.push({
          kind: 'vignette',
          id: 'landmark:reformierte_kirche_clock',
          wx: rkClock[0] * worldW,
          wy: rkClock[1] * worldH,
          radiusCss: 14,
          title: 'Reformierte Kirche Kilchberg · Tower Clock',
          sub: bell && bell.ringing ? 'Church bells ringing across Kilchberg ridge' : 'Historic Swiss hilltop parish church (550.5 m spire)',
          specs: [
            ['Landmark', 'Reformierte Kirche Kilchberg'],
            ['Bells', bell && bell.ringing ? 'Ringing (Acoustic Pulse)' : 'Silent'],
            ['Spire', 'Gilded Wetterhahn Weathervane'],
            ['Heritage', 'Thomas Mann & C.F. Meyer Memorials'],
          ],
        });

        drawables.push({
          layer: 'landmark',
          sortY: rkClock[1] * worldH,
          draw(targetCtx) {
            const cx = ctx.toX(rkClock[0]);
            const cy = ctx.toY(rkClock[1]);
            const rDial = 5.4 * s;
            if (rDial >= 2.2) {
              drawSwissClockDial(targetCtx, cx, cy, rDial, tSec, { mode, style: 'church', s, detailAlpha: fineAlpha, clock: ctx.clock });
            }
          },
        });
      }

      // ── 1b. SWISS CHURCH BELL ACOUSTIC RIPPLES (Air layer, synced to ctx.bell) ──
      if (bell && bell.ringing) {
        const seBelfry = (vig.st_elisabeth && vig.st_elisabeth.belfry) || [0.41165, 0.32675];
        const spires = [rkClock, seBelfry];
        drawables.push({
          layer: 'air',
          sortY: 0.32 * worldH,
          draw(targetCtx) {
            targetCtx.save();
            targetCtx.strokeStyle = isSunset ? '#ffd89b' : '#fff3c4';
            targetCtx.lineWidth = Math.max(1.0, 1.2 * s);
            for (let si = 0; si < spires.length; si++) {
              const sx = ctx.toX(spires[si][0]);
              const sy = ctx.toY(spires[si][1]);
              if (!ctx.inView(sx, sy, 80)) continue;
              for (let rIdx = 0; rIdx < 2; rIdx++) {
                const phase = (((bell.cycle * 0.48 + rIdx * 0.5 + si * 0.25) % 1) + 1) % 1;
                const rad = (5 + phase * 26) * s;
                targetCtx.globalAlpha = (1 - phase) * 0.34 * bell.envelope;
                targetCtx.beginPath();
                targetCtx.ellipse(sx, sy, rad, rad * 0.62, 0, 0, Math.PI * 2);
                targetCtx.stroke();
              }
            }
            targetCtx.restore();
          },
        });
      }

      // ── 2. KATHOLISCHE KIRCHE ST. ELISABETH (STRICTLY CLOCK-FREE WHITE CAMPANILE UPLIGHT) ──
      const seBelfry = (vig.st_elisabeth && vig.st_elisabeth.belfry) || [0.41165, 0.32675];
      const seApex = (vig.st_elisabeth && vig.st_elisabeth.apex) || [0.41165, 0.32232];
      if ((isSunset || isNight) && s >= 0.28 && ctx.boxInView(seBelfry[0] - 0.010, seApex[1] - 0.006, seBelfry[0] + 0.008, seBelfry[1] + 0.024)) {
        drawables.push({
          layer: 'landmark',
          sortY: seBelfry[1] * worldH,
          draw(targetCtx) {
            const bx = ctx.toX(seBelfry[0]);
            const by = ctx.toY(seBelfry[1]);
            const ay = ctx.toY(seApex[1]);
            const midY = 0.5 * (by + ay);
            const hSpan = Math.max(8, (by - ay) * 0.72 + 7 * s);
            blitGlow(targetCtx, bx, midY + 1.5 * s, Math.max(4.5, 4.8 * s), '252,240,212', isNight ? 0.34 : 0.18, hSpan);
          },
        });
      }

      // ── 3. LINDT HOME OF CHOCOLATE ──
      const lindtAtrium = (vig.lindt_hoc && vig.lindt_hoc.atrium) || [0.37821, 0.64638];
      const lindtPlaza = (vig.lindt_hoc && vig.lindt_hoc.plaza) || [0.37800, 0.65101];
      if (ctx.boxInView(lindtAtrium[0] - 0.007, lindtAtrium[1] - 0.005, lindtAtrium[0] + 0.007, lindtPlaza[1] + 0.008)) {
        inspectables.push({
          kind: 'vignette',
          id: 'landmark:lindt_chocolate_fountain',
          wx: lindtAtrium[0] * worldW,
          wy: lindtAtrium[1] * worldH,
          radiusCss: 16,
          title: 'Lindt Home of Chocolate · 9m Fountain',
          sub: 'World-famous 9.3m golden chocolate fountain & Schokoladenplatz',
          specs: [
            ['Architecture', 'Christ & Gantenbein (2020)'],
            ['Atrium', '9.3m Flowing Chocolate Fountain'],
            ['Plaza', 'Schokoladenplatz Café & Seating'],
            ['Location', 'Schokoladenplatz 1, Kilchberg'],
          ],
        });

        drawables.push({
          layer: 'landmark',
          sortY: lindtAtrium[1] * worldH,
          draw(targetCtx) {
            if (isNight || isSunset) {                                 // light from the glass front on the square
              blitGlow(targetCtx, ctx.toX(0.3784), ctx.toY(0.6502), 22 * s, '255,216,132', isNight ? 0.30 : 0.16, 9 * s);
            }
          },
        });
      }

      // ── 12. GEMEINDEHAUS & SCHULHAUS ALTE LANDSTRASSE (Dual Swiss + 4-Petal Kilchberg Flag, ZERO ghCenter Clock) ──
      const ghVig = vig.gemeindehaus_alte_landstr || {};
      const ghCenter = ghVig.center || [0.5628, 0.36729];
      const ghFlagSwiss = ghVig.flag_swiss || [0.55929, 0.3772];
      const ghFlagMuni = ghVig.flag_muni || [0.56104, 0.37876];
      const ghSchul = ghVig.schulhaus || [0.53697, 0.37511];
      if (ctx.boxInView(0.530, 0.350, 0.570, 0.386)) {
        drawables.push({
          layer: 'landmark',
          sortY: ghCenter[1] * worldH,
          draw(targetCtx) {
            drawSwissOrMuniFlag(targetCtx, ctx.toX(ghFlagSwiss[0]), ctx.toY(ghFlagSwiss[1]), s, tSec, wind, 'swiss', { isNight, phaseIdx: 1 });
            drawSwissOrMuniFlag(targetCtx, ctx.toX(ghFlagMuni[0]), ctx.toY(ghFlagMuni[1]), s, tSec, wind, 'kilchberg', { isNight, phaseIdx: 3 });

            // Schulhaus Alte Landstrasse (120) Dachreiter cupola clock (aligned to green verdigris turret; Gemeindehaus 110 has NO clock)
            if (fineAlpha > 0.01) {
              drawSwissClockDial(targetCtx, ctx.toX(ghSchul[0]), ctx.toY(ghSchul[1] - 0.0156), 2.1 * s, tSec, { mode, style: 'civic', s, detailAlpha: fineAlpha, clock: ctx.clock });
            }
          },
        });
      }

      cachedInspectables = inspectables;
      return drawables;
    },

    getInspectables() {
      return cachedInspectables;
    },

    getAudioSignals(ctx) {
      const { animData, bell, isNight, isSunset } = ctx;
      if (isNight || !bell || bell.envelope <= 0.01) return [];
      const vig = (animData && animData.ambient && animData.ambient.vignettes) || {};
      const rk = (vig.reformierte_kirche && vig.reformierte_kirche.belfry) || [0.29272, 0.3162];
      const se = (vig.st_elisabeth && vig.st_elisabeth.belfry) || [0.40667, 0.3425];
      const weight = bell.envelope * (isSunset ? 1.0 : 0.85);
      return [
        { channel: 'bells', u: rk[0], v: rk[1], weight, offscreenRange: 0.28, sumMode: 'max' },
        { channel: 'bells', u: se[0], v: se[1], weight, offscreenRange: 0.28, sumMode: 'max' },
      ];
    },

    getLivingCounts() {
      return { landmarkVignettes: 16 };
    },
  };
}
