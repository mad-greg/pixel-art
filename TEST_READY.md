# Kilchberg Pixel-Art Diorama v16 — E2E Testing Infrastructure Ready

- **Status**: **READY** (Gate 2 Passed — Unanimous Verification Wave: Auditor CLEAN, 2/2 Reviewers APPROVE, 2/2 Challengers CONFIRMED)
- **Date**: 2026-12-04
- **Owner**: E2E Testing Track (`sub_orch_e2e`, Feature F8 / Milestone E2E)
- **Suite Specification**: [TEST_INFRA.md](TEST_INFRA.md)

---

## 1. Readiness Summary

The opaque-box, requirement-driven 4-tier E2E test suite and reusable 180-combination headless Chrome visual matrix + Pillow contact-sheet harness for Kilchberg v16 Seasons & Weather Visual Perfection (`PROJECT.md`, Features F1–F9) are implemented, registered in `tests/run_e2e.py`, and independently verified.

- **Unified E2E Runner**: **17 suites / 184 tests** (**80 Python** + **104 Node CDP**), preserving all 16 baseline suites (172 tests) and adding `tests/tier2_v16_seasons_weather_visual.mjs` (12 tests, `T2.V16.01`–`T2.V16.12`).
- **180-Combo Visual Matrix & Contact-Sheet Tool**: `tests/capture_season_weather_matrix.mjs` (`4 Seasons × 5 Weathers × 3 Lighting Modes × 3 Zoom Levels = 180` deterministic states -> 9 labeled `4×5` Pillow contact sheets `sheet_<zoom>_<mode>.png` + `telemetry.json`).

### New v16 E2E Tests (`tests/tier2_v16_seasons_weather_visual.mjs`)
- **`T2.V16.01`** (Tier 1): All 4 seasons (`spring`, `summer`, `autumn`, `winter`) activate via debug hooks, update telemetry, and produce pairwise distinct canvas renders.
- **`T2.V16.02`** (Tier 1): All 5 weather conditions (`sunny`, `cloudy`, `rain`, `snow`, `fog`) activate via debug hooks, update telemetry, and produce distinct canvas renders vs `sunny`.
- **`T2.V16.03`** (Tier 1): First-class Fog (`fog`) weather contract (`setWeatherOverride('fog') === 'fog'`, `weather.condition === 'fog'`, `wmoCode === 45`, `visibilityM === 350`, `[data-weather-override="fog"]` UI button).
- **`T2.V16.04`** (Tier 2): Rapid 20-step season/weather switching produces zero console/JS/HTTP errors and bounded tile cache (`tileCacheSize <= 128`).
- **`T2.V16.05`** (Tier 2): Multi-zoom visual integrity (`Fit`, `1.2x`, `2.5x`, `4.0x`) under `Winter+Snow` & `Autumn+Sunny` with `dbg.zoom` assertions, `tileInflight === 0`, `tilesLoaded > 0` (zoomed), `meanLuma > 8`, and 0 errors.
- **`T2.V16.06`** (Tier 2): Guardrail #6 check — comment-stripped static scan of `docs/js/living/plugins/weather.js` AND runtime `CanvasRenderingContext2D.prototype.createRadialGradient` instrumentation asserting 0 per-frame calls across all 5 weather modes.
- **`T2.V16.07`** (Tier 2): 60 fps performance budget (`engineStats.updateMs < 50`, `engineStats.drawMs < 50`, `frameStats.rafActive === true`) under `snow`, `rain`, and `fog`.
- **`T2.V16.08`** (Tier 3): Pairwise Season × Weather × Lighting Mode luminance bounds (`8 <= meanLuma <= 245`), Day > Sunset > Night diurnal ordering under Snow, and distinctness (including `Autumn+Fog+Sunset` vs `Autumn+Sunny+Sunset`).
- **`T2.V16.09`** (Tier 3): Lighting-mode-aware snow contrast (`Winter+Snow` vs `Summer+Sunny` measurably distinct in `day`, `sunset`, and `night`).
- **`T2.V16.10`** (Tier 4): URL deep-linking (`?season=`, `?weather=`, `?mode=`, `?zoom=`, `?cinema=1`) verified at boot.
- **`T2.V16.11`** (Tier 4): Interactive Weather HUD override panel (`#weather-pill-toggle`, `#weather-override-panel`, `[data-season-override]`, `[data-weather-override]`) and Cinema mode toggle/exit journey.
- **`T2.V16.12`** (Tier 4): Deterministic `/?t=10` default parity (`day` + `summer` + `sunny`, `weather.source === 'deterministic'`, 0 external network calls across `performance` resources, `tab.responses`, and `tab.requestUrls`, and `maxDiff === 0` across two fresh incognito tabs).

