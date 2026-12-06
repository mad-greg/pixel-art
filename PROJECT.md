# Project: Kilchberg Pixel-Art Diorama v16 — Seasons & Weather Visual Perfection

## Architecture
Kilchberg v16 upgrades all four seasons (**Spring, Summer, Autumn, Winter**) and all five weather phenomena (**Sunny, Cloudy, Rain, Snow, Fog**) across all three lighting modes (**Day, Alpenglow/Sunset, Night**) and all zoom levels (**Fit, Medium 1.2×, Close 2.5× / 4×**) to razor-sharp, museum-grade 90s SVGA pixel art on top of the finalized `0.11 m/px` (`27,971 × 12,294`) WebP tile pyramid.

### Rendering Pipeline & Data Flow
```
Overview (diorama_{mode}.webp) + 2-Tier WebP Tile Pyramid (z1, l2)
        │
        ▼ tileTransform(bmp, key, u0, v0, u1, v1)
Unified 1:1 Pixel-Level Seasonal & Snow Tile Shader (docs/js/render/seasons.js)
  ├─ Day-reference / mode-calibrated surface classification (Water, Grass, Road, Roof [terracotta + flat/grey], Tree Canopy, Baked Blossoms)
  ├─ Native 1:1 Spring (fresh greens + crisp pixel cherry blossoms), Summer (0.0 ms no-op), Autumn (multi-hue foliage + golden meadows), Winter (dormant/frost + crisp Bayer-dithered dusting)
  └─ Native 1:1 Snow (distinct crisp whites: alpine grass, cool silver roads, warm-ivory roofs, frosted crowns across Day / Alpenglow / Night)
        │
        ▼
Blurred Surroundings Continuation (docs/js/render/surroundings.js — synced seasonal + fog/cloudy/rain/snow haze)
        │
        ▼
LivingEngine 8-Layer Pipeline (docs/js/living/engine.js)
  ├─ water_fx: shoreline.js (attenuate sunlit caustics in Cloudy/Rain/Snow/Fog) + weather_fx (Lake Zurich rain ripples)
  ├─ air: wildlife.js (spring petals, autumn leaves)
  └─ overlay: night_lights.js → street_lighting.js → atmosphere.js (crisp dithered cloud shadows) → weather_fx (crisp 90s pixel-art Fog/Hochnebel bands, Cloudy overcast grade, Rain benchmark, crisp pixel Snowflakes — ZERO per-frame radial gradients)
```

### Non-Negotiable Guardrails (Carried Forward from v8–v15)
1. **Zero static tile re-renders**: Preserve all finalized `0.11 m/px` `day`/`sunset`/`night` WebP tiles and `pipeline/verify_quality.py` (10/10 `[ok]`).
2. **Opaque train & bus roofs**: Preserve `depth.js` `depthSlopeVert` and `extraVertPx` (`trains: 7.5`, `buses: 6.5`, `ships: 6.0`, `cars: 3.0`, `cyclists/peds: 2.0`).
3. **Bahnhof NW board/clock behind passing trains**: Render NW departure board & SBB Mondaine clocks in `'pre_rail'` strictly before `'rail'`.
4. **No paragliders; slow SUPs (`1.5–1.8 m/s`, 0 at night); 4-petal white-flower Kilchberg municipal flag; clock-free St. Elisabeth & Gemeindehaus**.
5. **DEM-exact edge-to-edge roads & footpaths**: Zero roof walking, zero trackbed walking.
6. **60 fps budget**: Single `rAF` loop, **zero per-frame radial gradients**, zero DOM layout thrash, `updateMs < 50`, `drawMs < 50`.
7. **Shore-strict spatial audio**: Preserve `CHANNEL_MAX_RANGE.lake_waves = 0.042` + `waveZoomGate`.
8. **100% seeded determinism under `?t=`**: Zero `Math.random()`, pixel-identical `?t=<sec>` snapshots, `/?t=<num>` without `&mode=` locks deterministically to `day` + `summer`/`sunny` (zero network calls).
9. **Backwards-compatible E2E & module contracts**: Preserve `window.__dioramaDebug` (`livingRegistry`, `simStats`, `livingCounts`, `audioGains`, `depthStats`, `frameStats`, `weather`, `seasons`), `docs/js/sim/{traffic,pedestrians}.js` exports, and `docs/js/render/vignettes.js` regex anchors.
10. **Zero `localhost` URLs** in any user-facing text, and **never commit `.agents/`** metadata into git.

