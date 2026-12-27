# Kilchberg Pixel-Art Diorama — Test Infrastructure & E2E Specification (v16)

## 1. Test Philosophy & Architecture

This repository uses an **opaque-box, requirement-driven 4-tier E2E testing architecture** paired with a **reusable 180-combination headless Chrome visual matrix & Pillow contact-sheet harness** to validate Kilchberg v16 Seasons & Weather Visual Perfection (`PROJECT.md`, Features F1–F9).

- **Opaque-Box Principle**: Tests validate user-visible behavior, canvas pixel distinctness, luminance/readability bounds, DOM/UI controls, URL parameters, performance budgets, and documented `window.__dioramaDebug` telemetry contracts — without depending on private internal helper functions.
- **Zero-Install Native Toolchain**:
  - **Node.js v22+** (`tests/lib/cdp_harness.mjs`): Zero-dependency Chrome DevTools Protocol (CDP) harness that launches an ephemeral `127.0.0.1:<port>` static HTTP server for `docs/` and drives `/usr/bin/google-chrome` (`--headless=new`).
  - **Python 3.12+** (`tests/run_e2e.py` + Pillow 13.0.0): Unified parallel E2E runner (`max_workers=2`, per-suite timeout `300 s`, deterministic summary table) and Pillow contact-sheet stitching for visual sweeps.
- **Baseline Preservation + v16 Expansion**:
  - Preserves all **16 existing suites (172 tests: 80 Python + 92 Node CDP)** across Tiers 1–4.
  - Adds **`tests/tier2_v16_seasons_weather_visual.mjs`** (`T2.V16.01`–`T2.V16.12`, 12 Node CDP tests) registered in Tier 2 of `tests/run_e2e.py`, bringing the unified suite to **17 suites / 184 tests (80 Python + 104 Node CDP)**.
  - Adds **`tests/capture_season_weather_matrix.mjs`**: Reusable headless Chrome visual capture + Pillow `4×5` contact-sheet generator covering all **180 combinations** (`4 Seasons × 5 Weathers × 3 Lighting Modes × 3 Zoom Levels`).

```text
tests/
├── lib/
│   └── cdp_harness.mjs                    # Shared zero-dep Node CDP harness & static server
├── run_e2e.py                             # Unified 4-tier E2E runner (17 suites, 184 tests)
├── capture_landmarks.mjs                  # Single-landmark PNG capture helper
├── capture_season_weather_matrix.mjs      # [v16 NEW] 180-combo visual matrix + Pillow 4x5 contact sheets
├── tier1_assets_data.py                   # Tier 1: Asset & data schema integrity (24 tests)
├── test_v15_citizens_data.py              # Tier 1: the residents against the official figures (12 tests)
├── audit_days.mjs                        # The plans of everybody on 24 dates, or on every day of a year
├── audit_town.mjs                        # Parts of days lived through without a browser
├── audit_buses.mjs                       # Every departure against the timetable
├── stress_town.mjs                       # The town with things put in its way
├── tier1_browser_features.mjs             # Tier 1: Core browser feature checks (17 tests)
├── tier2_quality_bounds.py                # Tier 2: Render/tile quality bounds (20 tests)
├── tier2_lettering.py                     # Tier 2: Pixel-art lettering checks (7 tests)
├── tier2_landmarks_v11.py                 # Tier 2: v11 landmark fidelity (5 tests)
├── tier2_v12_visuals.py                   # Tier 2: v12 visual bounds (5 tests)
├── tier2_v13_vegetation.py                # Tier 2: v13 vegetation masks (4 tests)
├── tier2_v13_1_bridges.py                 # Tier 2: v13.1 bridge alignment (5 tests)
├── tier2_closed_walls.py                  # Tier 2: Every house stands on walls (1 test)
├── tier2_browser_bounds.mjs               # Tier 2: Browser boundary & viewport checks (16 tests)
├── tier2_smoothness.mjs                   # Tier 2: 60 fps pan/zoom smoothness (5 tests)
├── tier2_v13_living.mjs                   # Tier 2: LivingEngine layer checks (6 tests)
├── tier2_v14_simulation.mjs               # Tier 2: Multi-agent simulation checks (8 tests)
├── tier2_v15_reallife.mjs                 # Tier 2: v15 real-life weather/season/clock (14 tests)
├── tier2_v16_seasons_weather_visual.mjs   # [v16 NEW] 4-tier Seasons & Weather visual E2E (12 tests)
├── tier3_combinations.mjs                 # Tier 3: Cross-feature combinations (13 tests)
└── tier4_journeys.mjs                     # Tier 4: End-to-end user journeys (13 tests)
```

