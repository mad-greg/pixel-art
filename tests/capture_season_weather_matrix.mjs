#!/usr/bin/env node
/**
 * Reusable 180-combination headless Chrome visual capture & Pillow contact-sheet
 * generator for Kilchberg Pixel-Art Diorama v16 (Seasons x Weathers x Modes x Zooms).
 *
 * Usage:
 *   node tests/capture_season_weather_matrix.mjs \
 *     --out /tmp/kilchberg_v16_matrix \
 *     --zooms fit,medium,close \
 *     --modes day,sunset,night \
 *     --seasons spring,summer,autumn,winter \
 *     --weathers sunny,cloudy,rain,snow,fog
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  BrowserHarness,
  REPO_ROOT,
  diffCanvasSamples,
  sleep,
} from './lib/cdp_harness.mjs';

const VALID_ZOOMS = new Set(['fit', 'medium', 'close']);
const VALID_MODES = new Set(['day', 'sunset', 'night']);
const VALID_SEASONS = new Set(['spring', 'summer', 'autumn', 'winter']);
const VALID_WEATHERS = new Set(['sunny', 'cloudy', 'rain', 'snow', 'fog']);

const ZOOM_QUERY = {
  fit: '',
  medium: '&zoom=1.2&u=0.52&v=0.45',
  close: '&zoom=2.5&u=0.52&v=0.45',
};

function printHelp() {
  console.log(`Usage: node tests/capture_season_weather_matrix.mjs [options]

Options:
  --out <dir>        Output directory outside the git repo
                     (default: ${path.join(os.tmpdir(), 'kilchberg_v16_matrix_<timestamp>')})
  --zooms <csv>      Comma-separated zooms: fit,medium,close (default: fit,medium,close)
  --modes <csv>      Comma-separated lighting modes: day,sunset,night (default: day,sunset,night)
  --seasons <csv>    Comma-separated seasons: spring,summer,autumn,winter
                     (default: spring,summer,autumn,winter)
  --weathers <csv>   Comma-separated weathers: sunny,cloudy,rain,snow,fog
                     (default: sunny,cloudy,rain,snow,fog)
  --width <px>       Viewport width in CSS px (default: 960)
  --height <px>      Viewport height in CSS px (default: 600)
  --dpr <n>          Device pixel ratio (default: 1)
  --strict-fog       Exit non-zero if 'fog' is requested and unsupported by weather service
  --no-sheets        Skip Pillow contact-sheet stitching (raw PNGs + telemetry.json only)
  -h, --help         Show this help message and exit 0
`);
}

function parseCsvList(raw, validSet, flagName) {
  if (!raw || !raw.trim()) {
    throw new Error(`${flagName} cannot be empty.`);
  }
  const items = raw
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (items.length === 0) {
    throw new Error(`${flagName} cannot be empty.`);
  }
  const seen = new Set();
  const out = [];
  for (const item of items) {
    if (!validSet.has(item)) {
      throw new Error(
        `Invalid value "${item}" for ${flagName}. Valid values: ${[...validSet].join(', ')}`
      );
    }
    if (!seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

function parsePositiveNumber(raw, flagName, { integer = false } = {}) {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0 || (integer && !Number.isInteger(num))) {
    throw new Error(`Invalid value "${raw}" for ${flagName}. Expected positive ${integer ? 'integer' : 'number'}.`);
  }
  return num;
}

function resolveCanonicalPath(targetPath) {
  let cur = path.resolve(targetPath);
  const tail = [];
  const seen = new Set();
  while (true) {
    if (fs.existsSync(cur)) {
      const base = fs.realpathSync(cur);
      return tail.length > 0 ? path.join(base, ...tail) : base;
    }
    // Follow dangling symlinks so a symlink pointing inside the repo cannot bypass the guard.
    try {
      const st = fs.lstatSync(cur);
      if (st.isSymbolicLink()) {
        if (seen.has(cur)) break;
        seen.add(cur);
        const linkTarget = fs.readlinkSync(cur);
        cur = path.resolve(path.dirname(cur), linkTarget);
        continue;
      }
    } catch {}
    const parent = path.dirname(cur);
    if (parent === cur) break;
    tail.unshift(path.basename(cur));
    cur = parent;
  }
  return tail.length > 0 ? path.join(cur, ...tail) : cur;
}

function isInsideDir(targetPath, parentDir) {
  const rel = path.relative(path.resolve(parentDir), path.resolve(targetPath));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function parseArgs(argv) {
  const opts = {
    out: null,
    zooms: ['fit', 'medium', 'close'],
    modes: ['day', 'sunset', 'night'],
    seasons: ['spring', 'summer', 'autumn', 'winter'],
    weathers: ['sunny', 'cloudy', 'rain', 'snow', 'fog'],
    width: 960,
    height: 600,
    dpr: 1,
    strictFog: false,
    noSheets: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const nextVal = () => {
      if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) {
        throw new Error(`Missing value for ${arg}`);
      }
      return argv[++i];
    };

    if (arg === '-h' || arg === '--help') {
      opts.help = true;
      return opts;
    } else if (arg === '--out') {
      const val = nextVal();
      if (!val || !val.trim()) {
        throw new Error('--out cannot be empty.');
      }
      opts.out = val;
    } else if (arg === '--zooms') {
      opts.zooms = parseCsvList(nextVal(), VALID_ZOOMS, '--zooms');
    } else if (arg === '--modes') {
      opts.modes = parseCsvList(nextVal(), VALID_MODES, '--modes');
    } else if (arg === '--seasons') {
      opts.seasons = parseCsvList(nextVal(), VALID_SEASONS, '--seasons');
    } else if (arg === '--weathers') {
      opts.weathers = parseCsvList(nextVal(), VALID_WEATHERS, '--weathers');
    } else if (arg === '--width') {
      opts.width = parsePositiveNumber(nextVal(), '--width', { integer: true });
    } else if (arg === '--height') {
      opts.height = parsePositiveNumber(nextVal(), '--height', { integer: true });
    } else if (arg === '--dpr') {
      opts.dpr = parsePositiveNumber(nextVal(), '--dpr', { integer: false });
    } else if (arg === '--strict-fog') {
      opts.strictFog = true;
    } else if (arg === '--no-sheets') {
      opts.noSheets = true;
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }

  if (!opts.out) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    opts.out = path.join(os.tmpdir(), `kilchberg_v16_matrix_${stamp}`);
  }
  opts.out = path.resolve(opts.out);

  const canonicalRepoRoot = fs.realpathSync(REPO_ROOT);
  const canonicalOut = resolveCanonicalPath(opts.out);
  if (isInsideDir(canonicalOut, canonicalRepoRoot)) {
    throw new Error(
      `Refusing to write captures inside the git repository (${canonicalRepoRoot}). ` +
        `Got --out "${opts.out}" (resolves to "${canonicalOut}"). Pass a scratch/tmp path outside the repo (e.g. /tmp/kilchberg_v16_matrix).`
    );
  }

  return opts;
}

function resetTabTelemetry(tab) {
  tab.consoleErrors.length = 0;
  tab.exceptions.length = 0;
  tab.localHttpErrors.length = 0;
  tab.localLoadFailures.length = 0;
  tab.responses.length = 0;
  tab.requestUrls.clear();
  tab.resetNetworkCounters();
}

async function flushRafs(tab, count = 2) {
  await tab.evaluate(
    `(async () => {
      for (let i = 0; i < ${count}; i++) {
        await new Promise((r) => requestAnimationFrame(r));
      }
      return true;
    })()`
  );
}

async function waitForRenderReady(tab, { timeoutMs = 12000 } = {}) {
  const ok = await tab.waitFor(
    `(() => {
      const d = window.__dioramaDebug;
      if (!d) return false;
      if (d.seasons?.ready !== true) return false;
      if (d.waterMaskReady !== true) return false;
      if (d.frameStats?.tileInflight !== 0) return false;
      const z = typeof d.zoom === 'number' ? d.zoom : 0;
      if (z >= 0.5 && !(d.tilesLoaded > 0)) return false;
      return true;
    })()`,
    { timeoutMs, intervalMs: 60 }
  );
  await flushRafs(tab, 2);
  return Boolean(ok);
}

async function applySeasonAndWeather(tab, season, weather) {
  const result = await tab.evaluate(`(() => {
    const d = window.__dioramaDebug;
    if (!d || !d.weather) return { ok: false, error: 'Missing __dioramaDebug.weather' };
    const seasonRet = d.weather.setSeasonOverride(${JSON.stringify(season)});
    if (d.clock && typeof d.clock.setSeasonOverride === 'function') {
      d.clock.setSeasonOverride(${JSON.stringify(season === 'auto' ? null : season)});
    }
    const weatherRet = d.weather.setWeatherOverride(${JSON.stringify(weather)});
    return { ok: true, seasonRet, weatherRet };
  })()`);
  await flushRafs(tab, 1);
  const renderReady = await waitForRenderReady(tab, { timeoutMs: 12000 });
  return { ...result, renderReady };
}

function buildContactSheets(manifestPath) {
  const pyScript = `
import json
import os
import sys
from PIL import Image, ImageDraw, ImageFont

manifest_path = sys.argv[1]
with open(manifest_path, "r", encoding="utf-8") as f:
    manifest = json.load(f)

def load_font(size, bold=False):
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    ]
    for p in candidates:
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                pass
    return ImageFont.load_default()

title_font = load_font(24, bold=True)
subtitle_font = load_font(14, bold=False)
label_font = load_font(15, bold=True)
meta_font = load_font(12, bold=False)

seasons = manifest["seasons"]
weathers = manifest["weathers"]
out_dir = manifest["outDir"]
cell_w = min(480, int(manifest["width"]))
cell_h = max(120, int(round(cell_w * (manifest["height"] / max(1, manifest["width"])))))

pad = 12
header_h = 54
label_h = 34
cols = len(weathers)
rows = len(seasons)

sheet_w = pad + cols * (cell_w + pad)
sheet_h = header_h + pad + rows * (cell_h + label_h + pad)

shots_by_key = {}
for s in manifest["shots"]:
    shots_by_key[(s["zoom"], s["mode"], s["season"], s["weather"])] = s

sheet_paths = []
for zoom in manifest["zooms"]:
    for mode in manifest["modes"]:
        sheet = Image.new("RGB", (sheet_w, sheet_h), (18, 22, 31))
        draw = ImageDraw.Draw(sheet)

        # Header bar
        draw.rectangle([0, 0, sheet_w, header_h], fill=(26, 32, 46))
        draw.line([0, header_h - 1, sheet_w, header_h - 1], fill=(64, 78, 108), width=1)
        title = f"Kilchberg v16 Visual Matrix  |  Zoom: {zoom}  |  Mode: {mode}"
        draw.text((pad, 10), title, fill=(240, 245, 255), font=title_font)
        sub = f"Grid: {rows} seasons x {cols} weathers  |  Viewport: {manifest['width']}x{manifest['height']} @{manifest['dpr']}x"
        draw.text((pad, 36), sub, fill=(160, 176, 204), font=subtitle_font)

        for r_idx, season in enumerate(seasons):
            for c_idx, weather in enumerate(weathers):
                x0 = pad + c_idx * (cell_w + pad)
                y0 = header_h + pad + r_idx * (cell_h + label_h + pad)
                shot = shots_by_key.get((zoom, mode, season, weather))

                # Cell card background + border
                draw.rectangle(
                    [x0 - 1, y0 - 1, x0 + cell_w + 1, y0 + label_h + cell_h + 1],
                    fill=(28, 35, 49),
                    outline=(68, 82, 110),
                    width=1,
                )

                # Label strip
                unsupported = bool(shot and shot.get("fogFallback"))
                has_err = bool(shot and shot.get("errorCount", 0) > 0)
                banner_bg = (96, 36, 36) if has_err else ((92, 68, 24) if unsupported else (34, 43, 60))
                draw.rectangle([x0, y0, x0 + cell_w, y0 + label_h], fill=banner_bg)

                tag = " [UNSUPPORTED]" if unsupported else ""
                err_tag = f" [ERR:{shot['errorCount']}]" if has_err else ""
                label_txt = f"{season} / {weather}{tag}{err_tag}"
                draw.text((x0 + 8, y0 + 4), label_txt, fill=(244, 248, 255), font=label_font)

                if shot:
                    luma = shot.get("meanLuma")
                    diff = shot.get("diffVsBaseline") or {}
                    mad = diff.get("meanAbsDiff")
                    meta_parts = []
                    if isinstance(luma, (int, float)):
                        meta_parts.append(f"L={luma:.1f}")
                    if isinstance(mad, (int, float)):
                        meta_parts.append(f"d={mad:.1f}")
                    if shot.get("conditionActual") and shot.get("conditionActual") != weather:
                        meta_parts.append(f"act={shot['conditionActual']}")
                    meta_txt = "  ".join(meta_parts)
                    if meta_txt:
                        draw.text((x0 + 8, y0 + 20), meta_txt, fill=(186, 200, 224), font=meta_font)

                raw_path = shot.get("rawPath") if shot else None
                if raw_path and os.path.exists(raw_path):
                    with Image.open(raw_path) as img:
                        rgb = img.convert("RGB")
                        if rgb.size != (cell_w, cell_h):
                            rgb = rgb.resize((cell_w, cell_h), Image.Resampling.LANCZOS)
                        sheet.paste(rgb, (x0, y0 + label_h))
                else:
                    draw.rectangle([x0, y0 + label_h, x0 + cell_w, y0 + label_h + cell_h], fill=(40, 20, 20))
                    draw.text((x0 + 16, y0 + label_h + 20), "MISSING IMAGE", fill=(255, 120, 120), font=label_font)

        sheet_path = os.path.join(out_dir, f"sheet_{zoom}_{mode}.png")
        sheet.save(sheet_path, format="PNG", optimize=True)
        sheet_paths.append(sheet_path)

print(json.dumps({"sheets": sheet_paths}))
`;

  const stdout = execFileSync('python3', ['-c', pyScript, manifestPath], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  const parsed = JSON.parse(stdout.trim());
  return parsed.sheets || [];
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`[capture_season_weather_matrix] Argument error: ${err.message}`);
    process.exit(2);
  }

  if (opts.help) {
    printHelp();
    process.exit(0);
  }

  const rawDir = path.join(opts.out, 'raw');
  fs.mkdirSync(rawDir, { recursive: true });

  const totalPlanned =
    opts.zooms.length * opts.modes.length * opts.seasons.length * opts.weathers.length;
  console.log(
    `[matrix] Starting capture: ${totalPlanned} shots ` +
      `(${opts.zooms.length} zooms x ${opts.modes.length} modes x ${opts.seasons.length} seasons x ${opts.weathers.length} weathers) ` +
      `-> ${opts.out}`
  );

  const startedAt = Date.now();
  const harness = new BrowserHarness();

  const shots = [];
  let fogSupported = null;
  let fogFallbackCount = 0;
  let totalErrors = 0;
  let strictFogError = null;

  try {
    await harness.start();
    outerLoop: for (const zoom of opts.zooms) {
      for (const mode of opts.modes) {
        const relUrl = `/?t=10&pins=0&cinema=1&mode=${mode}${ZOOM_QUERY[zoom]}`;
        const tab = await harness.openTab(relUrl, {
          width: opts.width,
          height: opts.height,
          dpr: opts.dpr,
          waitReady: true,
          loadTimeoutMs: 45000,
          readyTimeoutMs: 30000,
        });

        try {
          await tab.waitForCameraSettled();
          await waitForRenderReady(tab, { timeoutMs: 15000 });

          // Capture summer+sunny baseline sample for this zoom+mode for distinctness metrics.
          await applySeasonAndWeather(tab, 'summer', 'sunny');
          const baselineSample = await tab.captureCanvasSample('#diorama-canvas', 64, 36);
          resetTabTelemetry(tab);

          for (const season of opts.seasons) {
            for (const weather of opts.weathers) {
              resetTabTelemetry(tab);

              const applyRes = await applySeasonAndWeather(tab, season, weather);
              const dbg = await tab.getDebug();
              const conditionActual = dbg?.weather?.condition ?? null;
              const seasonActual = dbg?.weather?.season ?? null;

              let fogFallback = false;
              if (weather === 'fog') {
                const isFog = conditionActual === 'fog';
                if (fogSupported === null) fogSupported = isFog;
                else fogSupported = fogSupported && isFog;

                if (!isFog) {
                  if (opts.strictFog) {
                    strictFogError =
                      `--strict-fog failed at ${zoom}/${mode}/${season}/fog: ` +
                      `setWeatherOverride('fog') returned "${applyRes?.weatherRet}" and ` +
                      `weather.condition is "${conditionActual}" (expected "fog").`;
                    break outerLoop;
                  }
                  fogFallback = true;
                  fogFallbackCount++;
                }
              }

              const sample = await tab.captureCanvasSample('#diorama-canvas', 64, 36);
              const diffVsBaseline =
                baselineSample && sample ? diffCanvasSamples(baselineSample, sample) : null;

              const pngRes = await tab.send('Page.captureScreenshot', { format: 'png' }, 20000);
              const rawPath = path.join(rawDir, `${zoom}_${mode}_${season}_${weather}.png`);
              fs.writeFileSync(rawPath, Buffer.from(pngRes.data, 'base64'));

              const consoleErrors = [...tab.consoleErrors];
              const exceptions = [...tab.exceptions];
              const localHttpErrors = [...tab.localHttpErrors];
              const localLoadFailures = [...tab.localLoadFailures];
              const errorCount =
                consoleErrors.length +
                exceptions.length +
                localHttpErrors.length +
                localLoadFailures.length;
              totalErrors += errorCount;

              shots.push({
                zoom,
                mode,
                season,
                weather,
                seasonActual,
                conditionActual,
                fogFallback,
                renderReady: Boolean(applyRes?.renderReady),
                meanLuma: sample ? Number(sample.meanLuma.toFixed(2)) : null,
                diffVsBaseline: diffVsBaseline
                  ? {
                      meanAbsDiff: Number(diffVsBaseline.meanAbsDiff.toFixed(3)),
                      changedFrac: Number(diffVsBaseline.changedFrac.toFixed(4)),
                      maxDiff: diffVsBaseline.maxDiff,
                    }
                  : null,
                updateMs: dbg?.engineStats?.updateMs ?? null,
                drawMs: dbg?.engineStats?.drawMs ?? null,
                tileInflight: dbg?.frameStats?.tileInflight ?? null,
                tilesLoaded: dbg?.tilesLoaded ?? null,
                consoleErrors,
                exceptions,
                localHttpErrors,
                localLoadFailures,
                errorCount,
                rawPath,
              });
            }
          }
        } finally {
          await harness.closeTab(tab);
        }

        console.log(
          `[matrix] Completed zoom=${zoom} mode=${mode} (${shots.length}/${totalPlanned} shots)`
        );
      }
    }
  } finally {
    await harness.close();
  }

  if (strictFogError) {
    console.error(`[matrix] ERROR: ${strictFogError}`);
    process.exit(1);
  }

  const telemetryPath = path.join(opts.out, 'telemetry.json');
  const telemetry = {
    generatedAt: new Date().toISOString(),
    outDir: opts.out,
    width: opts.width,
    height: opts.height,
    dpr: opts.dpr,
    zooms: opts.zooms,
    modes: opts.modes,
    seasons: opts.seasons,
    weathers: opts.weathers,
    strictFog: opts.strictFog,
    summary: {
      totalPlanned,
      captured: shots.length,
      fogSupported: opts.weathers.includes('fog') ? Boolean(fogSupported) : null,
      fogFallbackCount,
      totalErrors,
      elapsedMs: Date.now() - startedAt,
    },
    contactSheets: [],
    shots,
  };

  fs.writeFileSync(telemetryPath, JSON.stringify(telemetry, null, 2));

  if (!opts.noSheets) {
    console.log('[matrix] Stitching Pillow contact sheets...');
    const sheetPaths = buildContactSheets(telemetryPath);
    telemetry.contactSheets = sheetPaths;
    fs.writeFileSync(telemetryPath, JSON.stringify(telemetry, null, 2));
    console.log(`[matrix] Generated ${sheetPaths.length} contact sheet(s):`);
    for (const sp of sheetPaths) {
      console.log(`  - ${sp}`);
    }
  }

  console.log(
    `[matrix] Done in ${((Date.now() - startedAt) / 1000).toFixed(1)}s | ` +
      `captured=${shots.length}/${totalPlanned} | fogFallback=${fogFallbackCount} | errors=${totalErrors} | ` +
      `telemetry=${telemetryPath}`
  );

  // Brief settle for stdout flush
  await sleep(10);
}

main().catch((err) => {
  console.error(`[matrix] Fatal error: ${err?.stack || err}`);
  process.exit(1);
});