---

## Feature Inventory
Every Survey feature is assigned a milestone (0 unassigned).

| # | Feature | Description | Milestone | Source |
|---|---------|-------------|-----------|--------|
| F1 | Unified 1:1 Pixel-Level 4-Season Tile Shader | Upgrade Spring, Summer, Autumn, Winter to native 1:1 pixel-level `tileTransform` in `seasons.js`; retire blurry stretched `1748×768` `colorCanvas`/`accentCanvas` overlay and fix Winter double-compositing | M1 | survey_1, survey_2 |
| F2 | Lighting-Mode-Aware Snow & Surface Classification | Fix `getSnowTile()` RGB classification bug in Sunset/Night (using day-reference masks / mode-calibrated classification), cover both pitched terracotta and flat/grey roofs, and use crisp Bayer-dithered dusting for partial winter snow (`0.16..0.45`) | M1 | survey_1, survey_2 |
| F3 | Overview Transform Performance & Mask Audit | Verify `depth.js` `occMask`/`waterMask` accessors in `seasons.js`; optimize overview transform so Fit zoom never stalls main thread on 21.5M px or bloats tile LRU; preserve Summer+Sunny 0.0 ms no-op | M1 | survey_1, survey_3 |
| F4 | First-Class Fog (`fog`) Weather Mode & Pixel-Art Hochnebel | Add `'fog'` to `VALID_WEATHER_MODES`, UI Sky override panel, `surroundings.js` misty horizon, and `plugins/weather.js`; render crisp Bayer-dithered horizontal pixel-art fog bands grounded to Lake Zurich / low elevation across Day/Alpenglow/Night | M2 | survey_2, survey_3 |
| F5 | Crisp 90s Pixel-Art Cloudy Sky & Overcast Atmosphere | Replace stretched blurry `getMistSprite` and `cachedCloudShadowSprites` radial gradients with quantized/Bayer-dithered pixel-art cloud shadows and authentic overcast grading; attenuate sunlit `shoreline.js` caustics in Cloudy/Rain/Snow/Fog | M2 | survey_1, survey_2 |
| F6 | Crisp 90s Pixel-Art Snowflakes & Guardrail #6 Fix | Replace blurry `getSnowSprite` radial halos with crisp 1×1 / 2×2 / 3×3 pixel-cross snowflakes (2-tone ice-blue/white, zoom-aware); remove per-frame `createRadialGradient` vignette (`weather.js:335`) | M2 | survey_1, survey_2 |
| F7 | Rain Benchmark Preservation, Sunny Clarity & Inspection URL Params | Preserve Rain streaks/splashes/ripples/umbrellas/wet-road reflections (suppressing only sunlit caustics); polish Sunny clarity; add optional `?season=` and `?weather=` URL params in `app.js` (keeping default `?t=` parity) | M2 | survey_2, survey_3 |
| F8 | Opaque-Box 4-Tier Visual & Functional E2E Suite | Create `TEST_INFRA.md`, automated 180-combo headless Chrome capture + Pillow contact-sheet generator, and `tests/tier2_v16_seasons_weather_visual.mjs` (Tiers 1–4); register in `tests/run_e2e.py`; publish `TEST_READY.md` | E2E | survey_3 |
| F9 | Exhaustive Visual Audit, Refinement & Tier 5 Hardening | Capture and visually inspect all 180 combinations (9 contact sheets + close-ups), refine any remaining visual defects until every season & weather is museum-grade crisp 90s pixel art, pass 100% E2E Tiers 1–4, complete Tier 5 Adversarial Hardening, push to `origin/main` | M3 | survey_1, survey_2, survey_3 |
| F10 | Outside-World Seamless Continuation (Cliff Removal & ~50m Progressive Blur) | Completely mask/cover the brown geological cake-slice cliff & sharp rectangular Lake Zürich cutout edge starting from the top terrain/ground/lake lip (0m); synthesize plausible season/snow/lighting-matched meadows, trees, suburban roofs, Lake Zürich water, and continuing roads/SBB rail that blur smoothly over ~50m into soft surroundings while keeping zoom/pan clamped to Kilchberg | M2B | user_request_2026-12-04T14:36:48Z |

---

## Milestones

| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| M1 | Native 1:1 Pixel-Level 4-Season & Snow Tile Renderer | F1, F2, F3 | none | DONE (5/5 unanimous, Iter 2; pushed `a80c7e1`) |
| E2E | E2E Testing Track (180-Combo Visual Harness + Suite + `TEST_READY.md`) | F8 | none | DONE (5/5 unanimous, Iter 2; pushed `a80c7e1`) |
| M2 | Weather & Sky Overhaul (Fog, Cloudy, Crisp Snowflakes, Rain/Sunny Polish, URL Params) | F4, F5, F6, F7 | M1 | DONE (5/5 unanimous, Iter 1; pushed `c312c2b`) |
| M2B | Outside-World Seamless Continuation (Cliff Removal & ~50m Progressive Blur) | F10 | M2 | DONE (5/5 unanimous, Iter 3; pushed `f73834c`) |
| M3 | Final Milestone (180-Combo Visual Inspection & Refinement + Tiers 1–4 Pass + Tier 5 Hardening) | F9 | M2, M2B, E2E | DONE (180/180 visual 0 defects, 17/17 E2E 100% PASS, Tier 5 NO_GAPS, Whole-Project Auditor CLEAN) |

---

## Interface Contracts

### 1. `SeasonOverlay` (`docs/js/render/seasons.js`)
```js
export function createSeasonOverlay(opts = {})
// Methods:
// - initFromDayImage(img, depthMgr)
// - buildMasks(depthMgr)
// - getSeasonalTile(srcImg, key, season, snowCover, lightingMode, u0, v0, u1, v1, depthMgr): HTMLCanvasElement | ImageBitmap
// - getSnowTile(srcImg, key, snowCover, lightingMode, u0, v0, u1, v1, depthMgr) // backwards-compatible alias delegating to getSeasonalTile
// - draw(ctx, rect, weatherSnap, lightingMode) // no-op when 1:1 tileTransform handles all seasons (keeps API compatibility)
// - getDebugState(): { ready, tileTransformActive, lastSeason, lastSnowBucket, lastMode, cacheSize, ... }
```
- **Contract**: When `season === 'summer' && snowCover <= 0.02`, `getSeasonalTile` returns `srcImg` directly (0.0 ms no-op, preserving `?t=` E2E parity).
- **Contract**: Surface classification MUST work accurately in `day`, `sunset`, AND `night` lighting modes (never relying solely on daytime RGB thresholds against darkened night tiles).

### 2. `WeatherService` (`docs/js/living/weather.js`)
```js
export const VALID_WEATHER_MODES = new Set(['live', 'sunny', 'cloudy', 'rain', 'snow', 'fog']);
export const VALID_SEASON_MODES  = new Set(['auto', 'spring', 'summer', 'autumn', 'winter']);
```
- **Contract**: `mapWmoToCondition` maps WMO `45`/`48` to `'fog'` (priority: `snow > rain > fog > cloudy > sunny`).
- **Contract**: `synthesizeOverrideMetrics('fog', season)` sets `condition: 'fog'`, `wmoCode: 45`, `cloudCoverPct: 92`, `windSpeedKmh: 6`, `precipMm: 0`, `visibilityM: 350`.
- **Contract**: `window.__dioramaDebug.weather.setWeatherOverride('fog')` works identically to `'sunny'|'cloudy'|'rain'|'snow'|'live'`.

### 3. URL Parameters & Debug Hooks (`docs/app.js`)
- Preserve all existing URL parameters (`?t=`, `?mode=`, `?zoom=`, `?u=`, `?v=`, `?landmark=`, `?pins=0`, `?cinema=1`).
- Add optional `?season=spring|summer|autumn|winter` and `?weather=sunny|cloudy|rain|snow|fog` (when omitted under `?t=`, defaults remain `summer` + `sunny` + `day`).

### 4. Visual Render-Ready Contract (for E2E & Visual Inspection)
- `window.__dioramaDebug.seasons.ready === true`
- `window.__dioramaDebug.waterMaskReady === true`
- `window.__dioramaDebug.frameStats.tileInflight === 0` (and `tilesLoaded > 0` when `zoom >= 0.5`)
- 0 `consoleErrors`, 0 `exceptions`, 0 `localHttpErrors`, 0 `localLoadFailures`.

---

## Code Layout (Exclusive Ownership per Milestone)
- **M1**:
  - `docs/js/render/seasons.js`
  - `docs/js/render/depth.js` (read/expose mask accessors if needed)
  - `docs/js/tiles.js`
  - `docs/app.js` (tileTransform wiring for all seasons + overview transform optimization)