---

## 2. Complete v16 Feature Inventory Coverage Matrix (`PROJECT.md` F1–F9)

| Feature | Description | Milestone | Automated E2E Coverage |
|---|---|---|---|
| **F1** | Unified 1:1 Pixel-Level 4-Season Tile Shader (`Spring`, `Summer`, `Autumn`, `Winter`) | M1 | `T2.V16.01`, `T2.V16.05`, `T2.V15.11`, 180-combo matrix |
| **F2** | Lighting-Mode-Aware Snow & Surface Classification (`Day`, `Sunset`, `Night`) | M1 | `T2.V16.02`, `T2.V16.08`, `T2.V16.09`, 180-combo matrix |
| **F3** | Overview Transform Performance & Mask Audit (0.0 ms Summer+Sunny no-op, bounded LRU) | M1 | `T2.V16.04`, `T2.V16.05`, `T2.V16.07`, `T2.V16.12` |
| **F4** | First-Class Fog (`fog`) Weather Mode & Pixel-Art Hochnebel | M2 | `T2.V16.02`, `T2.V16.03`, `T2.V16.08`, `T2.V16.10`, 180-combo matrix (`--strict-fog`) |
| **F5** | Crisp 90s Pixel-Art Cloudy Sky & Overcast Atmosphere | M2 | `T2.V16.02`, `T2.V16.06`, `T2.V16.08`, 180-combo matrix |
| **F6** | Crisp 90s Pixel-Art Snowflakes & Guardrail #6 Fix (0 per-frame `createRadialGradient`) | M2 | `T2.V16.06`, `T2.V16.07`, 180-combo matrix |
| **F7** | Rain Benchmark Preservation, Sunny Clarity & `?season=`/`?weather=` URL Params | M2 | `T2.V16.02`, `T2.V16.08`, `T2.V16.10`, `T2.V16.12` |
| **F8** | Opaque-Box 4-Tier Visual & Functional E2E Suite + 180-Combo Visual Harness | E2E | `TEST_INFRA.md`, `TEST_READY.md`, `capture_season_weather_matrix.mjs`, `tier2_v16_seasons_weather_visual.mjs` |
| **F9** | Exhaustive 180-Combo Visual Audit, Refinement & Tier 5 Hardening | M3 | 9 Pillow `4×5` contact sheets (`sheet_<zoom>_<mode>.png`) + full 17-suite E2E pass |

### 180-Combination Visual Matrix Specification
- **4 Seasons**: `spring`, `summer`, `autumn`, `winter`
- **5 Weathers**: `sunny`, `cloudy`, `rain`, `snow`, `fog`
- **3 Lighting Modes**: `day` (Midday), `sunset` (Alpenglow), `night` (Night)
- **3 Zoom Levels**: `fit` (Overview), `medium` (`zoom=1.2`, `u=0.52, v=0.45`), `close` (`zoom=2.5`, `u=0.52, v=0.45`)
- **Total**: `4 × 5 × 3 × 3 = 180` deterministic states (`?t=10&pins=0&cinema=1`), stitched into **9 labeled `4×5` contact sheets** (`sheet_<zoom>_<mode>.png`) in a scratch/tmp directory (never committed to git) plus `telemetry.json`.

---

## 3. 4-Tier Testing Methodology & Coverage Thresholds

| Tier | Focus | Registered Suites in `run_e2e.py` | Test Count | Pass Threshold |
|---|---|---|---|---|
| **Tier 1** | Feature Coverage (assets, data, core UI/season/weather activation) | `tier1_assets_data.py` (24), `test_v15_citizens_data.py` (12), `tier1_browser_features.mjs` (17) + `T2.V16.01`–`03` | 53 (+3 in v16) | 100% PASS, 0 errors |
| **Tier 2** | Boundary, Corner Cases, Smoothness & v16 Visual Perfection | 6 Python suites (44) + 6 Node CDP suites (61, incl. `tier2_v16_seasons_weather_visual.mjs`: 12) | 105 | 100% PASS, `updateMs < 50`, `drawMs < 50`, 0 per-frame radial gradients |
| **Tier 3** | Cross-Feature Combinations (Season × Weather × Mode × Audio) | `tier3_combinations.mjs` (13) + `T2.V16.08`–`09` | 13 (+2 in v16) | 100% PASS, `8 <= meanLuma <= 245`, Day > Sunset > Night |
| **Tier 4** | Real-World User Journeys (URL params, HUD clicks, Cinema, `?t=10` parity) | `tier4_journeys.mjs` (13) + `T2.V16.10`–`12` | 13 (+3 in v16) | 100% PASS, `maxDiff === 0` at `/?t=10`, 0 external network calls |
| **Total** | **Full Unified E2E Runner** | **17 suites (8 Python + 9 Node CDP)** | **184 tests** | **100% PASS, 0 timeouts, 0 orphan processes** |

