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