- **M2**:
  - `docs/js/living/weather.js`
  - `docs/js/living/plugins/weather.js`
  - `docs/js/living/plugins/atmosphere.js`
  - `docs/js/living/plugins/shoreline.js`
  - `docs/js/render/surroundings.js`
  - `docs/index.html` (Fog button in Weather HUD)
  - `docs/styles.css` (Fog button/pill styling if needed)
  - `docs/app.js` (Fog UI wiring + `?season=`/`?weather=` URL params)
- **E2E Track**:
  - `TEST_INFRA.md`
  - `TEST_READY.md`
  - `tests/tier2_v16_seasons_weather_visual.mjs` (new)
  - `tests/capture_season_weather_matrix.mjs` (new reusable headless Chrome capture + Pillow contact-sheet helper)
  - `tests/run_e2e.py` (register new suite)
- **M3 (Final Milestone)**:
  - Targeted visual polish edits across `docs/js/render/seasons.js`, `docs/js/living/plugins/weather.js`, `docs/js/living/plugins/atmosphere.js`, `docs/js/render/surroundings.js` based on visual contact-sheet inspection & Tier 5 adversarial findings.

---

# Project Extension: v17 Performance Optimization (Zero Quality Degradation)

## Feature Inventory (v17)
Every Survey feature from `explorer_survey_1`, `explorer_survey_2`, and `explorer_survey_3` is assigned a milestone (0 unassigned).

| # | Feature | Description | Milestone | Source |
|---|---------|-------------|-----------|--------|
| F11 | Loading & Startup Pipeline Optimization | Staged 3-phase progressive live boot (preserving synchronous `/?t=` E2E parity), Web Worker `loadDepthMap()` (`createImageBitmap` + `OffscreenCanvas` + transferable buffers), single shared `3496×1536` `diorama_day.webp` readback across `buildWaterMask`/`initSurfaceMask`/`initFromDayImage`, lazy `buildTileableNoiseLUT` & lazy live-summer `initFromDayImage`, `<link rel="modulepreload">` / `<link rel="preload">` / non-blocking Google Fonts in `docs/index.html`, `createImageBitmap` overview decode + idle-gated other-mode preloading | M_PERF_1 | survey_1, survey_3 |
| F12 | Time-Budgeted Seasonal Tile Shading & Tile Streamer | Pool scratch canvas & X-LUT typed arrays in `seasons.js`; raise `TILE_CACHE_MAX` from 56 to 128; cap interactive (`fixedAnimTime === null`) `getSeasonalTile()` misses to 1 tile/frame with Z1/overview fallback + `scheduleDraw()` (keeping `?t=` 100% synchronous); add `tileMgr.isViewportCovered()` to skip redundant overview/backdrop overdraw; optimize `drainQueue()` | M_PERF_1 | survey_1, survey_2, survey_3 |
| F13 | Surroundings Synthesis, LRU Caching & Motion Gating | Add bounded LRU caches (6–9 slots) for `fitCollarCanvas` and `farCanvas` in `surroundings.js`; reuse scratch `Float32Array` buffers; skip `synthContinuationPixel()` in `ensureFitCollar()` for `dM < -24` or `dM > 96`; preserve geometric `emptyChunkKeys` across mode/season/weather switches; motion-gate `buildCollarChunk()` during active interactive pan/zoom (`syncBuild` for `?t=`); pool evicted chunk canvases; add lightweight `isMaskReady()`/`getPendingCollarChunks()` getters | M_PERF_1 | survey_2, survey_3 |
| F14 | Weather Fog/Snow & Glow Canvas State Optimization | Bake unit-alpha Bayer patterns in `docs/js/living/plugins/weather.js` (`getBayerPattern`) and apply `globalAlpha = bA` in `fillBayerBand()` (zero gradients, zero `Math.random()`); batch Snow Plane 1 & Plane 2 `fillStyle` switches (580 -> 4); fast-path `blitGlow()` in `docs/js/living/draw.js` when `rotRad === 0` | M_PERF_1 | survey_2, survey_3 |
| F15 | Time-of-Day, Clock/Weather, Input & LivingEngine Steady-State Optimization | Cache Zurich TZ offset in `clock.js` (1000ms); single `clockSnap`/`weatherSnap` per frame; coalesce `#clock-scrub` `input` events; cache `viewportRect`/`minimapRect` in `resizeViewport()`; dirty-check `updatePins()`; lazy `p95FrameMs`; X-LUT + `Uint32Array` in `depth.js:drawDepthMasked()` (preserving all M1 depth invariants); lazy `_refreshLivingCounts()`, shared `getDrawableVehicles()`, guard duplicate `vesselSim.updateToTime()` / `street_lighting.refreshState()`, remove no-op `groundShadowDrawable` push | M_PERF_1 | survey_2, survey_3 |
| F16 | Before/After Perf Benchmark, 12-State Visual Parity & Live Deployment | Create `tests/perf_benchmark.mjs` measuring cold load (TTFF/TTI), pan/scroll FPS & p95, zoom FPS & p95, time-of-day switch latency, season/weather switch latency, and 12-state deterministic PNG pixel parity (`/?t=10` `maxAbsDiff === 0`, others `<= 1`); capture unmodified `cd2412d` baseline; verify after-optimization speedup + 100% E2E pass (17 suites / 184 tests) + `verify_quality.py`; push to `origin/main` & confirm live HTTP 200 | M_PERF_0, M_PERF_1 | survey_1, survey_2, survey_3 |