*Note: Tier 5 White-Box Adversarial Hardening is executed in Milestone M3 after full 180-combo visual refinement.*

---

## 4. v16 Opaque-Box Telemetry, Render-Ready & UI Contracts

1. **Deterministic Render-Ready Gate** (required before every visual sample or PNG screenshot):
   - `window.__dioramaDebug.seasons?.ready === true`
   - `window.__dioramaDebug.waterMaskReady === true`
   - `window.__dioramaDebug.frameStats?.tileInflight === 0`
   - `zoom < 0.5 || window.__dioramaDebug.tilesLoaded > 0`
   - Followed by **2× `requestAnimationFrame`** flushes.
   - Zero errors across `tab.consoleErrors`, `tab.exceptions`, `tab.localHttpErrors`, `tab.localLoadFailures`.
2. **Weather & Season Control Contract**:
   - `window.__dioramaDebug.weather.setSeasonOverride('spring'|'summer'|'autumn'|'winter'|'auto')`
   - `window.__dioramaDebug.weather.setWeatherOverride('sunny'|'cloudy'|'rain'|'snow'|'fog'|'live')`
   - For `'fog'`: `weather.condition === 'fog'`, `weather.wmoCode === 45`, `weather.visibilityM === 350`.
   - UI selectors: `#weather-pill-toggle`, `#weather-override-panel`, `[data-season-override="<season>"]`, `[data-weather-override="<weather>"]` (including `fog`), `#weather-season-label`, `#weather-cond-label`, `#btn-mode-day|sunset|night`, `#btn-cinema`, `#btn-exit-cinema`.
3. **URL Deep-Link & Determinism Contract**:
   - Optional `?season=spring|summer|autumn|winter` and `?weather=sunny|cloudy|rain|snow|fog`.
   - `/?t=10` (without `&mode=&season=&weather=`) locks deterministically to `day` + `summer` + `sunny`, `weather.source === 'deterministic'`, 0 Open-Meteo network calls, and `maxDiff === 0` across fresh incognito tabs.
4. **Guardrail #6 (60 fps & Zero Per-Frame Radial Gradients)**:
   - `docs/js/living/plugins/weather.js` contains 0 `createRadialGradient` calls in per-frame rendering (and 0 runtime `CanvasRenderingContext2D.prototype.createRadialGradient` calls per frame across all 5 weather modes).
   - `engineStats.updateMs < 50` and `engineStats.drawMs < 50`.

---

## 5. Canonical Runner Commands & Execution Budgets

```bash
# 1. List all registered E2E suites
python3 tests/run_e2e.py --list

# 2. Run the v16 Seasons & Weather Visual E2E suite directly
node tests/tier2_v16_seasons_weather_visual.mjs --verbose

# 3. Run Tier 2 or the full 4-tier E2E suite
python3 tests/run_e2e.py --tier 2 --verbose
python3 tests/run_e2e.py --tier all --verbose

# 4. Run targeted or full 180-combo headless Chrome visual capture + Pillow contact sheets
#    (Always write --out to a scratch/tmp directory outside git!)
node tests/capture_season_weather_matrix.mjs \
  --out /tmp/kilchberg_v16_matrix \
  --zooms fit,medium,close \
  --modes day,sunset,night \
  --seasons spring,summer,autumn,winter \
  --weathers sunny,cloudy,rain,snow,fog

# 5. Strict fog mode (fails loudly if 'fog' is not yet supported by weather.js)
node tests/capture_season_weather_matrix.mjs \
  --out /tmp/kilchberg_v16_spot \
  --zooms fit --modes day --seasons autumn --weathers sunny,fog --strict-fog
```

| Budget Item | Threshold |
|---|---|
| `tier2_v16_seasons_weather_visual.mjs` runtime | `< 90 s` (runner timeout `300 s`) |
| 180-combo full matrix capture + 9 Pillow contact sheets | `~2–4 min` (`960×600`, `dpr: 1`, reused `BrowserHarness`) |
| Orphan Chromium / HTTP server processes after exit | `0` |
| Committed visual capture outputs in git repo | `0` (always scratch/tmp) |
