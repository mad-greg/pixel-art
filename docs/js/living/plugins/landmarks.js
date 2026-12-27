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
} from '../draw.js?v=22.8';

/** The towers with bells in the picture: foot of the tower, how far it reaches to the sides, up and down in points of the picture, and where the bells hang. */
const TOWERS = [
  { church: 'reformierte', name: 'Reformierte Kirche Kilchberg', u: 0.28998, v: 0.3168, box: [38, 270, 125], bell: [0.29037, 0.3122] },
  { church: 'elisabeth', name: 'Kirche St. Elisabeth', u: 0.41154, v: 0.3453, box: [40, 298, 4], bell: [0.41160, 0.3330] },
  { church: 'ghei', name: 'Bell tower in the Ghei', u: 0.17540, v: 0.5112, box: [17, 203, 4], bell: [0.17540, 0.4976] },
];
const PULL_SEC = 26;                                            // so long the bells ring when somebody taps the tower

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

      // ── 1a. CHURCH TOWERS: a tap rings their bells ──
      for (const t of TOWERS) if (ctx.boxInView(t.u - 0.004, t.v - 0.03, t.u + 0.004, t.v + 0.012)) inspectables.push({ kind: 'tower', id: `tower:${t.church}`, church: t.church, egg: 'bells', wx: t.u * worldW, wy: t.v * worldH, box: t.box, title: t.name });
      const pulls = (ctx.shared && ctx.shared.bellPulls) || null;
      if (pulls) for (const t of TOWERS) {
        const p = pulls[t.church], age = p ? tSec - p.at : -1;
        if (age < 0 || age > PULL_SEC) continue;
        drawables.push({ layer: 'air', sortY: t.v * worldH, draw(g) {
          const x = ctx.toX(t.bell[0]), y = ctx.toY(t.bell[1]), a = Math.min(1, age / 1.5, (PULL_SEC - age) / 5), was = g.globalAlpha;
          if (!ctx.inView(x, y, 90 * s)) return;
          g.strokeStyle = isSunset ? '#ffd89b' : '#fff3c4'; g.lineWidth = Math.max(1, 1.3 * s);
          for (let i = 0; i < 3; i++) { const q = (age * 0.46 + i / 3) % 1, r = (5 + q * 40) * s; g.globalAlpha = was * (1 - q) * 0.5 * a; g.beginPath(); g.ellipse(x, y, r, r * 0.62, 0, 0, 6.2832); g.stroke(); }
          g.globalAlpha = was;
        } });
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

    getLivingCounts() {
      return { landmarkVignettes: 16 };
    },
  };
}