## Milestones (v17)

| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| M_PERF_0 | Baseline Performance Benchmark & Visual Parity Harness | F16 (harness + unmodified `cd2412d` baseline capture) | none | DONE (`tests/perf_benchmark.mjs`, baseline in `/tmp/kilchberg_perf_baseline`) |
| M_PERF_1 | Full Performance Optimization Pass & Verification Wave | F11, F12, F13, F14, F15, F16 (after benchmark, parity, full E2E, 5-agent verification wave, push & live HTTP 200) | M_PERF_0 | DONE (5/5 unanimous Iter 2 Gate PASS; 12/12 maxAbs=0 parity; 184/184 E2E; deploying to origin/main) |

## Code Layout (v17)
- **M_PERF_0**: `tests/perf_benchmark.mjs` (new; baseline JSON + PNGs written strictly outside git to `/tmp/kilchberg_perf_baseline`)
- **M_PERF_1**: `docs/index.html`, `docs/app.js`, `docs/js/tiles.js`, `docs/js/render/{depth,seasons,surroundings}.js`, `docs/js/living/{clock,weather,context,engine,draw,index}.js`, `docs/js/living/plugins/{weather,traffic,street_lighting,vessels,pedestrians,atmosphere}.js`

---

# Project Extension: v18 Directed 24h Timelapse & World Loading Progress Bars

## Brainstorm & Architecture Synthesis
Based on 3 parallel codebase surveys (`explorer_survey_v18_1`, `explorer_survey_v18_2`, `explorer_survey_v18_3`):

### Root Causes Diagnosed
1. **Old 24h timelapse dragged** because (a) `liveAnimSec` stayed at 1× while the clock jumped 2,880×, (b) `clock.setManualMinutes()` fired `jumpNonce++` every rAF frame causing `VesselSim` 70-step resets and `TrafficSim` `forceSync` 60×/sec, (c) flat linear 30s sweep with zero camera choreography or slow-downs, (d) blocking `switchLightingMode()` dimmed the canvas, cancelled camera motion, and popped uncached tiles/surroundings at dawn/dusk, and (e) `loop: true, returnToPresentOnStop: true` snapped back instead of continuing after 24h.
2. **Initial world load had zero visual progress feedback** across ~9–11 MB of overview WebP, 16-bit depth PNG, masks, surroundings, living world, and viewport tiles.

### Chosen Architecture (Hybrid Precomputed Director + Bounded Path Pre-Warm + Dual-Mode Twilight Render)
1. **Initial World Loading Progress Bar (`#boot-loader`)**:
   - Embedded directly in `docs/index.html` with critical inline `<head>` CSS (zero blank flash).
   - Synchronous `<head>` script adds `html.deterministic-boot` whenever `?t=` is present (`display: none !important`), guaranteeing **0-diff `/?t=10` PNG parity**.
   - Driven by 6 real weighted boot milestones (`core` 10%, `overview` 25%, `depth` 20%, `masks` 15%, `living` 15%, `tiles` 15%, with 12s fail-safe ceiling), monotonically advancing 0% → 100%, fading out smoothly after the first complete living frame.
