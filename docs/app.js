import { createAudioEngine } from './js/sound/engine.js?v=33.7';
import { createCameraController, MAX_ZOOM, isInsideKilchberg } from './js/camera.js?v=33.7';
import { fromFull } from './js/living/moon.js?v=33.7';
import { createAlbum, stampSvg, FINDS } from './js/ui/album.js?v=33.7';
import { createCinema, scenesNow } from './js/ui/cinema.js?v=33.7';
import { setLoading } from './js/render/solid.js?v=33.7';
import { createLens } from './js/render/lens.js?v=33.7';
import { createShake, createSnowGlobe } from './js/ui/snow_globe.js?v=33.7';
import { createTileManager } from './js/tiles.js?v=33.7';
import { createDepthManager } from './js/render/depth.js?v=33.7';
import { evalBellState } from './js/sim/schedule.js?v=33.7';
import { createKilchbergLivingRuntime } from './js/living/index.js?v=33.7';
import { createWeatherService } from './js/living/weather.js?v=33.7';
import { createSurroundingsRenderer } from './js/render/surroundings.js?v=33.7';
import { createPace } from './js/render/pace.js?v=33.7';
import { createGround } from './js/render/ground.js?v=33.7';
import { createComposer, overviewJob, resolveLook, resolveSeasonKey, setName } from './js/render/seasons.js?v=33.7';
import { createTimelapseController, downloadPixelPostcard } from './js/ui/timelapse_postcard.js?v=33.7';
import { computeStoryboardPrewarmTiles } from './js/ui/timelapse_director.js?v=33.7';
import { createCard } from './js/ui/card.js?v=33.7';
import { setDeterministicPersonSnap } from './js/living/draw.js?v=33.7';
import { setDeterministicVehicleSnap } from './js/render/vehicles.js?v=33.7';

  const canvas = document.getElementById('diorama-canvas');
  const ctx = canvas.getContext('2d', { alpha: false });
  const viewport = document.getElementById('viewport');
  const pinsLayer = document.getElementById('pins-layer');
  const loupeCanvas = document.getElementById('loupe-canvas');
  const loupeCtx = loupeCanvas ? loupeCanvas.getContext('2d') : null;
  const minimapBox = document.getElementById('minimap-box');
  const minimapCanvas = document.getElementById('minimap-canvas');
  const minimapCtx = minimapCanvas ? minimapCanvas.getContext('2d') : null;
  const lodStatusEl = document.getElementById('lod-status');

  const urlParams = new URLSearchParams(window.location.search);
  const rawFixedT = urlParams.has('t') ? parseFloat(urlParams.get('t')) : NaN;
  const fixedAnimTime = Number.isFinite(rawFixedT)
    ? Math.max(0, Math.min(1e9, rawFixedT))
    : null;
  setDeterministicPersonSnap(fixedAnimTime !== null);
  setDeterministicVehicleSnap(fixedAnimTime !== null);

  // Initial World Loading Progress Bar (#boot-loader) — 8 real weighted boot milestones
  const bootLoader = (() => {
    const startMs = performance.now();
    const overlayEl = document.getElementById('boot-loader');
    const barEl = document.getElementById('boot-progress-bar');
    const fillEl = document.getElementById('boot-progress-fill');
    const pctEl = document.getElementById('boot-progress-pct');
    const labelEl = document.getElementById('boot-progress-label');
    const WEIGHTS = { core: 10, overview: 20, depth: 15, masks: 15, living: 15, tiles: 10, people: 8, clouds: 7 };
    const milestones = { core: false, overview: false, depth: false, masks: false, living: false, tiles: false, people: false, clouds: false };
    let percent = 0;
    let stage = 'core';
    let label = 'Loading the map…';
    let done = false;
    let visible = fixedAnimTime === null;
    let dismissScheduled = false;

    const syncDom = () => {
      if (barEl) barEl.setAttribute('aria-valuenow', String(percent));
      if (fillEl) fillEl.style.width = `${percent}%`;
      if (pctEl) pctEl.textContent = `${percent}%`;
      if (labelEl) labelEl.textContent = label;
      const ledMap = {
        core: milestones.core,
        overview: milestones.overview,
        depth: milestones.depth,
        living: milestones.masks && milestones.living && milestones.people && milestones.clouds,
        tiles: milestones.tiles,
      };
      for (const [k, isOn] of Object.entries(ledMap)) {
        if (!isOn) continue;
        const led = overlayEl ? overlayEl.querySelector(`[data-boot-led="${k}"]`) : null;
        if (led) led.classList.add('on');
      }
    };

    let doneAtMs = null;
    const dismiss = () => {
      if (dismissScheduled) return;
      dismissScheduled = true;
      doneAtMs = performance.now();
      setLoading(false);
      done = true;
      stage = 'ready';
      percent = 100;
      label = 'Kilchberg Ready';
      visible = false;
      syncDom();
      if (!overlayEl) return;
      overlayEl.classList.add('is-done');
      overlayEl.setAttribute('aria-hidden', 'true');
      setTimeout(() => {
        overlayEl.classList.add('hidden');
      }, 260);
    };

    if (fixedAnimTime !== null) {
      // Deterministic ?t= boot: never show boot loader, 0-diff PNG parity guaranteed
      Object.keys(milestones).forEach((k) => { milestones[k] = true; });
      percent = 100;
      stage = 'ready';
      label = 'Kilchberg Ready';
      done = true;
      visible = false;
      if (overlayEl) {
        overlayEl.classList.add('hidden', 'is-done');
        overlayEl.setAttribute('aria-hidden', 'true');
      }
    } else {
      setLoading(true);
      syncDom();
      // 12s overall fail-safe ceiling so slow/offline fetches can never trap the user
      setTimeout(() => {
        if (!done) {
          Object.keys(milestones).forEach((k) => { milestones[k] = true; });
          dismiss();
        }
      }, 12000);
    }

    return {
      setStageLabel(nextStage, nextLabel) {
        if (done) return;
        if (nextStage) stage = nextStage;
        if (nextLabel) label = nextLabel;
        syncDom();
      },
      completeMilestone(key, nextLabel = null) {
        if (done || !(key in milestones)) return;
        if (!milestones[key]) {
          milestones[key] = true;
          let sum = 0;
          for (const [mk, w] of Object.entries(WEIGHTS)) {
            if (milestones[mk]) sum += w;
          }
          if (sum > percent) percent = Math.min(100, sum);
        }
        stage = key;
        if (nextLabel) label = nextLabel;
        syncDom();
        // Lighten the backdrop once only the finishing touches are left: the scene is already drawn.
        if (overlayEl && percent >= 85) overlayEl.classList.add('is-late');
        if (percent >= 100) {
          dismiss();
        }
      },
      getDoneAtMs() {
        return doneAtMs;
      },
      getState() {
        return {
          done,
          visible,
          percent,
          progress: Number((percent / 100).toFixed(3)),
          stage,
          label,
          milestones: { ...milestones },
          elapsedMs: Math.round(performance.now() - startMs),
        };
      },
    };
  })();
  const rawModeParam = urlParams.get('mode');
  const explicitMode = urlParams.has('mode')
    ? (['day', 'sunset', 'night'].includes(rawModeParam) ? rawModeParam : 'day')
    : null;
  const VALID_URL_SEASONS = new Set(['spring', 'summer', 'autumn', 'winter']);
  const VALID_URL_WEATHERS = new Set(['sunny', 'cloudy', 'rain', 'snow', 'fog']);
  const rawSeasonParam = (urlParams.get('season') || '').trim().toLowerCase();
  const explicitSeason = VALID_URL_SEASONS.has(rawSeasonParam) ? rawSeasonParam : null;
  const rawWeatherParam = (urlParams.get('weather') || '').trim().toLowerCase();
  const explicitWeather = VALID_URL_WEATHERS.has(rawWeatherParam) ? rawWeatherParam : null;

  const ASSET_VER = '33.7';
  const MAX_CACHED_TILES = 128;
  const MODE_BACKDROPS = {
    day: '#07090e',
    sunset: '#08070c',
    night: '#04060a',
  };

  // Overview images, 2-level 0.22/0.11 m/px async ImageBitmap tile manager & 16-bit 3D Depth Manager
  const overviewImages = {};
  const tileManifests = {};   // mode -> { width, height, tileSize, cols, rows, mpp, z1? } | null
  const depthMgr = createDepthManager();
  const weatherService = createWeatherService({
    deterministic: fixedAnimTime !== null,
    initialSeasonOverride: explicitSeason || 'auto',
    initialWeatherOverride: explicitWeather || 'live',
  });
  const surroundingsRenderer = createSurroundingsRenderer();
  // Puts tiles and overviews together when a season needs more than one painted picture (off the main thread)
  const seasonComposer = createComposer({
    assetVer: ASSET_VER,
    workers: urlParams.get('sw') === '0' ? 0 : Math.max(1, Math.min(3, ((typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4) - 1)),
  });
  let look = resolveLook('summer', 0);
  const surroundingsBuiltModes = new Set();

  function formatMppCm(mpp) {
    return `${(mpp * 100).toFixed(1).replace(/\.0$/, '')} cm/px`;
  }
  const initialClockOpts = fixedAnimTime !== null
    ? {
      mode: 'deterministic',
      tSec: fixedAnimTime,
      preset: explicitMode || 'day',
      presetOverride: 'auto',
    }
    : {
      mode: 'live',
      presetOverride: explicitMode || 'auto',
    };
  const livingRuntime = createKilchbergLivingRuntime({
    clockOpts: initialClockOpts,
    initialTSec: fixedAnimTime !== null ? fixedAnimTime : 0,
  });
  const livingEngine = livingRuntime.engine;
  const kilchbergClock = livingRuntime.clock;
  const specRegistry = livingRuntime.specs;
  if (fixedAnimTime !== null) {
    kilchbergClock.setDeterministic(fixedAnimTime, explicitMode || 'day');
  }
  if (explicitSeason) {
    kilchbergClock.setSeasonOverride(explicitSeason);
  }
  let startYear = new Date().getFullYear();
  if (fixedAnimTime === null) {
    const rawDayParam = (urlParams.get('day') || '').trim().toLowerCase();
    if (rawDayParam) {
      const dayMap = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
      const dow = rawDayParam in dayMap ? dayMap[rawDayParam] : parseInt(rawDayParam, 10);
      if (Number.isInteger(dow) && dow >= 0 && dow <= 6) {
        kilchbergClock.setDayOfWeekOverride(dow);
      }
    }
    // date=YYYY-MM-DD opens the town on that day, at the present time unless time= says otherwise
    let dayShiftMin = 0;
    const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec((urlParams.get('date') || '').trim());
    if (dm) {
      const now = kilchbergClock.sample(Date.now(), 0);
      const wanted = Date.UTC(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]));
      const baseYear = Number.isFinite(now.year) ? now.year : new Date().getFullYear();
      dayShiftMin = Math.round((wanted - Date.UTC(baseYear, now.month - 1, now.dayOfMonth)) / 86400000) * 1440;
      startYear = Number(dm[1]);
      if (!urlParams.get('time')) kilchbergClock.setManualMinutes(now.hours * 60 + now.minutes + dayShiftMin);
    }
    const rawTimeParam = (urlParams.get('time') || '').trim();
    if (rawTimeParam) {
      const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(rawTimeParam);
      if (m) {
        const hh = Number(m[1]);
        const mm = Number(m[2]);
        const ss = m[3] ? Number(m[3]) : 0;
        if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59 && ss >= 0 && ss <= 59) {
          kilchbergClock.setManualMinutes(hh * 60 + mm + ss / 60 + dayShiftMin);
        }
      }
    }
  }
  if (fixedAnimTime !== null && livingEngine._ctx) {
    livingEngine._ctx.clock = kilchbergClock.sample(Date.now(), fixedAnimTime);
  }
  const initClockSnap = livingRuntime.getClockSnapshot(fixedAnimTime !== null ? fixedAnimTime : 0);
  const initWeatherSnap = weatherService.getSnapshot(initClockSnap);
  if (livingEngine._ctx) {
    livingEngine._ctx._weatherSource = weatherService;
    livingEngine._ctx.weather = initWeatherSnap;
    if (livingEngine._ctx.shared) {
      livingEngine._ctx.shared.weather = initWeatherSnap;
    }
  }
  let livingInitialized = false;
  let liveAnimSec = 0;

  let currentMode = fixedAnimTime !== null
    ? (explicitMode || 'day')
    : (explicitMode || initClockSnap.effectivePreset || 'day');
  let meta = null;
  let animData = null;

  let showAnimations = true;
  let showPins = false;
  let showLoupe = false;
  let wheelMode = 'zoom'; // 'zoom' | 'pan'
  let lastMouse = { x: 0, y: 0 };

  // HiDPI: the canvas backing store is `dpr` x its CSS size (capped at 2 for 60 fps pixel-art rendering).
  // All camera maths (scale, offsets, hit radii) run in backing-store ("device") pixels; the user-facing
  // zoom (readout, URL, debug, presets) is expressed in CSS pixels per world pixel = scale / dpr.
  const DPR_CAP = 2;
  let dpr = 1;
  let activeLandmarkId = null;
  let selectedEntity = null;
  let pointerDownFollow = null;

  // Frame telemetry & unified 60fps rAF state
  const renderStamps = [];
  const frameDurations = [];
  const MAX_FRAME_SAMPLES = 60;
  let lastFrameMs = 0;
  let lastWorkMs = 0;
  let lastSimMs = 0;
  const lastSeg = [0, 0, 0, 0, 0, 0];
  let lastTileStats = { visible: 0, loaded: 0, deferred: 0, level: 'overview' };
  let p95FrameMs = 0;
  let droppedFrames = 0;
  let rafId = 0;
  let lastRafTs = 0;
  let needsDraw = false;
  let lastTileLevel = 'overview';
  let lastTilesLoaded = 0;

  // Offscreen snapshot crossfade for Day / Sunset / Night transitions (bypassed on ?t=)
  let modeFadeCanvas = null;
  let modeFade = null; // { startMs, durationMs, ready }
  let modeSwitchGen = 0;
  let modeSwitchFrom = null;

  // Dirty-check caches to prevent per-frame DOM layout thrash
  let lastLodText = '';
  let lastZoomReadoutText = '';
  let lastScaleBarPx = -1;
  let lastScaleBarLabel = '';
  let lastMinimapKey = '';
  let lastClockHudKey = '';
  let lastReplaceStateMs = 0;
  let lastSmoothScale = null;
  let lastPanMoveMs = 0;

  function safeReplaceState(url) {
    const now = performance.now();
    if (now - lastReplaceStateMs < 350) return;
    lastReplaceStateMs = now;
    try { window.history.replaceState(null, '', url); } catch (_) { /* sandboxed */ }
  }

  const pace = createPace(() => resizeViewport());

  function getDeviceRatio() {
    return Math.max(1, Math.min(DPR_CAP, window.devicePixelRatio || 1) * pace.share());
  }

  function getWorldSize() {
    const mf = tileManifests[currentMode];
    const mfW = mf && (mf.width || mf.full_width);
    const mfH = mf && (mf.height || mf.full_height);
    if (mfW && mfH) {
      return { width: mfW, height: mfH, tiled: true, mf };
    }
    const other = Object.values(tileManifests).find((m) => m && m.width && m.height);
    if (other) return { width: other.width, height: other.height, tiled: false, mf: null };     // this light's list is not here (yet): same map
    const ov = overviewImages[currentMode];
    if (ov) {
      return { width: ov.width, height: ov.height, tiled: false, mf: null };
    }
    return { width: 4462, height: 2146, tiled: false, mf: null };
  }

  const camCtrl = createCameraController({
    getViewportSize: () => ({ width: canvas.width || 1, height: canvas.height || 1 }),
    getWorldSize: () => getWorldSize(),
    getDpr: () => dpr,
    isDeterministic: () => fixedAnimTime !== null,
  });
  const camState = camCtrl.state;

  const tileMgr = createTileManager({
    assetVer: ASSET_VER,
    maxInflight: 8,
    unhurried: () => snowGlobe.running(),
    maxCached: MAX_CACHED_TILES,
    crossfadeMs: 120,
    composer: seasonComposer,
    onTileReady: () => scheduleDraw(),
  });

  function cssScale() {
    return camState.scale / dpr;
  }

  function scheduleDraw() {
    needsDraw = true;
    if (!rafId && !document.hidden) {
      rafId = requestAnimationFrame(frameTick);
    }
  }

  const overviewPromises = {};       // mode|look -> Promise
  const overviewLooks = {};          // mode -> look id of overviewImages[mode]
  const overviewMips = {};           // mode -> { src, canvas } half-size copy for wide views
  let overviewFade = null;           // { mode, prev, startMs } while a new season fades in

  function getOverviewMip(mode, img) {
    const have = overviewMips[mode];
    if (have && have.src === img) return have.canvas;
    const w = img.naturalWidth || img.width || 0;
    const h = img.naturalHeight || img.height || 0;
    if (w <= 4000) return img;
    const c = document.createElement('canvas');
    c.width = w >> 1;
    c.height = h >> 1;
    const g = c.getContext('2d');
    if (!g) return img;
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    overviewMips[mode] = { src: img, canvas: c };
    return c;
  }

  async function fetchOverview(mode, forLook) {
    const urls = forLook.sets.map((set) => `assets/diorama_${setName(mode, set)}.webp?v=${ASSET_VER}`);
    const blobs = await Promise.all(urls.map((url) => fetch(url).then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.blob();
    })));
    if (forLook.plain === null) return seasonComposer.compose(overviewJob(forLook, mode, blobs), -1);
    return createImageBitmap(blobs[0]);
  }

  /** Overview picture of a light in the current look; keeps showing the previous one until the new one is ready. */
  function loadModeOverview(mode) {
    const forLook = look;
    if (overviewLooks[mode] === forLook.id) return Promise.resolve(overviewImages[mode]);
    const key = `${mode}|${forLook.id}`;
    if (overviewPromises[key]) return overviewPromises[key];
    const p = fetchOverview(mode, forLook)
      .then((bmp) => {
        if (look.id !== forLook.id && overviewImages[mode]) return overviewImages[mode];
        const prev = overviewImages[mode] || null;
        overviewImages[mode] = bmp;
        overviewLooks[mode] = forLook.id;
        if (prev && mode === currentMode && fixedAnimTime === null) overviewFade = { mode, prev, startMs: performance.now() };
        scheduleDraw();
        return bmp;
      })
      .catch(async () => {
        if (overviewImages[mode] || forLook.plain === '') return overviewImages[mode] || null;
        const res = await fetch(`assets/diorama_${mode}.webp?v=${ASSET_VER}`);      // a season that will not load: summer is better than nothing
        if (!res.ok) return null;
        overviewImages[mode] = await createImageBitmap(await res.blob());
        scheduleDraw();
        return overviewImages[mode];
      })
      .catch(() => null)
      .finally(() => { delete overviewPromises[key]; });
    overviewPromises[key] = p;
    return p;
  }

  // The snow globe (js/ui/snow_globe.js): shaking the phone, or the map with the finger or the mouse, makes it snow
  const snowGlobe = createSnowGlobe({ calm: !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) });
  let globeMs = 0, globeStyle = '';
  const shaken = createShake((strength) => {
    if (fixedAnimTime !== null || document.hidden || !livingInitialized || timelapseCtrl.isRunning()) return;
    snowGlobe.shake(strength, { w: canvas.width / dpr, h: canvas.height / dpr }); globeMs = 0;
    try { if (navigator.vibrate) navigator.vibrate(30); } catch { /* not allowed here */ }
    scheduleDraw();
  });
  if (fixedAnimTime === null) window.addEventListener('devicemotion', (e) => { const a = e.acceleration, b = e.accelerationIncludingGravity; if (a && a.x !== null) shaken.motion(a.x, a.y, a.z, performance.now()); else if (b && b.x !== null) shaken.motion(b.x, b.y, b.z, performance.now(), true); }, { passive: true });
  function drawSnowGlobe(nowMs, worldW, worldH) {
    if (!snowGlobe.running()) { if (globeStyle) canvas.style.transform = globeStyle = ''; return; }
    const cam = getCamState(), k = cam.scale / dpr, ox = cam.offsetX / dpr, oy = cam.offsetY / dpr, dt = globeMs ? Math.min(0.05, Math.max(0, (nowMs - globeMs) / 1000)) : 0.016; globeMs = nowMs;
    snowGlobe.step(dt, { ox, oy, k, w: canvas.width / dpr, h: canvas.height / dpr }, (x, y) => { const c = depthMgr.surfaceAt((x - ox) / k / worldW, (y - oy) / k / worldH); return c === 9 || c === 14 || c === 12; });
    snowGlobe.draw(ctx, dpr, currentMode); const next = snowGlobe.wobble(); if (next !== globeStyle) canvas.style.transform = globeStyle = next;
  }

  /** Follows the calendar and the weather: day of the year, snow on the ground, wet streets. */
  function syncLook(weatherSnap, clockSnap) {
    const next = resolveLook(resolveSeasonKey(weatherSnap, clockSnap), Math.max(weatherSnap ? weatherSnap.snowCover || 0 : 0, snowGlobe.cover()));
    if (next.id === look.id) return;
    look = next;
    tileMgr.setLook(look);
    if (overviewImages[currentMode]) loadModeOverview(currentMode);
    const bare = look.leaf < 0.5;
    if (livingInitialized) depthMgr.loadDepthMap(ASSET_VER, bare);
  }

  function seasonsReady() {
    return overviewLooks[currentMode] === look.id && tileMgr.getStats().stale === 0;
  }

  function loadTileManifest(mode) {
    if (mode in tileManifests) return Promise.resolve(tileManifests[mode]);
    return fetch(`assets/tiles/${mode}/manifest.json?v=${ASSET_VER}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) {
          if (!data.width && data.full_width) data.width = data.full_width;
          if (!data.height && data.full_height) data.height = data.full_height;
        }
        tileManifests[mode] = data;
        tileMgr.setManifest(mode, data);
        if (data && data.mpp && data.width && data.height) {
          const fidEl = document.getElementById('spec-fidelity');
          if (fidEl) fidEl.textContent = `${formatMppCm(data.mpp)} · ${data.width.toLocaleString()}×${data.height.toLocaleString()}`;
        }
        return data;
      })
      .catch(() => {
        tileManifests[mode] = null;
        tileMgr.setManifest(mode, null);
        return null;
      });
  }

  function clampOffsets() {
    return camCtrl.clampOffsets();
  }

  let cachedViewportRect = null;
  let cachedMinimapRect = null;
  function getViewportRect() {
    if (!cachedViewportRect) cachedViewportRect = viewport.getBoundingClientRect();
    return cachedViewportRect;
  }
  function getMinimapRect() {
    if (!cachedMinimapRect && minimapCanvas) cachedMinimapRect = minimapCanvas.getBoundingClientRect();
    return cachedMinimapRect || minimapCanvas.getBoundingClientRect();
  }

  function resizeViewport(skipDraw = false) {
    const rect = viewport.getBoundingClientRect();
    cachedViewportRect = rect;
    if (rect.width < 2 || rect.height < 2) return;
    const nd = getDeviceRatio();
    const newW = Math.max(1, Math.round(rect.width * nd));
    const newH = Math.max(1, Math.round(rect.height * nd));
    const sizeChanged = canvas.width !== newW || canvas.height !== newH || nd !== dpr;
    if (sizeChanged) {
      // Keep the world point under the viewport centre (and the CSS zoom) stable across resizes / DPR changes.
      const { width, height } = getWorldSize();
      const prevW = canvas.width;
      const prevH = canvas.height;
      const haveCam = camState.scale > 0 && width > 0 && prevW > 300;
      const cwx = haveCam ? (prevW * 0.5 - camState.offsetX) / camState.scale : 0;
      const cwy = haveCam ? (prevH * 0.5 - camState.offsetY) / camState.scale : 0;
      camState.scale = camState.scale * nd / dpr;
      camState.targetScale = camState.targetScale * nd / dpr;
      dpr = nd;
      canvas.width = newW;
      canvas.height = newH;
      if (haveCam) {
        camState.scale = clampScale(camState.scale);
        camState.targetScale = clampScale(camState.targetScale);
        camState.offsetX = newW * 0.5 - cwx * camState.scale;
        camState.offsetY = newH * 0.5 - cwy * camState.scale;
        clampOffsets();
      }
      updateZoomReadout();
    }
    const tb = document.getElementById('topbar');
    if (tb) document.documentElement.style.setProperty('--topbar-h', `${Math.round(tb.getBoundingClientRect().height)}px`);
    sizeMinimap();
    if (minimapCanvas) cachedMinimapRect = minimapCanvas.getBoundingClientRect();
    if (skipDraw !== true) draw();
  }

  function getCenterUV() {
    const { width, height } = getWorldSize();
    const u = (width > 0 && camState.scale > 0) ? (canvas.width * 0.5 - camState.offsetX) / (width * camState.scale) : 0.5;
    const v = (height > 0 && camState.scale > 0) ? (canvas.height * 0.5 - camState.offsetY) / (height * camState.scale) : 0.5;
    return { u, v };
  }

  function clampScale(sc) {
    return camCtrl.clampScale(sc);
  }

  function animateCamera(targetScale, cu, cv, ms, keepCentre = false) {
    camCtrl.flyTo(cu, cv, targetScale, { ms, keepCentre, instant: !(ms > 0) });
    updateZoomReadout();
    scheduleDraw();
  }

  function pendingScale() {
    return camCtrl.getTargetScale();
  }

  function zoomPreset(cssZoom) {
    if (followTarget) {
      animateCamera(clampScale(cssZoom * dpr), getCenterUV().u, getCenterUV().v, 340, true);
      return;
    }
    const c = getCenterUV();
    camCtrl.flyTo(c.u, c.v, cssZoom * dpr, { ms: 340, keepCentre: true, noArc: true });
    updateZoomReadout();
    scheduleDraw();
  }

  function zoomStep(factor) {
    const c = getCenterUV();
    camCtrl.flyTo(c.u, c.v, pendingScale() * factor, { ms: followTarget ? 0 : 240, keepCentre: true, noArc: true });
    updateZoomReadout();
    scheduleDraw();
  }

  function fitToScreen(animate = true) {
    if (followTarget) setFollowMode(null);
    const { width, height } = getWorldSize();
    if (!width || !height) return;
    const pad = 20 * dpr;
    const sx = (canvas.width - pad * 2) / width;
    const sy = (canvas.height - pad * 2) / height;
    const target = Math.min(sx, sy);
    if (animate && canvas.width > 300) {
      camCtrl.flyTo(0.5, 0.5, target, { ms: 340, noArc: true });
      updateZoomReadout();
      scheduleDraw();
      return;
    }
    camCtrl.setView(0.5, 0.5, target, { unclamped: true, skipClamp: true });
    updateZoomReadout();
    scheduleDraw();
  }

  function zoomAt(factor, cx, cy, exactScale = null) {
    const { width, height } = getWorldSize();
    if (!width || !height) return;
    camCtrl.cancelMotion();
    const prevScale = camState.scale;
    camState.scale = exactScale !== null
      ? clampScale(exactScale * dpr)
      : clampScale(camState.scale * factor);
    camState.targetScale = camState.scale;

    const wx = (cx - camState.offsetX) / prevScale;
    const wy = (cy - camState.offsetY) / prevScale;
    camState.offsetX = cx - wx * camState.scale;
    camState.offsetY = cy - wy * camState.scale;
    clampOffsets();
    updateZoomReadout();
    scheduleDraw();
  }

  function panBy(dx, dy) {
    if (followTarget) setFollowMode(null);
    camCtrl.panBy(dx, dy);
    scheduleDraw();
  }

  function updateZoomReadout() {
    const el = document.getElementById('zoom-readout');
    if (el) {
      const cs = cssScale();
      let txt;
      if (cs >= 0.98) {
        txt = `${Math.abs(cs - Math.round(cs)) < 0.02 ? Math.round(cs) : cs.toFixed(1)}×`;
      } else {
        txt = `${Math.round(cs * 100)}%`;
      }
      if (txt !== lastZoomReadoutText) {
        lastZoomReadoutText = txt;
        el.textContent = txt;
      }
    }
    updateScaleBar();
  }

  // Dynamic metric scale bar (nice 1-2-5 lengths, 64–150 CSS px wide) from the true ground resolution.
  function updateScaleBar() {
    const bar = document.getElementById('scale-bar-line');
    const label = document.getElementById('scale-bar-label');
    if (!bar || !label) return;
    const mf = tileManifests[currentMode];
    const world = getWorldSize();
    const fallbackW = (meta && meta.canvas_width) || (animData && animData.canvas_width) || 28024;
    const fallbackMpp = (meta && meta.camera && meta.camera.mpp) || (animData && animData.mpp) || 0.11;
    const mpp = (mf && mf.mpp ? mf.mpp : fallbackMpp) * (mf && mf.width ? 1 : fallbackW / Math.max(1, world.width));
    const metresPerCssPx = mpp / Math.max(1e-6, cssScale());
    const minM = metresPerCssPx * 64;
    const pow = Math.pow(10, Math.floor(Math.log10(minM)));
    let nice = pow;
    for (const m of [1, 2, 5, 10]) {
      if (m * pow >= minM) { nice = m * pow; break; }
    }
    const px = Math.round(nice / metresPerCssPx);
    const lbl = nice >= 1000 ? `${nice / 1000} km` : `${nice} m`;
    if (px !== lastScaleBarPx) {
      lastScaleBarPx = px;
      bar.style.width = `${px}px`;
    }
    if (lbl !== lastScaleBarLabel) {
      lastScaleBarLabel = lbl;
      label.textContent = lbl;
    }
  }

  // --- the kept ground (render/ground.js): backdrop, overview, tiles and towns in one canvas ---------------------------
  let groundExtras = [];           // what scenes paint on the ground (engine.getGrounds)
  let groundView = null;           // the tile view of the frame being drawn
  let groundOv = null;             // the overview the kept ground was painted from, and how many there were before
  let groundOvNo = 0;
  let lastDrawnScale = 0;
  let lastZoom = { grown: 0, ms: -1e9 };
  let wholePixels = false;         // this frame moves by whole pixels, everything on the ground with it

  /** Paints the part of the overview inside `rect`; it fills (x, y, w, h). */
  function paintOverview(g, mode, img, x, y, w, h, rect, quick = false) {
    const src = w <= 3700 ? getOverviewMip(mode, img) : img;
    const srcW = src.naturalWidth || src.width || 1;
    const srcH = src.naturalHeight || src.height || 1;
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = quick ? 'low' : (w < srcW * 0.72 ? 'high' : 'medium');
    const x0 = Math.max(rect.x0, x);
    const y0 = Math.max(rect.y0, y);
    const x1 = Math.min(rect.x1, x + w);
    const y1 = Math.min(rect.y1, y + h);
    if (x1 <= x0 || y1 <= y0 || w <= 0 || h <= 0) return;
    g.drawImage(src, ((x0 - x) / w) * srcW, ((y0 - y) / h) * srcH, ((x1 - x0) / w) * srcW, ((y1 - y0) / h) * srcH, x0, y0, x1 - x0, y1 - y0);
  }

  const ground = createGround({
    paint(g, scale, ox, oy, rect, quick) {
      const v = { ...groundView, scale, lodScale: groundView.scale, quick };
      const under = tileMgr.underPart(v, currentMode, ox, oy, rect);
      if (under > 0) {
        g.fillStyle = MODE_BACKDROPS[currentMode] || '#141c2b';
        g.fillRect(rect.x0, rect.y0, rect.x1 - rect.x0, rect.y1 - rect.y0);
      }
      if (under > 1 && v.overview) {
        // some pixels more than the part, so that its rim is not blended differently
        const wide = { x0: rect.x0 - 16, y0: rect.y0 - 16, x1: rect.x1 + 16, y1: rect.y1 + 16 };
        paintOverview(g, currentMode, v.overview, ox, oy, v.worldW * v.scale, v.worldH * v.scale, wide, quick);
      }
      tileMgr.paintPart(g, v, currentMode, ox, oy, rect);
      surroundingsRenderer.paintPart(g, v.scale, ox, oy, rect, quick);
      for (const q of groundExtras) q.paint(g, v.scale, ox, oy, rect);
    },
    changed(scale, ox, oy, rect, fresh) {
      const v = { ...groundView, scale, lodScale: groundView.scale };
      return tileMgr.changedParts(v, currentMode, ox, oy, rect, fresh)
        .concat(surroundingsRenderer.changedParts(scale, ox, oy, rect, fresh));
    },
  });

  function draw(nowMs = performance.now(), simTimeSec = null, frameClockSnap = null, frameWeatherSnap = null) {
    const drawT0 = performance.now();
    needsDraw = false;

    // While awaiting the next mode's overview/manifest, hold the previous mode's
    // snapshot at full opacity so rapid mode switches never flash a solid backdrop.
    if (modeFade && !modeFade.ready && modeFadeCanvas) {
      ctx.fillStyle = MODE_BACKDROPS[currentMode] || '#141c2b';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(modeFadeCanvas, 0, 0, canvas.width, canvas.height);
      return false;
    }

    const ov = overviewImages[currentMode];
    const { width, height, tiled, mf } = getWorldSize();
    if (!ov && !tiled) {
      ctx.fillStyle = MODE_BACKDROPS[currentMode] || '#141c2b';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (modeFade && modeFadeCanvas) {
        ctx.drawImage(modeFadeCanvas, 0, 0, canvas.width, canvas.height);
      }
      return false;
    }

    const moving = camCtrl.isMoving();
    const scale = camState.scale;
    const offsetX = camState.offsetX;
    const offsetY = camState.offsetY;
    const snapInt = !moving && scale >= 0.95 && Math.abs(scale - Math.round(scale)) < 0.02;

    const destX = snapInt ? Math.round(offsetX) : offsetX;
    const destY = snapInt ? Math.round(offsetY) : offsetY;
    const destW = snapInt ? Math.round(width * scale) : (width * scale);
    const destH = snapInt ? Math.round(height * scale) : (height * scale);

    const animSec = simTimeSec !== null ? simTimeSec : getAnimTimeSec();
    const clockSnap = frameClockSnap || livingRuntime.getClockSnapshot(animSec);
    const weatherSnap = frameWeatherSnap || weatherService.getSnapshot(clockSnap);
    if (livingEngine._ctx) {
      livingEngine._ctx.clock = clockSnap;
      livingEngine._ctx.weather = weatherSnap;
      if (livingEngine._ctx.shared) livingEngine._ctx.shared.weather = weatherSnap;
    }

    syncLook(weatherSnap, clockSnap);

    const speedPxPerSec = Math.hypot(camState.vx, camState.vy);
    const curCssZoom = scale / dpr;
    if (moving && fixedAnimTime === null) lastPanMoveMs = nowMs;
    const settleElapsed = (fixedAnimTime === null && lastPanMoveMs > 0) ? (nowMs - lastPanMoveMs) : 9999;
    const smoothSettleAlpha = moving ? 1 : (settleElapsed < 160 ? (1 - settleElapsed / 160) : 0);
    const wantSmoothCanvas = curCssZoom < 0.96 || smoothSettleAlpha > 0.01;
    if (wantSmoothCanvas !== lastSmoothScale) {
      lastSmoothScale = wantSmoothCanvas;
      canvas.classList.toggle('smooth-scale', wantSmoothCanvas);
    }
    // Wide views show the overview; tiles take over before it would have to be enlarged noticeably
    const rawOvW = ov ? (ov.naturalWidth || ov.width || 0) : 0;
    const ovThreshold = rawOvW > 0 ? Math.max(rawOvW * 1.2, 6400) : 0;
    let seasonFading = false;
    const tileView = {
      width: canvas.width,
      height: canvas.height,
      offsetX,
      offsetY,
      scale,
      dpr,
      ovThreshold,
      targetScale: camCtrl.getTargetScale(),
      worldW: width,
      worldH: height,
      overview: ov,
      moving,
      speedPxPerSec,
      vx: camState.vx,
      vy: camState.vy,
      fixedAnimTime,
      nowMs,
      smoothSettleAlpha,
    };

    const isTwilightBlend = !!(
      timelapseCtrl.isRunning()
      && activeTimelapseTwilight.blendAlpha > 0.01
      && activeTimelapseTwilight.secondaryMode
      && activeTimelapseTwilight.secondaryMode !== currentMode
      && overviewImages[activeTimelapseTwilight.secondaryMode]
    );

    if (overviewFade && (overviewFade.mode !== currentMode || nowMs - overviewFade.startMs >= 420)) overviewFade = null;
    // The ground comes from one kept canvas. Frozen pictures are always painted afresh.
    const keepGround = fixedAnimTime === null && !overviewFade && !isTwilightBlend && !timelapseCtrl.isRunning();
    if (scale !== lastDrawnScale) {
      const grown = lastDrawnScale > 0 ? scale / lastDrawnScale : 0;
      lastZoom = { grown, ms: grown > 0.8 && grown < 1.25 ? nowMs : -1e9 };      // a jump is no zoom
      lastDrawnScale = scale;
    }
    const zooming = nowMs - lastZoom.ms < 110;                        // fingers pause between two moves: still the same zoom
    wholePixels = keepGround && !zooming && !followTarget && !filming;            // following something slow by whole pixels would make it tremble
    if (ov !== groundOv) {
      groundOv = ov;
      groundOvNo++;
    }

    // Skip the backdrop and the overview when opaque tiles cover the whole view
    const vpCovered = keepGround || (!isTwilightBlend && tileMgr.isViewportCovered(tileView, currentMode));

    if (!vpCovered) {
      ctx.fillStyle = MODE_BACKDROPS[currentMode] || '#141c2b';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // 1. Overview underneath, so that nothing is ever blank; frozen pictures always have it
      if (ov && (fixedAnimTime !== null || overviewFade || isTwilightBlend || !tileMgr.isWorldCovered(tileView, currentMode))) {
        ctx.imageSmoothingEnabled = true;
        const all = { x0: 0, y0: 0, x1: canvas.width, y1: canvas.height };
        const fade = overviewFade && overviewFade.mode === currentMode ? Math.min(1, (nowMs - overviewFade.startMs) / 420) : 1;
        if (fade < 1) {
          const { prev } = overviewFade;
          ctx.drawImage(prev, destX, destY, destW, destH);
          ctx.globalAlpha = fade;
          paintOverview(ctx, currentMode, ov, destX, destY, destW, destH, all);
          ctx.globalAlpha = 1;
          seasonFading = true;
        } else {
          paintOverview(ctx, currentMode, ov, destX, destY, destW, destH, all);
        }
      }
    }

    // 2. Tiles
    const segT0 = performance.now();
    const tileRes = tileMgr.drawTiles(ctx, tileView, { mode: currentMode, planOnly: keepGround });

    // 2t. Continuous dual-mode twilight crossfade pass during directed 24h timelapse
    if (isTwilightBlend) {
      const secMode = activeTimelapseTwilight.secondaryMode;
      const secOv = overviewImages[secMode];
      const secAlpha = Math.max(0, Math.min(1, activeTimelapseTwilight.blendAlpha));
      const secTileView = { ...tileView, overview: secOv };
      const secCovered = tileMgr.isViewportCovered(secTileView, secMode);
      const prevAlpha = ctx.globalAlpha;
      ctx.globalAlpha = prevAlpha * secAlpha;
      if (secCovered) {
        tileMgr.drawTiles(ctx, secTileView, { mode: secMode, preserveVisibleKeys: true, cacheOnly: true });
      } else if (secOv) {
        ctx.drawImage(destW <= 3700 ? getOverviewMip(secMode, secOv) : secOv, destX, destY, destW, destH);
      }
      ctx.globalAlpha = prevAlpha;
    }
    const segT1 = performance.now();

    // 2b. Quietly preload the entire map (nearby decoded tiles + all compressed WebP blobs) during browser idle
    if (
      fixedAnimTime === null &&
      !moving &&
      !timelapseCtrl.isRunning() &&
      livingInitialized &&
      !tileRes.crossfading &&
      (!tileRes.needTiles || tileRes.tilesLoaded >= tileRes.tilesVisible) &&
      nowMs >= 1500 &&
      !tileMgr._idleWarmScheduled &&
      (nowMs - (tileMgr._lastIdleWarmMs || 0)) >= 120
    ) {
      tileMgr._idleWarmScheduled = true;
      const runIdleWarm = (deadline) => {
        tileMgr._idleWarmScheduled = false;
        if (moving || fixedAnimTime !== null || timelapseCtrl.isRunning()) return;
        tileMgr._lastIdleWarmMs = performance.now();
        // Prepare the surroundings just outside the view
        if (typeof surroundingsRenderer.idleBuild === 'function') {
          const idleMs = deadline && typeof deadline.timeRemaining === 'function' ? deadline.timeRemaining() - 1 : 4;
          if (idleMs > 1) surroundingsRenderer.idleBuild(Math.min(10, idleMs));
        }
        tileMgr.warmIdleTiles(tileView, { mode: currentMode, maxEnqueue: 3, maxBlobFetch: 4 });
      };
      if (typeof requestIdleCallback === 'function') {
        requestIdleCallback(runIdleWarm, { timeout: 600 });
      } else {
        setTimeout(() => runIdleWarm(null), 50);
      }
    }

    lastTileLevel = tileRes.tileLevel;
    lastTilesLoaded = tileRes.tilesLoaded;
    lastTileStats.visible = tileRes.tilesVisible;
    lastTileStats.loaded = tileRes.tilesLoaded;
    lastTileStats.deferred = tileRes.tilesDeferred || 0;
    lastTileStats.level = tileRes.tileLevel;

    if (lodStatusEl) {
      let nextLodText;
      if (tileRes.needTiles) {
        const mppStr = tileRes.activeMpp ? formatMppCm(tileRes.activeMpp) : 'HD';
        nextLodText = tileRes.tilesLoaded < tileRes.tilesVisible
          ? `Streaming ${mppStr} HD Tiles (${tileRes.tilesLoaded}/${tileRes.tilesVisible})…`
          : `Ultra-HD ${mppStr} Pixel Art Active (${scale >= 1 ? scale.toFixed(1) + '×' : Math.round(scale * 100) + '%'})`;
      } else {
        nextLodText = 'Drag / Arrows to Pan · Scroll / Pinch to Zoom Close';
      }
      if (nextLodText !== lastLodText) {
        lastLodText = nextLodText;
        lodStatusEl.textContent = nextLodText;
      }
    }

    const segT2 = performance.now();
    // 4. The neighbouring towns, with the outline of the model cut out
    if (ov && !surroundingsBuiltModes.has(currentMode) && surroundingsRenderer.isMaskReady()) {
      surroundingsRenderer.buildForMode(currentMode, look);
      surroundingsBuiltModes.add(currentMode);
    }
    surroundingsRenderer.draw(ctx, getCamState(), canvas.width, canvas.height, width, height, currentMode, look, {
      syncBuild: fixedAnimTime !== null,
      planOnly: keepGround,
      deferBuild: fixedAnimTime === null && (moving || smoothSettleAlpha > 0.01 || timelapseCtrl.isRunning()),
    });
    if (isTwilightBlend && surroundingsBuiltModes.has(activeTimelapseTwilight.secondaryMode)) {
      const prevAlpha = ctx.globalAlpha;
      ctx.globalAlpha = prevAlpha * Math.max(0, Math.min(1, activeTimelapseTwilight.blendAlpha));
      surroundingsRenderer.draw(ctx, getCamState(), canvas.width, canvas.height, width, height, activeTimelapseTwilight.secondaryMode, look, {
        second: true,
        deferBuild: true,
      });
      ctx.globalAlpha = prevAlpha;
    }
    let groundComing = false;
    if (livingEngine._ctx) livingEngine._ctx.groundKept = keepGround;
    const hidden = filmCovers();                                        // between two shots the lens covers everything
    if (keepGround && !hidden) {
      groundView = zooming ? { ...tileView, atOnce: true } : tileView;
      groundExtras = livingEngine.getGrounds();
      const cam = getCamState();
      const what = `${tileMgr.levelAt(tileView, currentMode, scale)}|${surroundingsRenderer.getShown()}|${groundExtras.map((q) => q.key).join()}`;      // these may follow a moment later
      const where = `${currentMode}|${look.id}|${groundOvNo}|${width}|${height}`;                               // these may not
      if (zooming) ground.zoom(ctx, canvas.width, canvas.height, cam.offsetX, cam.offsetY, scale, what, where, lastZoom.grown);
      else groundComing = ground.show(ctx, canvas.width, canvas.height, cam.offsetX, cam.offsetY, scale, what, where);
      surroundingsRenderer.paintNames(ctx, cam, canvas.width, canvas.height);
    }
    const pendingSurroundings = fixedAnimTime === null && surroundingsRenderer.getPendingCollarChunks() > 0;

    const segT3 = performance.now();
    // 5. Draw Living Engine (18 plugins across 8 layers)
    if (animData) {
      // If draw() was called synchronously outside frameTick (e.g. boot/resize), ensure sim is up to date
      if (simTimeSec === null && livingInitialized) {
        livingEngine.update(animSec, 0.016, currentMode, clockSnap, weatherSnap);
      }
      if (showAnimations && !hidden) {
        drawAnimations(width, height, animSec, clockSnap, weatherSnap);
      }
    }

    const segT4 = performance.now();
    drawSnowGlobe(nowMs, width, height);
    drawLens();
    drawSelectionMarker(width, height);

    // Smooth 220 ms preset crossfade overlay (bypassed when fixedAnimTime !== null)
    let modeFading = false;
    if (modeFade && modeFade.ready && modeFadeCanvas && fixedAnimTime === null) {
      const t = (nowMs - modeFade.startMs) / modeFade.durationMs;
      if (t < 1.0) {
        const prevAlpha = ctx.globalAlpha;
        ctx.globalAlpha = Math.max(0, 1.0 - t);
        ctx.drawImage(modeFadeCanvas, 0, 0, canvas.width, canvas.height);
        ctx.globalAlpha = prevAlpha;
        modeFading = true;
      } else {
        modeFade = null;
      }
    }

    updatePins(width, height);
    drawMinimap(ov, width, height);
    if (showLoupe) drawLoupe(ov, width, height, tiled, mf);

    if (livingInitialized && fixedAnimTime === null) {
      // Dismiss once the first visible tile pass is drawn over the overview; full
      // inflight==0 settling could keep the loader up for >5 s over a finished scene.
      const firstPass = tileRes.tilesVisible > 0 && tileRes.tilesLoaded >= Math.ceil(tileRes.tilesVisible * 0.5);
      const tilesSettled = !tileRes.needTiles || firstPass || (tileRes.tilesLoaded >= tileRes.tilesVisible && tileMgr.getStats().inflight === 0);
      if (tilesSettled) {
        bootLoader.completeMilestone('tiles', 'Kilchberg Ready');
      }
    }

    const nowStamp = performance.now();
    lastSeg[0] = segT0 - drawT0; lastSeg[1] = segT1 - segT0; lastSeg[2] = segT2 - segT1; lastSeg[3] = segT3 - segT2; lastSeg[4] = segT4 - segT3; lastSeg[5] = nowStamp - segT4;
    renderStamps.push(nowStamp);
    while (renderStamps.length && nowStamp - renderStamps[0] > 1000) renderStamps.shift();

    return tileRes.crossfading || modeFading || pendingSurroundings || smoothSettleAlpha > 0.01 || seasonFading
      || groundComing || (zooming && keepGround);                                     // the picture at exactly this scale is still to come
  }

  /** Teal: a ring around what was tapped, and an arrow above whoever the camera follows, so that nobody is lost in a crowd or behind a tree. */
  function drawSelectionMarker(worldW, worldH) {
    if (!showAnimations || !livingInitialized || (!selectedEntity && !followTarget)) return;
    let at = null, high = 0;
    if (followTarget && followSeen && !followLost) { at = followSeen; high = livingEngine.heightOf(selectedEntity && !selectedEntity.who ? selectedEntity : { kind: followTarget.startsWith('citizen:') ? 'citizen' : followTarget }); }
    else if (!followTarget && selectedEntity) {
      const who = selectedEntity.who || selectedEntity.citizenId, T = theTown(), p = who && T ? T.citizenSim.whereIs(who) : null;
      at = who ? p && { wx: p.u * worldW, wy: p.v * worldH } : livingEngine.find(selectedEntity.id, selectedEntity) || selectedEntity;
    }
    if (!at || !Number.isFinite(at.wx) || !Number.isFinite(at.wy)) return;
    const cam = getCamState(), sx = cam.offsetX + at.wx * cam.scale, sy = cam.offsetY + at.wy * cam.scale;
    if (sx < -24 || sx > canvas.width + 24 || sy < -24 || sy > canvas.height + 90) return;
    const shape = high ? (() => { const y = sy - high * cam.scale - 5 * dpr, w = 6 * dpr, h = 6.5 * dpr; return [[sx - w, y - h], [sx + w, y - h], [sx, y]]; })() : (() => { const r = 6.5 * dpr; return [[sx, sy - r], [sx + r * 1.5, sy], [sx, sy + r], [sx - r * 1.5, sy]]; })();
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.beginPath(); shape.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath();
    ctx.lineWidth = 3 * dpr; ctx.strokeStyle = '#0d1420'; ctx.stroke();
    if (high) { ctx.fillStyle = '#5fd6de'; ctx.fill(); } else { ctx.lineWidth = 1.2 * dpr; ctx.strokeStyle = '#48b8c0'; ctx.stroke(); }
    ctx.restore();
  }

  let pinFontsHooked = false;
  let lastPinsKey = '';
  function updatePins(worldW, worldH) {
    if (!pinsLayer) return;
    if (!meta || !showPins) {
      if (pinsLayer.children.length) pinsLayer.innerHTML = '';
      lastPinsKey = '';
      return;
    }
    const n = meta.landmarks.length;
    const scale = camState.scale;
    const offsetX = camState.offsetX;
    const offsetY = camState.offsetY;
    const pinsKey = `${n}|${activeLandmarkId || ''}|${canvas.width}|${canvas.height}|${dpr}|${Math.round(offsetX * 2)}|${Math.round(offsetY * 2)}|${scale.toFixed(5)}|${pinsLayer.children.length}`;
    if (pinsKey === lastPinsKey && pinsLayer.children.length === n) return;
    lastPinsKey = pinsKey;

    if (pinsLayer.children.length !== n) {
      pinsLayer.innerHTML = '';
      for (let idx = 0; idx < n; idx++) {
        const lm = meta.landmarks[idx];
        const btn = document.createElement('button');
        btn.className = 'lm-pin';
        btn.dataset.lmIdx = String(idx);
        btn.textContent = `${idx + 1}. ${lm.name.split('&')[0].trim()}`;
        pinsLayer.appendChild(btn);
      }
      // Single batched intrinsic measurement pass (zero per-frame layout thrash)
      for (let i = 0; i < pinsLayer.children.length; i++) {
        const btn = pinsLayer.children[i];
        if (btn.offsetWidth > 0 && btn.offsetHeight > 0) {
          btn._w = btn.offsetWidth;
          btn._h = btn.offsetHeight;
          btn._measured = true;
        } else {
          btn._w = Math.max(76, Math.ceil(btn.textContent.length * 7.2 + 18));
          btn._h = 24;
          btn._measured = false;
        }
      }
      if (!pinFontsHooked && document.fonts && document.fonts.ready) {
        pinFontsHooked = true;
        document.fonts.ready.then(() => {
          for (let i = 0; i < pinsLayer.children.length; i++) {
            pinsLayer.children[i]._measured = false;
          }
          lastPinsKey = '';
          scheduleDraw();
        });
      }
    }

    const cssW = canvas.width / dpr;
    const cssH = canvas.height / dpr;
    const declutter = cssScale() < 0.7;
    const coords = new Array(n);
    let activeIdx = -1;
    for (let idx = 0; idx < n; idx++) {
      const lm = meta.landmarks[idx];
      const pin = pinsLayer.children[idx];
      if (!pin._measured && pin.style.display === 'block' && pin.offsetWidth > 0 && pin.offsetHeight > 0) {
        pin._w = pin.offsetWidth;
        pin._h = pin.offsetHeight;
        pin._measured = true;
      }
      if (lm.id === activeLandmarkId) activeIdx = idx;
      const sx = (offsetX + lm.uv[0] * worldW * scale) / dpr;
      const sy = (offsetY + lm.uv[1] * worldH * scale) / dpr;
      const onScreen = !(sx < -100 || sx > cssW + 100 || sy < -40 || sy > cssH + 50);
      coords[idx] = { sx, sy, onScreen };
    }

    const hiddenByDeclutter = new Uint8Array(n);
    if (declutter) {
      const PAD_X = 6;
      const PAD_Y = 6;
      const order = [];
      if (activeIdx >= 0) order.push(activeIdx);
      for (let i = 0; i < n; i++) {
        if (i !== activeIdx) order.push(i);
      }
      const placed = [];
      for (let oi = 0; oi < order.length; oi++) {
        const idx = order[oi];
        const c = coords[idx];
        if (!c.onScreen) continue;
        const pin = pinsLayer.children[idx];
        const w = pin._w || 120;
        const h = pin._h || 24;
        const box = {
          left: c.sx - w * 0.5 - PAD_X,
          right: c.sx + w * 0.5 + PAD_X,
          top: c.sy - h - PAD_Y,
          bottom: c.sy + PAD_Y,
        };
        if (idx === activeIdx) {
          placed.push(box);
          continue;
        }
        let hit = false;
        for (let pi = 0; pi < placed.length; pi++) {
          const b = placed[pi];
          if (box.left < b.right && box.right > b.left && box.top < b.bottom && box.bottom > b.top) {
            hit = true;
            break;
          }
        }
        if (hit) hiddenByDeclutter[idx] = 1;
        else placed.push(box);
      }
    }

    for (let idx = 0; idx < n; idx++) {
      const pin = pinsLayer.children[idx];
      const lm = meta.landmarks[idx];
      const { sx, sy, onScreen } = coords[idx];
      const isDecluttered = declutter && hiddenByDeclutter[idx] === 1;
      const vis = onScreen && !isDecluttered;
      // Dirty-check & GPU-composited translate3d() positioning (zero Blink layout/paint thrash).
      const key = vis ? `${Math.round(sx * 2)}|${Math.round(sy * 2)}` : (isDecluttered ? 'decluttered' : 'hidden');
      if (pin._key !== key) {
        pin._key = key;
        if (vis) {
          pin.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
          if (pin.style.display !== 'block') pin.style.display = 'block';
        } else {
          if (pin.style.display !== 'none') pin.style.display = 'none';
        }
      }
      if (pin._decluttered !== isDecluttered) {
        pin._decluttered = isDecluttered;
        pin.classList.toggle('decluttered', isDecluttered);
      }
      const isActive = lm.id === activeLandmarkId;
      if (pin._active !== isActive) {
        pin._active = isActive;
        pin.classList.toggle('active', isActive);
      }
    }
  }

  // Minimap: cache the scaled overview once per mode/size; dirty-check camera so idle animation frames skip redraw.
  let minimapBase = null;
  function sizeMinimap() {
    if (!minimapCanvas) return;
    const rect = minimapCanvas.getBoundingClientRect();
    const cssW = rect.width || 220;
    const cssH = rect.height || 106;
    const w = Math.max(2, Math.round(cssW * dpr));
    const h = Math.max(2, Math.round(cssH * dpr));
    if (minimapCanvas.width !== w || minimapCanvas.height !== h) {
      minimapCanvas.width = w;
      minimapCanvas.height = h;
      minimapBase = null;
      lastMinimapKey = '';
    }
  }

  function drawMinimap(ov, worldW, worldH) {
    if (!minimapCtx || !ov) return;
    const mw = minimapCanvas.width;
    const mh = minimapCanvas.height;
    const scale = camState.scale;
    const offsetX = camState.offsetX;
    const offsetY = camState.offsetY;
    const mmKey = `${currentMode}|${mw}|${mh}|${Math.round(offsetX)}|${Math.round(offsetY)}|${scale.toFixed(5)}|${canvas.width}|${canvas.height}`;
    if (mmKey === lastMinimapKey && minimapBase && minimapBase.ov === ov) return;
    lastMinimapKey = mmKey;

    if (!minimapBase || minimapBase.mode !== currentMode || minimapBase.w !== mw || minimapBase.h !== mh || minimapBase.ov !== ov) {
      const off = document.createElement('canvas');
      off.width = mw;
      off.height = mh;
      const octx = off.getContext('2d');
      octx.fillStyle = '#101724';
      octx.fillRect(0, 0, mw, mh);
      octx.imageSmoothingEnabled = true;
      octx.imageSmoothingQuality = 'high';
      const mmSrc = getOverviewMip(currentMode, ov);
      octx.drawImage(mmSrc, 0, 0, mw, mh);
      minimapBase = { mode: currentMode, w: mw, h: mh, ov, canvas: off };
    }
    minimapCtx.drawImage(minimapBase.canvas, 0, 0);

    // Viewport indicator box
    const vx0 = (-offsetX / (worldW * scale)) * mw;
    const vy0 = (-offsetY / (worldH * scale)) * mh;
    const vw = (canvas.width / (worldW * scale)) * mw;
    const vh = (canvas.height / (worldH * scale)) * mh;

    minimapCtx.strokeStyle = '#e2b45b';
    minimapCtx.lineWidth = 1.6 * dpr;
    minimapCtx.strokeRect(
      Math.max(1, vx0),
      Math.max(1, vy0),
      Math.min(mw - 2, vw),
      Math.min(mh - 2, vh)
    );
  }

  function drawLoupe(ov, worldW, worldH, tiled, mf) {
    if (!loupeCanvas || !loupeCtx) return;
    const mag = 6;
    const lw = loupeCanvas.width;
    const lh = loupeCanvas.height;
    const scale = camState.scale;
    const offsetX = camState.offsetX;
    const offsetY = camState.offsetY;
    const srcSpan = Math.floor(lw / mag);
    const wxCenter = (lastMouse.x - offsetX) / scale;
    const wyCenter = (lastMouse.y - offsetY) / scale;
    const sx0 = Math.floor(wxCenter - srcSpan / 2);
    const sy0 = Math.floor(wyCenter - srcSpan / 2);

    loupeCtx.fillStyle = '#0f1520';
    loupeCtx.fillRect(0, 0, lw, lh);
    loupeCtx.imageSmoothingEnabled = false;

    if (tiled && mf) {
      const ts = mf.tileSize;
      const c0 = Math.max(0, Math.floor(sx0 / ts));
      const c1 = Math.min(mf.cols - 1, Math.floor((sx0 + srcSpan) / ts));
      const r0 = Math.max(0, Math.floor(sy0 / ts));
      const r1 = Math.min(mf.rows - 1, Math.floor((sy0 + srcSpan) / ts));
      let drewAll = true;
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const tImg = tileMgr.getTileImage(currentMode, 'l2', c, r, '');
          if (tImg) {
            const dx = (c * ts - sx0) * mag;
            const dy = (r * ts - sy0) * mag;
            const tw = tImg.width || tImg.naturalWidth || ts;
            const th = tImg.height || tImg.naturalHeight || ts;
            loupeCtx.drawImage(tImg, dx, dy, tw * mag, th * mag);
          } else {
            drewAll = false;
          }
        }
      }
      if (!drewAll && ov) {
        const rx = ov.width / worldW;
        const ry = ov.height / worldH;
        loupeCtx.drawImage(ov, sx0 * rx, sy0 * ry, srcSpan * rx, srcSpan * ry, 0, 0, lw, lh);
      }
    } else if (ov) {
      loupeCtx.drawImage(ov, sx0, sy0, srcSpan, srcSpan, 0, 0, lw, lh);
    }

    loupeCtx.strokeStyle = 'rgba(255,255,255,0.09)';
    loupeCtx.lineWidth = 1;
    for (let p = 0; p < lw; p += mag) {
      loupeCtx.beginPath();
      loupeCtx.moveTo(p, 0);
      loupeCtx.lineTo(p, lh);
      loupeCtx.stroke();
      loupeCtx.beginPath();
      loupeCtx.moveTo(0, p);
      loupeCtx.lineTo(lw, p);
      loupeCtx.stroke();
    }
    const lx = Math.min(canvas.width / dpr - lw - 16, Math.max(14, lastMouse.x / dpr + 22));
    const ly = Math.min(canvas.height / dpr - lh - 16, Math.max(14, lastMouse.y / dpr - lw * 0.5));
    loupeCanvas.style.transform = `translate3d(${lx.toFixed(1)}px, ${ly.toFixed(1)}px, 0)`;
  }

  function setActiveLandmark(id) {
    activeLandmarkId = id;
    document.querySelectorAll('#landmark-list .lm-item').forEach((el) => {
      const on = el.dataset.lmId === id;
      el.classList.toggle('active', on);
      if (on) el.setAttribute('aria-current', 'true');
      else el.removeAttribute('aria-current');
    });
  }

  function flyToLandmark(lm, targetZoom = null, instant = false) {
    if (followTarget) setFollowMode(null);
    const { width, height, tiled } = getWorldSize();
    if (!width || !height) return;
    // Zoom closely so individual windows, roof tiles, trees & boats are crisp (target is CSS px per world px)
    const zoomCss = targetZoom !== null ? Math.min(1.0, targetZoom) : 0.75;
    selectedEntity = null;
    setActiveLandmark(lm.id);
    animateCamera(zoomCss * dpr, lm.uv[0], lm.uv[1], instant ? 0 : 640);
    showInspector({
      title: lm.name,
      sub: lm.subtitle,
      specs: [
        ['Category', lm.category],
        ['LV95 Easting', `E ${Math.round(lm.e).toLocaleString('de-CH')}`],
        ['LV95 Northing', `N ${Math.round(lm.n).toLocaleString('de-CH')}`],
        ['Crest Elevation', `${lm.z.toFixed(1)} m a.s.l.`],
      ],
    });
    if (instant) draw();
  }

  function cycleLandmark(delta) {
    if (!meta || !Array.isArray(meta.landmarks) || meta.landmarks.length === 0) return;
    const len = meta.landmarks.length;
    const curIdx = activeLandmarkId ? meta.landmarks.findIndex((l) => l.id === activeLandmarkId) : -1;
    const nextIdx = curIdx < 0
      ? (delta > 0 ? 0 : len - 1)
      : (curIdx + delta + len) % len;
    flyToLandmark(meta.landmarks[nextIdx]);
  }

  let inspected = null;                                              // what was last clicked, landed on or followed
  function showInspector({ title, sub, specs }) {
    inspected = { title, sub, specs };
  }

  // The card about whoever was tapped (js/ui/card.js); its words come from the town.
  const theTown = () => (livingInitialized && livingEngine._ctx.shared.town) || null;
  const busById = (id) => { const T = theTown(); return T ? T.roads.all.find((v) => v.id === id && v.look.group === 'buses') : null; };
  const albumButton = document.getElementById('btn-album'), albumCount = document.getElementById('album-count');
  const album = createAlbum({
    storage: (() => { try { return window.localStorage; } catch { return null; } })(),
    onNew(f, n, of) {
      showToast(`New stamp: ${f.name} (${n} of ${of}). Read its story in the album.`, stampSvg(f.id));
      countStamps();
      if (albumButton) { albumButton.classList.remove('is-new'); void albumButton.offsetWidth; albumButton.classList.add('is-new'); }
    },
  });
  function countStamps() { if (albumCount) albumCount.textContent = `${album.count()}/${album.total}`; }
  countStamps();
  if (albumButton) albumButton.addEventListener('click', () => { if (lifeCard.view && lifeCard.view.kind === 'album') lifeCard.close(); else lifeCard.show({ kind: 'album', id: 'album' }); });
  /** The day in the diorama, for the album. */
  function dayText() { const q = livingRuntime.getClockSnapshot(getAnimTimeSec()); return `${q.dayOfMonth} ${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][q.month - 1]}, ${String(q.hours).padStart(2, '0')}:${String(q.minutes).padStart(2, '0')}`; }
  /** Once a second: what cannot be tapped counts when one is there while it happens. */
  if (fixedAnimTime === null) setInterval(() => {
    if (document.hidden || !livingInitialized || timelapseCtrl.isRunning() || film) return;      // what the cinema mode shows is not found
    const t = livingEngine._ctx.shared.easterEggsTelemetry;
    album.look({ eggs: (t && t.activeEggs && t.activeEggs.activeList) || [], close: cssScale() >= 0.35 }, performance.now() / 1000, dayText());
  }, 1000);
  /** To the day, the hour and the place where something of the album happens. */
  let meeting = 0;
  function travelTo(f) {
    const now = livingRuntime.getClockSnapshot(getAnimTimeSec());
    if (followTarget) setFollowMode(null);
    let shift = 0;
    if (f.date === 'full moon') { const n = Math.round(Date.UTC(now.year, now.month - 1, now.dayOfMonth) / 86400000); while (shift < 40 && Math.abs(fromFull(n + shift)) > 0.6) shift++; } else if (f.date) {
      const today = Date.UTC(now.year, now.month - 1, now.dayOfMonth), far = ([m, d]) => Math.abs(Date.UTC(now.year, m - 1, d) - today), [m, d, nth] = typeof f.date === 'function' ? f.date(now.year) : f.or && far(f.or) < far(f.date) ? f.or : f.date;
      const want = nth ? (() => { const first = new Date(Date.UTC(now.year, m - 1, 1)).getUTCDay(); return Date.UTC(now.year, m - 1, 1 + ((d - first + 7) % 7) + (nth - 1) * 7); })() : Date.UTC(now.year, m - 1, d);
      shift = Math.round((want - today) / 86400000);
    }
    if (f.time) { const [h, m, sec = 0] = f.time.split(':').map(Number); weatherService.setWeatherOverride(f.weather || (f.date ? 'sunny' : 'live')); kilchbergClock.setPresetOverride('auto'); kilchbergClock.setManualMinutes(h * 60 + m + sec / 60 + shift * 1440); syncClockMutation(true); }
    if (f.at) camCtrl.flyTo(f.at[0], f.at[1], f.at[2] * dpr, { ms: 900 });
    scheduleDraw();
    if (!f.meet) return;
    const mine = ++meeting, until = performance.now() + 20000;          // whoever moves about is looked for, and then followed
    const look = () => { if (mine !== meeting || followTarget || isSingleDragging) return; const x = livingEngine.find(f.meet); if (x) { const { width, height } = getWorldSize(), u = x.wx / width, v = x.wy / height; lifeCard.close(); selectEntity(x); if (!followTarget) glideTo(u, v); } else if (performance.now() < until) setTimeout(look, 300); };
    setTimeout(look, 1200);
  }

  const lifeCard = createCard({
    album,
    host: viewport,
    story: () => { const T = theTown(); return T ? T.story : null; },
    bus(id) {
      const T = theTown(), i = T && T.trafficSim.getBusInfo(id);
      if (!i) return null;
      const late = i.lateSec === null ? '' : i.lateSec < 60 ? 'On time' : `${Math.round(i.lateSec / 60)} min late`;
      return { kind: 'bus', id, title: `Bus ${i.line}${i.destination ? ` to ${i.destination}` : ''}`, sub: i.inService ? 'ZVV, by the real timetable' : 'Not in service', now: i.currentStop ? `At ${i.currentStop}` : i.nextStop ? `Next stop ${i.nextStop}` : '', aboard: T.story.aboard(busById(id)), facts: late ? [['Timetable', late]] : [] };
    },
    isFollowing: (kind, id) => (kind === 'bus' ? followTarget === 'bus' && followedBus === id : followTarget === (String(id).startsWith('ent:') ? id : `citizen:${id}`)),
    onFollow(kind, id, on) {
      if (!on) { setFollowMode(null); return; }
      if (kind === 'bus') { followBus(id); return; }
      if (String(id).startsWith('ent:')) { selectedEntity = { ...selectedEntity, id: id.slice(4) }; setFollowMode(id, { glide: true }); return; }
      selectedEntity = { id: `cit:${id}`, who: id }; setFollowMode(`citizen:${id}`, { glide: true });
    },
    onGoTo(kind, id) {
      if (kind === 'stamp') { lifeCard.close(); travelTo(album.get(id)); }
      else if (this.isFollowing(kind, id)) lifeCard.close();            // it is in the middle of the map already, and stays there
      else goToSubject(kind, id);
    },
    onChange(v) { if (!v) { selectedEntity = null; } scheduleDraw(); },
  });
  let followedBus = null;
  function followBus(id) { followedBus = id; theTown().trafficSim.followBus(id); setFollowMode('bus', { glide: true }); }
  /** Where in the window something should be so that the card does not cover it: the shift from the middle, in canvas pixels. */
  function beside() {
    if (!lifeCard.view) return { x: 0, y: 0 };
    const r = lifeCard.el.getBoundingClientRect(), p = viewport.getBoundingClientRect(), wide = r.width < p.width * 0.7;
    return wide ? { x: Math.min(r.width, p.width * 0.4) * 0.5 * dpr, y: 0 } : { x: 0, y: -Math.min(r.height, p.height * 0.7) * 0.5 * dpr };
  }
  function glideTo(u, v, ms = 640) {
    const { width, height } = getWorldSize(), scale = Math.max(pendingScale(), 0.6 * dpr), b = beside();
    camCtrl.flyTo(u - b.x / (width * scale), v - b.y / (height * scale), scale, { ms });
    updateZoomReadout();
    scheduleDraw();
  }
  function goToSubject(kind, id) {
    const T = theTown();
    if (!T) return;
    if (typeof followTarget === 'string') setFollowMode(null);
    selectedEntity = null;
    if (String(id).startsWith('ent:')) { const { width, height } = getWorldSize(), e = livingEngine.find(id.slice(4)); if (e) { selectedEntity = e; glideTo(e.wx / width, e.wy / height); } return; }
    if (kind === 'bus') { const v = busById(id), p = v && T.trafficSim.getBusTelemetry().find((q) => q.id === id); if (p) glideTo(p.u, p.v); return; }
    const d = T.citizenSim.getCitizenById(id);
    if (d) selectedEntity = { id: `cit:${id}`, who: id };
    if (d && d.seen) glideTo(d.u, d.v);
  }
  const MOVES = new Set(['car', 'cyclist', 'pedestrian', 'postal', 'mx5', 'own_cyclist', 'boat', 'train', 'wildlife', 'municipal_vehicle']);
  /** By which name the camera follows something, or null when it stays where it is. */
  function followKey(ent) {
    if (ent.citizenId) return `citizen:${ent.citizenId}`;
    if (ent.follow) return `citizen:${ent.follow}`;
    return ent.id && !ent.still && (ent.moves || MOVES.has(ent.kind)) ? `ent:${ent.id}` : null;
  }

  /** Something was tapped: a church tower rings, whatever moves is followed at once, and the card tells about it. */
  function selectEntity(ent) {
    if (fixedAnimTime === null) album.tapped(ent, dayText());
    if (ent.kind === 'tower') { ringBells(ent); return; }
    selectedEntity = ent;
    const T = theTown();
    if (ent.citizenId && T && T.life.byId.has(ent.citizenId)) lifeCard.show({ kind: 'person', id: ent.citizenId });
    else if (ent.kind === 'bus' && busById(ent.id)) lifeCard.show({ kind: 'bus', id: ent.id });
    else lifeCard.show({ kind: 'thing', id: ent.id || ent.title, title: ent.title, sub: ent.sub, specs: ent.specs, story: ent.story, live: ent.live || (followKey(ent) ? () => { const e = livingEngine.find(ent.id, followSeen); return e ? { title: e.title, sub: e.sub, specs: e.specs } : null; } : null), portrait: ent.portrait, follow: ent.follow || followKey(ent) });
    showInspector({
      title: ent.title,
      sub: ent.sub,
      specs: ent.specs,
    });
    const key = followKey(ent);
    if (ent.kind === 'bus' && busById(ent.id)) followBus(ent.id);
    else if (key) setFollowMode(key, { glide: true, at: ent });
    scheduleDraw();
  }

  /** The bells of a church, rung by hand. */
  function ringBells(tower) {
    const shared = livingEngine._ctx.shared, pulls = shared.bellPulls || (shared.bellPulls = {});
    pulls[tower.church] = { at: getAnimTimeSec(), no: ((pulls[tower.church] || {}).no || 0) + 1 };
    if (!audioEngine.isEnabled()) showToast('The bells are ringing. Switch the sound on to hear them.');
    scheduleDraw();
  }

  /** What lies under a finger now. */
  function under(e, wasFollowing) {
    if (!showAnimations || !livingInitialized) return null;
    return livingEngine.hitTest(e.clientX, e.clientY, viewport.getBoundingClientRect(), getCamState(), wasFollowing, e.pointerType === 'touch');
  }
  /** A tap: whoever was under the finger when it came down has walked on since, and is still the one that was meant. */
  function hitTestEntity(e, wasFollowing) {
    const best = (pressed && pressed.kind !== 'tower' && pressed) || under(e, wasFollowing) || pressed;
    if (!best) return false;
    selectEntity(livingEngine.find(best.id, best) || best);
    return true;
  }

  // ---------------------------------------------------------------------------
  // Unified Pointer Pan (with iOS Flick Inertia) + Multi-Touch Pinch + Minimap Drag
  // ---------------------------------------------------------------------------
  const activePointers = new Map();
  let gestureMovedDist = 0;                                          // how far from where it came down the finger has been, in points of the screen
  let tapSlop = 5, downAt = null, pressed = null;                    // so far it may slip and is still a tap; where it came down, and on what
  let downTarget = null;
  let isSingleDragging = false;
  let isPinching = false;
  let lastTouchTap = { t: 0, x: 0, y: 0 };

  viewport.addEventListener('contextmenu', (e) => e.preventDefault());
  // Prevent iOS Safari native multi-touch page zoom
  viewport.addEventListener('touchmove', (e) => {
    if (e.touches && e.touches.length > 1) e.preventDefault();
  }, { passive: false });

  viewport.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.viewport-ui') || e.target.closest('.exit-cinema-btn')) return;
    if (timelapseCtrl.isRunning()) {
      timelapseCtrl.stop({ returnToPresent: false });
      syncClockMutation(true);
    }
    if (activePointers.size === 0) {
      pointerDownFollow = followTarget;
      pressed = under(e, pointerDownFollow);
      downAt = { x: e.clientX, y: e.clientY };
      tapSlop = e.pointerType === 'touch' ? 12 : 5;
    }
    holdFilm();
    if (followTarget) setFollowMode(null);
    e.preventDefault();
    viewport.focus({ preventScroll: true });
    const nowMs = performance.now();
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointers.size === 1) {
      camCtrl.cancelMotion();
      gestureMovedDist = 0;
      downTarget = e.target;
      isSingleDragging = true;
      isPinching = false;
      camCtrl.beginDrag(e.clientX * dpr, e.clientY * dpr, nowMs);
      shaken.press(e.clientX);
    } else if (activePointers.size === 2) {
      shaken.release();
      isSingleDragging = false;
      isPinching = true;
      const pts = Array.from(activePointers.values());
      const rect = getViewportRect();
      const midX = ((pts[0].x + pts[1].x) * 0.5 - rect.left) * dpr;
      const midY = ((pts[0].y + pts[1].y) * 0.5 - rect.top) * dpr;
      camCtrl.beginPinch(midX, midY, nowMs);
    }
    try {
      viewport.setPointerCapture(e.pointerId);
    } catch (_) {}
  });

  viewport.addEventListener('pointermove', (e) => {
    const rect = getViewportRect();
    lastMouse = { x: (e.clientX - rect.left) * dpr, y: (e.clientY - rect.top) * dpr };

    if (!activePointers.has(e.pointerId)) {
      if (showLoupe) scheduleDraw();
      return;
    }
    e.preventDefault();

    if (activePointers.size === 1) {
      const prev = activePointers.get(e.pointerId);
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      prev.x = e.clientX;
      prev.y = e.clientY;
      gestureMovedDist = Math.max(gestureMovedDist, Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y));
      if (gestureMovedDist >= tapSlop) {
        viewport.classList.add('is-dragging');
      }
      if (isSingleDragging) {
        camCtrl.moveDrag(e.clientX * dpr, e.clientY * dpr, performance.now());
        shaken.drag(e.clientX, performance.now());
        scheduleDraw();
      } else {
        panBy(dx * dpr, dy * dpr);
      }
    } else if (activePointers.size >= 2) {
      const pts = Array.from(activePointers.entries());
      const [idA, pA] = pts[0];
      const [idB, pB] = pts[1];
      const prevMidX = (pA.x + pB.x) * 0.5;
      const prevMidY = (pA.y + pB.y) * 0.5;
      const prevDist = Math.max(8, Math.hypot(pB.x - pA.x, pB.y - pA.y));

      const cur = activePointers.get(e.pointerId);
      cur.x = e.clientX;
      cur.y = e.clientY;

      const qA = activePointers.get(idA);
      const qB = activePointers.get(idB);
      const newMidX = (qA.x + qB.x) * 0.5;
      const newMidY = (qA.y + qB.y) * 0.5;
      const newDist = Math.max(8, Math.hypot(qB.x - qA.x, qB.y - qA.y));

      gestureMovedDist = 99;
      viewport.classList.add('is-dragging');
      isPinching = true;
      camCtrl.pinchStep(
        (newMidX - prevMidX) * dpr,
        (newMidY - prevMidY) * dpr,
        newDist / prevDist,
        (newMidX - rect.left) * dpr,
        (newMidY - rect.top) * dpr,
        performance.now()
      );
      updateZoomReadout();
      scheduleDraw();
    }
  });

  function finishPointer(e) {
    if (!activePointers.has(e.pointerId)) return;
    activePointers.delete(e.pointerId);
    try {
      viewport.releasePointerCapture(e.pointerId);
    } catch (_) {}
    const nowMs = performance.now();
    if (activePointers.size === 1 && isPinching) {
      // Seamless 2->1 finger lift: hand off remaining finger to single-finger drag + inertia
      isPinching = false;
      isSingleDragging = true;
      const rem = activePointers.values().next().value;
      camCtrl.endPinch(nowMs, rem.x * dpr, rem.y * dpr);
      scheduleDraw();
      return;
    }
    if (activePointers.size === 0) {
      viewport.classList.remove('is-dragging');
      if (isPinching) {
        isPinching = false;
        camCtrl.endPinch(nowMs);
        if (pointerDownFollow) { camCtrl.cancelMotion(); setFollowMode(pointerDownFollow, { glide: true, keepZoom: true }); }      // two fingers only change how close one is
        scheduleDraw();
      } else if (isSingleDragging) {
        isSingleDragging = false;
        if (gestureMovedDist >= tapSlop) {
          camCtrl.endDrag(nowMs);
          scheduleDraw();
        } else {
          camCtrl.cancelMotion();
          scheduleDraw();
        }
      }
      if (gestureMovedDist < tapSlop && e.type !== 'pointercancel') {
        // Touch double-tap (<320ms, <36px): smooth 1.6x zoom-in at tap point
        if (e.pointerType === 'touch') {
          const dtTap = nowMs - lastTouchTap.t;
          const distTap = Math.hypot(e.clientX - lastTouchTap.x, e.clientY - lastTouchTap.y);
          if (dtTap > 0 && dtTap < 320 && distTap < 36) {
            lastTouchTap = { t: 0, x: 0, y: 0 };
            const { width, height } = getWorldSize();
            const rect = getViewportRect();
            const cu = ((e.clientX - rect.left) * dpr - camState.offsetX) / (width * camState.scale);
            const cv = ((e.clientY - rect.top) * dpr - camState.offsetY) / (height * camState.scale);
            if (pointerDownFollow) { setFollowMode(pointerDownFollow, { glide: true, keepZoom: true }); animateCamera(clampScale(pendingScale() * 1.6), getCenterUV().u, getCenterUV().v, 280, true); } else camCtrl.flyTo(Math.min(1, Math.max(0, cu)), Math.min(1, Math.max(0, cv)), pendingScale() * 1.6, { ms: 280, noArc: true });
            updateZoomReadout();
            scheduleDraw();
            downTarget = null;
            pointerDownFollow = null;
            return;
          }
          lastTouchTap = { t: nowMs, x: e.clientX, y: e.clientY };
        }
        const pinEl = downTarget && downTarget.closest ? downTarget.closest('.lm-pin') : null;
        if (pinEl && meta) {
          const idx = Number(pinEl.dataset.lmIdx);
          if (meta.landmarks[idx]) flyToLandmark(meta.landmarks[idx]);
        } else if (!hitTestEntity(e, pointerDownFollow)) {
          lifeCard.close();
        }
      }
      downTarget = null;
      pointerDownFollow = null;
    }
  }

  viewport.addEventListener('pointerup', finishPointer);
  viewport.addEventListener('pointercancel', finishPointer);

  // Safari macOS trackpad pinch gestures
  let lastSafariGestureScale = 1;
  viewport.addEventListener('gesturestart', (e) => {
    e.preventDefault();
    lastSafariGestureScale = e.scale || 1;
    const rect = getViewportRect();
    const cx = Number.isFinite(e.clientX) ? (e.clientX - rect.left) * dpr : canvas.width * 0.5;
    const cy = Number.isFinite(e.clientY) ? (e.clientY - rect.top) * dpr : canvas.height * 0.5;
    camCtrl.beginPinch(cx, cy, performance.now());
  }, { passive: false });
  viewport.addEventListener('gesturechange', (e) => {
    e.preventDefault();
    const nextScale = e.scale || 1;
    const factor = nextScale / Math.max(0.01, lastSafariGestureScale);
    lastSafariGestureScale = nextScale;
    const rect = getViewportRect();
    const cx = Number.isFinite(e.clientX) ? (e.clientX - rect.left) * dpr : canvas.width * 0.5;
    const cy = Number.isFinite(e.clientY) ? (e.clientY - rect.top) * dpr : canvas.height * 0.5;
    camCtrl.pinchStep(0, 0, factor, cx, cy, performance.now());
    updateZoomReadout();
    scheduleDraw();
  }, { passive: false });
  viewport.addEventListener('gestureend', (e) => {
    e.preventDefault();
    lastSafariGestureScale = 1;
    camCtrl.endPinch(performance.now());
    scheduleDraw();
  }, { passive: false });

  // Wheel / Trackpad: log-space smooth pinch-zoom, smooth scroll-zoom, or two-finger pan
  viewport.addEventListener('wheel', (e) => {
    e.preventDefault();
    holdFilm();
    const rect = getViewportRect();
    const cx = (e.clientX - rect.left) * dpr;
    const cy = (e.clientY - rect.top) * dpr;

    // Pinch-to-zoom on trackpad sets ctrlKey = true
    if (e.ctrlKey || e.metaKey) {
      camCtrl.wheelZoom(e.deltaY, e.deltaMode, true, cx, cy);
      updateZoomReadout();
      scheduleDraw();
      return;
    }

    const lineMult = e.deltaMode === 1 ? 16 : (e.deltaMode === 2 ? window.innerHeight : 1);
    const dx = e.deltaX * lineMult;
    const dy = e.deltaY * lineMult;

    // Pan when wheelMode === 'pan', Shift is held, or user swipes horizontally/diagonally on a trackpad
    const isTrackpad2DPan = Math.abs(dx) > 1.5 && Math.abs(dx) > Math.abs(dy) * 0.4;
    if (wheelMode === 'pan' || e.shiftKey || isTrackpad2DPan) {
      panBy(-dx * dpr, -dy * dpr);
    } else {
      camCtrl.wheelZoom(e.deltaY, e.deltaMode, false, cx, cy);
      updateZoomReadout();
      scheduleDraw();
    }
  }, { passive: false });

  // Interactive Minimap click & drag to pan anywhere immediately!
  let minimapDragging = false;
  function panFromMinimap(clientX, clientY) {
    if (followTarget) setFollowMode(null);
    camCtrl.cancelMotion();
    const rect = getMinimapRect();
    const u = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const v = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    const { width, height } = getWorldSize();
    camState.offsetX = canvas.width * 0.5 - u * width * camState.scale;
    camState.offsetY = canvas.height * 0.5 - v * height * camState.scale;
    clampOffsets();
    scheduleDraw();
  }
  if (minimapBox) {
    minimapBox.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      minimapDragging = true;
      try { minimapBox.setPointerCapture(e.pointerId); } catch (_) {}
      panFromMinimap(e.clientX, e.clientY);
    });
    minimapBox.addEventListener('pointermove', (e) => {
      if (!minimapDragging) return;
      e.stopPropagation();
      e.preventDefault();
      panFromMinimap(e.clientX, e.clientY);
    });
    minimapBox.addEventListener('pointerup', (e) => {
      minimapDragging = false;
      try { minimapBox.releasePointerCapture(e.pointerId); } catch (_) {}
    });
    minimapBox.addEventListener('pointercancel', () => { minimapDragging = false; });
  }

  // Double-click: glide a 2x zoom-in (or 0.5x zoom-out with Shift) centred on the clicked point
  viewport.addEventListener('dblclick', (e) => {
    if (e.target.closest('.viewport-ui') || e.target.closest('.lm-pin')) return;
    if (followTarget) setFollowMode(null);
    const { width, height } = getWorldSize();
    const rect = viewport.getBoundingClientRect();
    const cu = ((e.clientX - rect.left) * dpr - camState.offsetX) / (width * camState.scale);
    const cv = ((e.clientY - rect.top) * dpr - camState.offsetY) / (height * camState.scale);
    const factor = e.shiftKey ? 0.5 : 2.0;
    camCtrl.flyTo(Math.min(1, Math.max(0, cu)), Math.min(1, Math.max(0, cv)), pendingScale() * factor, { ms: 340, noArc: true });
    updateZoomReadout();
    scheduleDraw();
  });

  // On-screen D-Pad buttons
  document.querySelectorAll('.dpad-btn[data-dx]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      panBy(Number(btn.dataset.dx) * dpr, Number(btn.dataset.dy) * dpr);
    });
  });
  const btnDpadFit = document.getElementById('btn-dpad-fit');
  if (btnDpadFit) {
    btnDpadFit.addEventListener('click', (e) => {
      e.stopPropagation();
      fitToScreen();
    });
  }

  // Continuous Keyboard Pan (Arrows / WASD), Zoom (+ / - / 0) & Masterpiece Shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Shift') {
      camCtrl.setHeldKey('Shift', true);
      return;
    }
    if (
      e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown'
      || e.key === 'a' || e.key === 'A' || e.key === 'd' || e.key === 'D'
      || e.key === 'w' || e.key === 'W' || e.key === 's' || e.key === 'S'
    ) {
      e.preventDefault();
      if (followTarget) setFollowMode(null);
      camCtrl.setHeldKey('Shift', !!e.shiftKey);
      holdFilm(); camCtrl.setHeldKey(e.code || e.key, true);
      scheduleDraw();
      return;
    }
    if (e.key === '=' || e.key === '+') { e.preventDefault(); holdFilm(); zoomStep(1.35); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); holdFilm(); zoomStep(1 / 1.35); }
    else if (e.key === '0') { e.preventDefault(); holdFilm(); if (followTarget) setFollowMode(null); fitToScreen(); }
    else if (e.key === '1') { const b = document.getElementById('btn-mode-day'); if (b) b.click(); }
    else if (e.key === '2') { const b = document.getElementById('btn-mode-sunset'); if (b) b.click(); }
    else if (e.key === '3') { const b = document.getElementById('btn-mode-night'); if (b) b.click(); }
    else if (e.key === 'f' || e.key === 'F') { const b = document.getElementById('btn-follow'); if (b) b.click(); }
    else if (e.key === 'h' || e.key === 'H') { setCinemaMode(!cinemaMode); }
    else if ((e.key === 'n' || e.key === 'N') && filming) film.skip();
    else if (e.key === 'm' || e.key === 'M') { const b = document.getElementById('btn-toggle-sound'); if (b) b.click(); }
    else if (e.key === ' ') { e.preventDefault(); }
    else if (e.key === 'i' || e.key === 'I') { e.preventDefault(); setSidebarCollapsed(!sidebarCollapsed); }
    else if (e.key === '[') { e.preventDefault(); cycleLandmark(-1); }
    else if (e.key === ']') { e.preventDefault(); cycleLandmark(1); }
    else if (e.key === 'Escape') {
      if (timelapseCtrl.getPhase && timelapseCtrl.getPhase() === 'computing') {
        timelapseCtrl.cancelPrep();
      } else if (timelapseCtrl.isRunning()) {
        timelapseCtrl.stop({ returnToPresent: false });
        syncClockMutation(true);
      } else if (dataAttrEl && dataAttrEl.classList.contains('is-expanded')) {
        setDataAttrExpanded(false);
      } else if (cinemaMode) setCinemaMode(false);
      else if (followTarget) setFollowMode(null);
      else if (lifeCard.view) lifeCard.close();
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.key === 'Shift') {
      camCtrl.setHeldKey('Shift', false);
      return;
    }
    camCtrl.setHeldKey(e.code || e.key, false);
  });
  window.addEventListener('blur', () => {
    camCtrl.clearHeldKeys();
  });

  // ---------------------------------------------------------------------------
  // Sidebar & Toolbar Controls
  // ---------------------------------------------------------------------------
  function populateSidebar() {
    if (!meta) return;
    const stopCountEl = document.getElementById('landmark-count') || document.querySelector('.tour-section .mono-tag');
    if (stopCountEl) stopCountEl.textContent = `${meta.landmarks.length} STOPS`;
    const list = document.getElementById('landmark-list');
    if (!list) return;
    list.innerHTML = '';
    meta.landmarks.forEach((lm, idx) => {
      const btn = document.createElement('button');
      btn.className = 'lm-item';
      btn.dataset.lmId = lm.id;
      btn.innerHTML = `
        <div class="lm-item-title">${idx + 1}. ${lm.name}</div>
        <div class="lm-item-meta">E ${Math.round(lm.e)} · N ${Math.round(lm.n)} · ${lm.z.toFixed(0)} m a.s.l.</div>
      `;
      btn.addEventListener('click', () => flyToLandmark(lm));
      list.appendChild(btn);
    });
  }

  async function switchLightingMode(nextMode) {
    if (!['day', 'sunset', 'night'].includes(nextMode)) return;
    if (nextMode === currentMode) return;
    const myGen = ++modeSwitchGen;
    if (!modeSwitchFrom) modeSwitchFrom = getWorldSize();              // the camera may go on moving while the other light is loaded

    // Snapshot previous canvas: it stays until the next light is there, then crossfades in 220 ms (a frozen picture changes at once).
    // Preserve the original settled snapshot across overlapping rapid mode switches.
    if (canvas.width > 0 && canvas.height > 0) {
      if (!modeFade || modeFade.ready) {
        if (!modeFadeCanvas) modeFadeCanvas = document.createElement('canvas');
        if (modeFadeCanvas.width !== canvas.width || modeFadeCanvas.height !== canvas.height) {
          modeFadeCanvas.width = canvas.width;
          modeFadeCanvas.height = canvas.height;
        }
        const fctx = modeFadeCanvas.getContext('2d');
        fctx.drawImage(canvas, 0, 0);
      }
      modeFade = { startMs: 0, durationMs: 220, ready: false };
    } else {
      modeFade = null;
    }

    document.querySelectorAll('.seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.mode === nextMode);
    });
    currentMode = nextMode;
    tileMgr.setMode(currentMode);
    document.body.dataset.mode = currentMode;
    if (animData && livingInitialized) {
      livingEngine.update(getAnimTimeSec(), 0.016, currentMode);
    }
    // Recompute audio gain targets immediately (crickets/birds balance) rather than waiting for the throttle
    audioEngine.forceUpdate();
    viewport.classList.add('mode-switching');
    await Promise.all([loadModeOverview(nextMode), loadTileManifest(nextMode)]);
    if (myGen !== modeSwitchGen) return;
    viewport.classList.remove('mode-switching');

    const before = modeSwitchFrom, nextWorld = getWorldSize();
    modeSwitchFrom = null;
    if (before && (before.width !== nextWorld.width || before.height !== nextWorld.height) && before.width && before.height) {
      const u = (canvas.width / 2 - camState.offsetX) / (camState.scale * before.width), v = (canvas.height / 2 - camState.offsetY) / (camState.scale * before.height);
      camCtrl.cancelMotion();
      camState.scale = camState.targetScale = camState.scale * before.width / nextWorld.width;
      camState.offsetX = canvas.width / 2 - u * nextWorld.width * camState.scale;
      camState.offsetY = canvas.height / 2 - v * nextWorld.height * camState.scale;
    }
    if (fixedAnimTime !== null) modeFade = null;
    if (modeFade) {
      modeFade.startMs = performance.now();
      modeFade.ready = true;
    }
    updateZoomReadout();
    scheduleDraw();
  }

  const clockTimeEl = document.getElementById('clock-time');
  const clockTzEl = document.getElementById('clock-tz');
  const clockDateLabelEl = document.getElementById('clock-date-label');
  const clockDateInputEl = document.getElementById('clock-date');
  const clockDotEl = document.getElementById('clock-dot');
  const clockSpeedBadgeEl = document.getElementById('clock-speed-badge');
  const clockScrubEl = document.getElementById('clock-scrub');
  const btnClockLiveEl = document.getElementById('btn-clock-live');
  const clockToggleBtn = document.getElementById('clock-pill-toggle');
  const clockScrubPanel = document.getElementById('clock-scrub-panel');
  const weatherToggleBtn = document.getElementById('weather-pill-toggle');
  const weatherOverridePanel = document.getElementById('weather-override-panel');
  const weatherSeasonLabelEl = document.getElementById('weather-season-label');
  const weatherCondLabelEl = document.getElementById('weather-cond-label');
  const weatherMetaEl = document.getElementById('weather-meta');
  const btnTimelapseEl = document.getElementById('btn-timelapse');
  let lastWeatherHudKey = '';
  let pickedDateYear = startYear;
  const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const SEASON_LABELS = {
    spring: 'Spring',
    summer: 'Summer',
    autumn: 'Autumn',
    winter: 'Winter',
  };
  const WEATHER_LABELS = {
    sunny: 'Sunny',
    cloudy: 'Cloudy',
    rain: 'Rain',
    snow: 'Snow',
    fog: 'Fog',
  };

  function updateWeatherHud(force = false, weatherSnapOverride = null) {
    const cSnap = livingRuntime.getClockSnapshot(getAnimTimeSec());
    const snap = weatherSnapOverride || weatherService.getSnapshot(cSnap);
    if (!snap) return;
    const forcedPreset = (cSnap && cSnap.presetOverride && cSnap.presetOverride !== 'auto')
      ? cSnap.presetOverride
      : (explicitMode || null);
    const effMode = forcedPreset || (cSnap && cSnap.effectivePreset) || currentMode;
    const wKey = `${snap.season}|${snap.condition}|${snap.seasonMode}|${snap.weatherMode}|${snap.source}|${Math.round(snap.temperatureC ?? 0)}|${effMode}|${forcedPreset || ''}|${cSnap && cSnap.zurichSecOfDay < 43200 ? 'am' : 'pm'}`;
    if (!force && wKey === lastWeatherHudKey) return;
    lastWeatherHudKey = wKey;
    if (weatherSeasonLabelEl) weatherSeasonLabelEl.textContent = SEASON_LABELS[snap.season] || snap.season;
    if (weatherCondLabelEl) {
      let condLabel = WEATHER_LABELS[snap.condition] || snap.condition;
      if (snap.condition === 'sunny') {
        if (forcedPreset === 'sunset' || effMode === 'sunset') condLabel = !forcedPreset && cSnap && cSnap.zurichSecOfDay < 43200 ? 'Sunrise' : 'Sunset';
        else if (forcedPreset === 'night' || effMode === 'night') condLabel = 'Clear Night';
        else if (forcedPreset === 'day') condLabel = 'Daylight';
      } else if (forcedPreset === 'sunset') {
        condLabel = `Sunset · ${condLabel}`;
      } else if (forcedPreset === 'night') {
        condLabel = `Night · ${condLabel}`;
      }
      weatherCondLabelEl.textContent = condLabel;
    }
    if (weatherMetaEl) {
      const tempStr = Number.isFinite(snap.temperatureC) ? `${Math.round(snap.temperatureC)}°C` : '';
      const srcStr = snap.source === 'override' ? 'Preview' : (snap.source === 'deterministic' ? 'Deterministic' : 'Live');
      weatherMetaEl.textContent = tempStr ? `Kilchberg ZH · ${tempStr} · ${srcStr}` : `Kilchberg ZH · ${srcStr}`;
    }
    document.querySelectorAll('[data-season-override]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.seasonOverride === (snap.seasonMode || 'auto'));
    });
    document.querySelectorAll('[data-weather-override]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.weatherOverride === (snap.weatherMode || 'live'));
    });
  }

  const tlPrepOverlayEl = document.getElementById('timelapse-prep-overlay');
  const tlPrepBarEl = document.getElementById('timelapse-progress-bar');
  const tlPrepFillEl = document.getElementById('timelapse-progress-fill');
  const tlPrepPctEl = document.getElementById('timelapse-prep-pct');
  const tlPrepLabelEl = document.getElementById('timelapse-prep-label');
  const tlCancelBtnEl = document.getElementById('timelapse-cancel-btn');

  const tlHudEl = document.getElementById('timelapse-hud');
  const tlChapterEl = document.getElementById('timelapse-chapter');
  const tlClockReadoutEl = document.getElementById('timelapse-clock-readout');
  const tlDayBadgeEl = document.getElementById('timelapse-day-badge');
  const tlSpeedBadgeEl = document.getElementById('timelapse-speed-badge');
  const tlTimelineEl = document.getElementById('timelapse-timeline');
  const tlTimelineFillEl = document.getElementById('timelapse-timeline-fill');
  const tlTimelineTicksEl = document.getElementById('timelapse-timeline-ticks');
  const tlPlayBtnEl = document.getElementById('timelapse-play-btn');
  const tlSkipBtnEl = document.getElementById('timelapse-skip-btn');
  const tlStopBtnEl = document.getElementById('timelapse-stop-btn');

  let activeTimelapseTwilight = { primaryMode: 'day', secondaryMode: 'day', blendAlpha: 0 };
  let lastDirectorSampleU = null;
  let lastDirectorSampleV = null;
  let lastRenderedTicksScript = null;

  function renderTimelapseTicks(script) {
    if (!tlTimelineTicksEl || !script || !Array.isArray(script.beats) || script === lastRenderedTicksScript) return;
    lastRenderedTicksScript = script;
    tlTimelineTicksEl.innerHTML = '';
    const dur = Math.max(0.001, script.totalDurationSec || 32);
    for (let i = 1; i < script.beats.length; i++) {
      const pct = Math.max(0, Math.min(100, (script.beats[i].startSec / dur) * 100));
      const tick = document.createElement('span');
      tick.className = 'timelapse-tick';
      tick.style.left = `${pct.toFixed(1)}%`;
      tlTimelineTicksEl.appendChild(tick);
    }
  }

  function updateTimelapseHud(tlState, clockSnapOverride = null) {
    if (!tlState) return;
    const isComputing = tlState.phase === 'computing';
    const isPlayingOrPaused = tlState.running && (tlState.phase === 'playing' || tlState.phase === 'paused');

    if (btnTimelapseEl) {
      const active = isComputing || isPlayingOrPaused;
      btnTimelapseEl.classList.toggle('active', active);
      btnTimelapseEl.setAttribute('aria-pressed', active ? 'true' : 'false');
      btnTimelapseEl.textContent = isComputing ? 'Prep…' : (isPlayingOrPaused ? 'Stop' : '24h');
    }

    if (tlPrepOverlayEl) {
      tlPrepOverlayEl.classList.toggle('hidden', !isComputing);
      if (isComputing) {
        const pct = Math.max(0, Math.min(100, Math.round(tlState.prepProgress ?? (tlState.computeProgress * 100))));
        if (tlPrepBarEl) tlPrepBarEl.setAttribute('aria-valuenow', String(pct));
        if (tlPrepFillEl) tlPrepFillEl.style.width = `${pct}%`;
        if (tlPrepPctEl) tlPrepPctEl.textContent = `${pct}%`;
        if (tlPrepLabelEl && tlState.prepStage) tlPrepLabelEl.textContent = tlState.prepStage;
      }
    }

    if (tlHudEl) {
      tlHudEl.classList.toggle('hidden', !isPlayingOrPaused);
      if (isPlayingOrPaused) {
        if (tlState.script) renderTimelapseTicks(tlState.script);
        if (tlChapterEl && tlState.currentBeat && tlState.currentBeat.label) {
          tlChapterEl.textContent = tlState.currentBeat.label;
        }
        const pct = Math.max(0, Math.min(100, Math.round((tlState.progress || 0) * 100)));
        if (tlTimelineFillEl) tlTimelineFillEl.style.width = `${(tlState.progress * 100).toFixed(2)}%`;
        if (tlTimelineEl) tlTimelineEl.setAttribute('aria-valuenow', String(pct));
        if (tlPlayBtnEl) tlPlayBtnEl.textContent = tlState.paused ? '▶' : '❚❚';

        const cSnap = clockSnapOverride || livingRuntime.getClockSnapshot(getAnimTimeSec());
        if (tlClockReadoutEl && cSnap && cSnap.formattedHHMM) {
          tlClockReadoutEl.textContent = `${cSnap.formattedHHMM} ${cSnap.tzLabel || ''}`.trim();
        }
        if (tlDayBadgeEl) {
          const crossedMidnight = (tlState.startMinutes + (tlState.virtualMinutesElapsed || 0)) >= 1440;
          tlDayBadgeEl.classList.toggle('hidden', !crossedMidnight);
        }
        if (tlSpeedBadgeEl) {
          const rateX = Math.max(1, Math.round((tlState.currentTimeScale || 1) * 60));
          const isSlowMo = tlState.currentBeat && tlState.currentBeat.kind === 'slowmo';
          if (isSlowMo || rateX <= 4) {
            tlSpeedBadgeEl.textContent = '1× Scene';
          } else if (rateX >= 7500) {
            tlSpeedBadgeEl.textContent = '10k×';
          } else if (rateX >= 2500) {
            tlSpeedBadgeEl.textContent = '5k×';
          } else if (rateX >= 750) {
            tlSpeedBadgeEl.textContent = '1k×';
          } else {
            const nice = rateX >= 250 ? Math.round(rateX / 100) * 100 : Math.max(10, Math.round(rateX / 10) * 10);
            tlSpeedBadgeEl.textContent = `${nice}×`;
          }
        }
      }
    }
  }

  function applyTimelapsePrimaryMode(nextMode) {
    if (!['day', 'sunset', 'night'].includes(nextMode) || nextMode === currentMode) return;
    if (!overviewImages[nextMode]) return;
    currentMode = nextMode;
    tileMgr.setMode(currentMode);
    document.body.dataset.mode = currentMode;
    document.querySelectorAll('.seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.mode === currentMode);
    });
  }

  async function prepareTimelapseAssets(storyboard, onProgress, signal) {
    const yieldFrame = () => new Promise((resolve) => setTimeout(resolve, 16));
    const isAborted = () => !!(signal && signal.aborted);

    // Stage 1 (0-15%): Storyboard compiled
    onProgress(0.15, 'Getting ready…');
    await yieldFrame();
    if (isAborted()) return { aborted: true };

    // Stage 2 (15-45%): Preload & decode all 3 lighting overviews + manifests
    onProgress(0.18, 'Loading the pictures…');
    const modes = ['day', 'sunset', 'night'];
    let loadedCount = 0;
    await Promise.all(modes.map(async (m) => {
      if (isAborted()) return;
      await Promise.all([loadModeOverview(m), loadTileManifest(m)]);
      loadedCount++;
      if (!isAborted()) {
        onProgress(0.15 + 0.30 * (loadedCount / modes.length), `Loading the pictures (${loadedCount}/3)…`);
      }
    }));
    if (isAborted()) return { aborted: true };

    // Stage 3 (45-70%): Pre-build 3-mode surroundings + active seasonal/snow overview shading
    onProgress(0.48, 'Drawing the surroundings…');
    const snap = livingRuntime.getClockSnapshot(getAnimTimeSec());
    const wSnap = weatherService.getSnapshot(snap);
    for (let i = 0; i < modes.length; i++) {
      if (isAborted()) return { aborted: true };
      const m = modes[i];
      const ov = await loadModeOverview(m);
      if (ov) getOverviewMip(m, ov);
      if (ov && surroundingsRenderer.isMaskReady()) {
        surroundingsRenderer.buildForMode(m, look);
        surroundingsBuiltModes.add(m);
      }
      onProgress(0.45 + 0.25 * ((i + 1) / modes.length), `Drawing the surroundings (${i + 1}/3)…`);
      await yieldFrame();
    }
    if (isAborted()) return { aborted: true };

    // Stage 4 (70-95%): Bounded camera-path close-up tiles (<= 24 decoded, strict <= 128 cap)
    onProgress(0.72, 'Loading the close-ups…');
    const rect = getViewportRect();
    const specs = computeStoryboardPrewarmTiles(
      storyboard,
      tileManifests,
      Math.max(320, rect.width || 1280),
      Math.max(240, rect.height || 720),
      dpr,
      24,
    );
    if (specs.length > 0) {
      await tileMgr.prewarmTiles(specs, (done, total) => {
        if (isAborted()) return;
        const frac = 0.72 + 0.23 * (done / Math.max(1, total));
        onProgress(frac, `Loading the close-ups (${done}/${total})…`);
      }, signal);
    }
    if (isAborted()) return { aborted: true };

    // Stage 5 (95-100%): Clean initial sync at t0
    onProgress(0.98, 'Almost there…');
    await yieldFrame();
    if (isAborted()) return { aborted: true };
    return { aborted: false };
  }

  const timelapseCtrl = createTimelapseController({
    clock: kilchbergClock,
    loop: false,
    returnToPresentOnStop: false,
    getClockSnapshot: () => livingRuntime.getClockSnapshot(getAnimTimeSec()),
    getAnimTimeSec: () => getAnimTimeSec(),
    getCameraPose: () => {
      const c = getCenterUV();
      const fitS = camCtrl.getFitScale();
      return {
        u: c.u,
        v: c.v,
        zoom: camState.scale / dpr,
        fitZoom: fitS / dpr,
        maxZoom: 1.0,
      };
    },
    prepareAssets: prepareTimelapseAssets,
    onCameraPose: (sample, dtSec) => {
      if (!sample) return;
      const { width: worldW, height: worldH } = getWorldSize();
      const physScale = sample.zoom * dpr;
      let vx = 0;
      let vy = 0;
      if (lastDirectorSampleU !== null && dtSec > 1e-4) {
        vx = -((sample.u - lastDirectorSampleU) * worldW * physScale) / dtSec;
        vy = -((sample.v - lastDirectorSampleV) * worldH * physScale) / dtSec;
      }
      lastDirectorSampleU = sample.u;
      lastDirectorSampleV = sample.v;
      camCtrl.setDirectorPose(sample.u, sample.v, physScale, vx, vy, {
        vpW: canvas.width || 1,
        vpH: canvas.height || 1,
        worldW,
        worldH,
        dpr,
      });
      updateZoomReadout();
    },
    onTwilightState: (twilight) => {
      if (!twilight) return;
      activeTimelapseTwilight = {
        primaryMode: twilight.primaryMode || currentMode,
        secondaryMode: twilight.secondaryMode || currentMode,
        blendAlpha: Number.isFinite(twilight.blendAlpha) ? twilight.blendAlpha : 0,
      };
      applyTimelapsePrimaryMode(activeTimelapseTwilight.primaryMode);
    },
    onComplete: () => {
      activeTimelapseTwilight = { primaryMode: currentMode, secondaryMode: currentMode, blendAlpha: 0 };
      lastDirectorSampleU = null;
      lastDirectorSampleV = null;
      camCtrl.cancelMotion();
      const snap = livingRuntime.getClockSnapshot(getAnimTimeSec());
      if (snap && snap.effectivePreset) {
        applyTimelapsePrimaryMode(snap.effectivePreset);
      }
      updateClockHud(true, snap);
      scheduleDraw();
    },
    onStateChange: (tlState) => {
      updateTimelapseHud(tlState);
      if (tlState && tlState.phase === 'idle') {
        activeTimelapseTwilight = { primaryMode: currentMode, secondaryMode: currentMode, blendAlpha: 0 };
        lastDirectorSampleU = null;
        lastDirectorSampleV = null;
      }
      if (tlState && tlState.running && fixedAnimTime === null) {
        if (!showAnimations) {
          showAnimations = true;
        }
        startAnimLoop();
      }
    },
  });

  if (tlCancelBtnEl) {
    tlCancelBtnEl.addEventListener('click', () => {
      timelapseCtrl.cancelPrep();
    });
  }
  if (tlPlayBtnEl) {
    tlPlayBtnEl.addEventListener('click', () => {
      if (timelapseCtrl.isPaused()) timelapseCtrl.resume();
      else timelapseCtrl.pause();
    });
  }
  if (tlSkipBtnEl) {
    tlSkipBtnEl.addEventListener('click', () => {
      timelapseCtrl.skipChapter();
      scheduleDraw();
    });
  }
  if (tlStopBtnEl) {
    tlStopBtnEl.addEventListener('click', () => {
      timelapseCtrl.stop({ returnToPresent: false });
      syncClockMutation(true);
    });
  }
  if (tlTimelineEl) {
    tlTimelineEl.addEventListener('pointerdown', (e) => {
      const r = tlTimelineEl.getBoundingClientRect();
      if (r.width <= 0) return;
      const p = Math.max(0, Math.min(0.995, (e.clientX - r.left) / r.width));
      timelapseCtrl.seek(p);
      scheduleDraw();
    });
  }

  function updateClockHud(force = false, snapOverride = null) {
    const snap = snapOverride || livingRuntime.getClockSnapshot(getAnimTimeSec());
    if (!snap) return;
    const speed = Number.isFinite(snap.speedMultiplier) ? snap.speedMultiplier : 1;
    const hudKey = `${snap.formattedHHMM}|${snap.tzLabel}|${snap.clockMode}|${speed}|${snap.month}|${snap.dayOfMonth}|${snap.isWeekend ? 'wknd' : 'wkdy'}`;
    if (!force && hudKey === lastClockHudKey) return;
    lastClockHudKey = hudKey;
    if (clockTimeEl) clockTimeEl.textContent = snap.formattedHHMM;
    if (clockTzEl) clockTzEl.textContent = snap.tzLabel;
    if (clockDateLabelEl && Number.isFinite(snap.month) && Number.isFinite(snap.dayOfMonth)) {
      const mName = MONTH_SHORT[Math.max(0, Math.min(11, snap.month - 1))] || '';
      clockDateLabelEl.textContent = `${snap.dayOfMonth}. ${mName}`;
    }
    if (clockDateInputEl && Number.isFinite(snap.month) && Number.isFinite(snap.dayOfMonth)) {
      const yr = Number.isFinite(snap.year) ? snap.year : (snap.clockMode === 'live' ? new Date().getFullYear() : pickedDateYear);
      pickedDateYear = yr;
      const mm = String(snap.month).padStart(2, '0');
      const dd = String(snap.dayOfMonth).padStart(2, '0');
      if (document.activeElement !== clockDateInputEl) {
        clockDateInputEl.value = `${yr}-${mm}-${dd}`;
      }
      const chDateEl = document.getElementById('clock-date-ch');
      if (chDateEl) chDateEl.textContent = `${dd}.${mm}.${yr}`;
    }
    if (clockDotEl) {
      const effMode = snap.effectivePreset || currentMode;
      const isForcedPreset = snap.presetOverride && snap.presetOverride !== 'auto';
      clockDotEl.classList.toggle('live', snap.clockMode === 'live' && !isForcedPreset);
      clockDotEl.classList.toggle('manual', snap.clockMode === 'manual' || !!isForcedPreset);
      clockDotEl.classList.toggle('deterministic', snap.clockMode === 'deterministic');
      clockDotEl.classList.toggle('night-dim', effMode === 'night');
    }
    if (clockSpeedBadgeEl) {
      if (speed === 0) {
        clockSpeedBadgeEl.textContent = '❚❚';
        clockSpeedBadgeEl.classList.remove('hidden');
      } else if (speed !== 1) {
        clockSpeedBadgeEl.textContent = `${speed > 0 ? '' : '−'}${Math.abs(speed)}×`;
        clockSpeedBadgeEl.classList.remove('hidden');
      } else {
        clockSpeedBadgeEl.classList.add('hidden');
      }
    }
    if (clockScrubEl && document.activeElement !== clockScrubEl) {
      clockScrubEl.value = String((snap.hours * 60) + snap.minutes);
    }
    if (btnClockLiveEl) {
      btnClockLiveEl.classList.toggle('active', snap.clockMode === 'live');
    }
    document.querySelectorAll('[data-clock-speed]').forEach((btn) => {
      const val = Number(btn.dataset.clockSpeed);
      btn.classList.toggle('active', val === speed);
    });
  }

  function syncClockMutation(triggerAutoPreset = true) {
    const tNow = getAnimTimeSec();
    const snap = kilchbergClock.sample(Date.now(), tNow);
    const wSnap = weatherService.getSnapshot(snap);
    if (livingEngine._ctx) {
      livingEngine._ctx.clock = snap;
      livingEngine._ctx.weather = wSnap;
      if (livingEngine._ctx.shared) livingEngine._ctx.shared.weather = wSnap;
    }
    if (triggerAutoPreset && fixedAnimTime === null && snap.effectivePreset && snap.effectivePreset !== currentMode) {
      switchLightingMode(snap.effectivePreset);
    } else if (animData && livingInitialized) {
      livingEngine.update(tNow, 0.016, currentMode);
    }
    updateClockHud(true, snap);
    updateWeatherHud(true, wSnap);
    if (fixedAnimTime !== null) {
      draw(performance.now(), tNow);
    } else {
      scheduleDraw();
    }
    return snap;
  }

  function applyWeatherOverride(mode) {
    const res = weatherService.setWeatherOverride(mode);
    const tNow = getAnimTimeSec();
    const snap = kilchbergClock.sample(Date.now(), tNow);
    const wSnap = weatherService.getSnapshot(snap);
    if (livingEngine._ctx) {
      livingEngine._ctx.weather = wSnap;
      if (livingEngine._ctx.shared) livingEngine._ctx.shared.weather = wSnap;
    }
    if (animData && livingInitialized) {
      livingEngine.update(tNow, 0.016, currentMode);
    }
    updateWeatherHud(true, wSnap);
    if (fixedAnimTime !== null) {
      draw(performance.now(), tNow);
    } else {
      scheduleDraw();
    }
    return res;
  }

  function applySeasonOverride(season) {
    const res = weatherService.setSeasonOverride(season);
    kilchbergClock.setSeasonOverride(season === 'auto' ? null : season);
    const tNow = getAnimTimeSec();
    const snap = kilchbergClock.sample(Date.now(), tNow);
    const wSnap = weatherService.getSnapshot(snap);
    if (livingEngine._ctx) {
      livingEngine._ctx.clock = snap;
      livingEngine._ctx.weather = wSnap;
      if (livingEngine._ctx.shared) livingEngine._ctx.shared.weather = wSnap;
    }
    if (animData && livingInitialized) {
      livingEngine.update(tNow, 0.016, currentMode);
    }
    updateClockHud(true, snap);
    updateWeatherHud(true, wSnap);
    if (fixedAnimTime !== null) {
      draw(performance.now(), tNow);
    } else {
      scheduleDraw();
    }
    return res;
  }

  function setClockPopoverOpen(open) {
    if (!clockScrubPanel) return;
    clockScrubPanel.classList.toggle('hidden', !open);
    if (clockToggleBtn) clockToggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    document.body.classList.toggle('popover-open', open);
    if (open && weatherOverridePanel && !weatherOverridePanel.classList.contains('hidden')) {
      weatherOverridePanel.classList.add('hidden');
      if (weatherToggleBtn) weatherToggleBtn.setAttribute('aria-expanded', 'false');
    }
  }
  if (clockToggleBtn && clockScrubPanel) {
    clockToggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setClockPopoverOpen(clockScrubPanel.classList.contains('hidden'));
    });
    document.addEventListener('pointerdown', (e) => {
      if (!clockScrubPanel.classList.contains('hidden') && !e.target.closest('#kilchberg-clock')) {
        setClockPopoverOpen(false);
      }
    });
  }
  if (clockDateInputEl) {
    clockDateInputEl.addEventListener('change', () => {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(clockDateInputEl.value || '');
      if (!m) return;
      const targetYear = Number(m[1]);
      const targetMonth = Number(m[2]);
      const targetDay = Number(m[3]);
      if (timelapseCtrl.isRunning()) timelapseCtrl.stop({ returnToPresent: false });
      const curSnap = kilchbergClock.sample(Date.now(), getAnimTimeSec());
      const curYear = Number.isFinite(curSnap.year) ? curSnap.year : (curSnap.clockMode === 'live' ? new Date().getFullYear() : pickedDateYear);
      const curUtc = Date.UTC(curYear, (curSnap.month || 1) - 1, curSnap.dayOfMonth || 1);
      const tgtUtc = Date.UTC(targetYear, targetMonth - 1, targetDay);
      const dayDelta = Math.round((tgtUtc - curUtc) / 86400000);
      pickedDateYear = targetYear;
      const curMin = (curSnap.hours * 60) + curSnap.minutes + ((curSnap.seconds || 0) / 60);
      kilchbergClock.setPresetOverride('auto');
      kilchbergClock.setDayOfWeekOverride(null);
      kilchbergClock.setSeasonOverride(null);
      weatherService.setSeasonOverride('auto');
      kilchbergClock.setManualMinutes(curMin + dayDelta * 1440);
      syncClockMutation(true);
    });
  }
  if (weatherToggleBtn && weatherOverridePanel) {
    weatherToggleBtn.addEventListener('click', () => {
      const hidden = weatherOverridePanel.classList.toggle('hidden');
      weatherToggleBtn.setAttribute('aria-expanded', hidden ? 'false' : 'true');
      if (!hidden && clockScrubPanel && !clockScrubPanel.classList.contains('hidden')) {
        setClockPopoverOpen(false);
      }
    });
  }
  if (btnTimelapseEl) {
    btnTimelapseEl.addEventListener('click', () => {
      setClockPopoverOpen(false);
      timelapseCtrl.toggle();
      syncClockMutation(true);
    });
  }
  document.querySelectorAll('[data-clock-speed]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const speed = Number(btn.dataset.clockSpeed);
      if (!Number.isFinite(speed)) return;
      if (timelapseCtrl.isRunning()) timelapseCtrl.stop({ returnToPresent: false });
      if (speed !== 1) kilchbergClock.setMode('manual');
      kilchbergClock.setSpeedMultiplier(speed);
      syncClockMutation(true);
    });
  });
  document.querySelectorAll('[data-dow-override]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.dowOverride;
      const dow = mode === 'weekday' ? 2 : (mode === 'weekend' ? 6 : null);
      kilchbergClock.setDayOfWeekOverride(dow);
      document.querySelectorAll('[data-dow-override]').forEach((b) => {
        b.classList.toggle('active', b.dataset.dowOverride === mode);
      });
      syncClockMutation(true);
    });
  });
  document.querySelectorAll('[data-season-override]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applySeasonOverride(btn.dataset.seasonOverride || 'auto');
    });
  });
  document.querySelectorAll('[data-weather-override]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyWeatherOverride(btn.dataset.weatherOverride || 'live');
    });
  });
  if (clockScrubEl) {
    clockScrubEl.addEventListener('input', () => {
      if (timelapseCtrl.isRunning()) timelapseCtrl.stop({ returnToPresent: false });
      kilchbergClock.setMode('manual');
      kilchbergClock.setPresetOverride('auto');
      kilchbergClock.setManualMinutes(Number(clockScrubEl.value));
      if (fixedAnimTime !== null) {
        syncClockMutation(true);
      } else {
        const snap = kilchbergClock.sample(Date.now(), getAnimTimeSec());
        updateClockHud(false, snap);
        scheduleDraw();
      }
    });
    clockScrubEl.addEventListener('change', () => {
      syncClockMutation(true);
    });
  }
  if (btnClockLiveEl) {
    btnClockLiveEl.addEventListener('click', () => {
      if (timelapseCtrl.isRunning()) timelapseCtrl.stop({ returnToPresent: false });
      pickedDateYear = new Date().getFullYear();
      kilchbergClock.returnToPresent();
      weatherService.setWeatherOverride('live');
      weatherService.setSeasonOverride('auto');
      document.querySelectorAll('[data-dow-override]').forEach((b) => {
        b.classList.toggle('active', b.dataset.dowOverride === 'auto');
      });
      syncClockMutation(true);
    });
  }

  specRegistry.onChange('*', () => {
    if (animData && livingInitialized) {
      livingEngine.update(getAnimTimeSec(), 0.016, currentMode);
    }
    scheduleDraw();
    if (showAnimations && animData && fixedAnimTime === null) {
      startAnimLoop();
    }
  });

  document.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const nextMode = btn.dataset.mode;
      if (!['day', 'sunset', 'night'].includes(nextMode)) return;
      kilchbergClock.setPresetOverride(nextMode);
      const snap = kilchbergClock.sample(Date.now(), getAnimTimeSec());
      if (livingEngine._ctx) livingEngine._ctx.clock = snap;
      updateClockHud(true, snap);
      await switchLightingMode(nextMode);
    });
  });

  const btnZoomIn = document.getElementById('btn-zoom-in');
  const btnZoomOut = document.getElementById('btn-zoom-out');
  const btnZoom025x = document.getElementById('btn-zoom-025x');
  const btnZoom05x = document.getElementById('btn-zoom-05x');
  const btnZoom1x = document.getElementById('btn-zoom-1x');
  const btnZoomFit = document.getElementById('btn-zoom-fit');
  if (btnZoomIn) btnZoomIn.addEventListener('click', () => zoomStep(1.4));
  if (btnZoomOut) btnZoomOut.addEventListener('click', () => zoomStep(1 / 1.4));
  if (btnZoom025x) btnZoom025x.addEventListener('click', () => zoomPreset(0.25));
  if (btnZoom05x) btnZoom05x.addEventListener('click', () => zoomPreset(0.5));
  if (btnZoom1x) btnZoom1x.addEventListener('click', () => zoomPreset(1.0));
  const btnZoom2x = document.getElementById('btn-zoom-2x');
  if (btnZoom2x) btnZoom2x.addEventListener('click', () => zoomPreset(MAX_ZOOM));
  if (btnZoomFit) btnZoomFit.addEventListener('click', () => fitToScreen());

  // Auto-hide minimal floating chrome while watching the present (paused when popover open or deterministic ?t=)
  // Touch / coarse pointers never auto-hide, and nothing hides during the first 15 s
  // after the boot loader goes, so first-time visitors see the chrome.
  let chromeIdleTimer = null;
  const coarsePointerQuery = window.matchMedia ? window.matchMedia('(pointer: coarse)') : null;
  const CHROME_IDLE_MS = 5500;
  const CHROME_BOOT_GRACE_MS = 15000;
  function wakeChrome() {
    document.body.classList.remove('chrome-idle');
    if (chromeIdleTimer) clearTimeout(chromeIdleTimer);
    if (fixedAnimTime !== null) return;
    if (coarsePointerQuery && coarsePointerQuery.matches) return;
    const bootDoneAt = bootLoader.getDoneAtMs();
    const graceLeft = bootDoneAt === null ? CHROME_BOOT_GRACE_MS : Math.max(0, bootDoneAt + CHROME_BOOT_GRACE_MS - performance.now());
    chromeIdleTimer = setTimeout(() => {
      if (bootLoader.getDoneAtMs() === null) { wakeChrome(); return; }
      if (!document.body.classList.contains('popover-open')) {
        document.body.classList.add('chrome-idle');
      }
    }, Math.max(CHROME_IDLE_MS, graceLeft));
  }
  if (fixedAnimTime === null) {
    // A touch/pen tap on faded chrome only wakes it: swallow that tap's click so an
    // invisible button isn't triggered, and never let it fall through to the canvas.
    window.addEventListener('pointerdown', (ev) => {
      if (ev.pointerType === 'mouse' || !document.body.classList.contains('chrome-idle')) return;
      const hit = ev.target && ev.target.closest ? ev.target.closest('.chrome-auto') : null;
      if (!hit) return;
      ev.stopPropagation();
      const swallow = (ce) => { ce.stopPropagation(); ce.preventDefault(); };
      window.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 600);
    }, { capture: true });
    ['pointermove', 'pointerdown', 'keydown', 'wheel'].forEach((evt) => {
      window.addEventListener(evt, wakeChrome, { passive: true });
    });
    wakeChrome();
  }

  // ---------------------------------------------------------------------------
  // 90s Isometric Pixel-Art Moving Elements Engine (Trains, Cars, Ships, Steam & Flags)
  // ---------------------------------------------------------------------------
  function getCamState() {
    return {
      scale: camState.scale,
      offsetX: wholePixels ? Math.round(camState.offsetX) : camState.offsetX,
      offsetY: wholePixels ? Math.round(camState.offsetY) : camState.offsetY,
      width: canvas.width,
      height: canvas.height,
      dpr,
      moving: fixedAnimTime === null && (filming || camCtrl.isMoving()),       // in the cinema mode the camera moves all the time, and nobody taps
      tapping: activePointers.size === 1 && gestureMovedDist < tapSlop,   // a finger is down that may be about to tap: whatever can be tapped has to stay known
    };
  }

  function drawAnimations(worldW, worldH, tSec, clockSnap = undefined, weatherSnap = undefined) {
    if (!livingInitialized) return;
    livingEngine.draw(ctx, getCamState(), worldW, worldH, tSec, currentMode, fixedAnimTime, clockSnap, weatherSnap);
  }

  const audioEngine = createAudioEngine({
    assetVer: ASSET_VER,
    defaultEnabled: true,
    getCamera: () => getCamState(),
    getWorldSize: () => getWorldSize(),
    getScene: () => (livingInitialized ? livingEngine._ctx : null),
    getFacts: () => { const { width, height } = getWorldSize(); return livingEngine.getAudioSignals(width, height, getAnimTimeSec(), currentMode); },
  });

  let followTarget = null; // null | 'train' | 'boat' | 'bus' | 'citizen:<id>' | 'ent:<id>' (anything that can be tapped and moves)
  let followSeen = null, followLost = 0, glideUntil = 0;             // where it was last, since when it is gone, until when the camera is still on its way to it
  let cinemaMode = false;

  const FOLLOW_LABELS = {
    train: 'Follow: Train',
    boat: 'Follow: Boat',
    bus: 'Follow: Bus',
  };

  function getAnimTimeSec() {
    return fixedAnimTime !== null ? fixedAnimTime : liveAnimSec;
  }

  function showFollowInspector(kind, card = true) {
    if (!card || kind.startsWith('ent:')) return;
    if (kind.startsWith('citizen:')) {
      const id = kind.slice(8), T = theTown(), who = T && T.citizenSim.getCitizenById(id);
      if (who) { lifeCard.show({ kind: 'person', id }, { keep: !!lifeCard.view }); showInspector({ title: who.name, sub: who.activityLabel, specs: [['Camera', 'Follows this person']] }); }
      return;
    }
    if (kind === 'train') {
      showInspector({
        title: 'SBB S8',
        sub: 'The camera follows this train',
        specs: [
          ['Service', 'SBB S8 / S24'],
          ['Station', 'Bahnhof Kilchberg'],
          ['Route', 'Zürich HB ↔ Kilchberg ↔ Thalwil'],
          ['Camera', 'Follow: Train'],
        ],
      });
    } else if (kind === 'boat') {
      showInspector({
        title: 'MS Helvetia',
        sub: 'The camera follows this boat',
        specs: [
          ['Operator', 'ZSG Zürichsee'],
          ['Pier', 'Bendlikon'],
          ['Route', 'Zürich Bürkliplatz ↔ Bendlikon'],
          ['Camera', 'Follow: Boat'],
        ],
      });
    } else if (kind === 'bus') {
      const { width, height } = getWorldSize();
      const target = livingEngine && livingEngine.getFollowTarget('bus', width, height), bus = target && target.bus;
      showInspector({
        title: bus ? bus.tripLabel : 'ZVV Bus',
        sub: bus ? 'The camera follows this bus' : 'No bus is on its way in Kilchberg at the moment',
        specs: [...(bus ? [['Line', `ZVV ${bus.line}`], ...(bus.destination ? [['To', bus.destination]] : [])] : []), ['Camera', 'Follow: Bus']],
      });
    }
  }

  /** `glide`: the camera moves over smoothly from where it is; `at`: what was tapped; `keepZoom`: as close as one is. */
  function setFollowMode(mode, { glide = false, at = null, keepZoom = false } = {}) {
    if (mode !== followTarget || at) followSeen = at ? { wx: at.wx, wy: at.wy } : null;
    followTarget = (mode === 'train' || mode === 'boat' || mode === 'bus' || (typeof mode === 'string' && /^(citizen|ent):/.test(mode))) ? mode : null;
    followLost = 0;
    if (livingInitialized) livingEngine._ctx.shared.followedId = followTarget && /^(ent|citizen):/.test(followTarget) ? followTarget.replace(/^\w+:/, '') : null;
    const btn = document.getElementById('btn-follow');
    if (btn) {
      btn.textContent = FOLLOW_LABELS[followTarget] || 'Follow: Off';
      btn.classList.toggle('active', !!followTarget);
      btn.title = 'Cycle Follow Camera: Train → Boat → Bus → Off (F)';
    }
    if (followTarget) {
      if (!showAnimations) {
        showAnimations = true;
        startAnimLoop();
      }
      if (!keepZoom && cssScale() < 0.75) {
        animateCamera(1.0 * dpr, getCenterUV().u, getCenterUV().v, 360, true);
      }
      showFollowInspector(followTarget, !keepZoom);
      if (glide && fixedAnimTime === null) glideUntil = performance.now() + 1100;
      updateFollowCamera(getAnimTimeSec(), !glide || fixedAnimTime !== null, 0.016, true);
      scheduleDraw();
    }
  }

  function setCinemaMode(enabled) {
    cinemaMode = !!enabled;
    document.body.classList.toggle('cinema-mode', cinemaMode);
    const btn = document.getElementById('btn-cinema');
    if (btn) btn.classList.toggle('active', cinemaMode);
    if (cinemaMode) startFilm(); else stopFilm();
    setTimeout(() => { resizeViewport(); scheduleDraw(); }, 30);
  }

  // The cinema mode films by itself (js/ui/cinema.js decides and moves the camera, js/render/lens.js paints what lies between two shots)
  const lens = createLens();
  canvas.after(lens.layer);
  const paths = {};
  let film = null, filming = false, filmPose = null, filmHeld = 0, awake = null, wasBetween = null, filmPace = 0.016, sharpFilm = false;
  const plugin = (id) => livingEngine._pluginMap.get(id);
  const told = (id) => { const p = plugin(id); if (!p || !p.getAudioSignals) return []; try { return p.getAudioSignals(livingEngine._ctx) || []; } catch { return []; } };
  const filmWorld = {
    dims: () => { const { width, height } = getWorldSize(); return [width, height]; },
    size: () => [canvas.width / dpr, canvas.height / dpr],
    inside: (u, v) => isInsideKilchberg(u, v),
    grain: () => dpr,
    night: () => currentMode === 'night',
    toHour: () => { const c = livingEngine._ctx.clock; return Number.isFinite(c.zurichSecOfDay) && (c.clockMode === 'live' || c.clockMode === 'manual') ? 3600 - (c.zurichSecOfDay % 3600) : 9999; },
    trains: () => plugin('trains').getAudioSignals(livingEngine._ctx),
    boats: () => plugin('vessels').getAudioSignals(livingEngine._ctx).map((b) => ({ ...b, speed: b.docked ? 0 : b.ratio, big: b.kind === 'zsg_steamer' || /^zsg_/.test(b.id) })),
    cars: () => { const T = theTown(); return T ? T.trafficSim.getActiveVehiclePositions().filter((c) => isInsideKilchberg(c.u, c.v)).map((c) => ({ ...c, speed: c.speedMps })) : []; },
    people: () => { const T = theTown(); return T ? T.pedSim.getActivePedestrianPositions().filter((p) => p.state === 'walking') : []; },
    animals: () => { const p = plugin('nature'); return p && p.getAnimals ? p.getAnimals().filter((a) => isInsideKilchberg(a.u, a.v)) : []; },
    scenes: () => { const c = livingEngine._ctx, w = c.weather; return scenesNow(FINDS, c.clock, (w && w.snowCover) || 0, told); },
    behind: (p) => { const { width, height } = getWorldSize(), d = livingEngine._ctx.depthMgr; return !!(d && d.isOccludedAt && Number.isFinite(p.d16) && d.isOccludedAt(p.u * width, p.v * height, p.d16, width, height)); },
    near() {
      const { width, height } = getWorldSize(), s = camState.scale, r = 0.6 * canvas.width / s, q = 0.6 * canvas.height / s, x = (canvas.width / 2 - camState.offsetX) / s, y = (canvas.height / 2 - camState.offsetY) / s;
      const here = (e) => Math.abs(e.u * width - x) < r && Math.abs(e.v * height - y) < q;
      const about = filmWorld.people().filter(here), crowd = about.slice(0, 60).map((p) => ({ sort: 'walk', id: p.id, crowd: about.filter((q) => Math.abs(q.u - p.u) < 0.012 && Math.abs(q.v - p.v) < 0.025).length, p })).filter((e) => e.crowd >= 5 && !filmWorld.behind(e.p));
      return [...filmWorld.trains().filter((t) => here(t) && !t.hidden && t.mid > 0.08 && t.mid < 0.8).map((t) => ({ sort: 'train', id: t.id })), ...filmWorld.boats().filter((b) => here(b) && b.speed > 0).map((b) => ({ sort: 'boat', id: b.id, big: b.big })), ...filmWorld.cars().filter((c) => here(c) && c.speed > 3).map((c) => ({ sort: 'car', id: c.id, bus: c.kind === 'bus' })),
        ...filmWorld.animals().filter((a) => here(a) && (a.air ? a.speed > 2 && a.soars : a.large && a.speed > 0.1) && !filmWorld.behind(a)).map((a) => ({ sort: 'animal', id: a.id, soars: a.soars })), ...crowd];
    },
    where({ sort, id }) {
      const { width, height } = getWorldSize();
      if (sort === 'train') return filmWorld.trains().find((t) => t.id === id) || null;
      if (sort === 'boat') return plugin('vessels').getAudioSignals(livingEngine._ctx).find((b) => b.id === id) || null;
      if (sort === 'animal') return plugin('nature').getAnimals(id)[0] || null;
      if (sort === 'scene') { const e = filmWorld.scenes().find((q) => q.id === id); return e ? { u: e.at[0], v: e.at[1] } : null; }
      const T = theTown(); if (sort === 'walk') return T && T.pedSim.placeOf(id);
      const p = T && T.trafficSim.getFollowTarget(`ent:${id}`, width, height); return p ? { u: p.wx / width, v: p.wy / height } : null;
    },
    path(name) {
      if (name in paths) return paths[name];
      const list = name === 'shore' ? [[0.875, 0.345], [0.8, 0.4], [0.735, 0.452], [0.668, 0.505], [0.6, 0.572], [0.55, 0.618], [0.49, 0.665], [0.43, 0.715], [0.375, 0.765], [0.325, 0.808]]
        : (name === 'rail' ? animData.trains[0] : animData.roads[{ lakeroad: 0, motorway: 4, oldroad: 6 }[name]] || { pts: [] }).pts.filter((_, i) => i % 12 === 0).map((p) => [p[0], p[1]]);
      return (paths[name] = list.filter((p) => [[0, 0], [0.03, 0], [-0.03, 0], [0, 0.05], [0, -0.05]].every(([a, b]) => isInsideKilchberg(p[0] + a, p[1] + b))));
    },
    ready: () => lastTileStats.loaded >= lastTileStats.visible && tileMgr.getStats().stale === 0 && (!theTown() || !!overviewImages[currentMode]),
    ahead(poses) {
      const { width, height } = getWorldSize(), ov = overviewImages[currentMode], raw = ov ? ov.naturalWidth || ov.width : 0;
      for (const p of poses) { const scale = p.z * dpr; tileMgr.ahead({ width: canvas.width, height: canvas.height, scale, offsetX: canvas.width / 2 - p.x * scale, offsetY: canvas.height / 2 - p.y * scale, worldW: width, worldH: height, overview: ov, ovThreshold: raw ? Math.max(raw * 1.2, 6400) : 0 }, currentMode); }
    },
  };
  /** The whole map with the towns around it, as a small picture for the changes of shots. It is made anew when the light, the season or the towns have changed. */
  let wholeMap = null;
  function filmMap() {
    const { width, height } = getWorldSize(), ov = overviewImages[currentMode], name = surroundingsRenderer.getShown().split('|').slice(0, -1).join('|');
    if (ov && (!wholeMap || wholeMap.of !== ov || wholeMap.name !== name)) {
      const c = document.createElement('canvas'); c.width = Math.min(3500, getOverviewMip(currentMode, ov).width || 3500); c.height = Math.round((c.width * height) / width); const g = c.getContext('2d', { alpha: false });
      g.fillStyle = MODE_BACKDROPS[currentMode] || '#141c2b'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(getOverviewMip(currentMode, ov), 0, 0, c.width, c.height); surroundingsRenderer.paintAll(g, c.width / width); wholeMap = { c, of: ov, name };
    }
    return { ov: wholeMap && wholeMap.c, W: width, H: height, backdrop: MODE_BACKDROPS[currentMode] || '#141c2b', sky: currentMode === 'sunset' || currentMode === 'night' ? currentMode : 'day' };
  }
  function stayAwake() { if (film && navigator.wakeLock && !document.hidden && !awake) navigator.wakeLock.request('screen').then((l) => { awake = l; l.addEventListener('release', () => { awake = null; }); if (!film) l.release(); }).catch(() => {}); }
  function startFilm() {
    if (fixedAnimTime !== null || film) return;
    if (timelapseCtrl.isRunning()) timelapseCtrl.stop({ returnToPresent: false });
    if (followTarget) setFollowMode(null);
    lifeCard.close(); selectedEntity = null; camCtrl.cancelMotion(); if (!showAnimations) setAnimations(true);
    film = createCinema({ world: filmWorld, seed: Math.floor(Date.now() / 1000) | 0, calm: !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches), tempo: Number(urlParams.get('tempo')) || 1 });
    filmHeld = 0; wasBetween = null; filming = true; filmPace = 0.016; document.body.classList.add('cinema-playing'); stayAwake();
  }
  function stopFilm() {
    if (!film) return; leanFilm(0); film = null; filming = false; filmPose = null; lens.forget(); wholeMap = null; document.body.classList.remove('cinema-playing'); if (awake) awake.release().catch(() => {}); clampOffsets(); updateZoomReadout();
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
  }
  /** Somebody moves the map: the film waits, and goes on from there eight seconds after the last touch (later when they follow somebody). */
  let leaning = false;
  /** Tilts the finished picture back (degrees) and leans it: what is above lies further away, as from a low flight. It is enlarged by just so much that no corner is left empty. */
  function leanFilm(deg, back = 0) {
    if (Math.abs(deg) < 0.02 && back < 0.05) { if (leaning) { canvas.style.transition = 'transform 0.35s ease-out, opacity 0.22s ease-out'; canvas.style.transform = lens.layer.style.transform = ''; } leaning = false; return; }
    const w = canvas.width / dpr, h = canvas.height / dpr, far = Math.max(w, h) * 0.95, a = (deg * Math.PI) / 180, b = (back * Math.PI) / 180, sa = Math.sin(a), ca = Math.cos(a), sb = Math.sin(b), cb = Math.cos(b); let lo = 1, hi = 2.2;
    const covers = (s) => [[-1, -1], [1, -1], [-1, 1], [1, 1]].every(([i, k]) => { const X = (i * w) / 2, Y = (k * h) / 2, y1 = (Y * far) / (s * cb * far + Y * sb), x1 = (X * (far - y1 * sb)) / (s * far); return Math.abs(x1 * ca + y1 * sa) <= w / 2 && Math.abs(y1 * ca - x1 * sa) <= h / 2; });
    for (let i = 0; i < 16; i++) { const m = (lo + hi) / 2; if (covers(m)) hi = m; else lo = m; }
    if (!leaning) canvas.style.transition = 'opacity 0.22s ease-out'; leaning = true; canvas.style.transform = lens.layer.style.transform = `perspective(${far.toFixed(1)}px) scale(${(hi * 1.002).toFixed(5)}) rotateX(${back.toFixed(3)}deg) rotate(${deg.toFixed(3)}deg)`;
  }
  function holdFilm() { if (!film) return; leanFilm(0); lens.clear(); filming = false; filmPose = null; wasBetween = null; filmHeld = performance.now(); }
  function stepFilm(dt) {
    if (!livingInitialized || !theTown() || !plugin('trains')) return;                    // it begins when the village is there
    if (!filming) { if (activePointers.size || camCtrl.isMoving()) filmHeld = performance.now(); if (performance.now() - filmHeld < (followTarget ? 25000 : 8000)) return; filming = true; if (followTarget) setFollowMode(null); lifeCard.close(); selectedEntity = null; lens.keep(canvas, filmMap(), dpr); const s = camState.scale; film.resume({ x: (canvas.width / 2 - camState.offsetX) / s, y: (canvas.height / 2 - camState.offsetY) / s, z: s / dpr }); wasBetween = film.between(); }
    if (!wholeMap) lens.paint(filmMap().sky);                                               // painted before the first flight, not during it
    if (dt > 1) dt = 0.016;
    if (!film.between() && dt < 0.2) { filmPace += (dt - filmPace) * 0.01; if (filmPace > 0.025) sharpFilm = true; }      // too slow for the soft edges: without them from here on
    filmPose = film.step(Math.min(0.1, dt)); if (!filmPose) return;
    leanFilm(filmPose.lean, filmPose.tilt * (canvas.width > canvas.height ? 24 : 15));
    const c = film.between(); if (c && c !== wasBetween) lens.keep(canvas, filmMap(), dpr); wasBetween = c;                                     // the canvas still shows the last picture of the old shot
    camState.scale = camState.targetScale = clampScale(filmPose.z * dpr); camState.offsetX = canvas.width / 2 - filmPose.x * camState.scale; camState.offsetY = canvas.height / 2 - filmPose.y * camState.scale; camState.vx = camState.vy = 0; clampOffsets();
    if (filmPose.even && filmPace > 0.0145) { camState.offsetX = Math.round(camState.offsetX); camState.offsetY = Math.round(camState.offsetY); }      // it moves by whole pixels anyway: keep it exactly on them (not on screens with more than 60 pictures a second)
  }
  /** The first part of a change of shots shows the old picture and the map only: what lies under it need not be drawn. */
  function filmCovers() { const c = filming && filmPose && film.between(); return !!c && c.phase === 'out' && c.kind !== 'fade'; }
  function drawLens() {
    if (!filming || !filmPose) return; const c = film.between(), z = camState.scale / dpr, now = { x: (canvas.width / 2 - camState.offsetX) / camState.scale, y: (canvas.height / 2 - camState.offsetY) / camState.scale, z };
    if (c && c.phase !== 'in') { lens.clear(); lens.between(ctx, canvas, dpr, c, now, filmMap()); return; }
    if (c) lens.between(ctx, canvas, dpr, c, now, filmMap());
    const landed = c ? Math.min(1, Math.max(0, (c.at / c.IN - 0.7) / 0.3)) : 1;                 // the soft edges come once the new picture has almost come to rest
    lens.soften(canvas, dpr, c ? 0 : filmPose.rush, sharpFilm ? 0 : landed * Math.min(1, Math.max(0, (z - 0.3) / 0.4)) * 0.9, filmPose.eye && { x: 0.5 + ((filmPose.eye[0] - now.x) * z * dpr) / canvas.width, y: 0.5 + ((filmPose.eye[1] - now.y) * z * dpr) / canvas.height, much: filmPose.focus * 0.8 });
  }

  function updateFollowCamera(tSec, snap, dt = 0.016, stepSimIfNeeded = false) {
    if (!followTarget || !animData || !livingInitialized) return;
    const { width: worldW, height: worldH } = getWorldSize();
    if (stepSimIfNeeded) {
      livingEngine.update(tSec, dt, currentMode);
    }
    const targetPos = livingEngine.getFollowTarget(followTarget, worldW, worldH, followSeen);
    if (!targetPos) {                                                  // gone: indoors, under water, out of Kilchberg
      if (/^(ent|citizen):/.test(followTarget)) { if (!followLost) followLost = performance.now(); else if (performance.now() - followLost > (followTarget.startsWith('ent:') ? 2500 : 20000)) { setFollowMode(null); lifeCard.refresh(); } }
      return;                                                          // the camera waits where it was
    }
    followLost = 0; followSeen = { wx: targetPos.wx, wy: targetPos.wy };
    const b = beside();
    const desiredX = canvas.width * 0.5 + b.x - targetPos.wx * camState.scale;
    const desiredY = canvas.height * 0.5 + b.y - targetPos.wy * camState.scale;
    const jumpDist = Math.hypot(desiredX - camState.offsetX, desiredY - camState.offsetY);
    if (snap || (jumpDist > canvas.width * 0.8 && performance.now() > glideUntil)) {
      camState.offsetX = desiredX;
      camState.offsetY = desiredY;
      clampOffsets();
    } else {
      camCtrl.followStep(desiredX, desiredY, dt);
    }
  }

  let p95Dirty = false;
  function recordFrameTiming(frameMs) {
    if (!(frameMs > 0 && frameMs < 1000)) return;
    lastFrameMs = frameMs;
    if (frameMs > 28) droppedFrames++;
    frameDurations.push(frameMs);
    if (frameDurations.length > MAX_FRAME_SAMPLES) frameDurations.shift();
    p95Dirty = true;
  }

  function getP95FrameMs() {
    if (!p95Dirty) return p95FrameMs;
    p95Dirty = false;
    if (frameDurations.length >= 4) {
      const sorted = frameDurations.slice().sort((a, b) => a - b);
      const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
      p95FrameMs = sorted[idx];
    } else if (frameDurations.length > 0) {
      p95FrameMs = frameDurations[frameDurations.length - 1];
    }
    return p95FrameMs;
  }

  // Single unified 60fps requestAnimationFrame loop (guarantees <= 1 pending rAF at all times)
  function startAnimLoop() {
    if (!rafId && !document.hidden) {
      lastRafTs = 0;
      rafId = requestAnimationFrame(frameTick);
    }
  }

  function stopAnimLoop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    lastRafTs = 0;
  }

  let sceneReady = fixedAnimTime !== null;
  let lastBehindBar = -1e9;
  let behindBarSince = 0;
  function frameTick(nowMs) {
    const tickT0 = performance.now();
    rafId = 0;
    if (document.hidden) {
      lastRafTs = 0;
      return;
    }
    const frameMs = lastRafTs > 0 ? (nowMs - lastRafTs) : 16.67;
    lastRafTs = nowMs;
    const wallDt = Math.max(0.001, Math.min(2.0, frameMs * 0.001));
    const dt = Math.max(0.001, Math.min(0.05, frameMs * 0.001));

    const { width: worldW, height: worldH } = getWorldSize();
    const camChanged = camCtrl.step(dt, nowMs, {
      vpW: canvas.width || 1,
      vpH: canvas.height || 1,
      worldW,
      worldH,
      dpr,
    });
    if (camChanged) {
      updateZoomReadout();
    }

    // Step 24h Time-Lapse controller & modular LivingEngine ONCE per frame at full 60fps+
    let animSec = null;
    let frameClockSnap = null;
    let frameWeatherSnap = null;
    if (animData && livingInitialized) {
      let tlState = null;
      if (fixedAnimTime === null && showAnimations) {
        if (timelapseCtrl.isRunning() && !timelapseCtrl.isPaused()) {
          tlState = timelapseCtrl.tick(wallDt);
          const mRate = (tlState && Number.isFinite(tlState.motionRate) && tlState.motionRate > 0) ? tlState.motionRate : 1;
          liveAnimSec += Math.min(0.25, wallDt) * mRate;
        } else {
          liveAnimSec += wallDt;
        }
      }
      animSec = getAnimTimeSec();
      const dateNow = Date.now();
      const vsyncEpoch = (typeof performance !== 'undefined' && performance.timeOrigin)
        ? (performance.timeOrigin + nowMs)
        : dateNow;
      const epochNow = Math.abs(vsyncEpoch - dateNow) < 50 ? vsyncEpoch : dateNow;
      frameClockSnap = fixedAnimTime !== null
        ? livingRuntime.getClockSnapshot(animSec)
        : livingRuntime.sampleClock(animSec, epochNow);
      frameWeatherSnap = weatherService.getSnapshot(frameClockSnap);
      if (livingEngine._ctx) {
        livingEngine._ctx.clock = frameClockSnap;
        livingEngine._ctx.weather = frameWeatherSnap;
        if (livingEngine._ctx.shared) livingEngine._ctx.shared.weather = frameWeatherSnap;
      }
      livingEngine.update(animSec, dt, currentMode, frameClockSnap, frameWeatherSnap);
      updateClockHud(false, frameClockSnap);
      updateWeatherHud(false, frameWeatherSnap);
      if (tlState) {
        updateTimelapseHud(tlState, frameClockSnap);
      }
      if (
        fixedAnimTime === null
        && !timelapseCtrl.isRunning()
        && frameClockSnap
        && frameClockSnap.effectivePreset
        && frameClockSnap.effectivePreset !== currentMode
      ) {
        switchLightingMode(frameClockSnap.effectivePreset);
      }
      if (followTarget && !timelapseCtrl.isRunning()) {
        updateFollowCamera(animSec, false, dt, false);
      }
      if (film) stepFilm(wallDt);
    }

    lastSimMs = performance.now() - tickT0;
    // Behind the loading bar the picture is drawn once a second only; the time goes into the town and the clouds instead.
    const behindBar = !sceneReady && livingInitialized && !bootLoader.getState().done && nowMs - lastBehindBar < 1000;
    if (!behindBar) lastBehindBar = nowMs;
    const activeFades = behindBar ? livingEngine.prepare() : draw(nowMs, animSec, frameClockSnap, frameWeatherSnap);
    if (!sceneReady && livingInitialized && livingEngine._ctx) {        // the bar goes once the town and the clouds are there
      const sh = livingEngine._ctx.shared || {};
      behindBarSince = behindBarSince || nowMs;
      const people = !sh.town || sh.town.ready || nowMs - behindBarSince > 5000;       // on a very slow phone they come in a little later
      if (people) bootLoader.completeMilestone('people', 'Getting the clouds…');
      if (sh.cloudsReady) bootLoader.completeMilestone('clouds');
      if (people && sh.cloudsReady) sceneReady = true;
    }
    lastWorkMs = performance.now() - tickT0;
    if (window.__panProbe) {
      window.__panProbe.push([lastWorkMs, lastTileStats.visible, lastTileStats.loaded, lastTileStats.deferred, camCtrl.isMoving() ? 1 : 0, lastSimMs, ...lastSeg]);
    }
    recordFrameTiming(frameMs);
    if (fixedAnimTime === null && !timelapseCtrl.isRunning()) {
      const c = filming && film && film.between();                      // in the cinema mode the fineness changes only while the old picture flies away
      if (!filming) pace.note(frameMs, camCtrl.isMoving() || activePointers.size > 0); else if (!c) pace.note(frameMs, true); else if (c.phase === 'out' && c.kind !== 'fade') pace.note(500, false);
    }

    const keepRunning = (showAnimations && !!animData && fixedAnimTime === null)
      || timelapseCtrl.isRunning()
      || camCtrl.isAnimating()
      || activeFades
      || needsDraw;
    if (keepRunning && !document.hidden) {
      if (!rafId) rafId = requestAnimationFrame(frameTick);
    } else if (!rafId) {
      lastRafTs = 0;
    }
  }

  const btnFollow = document.getElementById('btn-follow');
  if (btnFollow) {
    btnFollow.title = 'Cycle Follow Camera: Train → Boat → Bus → Off (F)';
    btnFollow.addEventListener('click', () => {
      const next = !followTarget
        ? 'train'
        : (followTarget === 'train' ? 'boat' : (followTarget === 'boat' ? 'bus' : null));
      setFollowMode(next);
    });
  }

  const btnCinema = document.getElementById('btn-cinema');
  if (btnCinema) {
    btnCinema.addEventListener('click', () => {
      setCinemaMode(!cinemaMode);
      if (film && document.documentElement.requestFullscreen && !document.fullscreenElement) document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
    });
    document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && film) setCinemaMode(false); });
  }
  const btnExitCinema = document.getElementById('btn-exit-cinema');
  if (btnExitCinema) {
    btnExitCinema.addEventListener('click', () => setCinemaMode(false));
  }

  function setAnimations(on) {
    showAnimations = !!on;
    if (showAnimations) {
      startAnimLoop();
    } else {
      stopAnimLoop();
      scheduleDraw();
    }
  }

  audioEngine.bindUI();
  audioEngine.startClock();

  document.addEventListener('visibilitychange', () => {
    audioEngine.handleVisibilityChange(document.hidden);
    stayAwake();
    if (document.hidden) {
      camCtrl.clearHeldKeys();
      stopAnimLoop();
    } else if (showAnimations && animData) {
      startAnimLoop();
    }
  });

  const btnWheelMode = document.getElementById('btn-wheel-mode');
  if (btnWheelMode) {
    btnWheelMode.addEventListener('click', (e) => {
      wheelMode = wheelMode === 'zoom' ? 'pan' : 'zoom';
      const isPan = wheelMode === 'pan';
      e.currentTarget.textContent = isPan ? 'Scroll: Pan' : 'Scroll: Zoom';
      e.currentTarget.classList.toggle('active', isPan);
    });
  }

  const btnTogglePins = document.getElementById('btn-toggle-pins');
  if (btnTogglePins) {
    btnTogglePins.addEventListener('click', (e) => {
      showPins = !showPins;
      e.currentTarget.classList.toggle('active', showPins);
      scheduleDraw();
    });
  }

  const btnToggleLoupe = document.getElementById('btn-toggle-loupe');
  if (btnToggleLoupe && loupeCanvas) {
    btnToggleLoupe.addEventListener('click', (e) => {
      showLoupe = !showLoupe;
      e.currentTarget.classList.toggle('active', showLoupe);
      loupeCanvas.classList.toggle('hidden', !showLoupe);
      scheduleDraw();
    });
  }

  window.addEventListener('resize', () => resizeViewport());
  if (window.ResizeObserver) {
    new ResizeObserver(() => resizeViewport()).observe(viewport);
  }
  // Moving the window between a Retina and a standard monitor changes devicePixelRatio without a resize
  try {
    window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`).addEventListener('change', () => resizeViewport());
  } catch (_) { /* older browsers */ }

  if (urlParams.get('pins') === '0') {
    showPins = false;
    const btnPins = document.getElementById('btn-toggle-pins');
    if (btnPins) btnPins.classList.remove('active');
  }
  if (urlParams.get('cinema') === '1') {
    setCinemaMode(true);
  }
  const initMode = fixedAnimTime !== null
    ? (explicitMode || 'day')
    : (explicitMode || initClockSnap.effectivePreset || 'day');
  // Always normalise the preset (malformed ?mode= falls back to live solar preset or day under ?t=)
  currentMode = initMode;
  tileMgr.setMode(currentMode);
  document.body.dataset.mode = currentMode;
  document.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.mode === currentMode));
  updateClockHud(true, initClockSnap);
  updateWeatherHud(true, initWeatherSnap);
  resizeViewport();

  // ---------------------------------------------------------------------------
  // Swiss cartographic chrome: collapsible inspector, mixer, share & postcard
  // ---------------------------------------------------------------------------
  let sidebarCollapsed = false;
  const btnSidebar = document.getElementById('btn-toggle-sidebar');
  const narrowQuery = window.matchMedia('(max-width: 760px)');

  function setSidebarCollapsed(collapsed) {
    sidebarCollapsed = !!collapsed;
    document.body.classList.toggle('sidebar-collapsed', sidebarCollapsed);
    if (btnSidebar) {
      btnSidebar.classList.toggle('active', !sidebarCollapsed);
      btnSidebar.setAttribute('aria-expanded', sidebarCollapsed ? 'false' : 'true');
    }
    resizeViewport();
  }
  if (btnSidebar) btnSidebar.addEventListener('click', () => setSidebarCollapsed(!sidebarCollapsed));
  // Phones start with the inspector as a closed drawer so the map gets the whole screen
  setSidebarCollapsed(narrowQuery.matches && urlParams.get('sidebar') !== '1');

  const toastEl = document.getElementById('toast');
  let toastTimer = null;
  function showToast(msg, picture = '') {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.toggle('has-stamp', !!picture);
    if (picture) toastEl.insertAdjacentHTML('afterbegin', picture);
    toastEl.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), picture ? 3600 : 2200);
  }

  // Audio layer mixer UI is bound via audioEngine.bindUI()

  // ---- Share permalink & postcard PNG
  function buildPermalink() {
    const c = getCenterUV();
    const p = new URLSearchParams();
    p.set('mode', currentMode);
    p.set('zoom', cssScale().toFixed(3));
    p.set('u', c.u.toFixed(5));
    p.set('v', c.v.toFixed(5));
    if (!showPins) p.set('pins', '0');
    if (followTarget) p.set('follow', followTarget);
    const weatherSnap = weatherService.getSnapshot(livingRuntime.getClockSnapshot(getAnimTimeSec()));
    if (weatherSnap && weatherSnap.seasonMode && weatherSnap.seasonMode !== 'auto') {
      p.set('season', weatherSnap.seasonMode);
    }
    if (weatherSnap && weatherSnap.weatherMode && weatherSnap.weatherMode !== 'live') {
      p.set('weather', weatherSnap.weatherMode);
    }
    return `${window.location.href.split('#')[0].split('?')[0]}?${p.toString()}`;
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) { /* fall through to legacy path */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand && document.execCommand('copy');
      ta.remove();
      return !!ok;
    } catch (_) {
      return false;
    }
  }

  const btnShare = document.getElementById('btn-share');
  if (btnShare) {
    btnShare.addEventListener('click', async () => {
      const link = buildPermalink();
      const copied = await copyText(link);
      safeReplaceState(link);
      showToast(copied ? 'Permalink copied to clipboard' : 'Permalink set in the address bar');
    });
  }

  const btnPostcard = document.getElementById('btn-postcard');
  if (btnPostcard) {
    btnPostcard.addEventListener('click', async () => {
      const clockSnap = livingRuntime.getClockSnapshot(getAnimTimeSec());
      const weatherSnap = weatherService.getSnapshot(clockSnap);
      const citizensTelemetry = livingRuntime.getCitizensTelemetry();
      try {
        const res = await downloadPixelPostcard({
          sourceCanvas: canvas,
          clockSnap,
          weatherSnap,
          citizensTelemetry,
          title: 'KILCHBERG ZH',
        });
        showToast(res && res.ok ? 'Postcard saved' : 'Postcard export unavailable');
      } catch (_) {
        showToast('Postcard export unavailable');
      }
    });
  }

  // Compass rose: the camera looks from azimuth 102°, so true north is rotated off screen-up
  (function initCompass() {
    const rose = document.getElementById('compass-rose');
    if (!rose) return;
    const az = 102;
    // screen-up looks toward bearing (az+180); north is therefore (360 - (az+180)) clockwise from up
    rose.style.transform = `rotate(${(540 - az) % 360}deg)`;
  })();

  const DEFAULT_START_POSE = { u: 0.5196, v: 0.5078, zoom: 0.1 };
  const PORTRAIT_START_POSE = { u: 0.4850, v: 0.4520, zoom: 0.135 };

  // Expandable data & audio attribution popover (desktop + mobile)
  const dataAttrEl = document.getElementById('data-attribution');
  const dataAttrToggleBtn = document.getElementById('data-attr-toggle');
  const dataAttrCloseBtn = document.getElementById('data-attr-close');
  const attrSoundDetails = document.getElementById('attr-sound-details');
  const attrSoundTableWrap = document.getElementById('attr-sound-table-wrap');
  let attrSoundLoaded = false;

  function setDataAttrExpanded(open) {
    if (!dataAttrEl || !dataAttrToggleBtn) return;
    dataAttrEl.classList.toggle('is-expanded', open);
    dataAttrToggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function appendMdCell(parent, raw) {
    const m = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(raw);
    if (m && /^https?:\/\//i.test(m[2])) {
      const a = document.createElement('a');
      a.href = m[2];
      a.textContent = m[1];
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      parent.appendChild(a);
    } else {
      parent.textContent = raw;
    }
  }

  async function loadSoundCreditsTable() {
    if (attrSoundLoaded || !attrSoundTableWrap) return;
    attrSoundLoaded = true;
    try {
      const res = await fetch(`assets/sound/CREDITS.md?v=${ASSET_VER}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const md = await res.text();
      const rows = [];
      for (const line of md.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('|')) continue;
        const cells = trimmed.slice(1, trimmed.endsWith('|') ? -1 : undefined).split('|').map((c) => c.trim());
        if (cells.length < 4) continue;
        if (cells[0] === 'Sound' || /^:?-{2,}:?$/.test(cells[0])) continue;
        rows.push(cells);
      }
      const frag = document.createDocumentFragment();
      const table = document.createElement('table');
      table.className = 'attr-sound-table';
      const thead = document.createElement('thead');
      const htr = document.createElement('tr');
      for (const h of ['Sound', 'Recording', 'By', 'Licence']) {
        const th = document.createElement('th');
        th.textContent = h;
        htr.appendChild(th);
      }
      thead.appendChild(htr);
      table.appendChild(thead);
      const tbody = document.createElement('tbody');
      for (const cells of rows) {
        const tr = document.createElement('tr');
        for (let i = 0; i < 4; i++) {
          const td = document.createElement('td');
          if (i === 1 || i === 3) appendMdCell(td, cells[i]);
          else td.textContent = cells[i];
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
      frag.appendChild(table);
      const foot = document.createElement('div');
      foot.className = 'attr-sound-foot';
      const fullLink = document.createElement('a');
      fullLink.href = 'assets/sound/CREDITS.md';
      fullLink.target = '_blank';
      fullLink.rel = 'noopener noreferrer';
      fullLink.textContent = `${rows.length} entries · Raw CREDITS.md`;
      foot.appendChild(fullLink);
      frag.appendChild(foot);
      attrSoundTableWrap.textContent = '';
      attrSoundTableWrap.appendChild(frag);
    } catch (_) {
      attrSoundLoaded = false;
      attrSoundTableWrap.textContent = 'Could not load inline table. ';
      const link = document.createElement('a');
      link.href = 'assets/sound/CREDITS.md';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = 'Open CREDITS.md';
      attrSoundTableWrap.appendChild(link);
    }
  }

  if (dataAttrEl && dataAttrToggleBtn) {
    dataAttrToggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setDataAttrExpanded(!dataAttrEl.classList.contains('is-expanded'));
    });
    if (dataAttrCloseBtn) {
      dataAttrCloseBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        setDataAttrExpanded(false);
      });
    }
    for (const evt of ['wheel', 'dblclick', 'touchmove']) {
      dataAttrEl.addEventListener(evt, (e) => e.stopPropagation(), { passive: true });
    }
    if (attrSoundDetails) {
      attrSoundDetails.addEventListener('toggle', () => {
        if (attrSoundDetails.open) loadSoundCreditsTable();
      });
    }
    document.addEventListener('pointerdown', (e) => {
      if (dataAttrEl.classList.contains('is-expanded') && !e.target.closest('#data-attribution')) {
        setDataAttrExpanded(false);
      }
    });
  }

  function getDefaultStartPose() {
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    if (fixedAnimTime === null && vh > vw * 1.08) {
      return PORTRAIT_START_POSE;
    }
    return DEFAULT_START_POSE;
  }

  function applyInitialView() {
    const defPose = getDefaultStartPose();
    const qLandmarkId = (urlParams.get('landmark') || '').trim();
    const qLandmark = (qLandmarkId && meta && Array.isArray(meta.landmarks))
      ? meta.landmarks.find((l) => l.id === qLandmarkId)
      : null;
    const qZoom = parseFloat(urlParams.get('zoom'));
    const qU = parseFloat(urlParams.get('u'));
    const qV = parseFloat(urlParams.get('v'));
    if (qLandmark) {
      flyToLandmark(qLandmark, (Number.isFinite(qZoom) && qZoom > 0) ? qZoom : null, true);
    } else if (Number.isFinite(qZoom) && qZoom > 0) {
      const cu = Number.isFinite(qU) ? Math.min(1, Math.max(0, qU)) : defPose.u;
      const cv = Number.isFinite(qV) ? Math.min(1, Math.max(0, qV)) : defPose.v;
      camCtrl.setView(cu, cv, clampScale(qZoom * dpr));
      updateZoomReadout();
      draw();
    } else {
      camCtrl.setView(defPose.u, defPose.v, clampScale(defPose.zoom * dpr));
      updateZoomReadout();
      draw();
    }
  }

  function scheduleIdleOtherModePreload() {
    if (fixedAnimTime !== null) return;
    const conn = typeof navigator !== 'undefined' ? navigator.connection : null;
    if (conn && conn.saveData) return;
    const modesToPreload = ['day', 'sunset', 'night'].filter((m) => m !== currentMode);
    let idx = 0;
    const runNext = () => {
      if (idx >= modesToPreload.length) return;
      if (document.hidden || camCtrl.isMoving() || tileMgr.getStats().inflight > 0) {
        setTimeout(scheduleNext, 1500);
        return;
      }
      const m = modesToPreload[idx++];
      Promise.all([loadTileManifest(m), loadModeOverview(m)]).finally(() => {
        if (idx < modesToPreload.length) setTimeout(scheduleNext, 800);
      });
    };
    const scheduleNext = () => {
      if (typeof requestIdleCallback === 'function') {
        requestIdleCallback(() => runNext(), { timeout: 3000 });
      } else {
        setTimeout(runNext, 200);
      }
    };
    setTimeout(scheduleNext, 4500);
  }

  // Boot
  {
    const snap = livingRuntime.getClockSnapshot(fixedAnimTime !== null ? fixedAnimTime : 0);
    syncLook(weatherService.getSnapshot(snap), snap);
  }
  const liveWeatherP = weatherService.refreshLive();                       // asked for at once, so that sky and clouds are right from the first picture
  const stage1OverviewP = loadModeOverview(currentMode);
  const stage1ManifestP = loadTileManifest(currentMode);
  const stage1MetaP = fetch(`data/kilchberg_interactive.json?v=${ASSET_VER}`).then((r) => r.json()).catch(() => null);
  const stage2DepthP = Promise.all([depthMgr.loadDepthMap(ASSET_VER, look.leaf < 0.5), depthMgr.loadSurface(ASSET_VER), depthMgr.loadGround(ASSET_VER), surroundingsRenderer.load(ASSET_VER, { still: fixedAnimTime !== null })]);
  const stage2AnimP = fetch(`data/kilchberg_animations.json?v=${ASSET_VER}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const stage2PlacesP = fetch(`data/kilchberg_places.json?v=${ASSET_VER}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const stage2TownP = fetch(`data/kilchberg_town.json?v=${ASSET_VER}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const stage2NatureP = fetch(`data/kilchberg_nature.json?v=${ASSET_VER}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (fixedAnimTime === null) stage2NatureP.then((d) => { if (livingEngine._ctx) livingEngine._ctx.natureData = d; });      // the animals come when they are there
  const stage3CitizensP = fetch(`data/kilchberg_citizens.json?v=${ASSET_VER}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);

  if (fixedAnimTime !== null) {
    // Deterministic (?t=) boot: full synchronous completion before populateSidebar() + Frame 1 draw()
    Promise.all([
      stage1OverviewP,
      stage1ManifestP,
      stage2DepthP,
      stage1MetaP,
      stage2AnimP,
      stage2PlacesP,
      stage3CitizensP,
      stage2TownP,
      stage2NatureP,
    ]).then(([_, __, ___, loadedMeta, loadedAnim, loadedPlaces, loadedCitizens, loadedTown, loadedNature]) => {
      if (livingEngine._ctx) livingEngine._ctx.natureData = loadedNature;
      meta = loadedMeta;
      animData = loadedAnim;
      depthMgr.setAnimData(animData);
      const bootClockSnap = livingRuntime.getClockSnapshot(fixedAnimTime);
      const bootWeatherSnap = weatherService.getSnapshot(bootClockSnap);
      if (loadedCitizens) {
        specRegistry.loadCitizensJson(loadedCitizens, { replace: true });
      }
      if (livingEngine._ctx) {
        livingEngine._ctx.interactiveData = meta;
        livingEngine._ctx.placesData = loadedPlaces;
        livingEngine._ctx.townData = loadedTown;
        livingEngine._ctx._weatherSource = weatherService;
        livingEngine._ctx.clock = bootClockSnap;
        livingEngine._ctx.weather = bootWeatherSnap;
        if (livingEngine._ctx.shared) livingEngine._ctx.shared.weather = bootWeatherSnap;
      }
      if (overviewImages[currentMode] && surroundingsRenderer.isMaskReady()) {
        surroundingsRenderer.buildForMode(currentMode, look);
        surroundingsBuiltModes.add(currentMode);
      }
      if (animData) {
        livingEngine.init(animData, meta, depthMgr);
        livingInitialized = true;
        livingRuntime.warmupToTime(fixedAnimTime, currentMode);
      }
      populateSidebar();
      updateClockHud(true, bootClockSnap);
      updateWeatherHud(true, bootWeatherSnap);
      resizeViewport(true);
      applyInitialView();
      const qFollow = (urlParams.get('follow') || '').toLowerCase();
      if (qFollow === 'train' || qFollow === 'boat' || qFollow === 'bus' || qFollow.startsWith('citizen:')) {
        setFollowMode(qFollow);
        draw();
      }
      if (showAnimations && animData) {
        startAnimLoop();
      }
      setTimeout(() => {
        for (const m of ['day', 'sunset', 'night']) {
          if (m !== currentMode) {
            loadModeOverview(m);
            loadTileManifest(m);
          }
        }
      }, 600);
    });
  } else {
    // Wire 8 real weighted boot milestones to the actual boot promises
    Promise.all([stage1ManifestP, stage1MetaP]).finally(() => {
      bootLoader.completeMilestone('core', 'Loading Kilchberg…');
    });
    stage1OverviewP.finally(() => {
      bootLoader.completeMilestone('overview', 'Loading the hills…');
      // Tile-streaming ceiling counts from overview-ready (loader then closes as soon as living is up)
      setTimeout(() => {
        bootLoader.completeMilestone('tiles', 'Kilchberg Ready');
      }, 2500);
    });
    Promise.resolve(stage2DepthP).finally(() => {
      bootLoader.completeMilestone('depth', 'Loading the lake…');
    });

    // Live interactive staged progressive boot: paint Frame 1 as soon as Stage 1 resolves
    const stage1Done = Promise.all([stage1OverviewP, stage1ManifestP, stage1MetaP]).then(([_, __, loadedMeta]) => {
      meta = loadedMeta;
      const bootClockSnap = livingRuntime.getClockSnapshot(0);
      const bootWeatherSnap = weatherService.getSnapshot(bootClockSnap);
      if (livingEngine._ctx) {
        livingEngine._ctx.interactiveData = meta;
        livingEngine._ctx._weatherSource = weatherService;
        livingEngine._ctx.clock = bootClockSnap;
        livingEngine._ctx.weather = bootWeatherSnap;
        if (livingEngine._ctx.shared) livingEngine._ctx.shared.weather = bootWeatherSnap;
      }
      populateSidebar();
      updateClockHud(true, bootClockSnap);
      updateWeatherHud(true, bootWeatherSnap);
      resizeViewport(true);
      applyInitialView();
    });

    // Stage 2: Depth, day masks, surroundings, and living world (pauses only if user is actively flicking/dragging)
    const yieldWhenStill = () => {
      if (!camCtrl.isMoving()) return Promise.resolve();
      return new Promise((resolve) => {
        const check = () => {
          if (camCtrl.isMoving()) {
            setTimeout(check, 40);
          } else {
            resolve();
          }
        };
        setTimeout(check, 20);
      });
    };

    Promise.all([stage1Done, stage2DepthP, stage2AnimP, stage2PlacesP, stage2TownP]).then(async ([_, __, loadedAnim, loadedPlaces, loadedTown]) => {
      animData = loadedAnim;
      depthMgr.setAnimData(animData);
      const bootClockSnap = livingRuntime.getClockSnapshot(0);
      const bootWeatherSnap = weatherService.getSnapshot(bootClockSnap);
      await yieldWhenStill();
      if (livingEngine._ctx) {
        livingEngine._ctx.interactiveData = meta;
        livingEngine._ctx.placesData = loadedPlaces;
        livingEngine._ctx.townData = loadedTown;
        livingEngine._ctx._weatherSource = weatherService;
        livingEngine._ctx.clock = bootClockSnap;
        livingEngine._ctx.weather = bootWeatherSnap;
        if (livingEngine._ctx.shared) livingEngine._ctx.shared.weather = bootWeatherSnap;
      }
      if (overviewImages[currentMode] && surroundingsRenderer.isMaskReady()) {
        await yieldWhenStill();
        surroundingsRenderer.buildForMode(currentMode, look);
        surroundingsBuiltModes.add(currentMode);
      }
      bootLoader.completeMilestone('masks', 'Getting trains, boats and people…');
      if (animData) {
        livingEngine.init(animData, meta, depthMgr);
        livingInitialized = true;
        livingEngine.update(0, 0.016, currentMode, bootClockSnap, bootWeatherSnap);
      }
      bootLoader.completeMilestone('living', 'Getting people and clouds…');
      if (!showAnimations || !animData || document.hidden) { bootLoader.completeMilestone('people'); bootLoader.completeMilestone('clouds'); }       // nothing moves, so nothing to wait for
      const qFollow = (urlParams.get('follow') || '').toLowerCase();
      if (qFollow === 'train' || qFollow === 'boat' || qFollow === 'bus' || qFollow.startsWith('citizen:')) {
        setFollowMode(qFollow);
      }
      scheduleDraw();
      // Safety ceiling (2.5s) after living init so zoomed-in slow networks never trap the boot loader
      setTimeout(() => {
        bootLoader.completeMilestone('tiles', 'Kilchberg Ready');
      }, 2500);
      if (showAnimations && animData) {
        startAnimLoop();
      }
      // The live weather, if it has not come in time for the first picture
      liveWeatherP.then(() => {
        const snap = livingRuntime.getClockSnapshot(getAnimTimeSec());
        const wSnap = weatherService.getSnapshot(snap);
        if (livingEngine._ctx) {
          livingEngine._ctx.weather = wSnap;
          if (livingEngine._ctx.shared) livingEngine._ctx.shared.weather = wSnap;
        }
        updateWeatherHud(true, wSnap);
        scheduleDraw();
      }).catch(() => {});
      scheduleIdleOtherModePreload();
    });

    // Stage 3: the residents (0.8 MB), loaded on their own
    stage3CitizensP.then((loadedCitizens) => {
      if (loadedCitizens) {
        specRegistry.loadCitizensJson(loadedCitizens, { replace: true });
        scheduleDraw();
      }
    });
  }

  // Non-intrusive read-only telemetry snapshot (PROJECT.md § Interface Contracts)
  Object.defineProperty(window, '__dioramaDebug', {
    configurable: true,
    enumerable: false,
    get() {
      const { u: cu, v: cv } = getCenterUV();
      const tNow = getAnimTimeSec();
      const town = livingInitialized && livingEngine._ctx && livingEngine._ctx.shared ? livingEngine._ctx.shared.town : null;
      if (town) town.finish();                                         // numbers of a finished town, not of one that is still being laid out
      const fallbackBell = evalBellState(tNow, currentMode).bellPhase;
      const simStats = livingInitialized
        ? livingEngine.getSimStats()
        : {
          vehicles: 0,
          brakingCount: 0,
          yieldingCount: 0,
          pedestrians: 0,
          boardingCount: 0,
          activeTrips: 0,
          bellPhase: fallbackBell,
          minBusGapM: 999,
          clippingCount: 0,
          overlapCount: 0,
          pedVehicleOverlapCount: 0,
          cyclists: 0,
        };
      const tStats = tileMgr.getStats();
      const cssZoom = camState.scale / dpr;
      const lrStats = livingEngine.getEngineStats();
      const clockSnap = livingRuntime.getClockSnapshot(tNow);
      const weatherSnap = weatherService.getSnapshot(clockSnap);
      const shared = (livingEngine._ctx && livingEngine._ctx.shared) ? livingEngine._ctx.shared : {};
      const citizensTelemetry = livingRuntime.getCitizensTelemetry();
      return {
        mode: currentMode,
        zoom: cssZoom,
        scale: cssZoom,
        u: cu,
        v: cv,
        offsetX: camState.offsetX,
        offsetY: camState.offsetY,
        dpr,
        tileLevel: lastTileLevel,
        tilesLoaded: lastTilesLoaded,
        animEnabled: showAnimations,
        fps: renderStamps.length,
        audioEnabled: audioEngine.isEnabled(),
        audioState: audioEngine.getStateName(),
        audioGains: audioEngine.getGainReport(),
        audio: audioEngine.getDebugState ? audioEngine.getDebugState() : null,
        activeLandmark: activeLandmarkId,
        selectedEntity: selectedEntity ? selectedEntity.id : null,
        animTime: tNow,
        followTarget,
        showAnimations,
        waterMaskReady: depthMgr.isWaterMaskReady(),
        livingInitialized,
        depthStats: depthMgr.getDepthStats(),
        livingCounts: livingEngine.getLivingCounts(),
        simStats,
        loading: bootLoader.getState(),
        inspected,
        card: lifeCard.view ? { ...lifeCard.view } : null,
        probe: () => ({ engine: livingEngine, cam: getCamState() }),
        view: {                                                          // the tests steer the picture with these
          fly(which, zoom = null) {
            const lm = typeof which === 'number' ? meta.landmarks[which - 1] : meta.landmarks.find((l) => l.id === which);
            if (lm) flyToLandmark(lm, zoom);
            return lm ? lm.id : null;
          },
          light: switchLightingMode,
          zoom: zoomPreset,
          fit: () => fitToScreen(),
          follow: setFollowMode,
          go: (u, v, zoom) => { camCtrl.flyTo(u, v, zoom * dpr, { ms: 200, noArc: true }); scheduleDraw(); },
          card: lifeCard,
          live: setAnimations,
        },
        clock: {
          ...clockSnap,
          setMode(mode) {
            const res = kilchbergClock.setMode(mode);
            syncClockMutation(true);
            return res;
          },
          setManualMinutes(minutesOfDay) {
            const res = kilchbergClock.setManualMinutes(minutesOfDay);
            syncClockMutation(true);
            return res;
          },
          jumpToHour(hour, minute = 0) {
            const res = kilchbergClock.jumpToHour(hour, minute);
            syncClockMutation(true);
            return res;
          },
          setDayOfWeekOverride(dow) {
            const res = kilchbergClock.setDayOfWeekOverride(dow);
            syncClockMutation(true);
            return res;
          },
          setSeasonOverride(season) {
            return applySeasonOverride(season === null ? 'auto' : season);
          },
          setPresetOverride(preset) {
            const res = kilchbergClock.setPresetOverride(preset);
            syncClockMutation(true);
            return res;
          },
          setSpeedMultiplier(mult) {
            const res = kilchbergClock.setSpeedMultiplier(mult);
            syncClockMutation(false);
            return res;
          },
          returnToPresent() {
            if (timelapseCtrl.isRunning()) timelapseCtrl.stop({ returnToPresent: false });
            const res = kilchbergClock.returnToPresent();
            syncClockMutation(true);
            return res;
          },
        },
        specs: specRegistry,
        citizens: citizensTelemetry,
        busTelemetry: livingRuntime.getBusTelemetry(),
        postalTelemetry: livingRuntime.getPostalTelemetry(),
        transitTraffic: shared.transitTrafficTelemetry
          || (shared.trafficSim && typeof shared.trafficSim.getTransitTrafficTelemetry === 'function'
            ? shared.trafficSim.getTransitTrafficTelemetry()
            : null),
        weather: {
          ...weatherSnap,
          setWeatherOverride(mode) {
            return applyWeatherOverride(mode);
          },
          setSeasonOverride(season) {
            return applySeasonOverride(season);
          },
          refreshLive(opts) {
            return weatherService.refreshLive(opts);
          },
        },
        seasons: {
          ready: seasonsReady(),
          look: look.id,
          pictures: look.sets.map((set) => setName(currentMode, set)),
          leaf: look.leaf,
          snow: look.snow,
          wet: look.wet,
          composer: seasonComposer.getStats(),
        },
        surroundings: surroundingsRenderer.getDebugState(),
        ground: ground.getStats(),
        pace: pace.getState(),
        cinema: film ? { ...film.state(), filming } : null,
        timelapse: {
          ...timelapseCtrl.getState(),
          start(opts) {
            const res = timelapseCtrl.start(opts);
            syncClockMutation(true);
            return res;
          },
          stop(opts) {
            const res = timelapseCtrl.stop(opts);
            syncClockMutation(true);
            return res;
          },
          cancelPrep() {
            return timelapseCtrl.cancelPrep();
          },
          pause() {
            return timelapseCtrl.pause();
          },
          resume() {
            return timelapseCtrl.resume();
          },
          seek(p) {
            const res = timelapseCtrl.seek(p);
            scheduleDraw();
            return res;
          },
          skipChapter() {
            const res = timelapseCtrl.skipChapter();
            scheduleDraw();
            return res;
          },
          toggle(opts) {
            const res = timelapseCtrl.toggle(opts);
            syncClockMutation(true);
            return res;
          },
        },
        nightLights: shared.nightLightsTelemetry || null,
        streetLighting: shared.streetLightingTelemetry || null,
        nature: shared.natureTelemetry || null,
        municipalEvents: shared.municipalEventsTelemetry || null,
        easterEggs: shared.easterEggsTelemetry || null,
        microMagic: shared.microMagicTelemetry || null,
        sportsTeams: shared.sportsTeams || null,
        roadster: shared.roadsterTelemetry || null,
        railTelemetry: livingRuntime.getRailTelemetry(),
        sportsTelemetry: livingRuntime.getSportsTelemetry(),
        vesselTelemetry: livingRuntime.getVesselTelemetry(),
        livingRegistry: {
          ...lrStats,
          register(plugin) {
            livingEngine.register(plugin);
            if (animData && livingInitialized) {
              livingEngine.update(getAnimTimeSec(), 0.016, currentMode);
            }
            scheduleDraw();
            if (showAnimations && animData) startAnimLoop();
            return true;
          },
          unregister(id) {
            const removed = livingEngine.unregister(id);
            scheduleDraw();
            return removed;
          },
          setEnabled(id, enabled) {
            const ok = livingEngine.setEnabled(id, enabled);
            scheduleDraw();
            return ok;
          },
        },
        engineStats: lrStats,
        frameStats: {
          fps: renderStamps.length,
          p95FrameMs: Number(getP95FrameMs().toFixed(2)),
          lastFrameMs: Number(lastFrameMs.toFixed(2)),
          lastWorkMs: Number(lastWorkMs.toFixed(2)),
          tiles: { ...lastTileStats },
          droppedFrames,
          tileInflight: tStats.inflight,
          tileCacheSize: tStats.cacheSize,
          camSpeedPxPerSec: Number(Math.hypot(camState.vx, camState.vy).toFixed(1)),
          rafActive: rafId !== 0,
        },
      };
    },
  });