---

## 2. Canonical Execution Commands

```bash
# List all 17 registered E2E suites
python3 tests/run_e2e.py --list

# Run the v16 Seasons & Weather Visual E2E suite directly
node tests/tier2_v16_seasons_weather_visual.mjs --verbose

# Run Tier 2 or the full 4-tier E2E suite
python3 tests/run_e2e.py --tier 2 --verbose
python3 tests/run_e2e.py --tier all --verbose

# Capture all 180 combinations + 9 Pillow 4x5 contact sheets (always to scratch/tmp outside git)
node tests/capture_season_weather_matrix.mjs \
  --out /tmp/kilchberg_v16_matrix \
  --zooms fit,medium,close \
  --modes day,sunset,night \
  --seasons spring,summer,autumn,winter \
  --weathers sunny,cloudy,rain,snow,fog \
  --strict-fog
```

---

## 3. Pre-M2 Dry-Run & Verification Summary

- **Syntax & Registry**: `node --check` on both `.mjs` scripts, `python3 -m py_compile tests/run_e2e.py`, and `python3 tests/run_e2e.py --list` (17 suites) all exit `0`.
- **Visual Capture & Pillow Contact Sheets**: Verified targeted captures into `mktemp -d` with `errors=0`, `renderReady: true`, visually inspected contact sheets (`sheet_fit_day.png`, `sheet_close_day.png`), verified `--strict-fog` fails cleanly pre-M2 (exit `1`), and verified symlink-safe repo-write guard + empty `--out ""` rejection (13/13 adversarial CLI probes passed, exit `2`).
- **Live E2E Suite Pre-M2 Dry-Run (`node tests/tier2_v16_seasons_weather_visual.mjs --verbose`)**:
  - **0 `ERROR`** (zero timeouts or harness crashes; standalone wall time `81.5 s`, `< 90 s` budget).
  - **6 `PASS`**: `T2.V16.01`, `T2.V16.04`, `T2.V16.05`, `T2.V16.09`, `T2.V16.11`, `T2.V16.12`.
  - **6 clean M2-pending `FAIL`** (exact requirement assertions ready for M2/M3 sign-off): `T2.V16.02` (`fog`), `T2.V16.03` (`fog` telemetry & HUD button), `T2.V16.06` (`createRadialGradient` Guardrail #6), `T2.V16.07` (`fog` perf check), `T2.V16.08` (`Autumn+Fog+Sunset`), `T2.V16.10` (`?season=`/`?weather=` URL params).

---

## 4. Feature F8 / E2E Track Coverage Checklist

- [x] `TEST_INFRA.md` updated for v16 (17 suites / 184 tests, F1–F9 matrix, 180-combo spec, zero `localhost` URLs)
- [x] `tests/capture_season_weather_matrix.mjs` implemented & verified (CLI filters, symlink-safe repo-write guard, `--strict-fog`, render-ready gate, Pillow `4×5` contact sheets, `telemetry.json`)
- [x] `tests/tier2_v16_seasons_weather_visual.mjs` implemented & verified (`T2.V16.01`–`T2.V16.12` across Tiers 1–4)
- [x] `tests/run_e2e.py` updated to register `tier2_v16_seasons_weather_visual` in Tier 2
- [x] `TEST_READY.md` published with zero `localhost` URLs and zero committed capture artifacts