2. **Directed 24h Timelapse (`timelapse_director.js` + `timelapse_postcard.js`)**:
   - **Precompute Phase (`#timelapse-prep-overlay`, 0% → 100% real progress bar + Cancel)**:
     1. `0–15%`: Deterministically compile a ~32s (configurable via `durationSec`), 1,920-sample storyboard spanning **exact `1440.0` virtual minutes (`t0` → `t0 + 24h`)**, anchored to Kilchberg's real solar elevation curve (`computeSolarElevationDeg`) and SBB/ZSG timetables (`:04/:12/...` S-Bahn, `:15/:45` ZSG lake steamer). Includes opening pull-out, 6 dynamically ordered chapters with dramatic speed-ups (`140×–360×`) and scenic slow-downs (`6×–14×`) + smooth Catmull-Rom `(u, v, logZoom)` camera zooms/pans across iconic landmarks (Bendlikon Bay, Bahnhof Kilchberg, Lindt/Schooren/Pier, Kirche/Gemeindehaus/Sanatorium Ridge, Morfanlage/Village Core Golden Hour, Starry Night Panorama), and closing deceleration to `t0 + 24h`.
     2. `15–45%`: Preload & decode all 3 lighting overviews (`day`, `sunset`, `night`) and tile manifests.
     3. `45–70%`: Pre-build `surroundingsRenderer.buildForMode()` for all 3 modes + seasonal/snow overview shading if non-summer/snow active.
     4. `70–95%`: Pre-warm bounded camera-path close-up tiles via `tileMgr.prewarmTiles()` (`<= 48` decoded tiles + optional blob cache, strictly respecting `MAX_CACHED_TILES = 128`).
     5. `95–100%`: Clean initial simulation sync at `t0` → fade out compute bar → launch buttery smooth 60fps playback!
   - **Smooth 60fps Playback & Dual-Mode Twilight Render**:
     - `clock.advanceTimelapseMinutes(deltaMin, meta)` advances `manualMinutes` + day rollover **without** incrementing `jumpNonce++`.
     - `vessel_sim.js`, `traffic.js`, `pedestrians.js` scale entity motion smoothly (`motionRate` `1.8×–14×` via bounded substeps) without 60Hz full resets.
     - `app.js` renders continuous dual-mode twilight crossfades (`primaryMode` + `secondaryMode` + `blendAlpha`) without calling blocking `switchLightingMode()` or dimming `.mode-switching`.
     - `camera.js` `setDirectorPose(u, v, scale, vx, vy)` drives silky clamped camera motion.
     - YouTube-videoclip HUD (`#timelapse-hud`, non-overlapping with `#hud-coords` and `.nav-overlay`) shows chapter title, live Zurich clock + Day `+1`, speed badge (`240×` / `Slow-Mo 8×`), timeline progress bar with chapter/solar ticks, Play/Pause, Skip Chapter, and Exit/Stop.
   - **Seamless Continuation After 24h**:
     - Default `loop: false, returnToPresentOnStop: false`. On natural completion at `t0 + 24h`, clock continues forward at `1×` (`speedMultiplier = 1`, `presetOverride = 'auto'`), camera smoothly releases back to interactive control, and `#timelapse-hud` hides.

## Feature Inventory (v18)
Every Survey feature from `explorer_survey_v18_1`, `explorer_survey_v18_2`, and `explorer_survey_v18_3` is assigned a milestone (0 unassigned).

| # | Feature | Description | Milestone | Source |
|---|---------|-------------|-----------|--------|
| F17 | Initial World Loading Progress Bar | `#boot-loader` + `#boot-progress-bar` in `docs/index.html`/`docs/styles.css`/`docs/app.js` driven by 6 real weighted boot milestones (0→100%), crisp 90s SVGA Swiss styling, zero-flash inline `<head>` CSS, `.deterministic-boot` suppression for `/?t=10` 0-diff parity, `window.__dioramaDebug.loading` telemetry | M_V18_1 | survey_1, survey_2, survey_3 |
| F18 | Deterministic 24h Director Storyboard & Precompute Engine | New `docs/js/ui/timelapse_director.js` + `tileMgr.prewarmTiles()` (`<= 48` decoded tiles, strict `<= 128` cache cap) + `#timelapse-prep-overlay` real 0–100% progress bar + Cancel/Escape abort | M_V18_1 | survey_1, survey_2 |
| F19 | Smooth 60fps Timelapse Playback & Dual-Mode Twilight Engine | `clock.advanceTimelapseMinutes()` (no `jumpNonce++` spam), smooth scaled entity motion in `vessel_sim.js`/`traffic.js`/`pedestrians.js`, `camera.setDirectorPose()`, dual-mode twilight crossfade in `app.js`/`tiles.js`, audio ducking on high-speed sweeps | M_V18_1 | survey_1 |
| F20 | YouTube-Videoclip HUD & Seamless Post-24h Continuation | `#timelapse-hud` (chapter title, clock + Day `+1`, speed badge, timeline scrubber, pause/skip/exit; never overlaps `#hud-coords`/`.nav-overlay`; never uses `#modal-overlay`/`#plate-modal`), seamless `+24h` 1× continuation on natural finish, backwards-compatible `timelapse.start({ startMinutes, durationSec, skipPrep })` for `perf_benchmark.mjs` | M_V18_1 | survey_1, survey_2, survey_3 |
| F21 | v18 E2E Suite, Visual Verification & Live Deployment | New `tests/tier2_v18_timelapse_loading.mjs` (`T2.V18.01`–`T2.V18.08`) registered in `tests/run_e2e.py`, 5-beat visual screenshot verification, full 18-suite E2E pass + `verify_quality.py` + `perf_benchmark.mjs`, push to `origin/main` & confirm live `https://mad-greg.github.io/pixel-art/` | M_V18_1 | survey_3 |

## Milestones (v18)

| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| M_V18_1 | Directed 24h Timelapse, Initial Loading Progress Bar, E2E Suite & Deployment | F17, F18, F19, F20, F21 | none | DONE (5/5 unanimous Iter 2 Gate PASS; deploying to origin/main) |

## Interface Contracts (v18)
1. **Initial Loading Progress Bar**:
   - DOM: `#boot-loader` (NEVER `#modal-overlay` or `#plate-modal`) with `#boot-progress-bar` (`role="progressbar"`, `aria-valuemin="0"`, `aria-valuemax="100"`, `aria-valuenow`), `#boot-progress-label`.
   - `window.__dioramaDebug.loading`: `{ done, visible, percent (0..100), progress (0..1), stage, label, milestones, elapsedMs }`.
   - Under `/?t=`: `html.deterministic-boot` hides `#boot-loader` before first paint; `/?t=10` PNG parity `maxAbsDiff === 0`.
2. **Directed 24h Timelapse**:
   - Preserve `#btn-timelapse`, `#btn-postcard`, all postcard exports, and existing `window.__dioramaDebug.timelapse` keys (`running`, `paused`, `progress`, `elapsedSec`, `durationSec`, `loop`, `startMinutes`, `currentMinutes`, `start(opts)`, `stop(opts)`, `toggle(opts)`).
   - DOM: `#timelapse-prep-overlay` + `#timelapse-progress-bar` (`role="progressbar"`, `aria-valuenow`) + `#timelapse-cancel-btn`; `#timelapse-hud` (playback bar, chapter title, speed badge, controls) — never overlapping `#hud-coords` or `.nav-overlay`.
   - Additive `window.__dioramaDebug.timelapse` keys: `phase: 'idle'|'computing'|'playing'|'paused'`, `computeProgress: 0..1`, `prepProgress: 0..100`, `prepStage: string`, `virtualMinutesElapsed: 0..1440`, `currentTimeScale: number`, `motionRate: number`, `currentBeat: { id, label, mode, kind } | null`, `script: { totalDurationSec, totalVirtualMinutes, beats: [...] } | null`, `cancelPrep()`.
   - Natural completion at +24h leaves clock at `t0 + 24h` (+1 day) advancing at `1×` (`speedMultiplier === 1`), `phase === 'idle'`, camera unlocked.

## Code Layout (v18)
- **M_V18_1**:
  - `docs/js/ui/timelapse_director.js` (new)
  - `docs/js/ui/timelapse_postcard.js`
  - `docs/js/living/clock.js`
  - `docs/js/sim/vessel_sim.js`, `docs/js/sim/traffic.js`, `docs/js/sim/pedestrians.js`
  - `docs/js/tiles.js`, `docs/js/camera.js`
  - `docs/index.html`, `docs/styles.css`, `docs/app.js`
  - `tests/tier2_v18_timelapse_loading.mjs` (new), `tests/run_e2e.py`


