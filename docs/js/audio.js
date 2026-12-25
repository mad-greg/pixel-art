/**
 * Spatial Kilchberg Soundscape Engine
 * 9-channel Web Audio spatial field-recording mixer + rich procedural soundscape.
 *
 * Features:
 * - Spatial pan, distance attenuation, and air-absorption lowpass follow camera & zoom.
 * - Time-of-day (Zurich clock), season / day-of-year, and weather (rain, snow, fog, wind, wetness) aware.
 * - Warm mastering chain (compressor + weather-adaptive anti-harshness lowpass + voice cap) for zero clipping.
 * - 100% deterministic (Mulberry32 seeded PRNGs, zero Math.random).
 * - Preserves all 9 field recordings, 7 mixer groups, shore-strict lake_waves,
 *   continuous updates when Live: Off, and full LivingEngine signal integration.
 * - Zero referee whistles.
 *
 * Procedural layers & events:
 * - Lake Zurich shore-lapping bed + ZSG boat wake swells + ZSG steamer horn at Bendlikon Pier
 * - S-Bahn pass-by (Doppler whoosh, rail-clack, pneumatic brake release) + SBB door chime at Bahnhof
 * - Distant A3 motorway ridge hum + wet-road car tyre spray scaled by weather wetness
 * - Real-schedule Swiss church bells (Reformierte Kirche + St. Elisabeth: hours, quarters, Feierabendgeläut)
 * - Cowbells (Treichel) near Stockengut farm (spring–autumn daytime)
 * - Seasonal songbird dawn chorus & daytime birdsong (Blackbird, Robin, Great Tit)
 * - Summer evening swifts, summer night crickets, spring/summer dusk frogs, nocturnal tawny owl
 * - Lake Zurich waterfowl (gulls, mallard ducks, swan water splashes)
 * - Wind in trees & seasonal foliage rustle, warm rain textures & eaves drops, muffled winter snow hush
 * - Village life: Lindt Plaza crowd, Bahnhofstrasse/pier chatter & footsteps, weekday schoolyard recess,
 *   and Sportplatz Hochweid turf/kicks/goal cheers
 */

import {
  evalBellState,
  evalBusScheduleState,
  evalShipState,
  evalTrainState,
  samplePathAt,
} from './sim/schedule.js?v=20.0';

export const SOUND_TRACKS = {
  lake_waves:   { file: 'lake_waves.mp3',   baseGain: 0.082, maxHz: 3000 },
  birds:        { file: 'birds.mp3',        baseGain: 0.095, maxHz: 4000 },
  crickets:     { file: 'crickets.mp3',     baseGain: 0.092, maxHz: 4200 },
  train:        { file: 'train.mp3',        baseGain: 0.24,  maxHz: 3800 },
  traffic:      { file: 'traffic.mp3',      baseGain: 0.115, maxHz: 2800 },
  town_traffic: { file: 'town_traffic.mp3', baseGain: 0.27,  maxHz: 1900 },
  bus:          { file: 'bus.mp3',          baseGain: 0.13,  maxHz: 2200 },
  boat:         { file: 'boat.mp3',         baseGain: 0.17,  maxHz: 2800 },
  bells:        { file: 'bells.mp3',        baseGain: 0.20,  maxHz: 3200 },
};

const SOUND_MASTER_LEVEL = 0.48;
const MAX_ONESHOT_VOICES = 14;

export const MIX_GROUPS = {
  lake_waves: 'lake',
  birds: 'nature',
  crickets: 'nature',
  traffic: 'traffic',
  town_traffic: 'traffic',
  bus: 'traffic',
  train: 'rail',
  boat: 'water',
  bells: 'bells',
};

// ── Spatial Landmark Anchors (Kilchberg ZH normalized UV) ────────────────────
const BAHNHOF_KILCHBERG = [0.5575, 0.4993];
const REFORMIERTE_KIRCHE = [0.28999, 0.3111];
const ST_ELISABETH = [0.41151, 0.32591];
const BENDLIKON_PIER = [0.58429, 0.57937];
const LINDT_PLAZA = [0.3778, 0.65225];
const STOCKENGUT_FARM = [0.51419, 0.19968];
const STOCKENGUT_PASTURE = [0.495, 0.214];
const SCHULHAUS_DORF = [0.5196, 0.5045];
const SCHULHAUS_ALTE = [0.53707, 0.37459];
const SEEBAD_KILCHBERG = [0.40887, 0.71082];
const MOENCHHOF_TERRACE = [0.84891, 0.34101];
const SULZERGUT_PARK = [0.31769, 0.78991];
const SANATORIUM_RIDGE = [0.66085, 0.29287];
const COOP_BAHNHOFSTR = [0.53793, 0.53536];
const GEMEINDEHAUS = [0.56295, 0.36671];

const SHORE_LINE_A = [0.318, 0.792];
const SHORE_LINE_B = [0.955, 0.260];

const FALLBACK_SHORELINE = Array.from({ length: 11 }, (_, idx) => {
  const f = idx / 10;
  return [
    SHORE_LINE_A[0] + (SHORE_LINE_B[0] - SHORE_LINE_A[0]) * f,
    SHORE_LINE_A[1] + (SHORE_LINE_B[1] - SHORE_LINE_A[1]) * f,
  ];
});

// Fallback A3 motorway ridge line (NW ridge above Kilchberg)
const FALLBACK_A3_RIDGE = [
  [0.0545, 0.4216],
  [0.1120, 0.3620],
  [0.1680, 0.3040],
  [0.2250, 0.2450],
  [0.2814, 0.1869],
];

// Wooded parks & tree corridors (for songbirds, wind-in-leaves, owls)
const TREE_BIRD_PERCHES = [
  [0.296, 0.324, 0.45],
  [0.29, 0.34, 0.0], [0.35, 0.43, 0.17], [0.41, 0.36, 0.33], [0.47, 0.46, 0.51],
  [0.52, 0.39, 0.68], [0.58, 0.43, 0.82], [0.64, 0.35, 0.11], [0.71, 0.33, 0.44],
  [0.37, 0.58, 0.25], [0.44, 0.55, 0.62], [0.54, 0.52, 0.77], [0.62, 0.48, 0.08],
  [0.26, 0.45, 0.39], [0.76, 0.28, 0.58],
];

const WOODLAND_ZONES = [
  [0.292, 0.318], // Reformierte Kirche & cemetery trees
  [0.661, 0.293], // Sanatorium park ridge
  [0.318, 0.790], // Sulzergut lakeside park
  [0.301, 0.480], // Broelberggut estate park
  [0.663, 0.495], // Morfanlage promenade trees
  [0.514, 0.200], // Stockengut farm ridge
  [0.160, 0.379], // Villa Spinnergut park
];

const OWL_ZONES = [
  [0.292, 0.315], // Reformierte Kirche park
  [0.661, 0.293], // Sanatorium ridge woods
  [0.318, 0.790], // Sulzergut park
  [0.301, 0.476], // Broelberggut
];

const WATERFOWL_ZONES = [
  [0.584, 0.579], // Bendlikon pier
  [0.412, 0.715], // Seebad Kilchberg
  [0.855, 0.347], // Moenchhof Horn
  [0.669, 0.505], // Morfanlage water
  [0.335, 0.797], // Sulzergut shore
];

const FROG_ZONES = [
  [0.330, 0.792], // Sulzergut reeds
  [0.668, 0.502], // Morfanlage shore
  [0.852, 0.345], // Moenchhof reeds
  [0.405, 0.352], // Brunnenmoos stream/pond area
];

const VILLAGE_CROWD_ZONES = [
  { id: 'bahnhof_plaza', uv: COOP_BAHNHOFSTR, range: 0.10, weight: 0.85 },
  { id: 'bendlikon_pier', uv: BENDLIKON_PIER, range: 0.09, weight: 0.72 },
  { id: 'gemeindehaus', uv: GEMEINDEHAUS, range: 0.08, weight: 0.58 },
  { id: 'moenchhof', uv: MOENCHHOF_TERRACE, range: 0.09, weight: 0.65, warmOnly: true },
  { id: 'seebad', uv: SEEBAD_KILCHBERG, range: 0.10, weight: 0.80, summerOnly: true },
];

const DAWN_START_SEC = 18000; // 05:00
const DAWN_END_SEC = 31200;   // 08:40

// Authentic Swiss bronze church bell partial ratios (minor-third tierce = warm European bell)
const BELL_PARTIALS = [
  { ratio: 0.5,   gain: 0.48, decay: 3.6 }, // Hum (octave below)
  { ratio: 1.0,   gain: 1.00, decay: 2.8 }, // Prime
  { ratio: 1.189, gain: 0.50, decay: 2.1 }, // Minor third (tierce)
  { ratio: 1.498, gain: 0.34, decay: 1.6 }, // Fifth
  { ratio: 2.0,   gain: 0.38, decay: 1.15 }, // Nominal
];

const REF_KIRCHE_BELL_HZ = 329.63; // E4 deep warm bronze bell
const ST_ELISABETH_BELL_HZ = 392.0; // G4 slightly brighter bronze bell
const QUARTER_BELL_HZ = 493.88; // B4 gentle quarter chime

/**
 * Deterministic Mulberry32 PRNG (seeded, reproducible, zero nondeterminism).
 */
function createMulberry32(seed) {
  let a = seed >>> 0;
  return function nextRand() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function nowMs() {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function getAudioContextCtor() {
  if (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext)) {
    return window.AudioContext || window.webkitAudioContext;
  }
  if (typeof globalThis !== 'undefined' && (globalThis.AudioContext || globalThis.webkitAudioContext)) {
    return globalThis.AudioContext || globalThis.webkitAudioContext;
  }
  return null;
}

function getDocumentRef() {
  return typeof document !== 'undefined' ? document : null;
}

function getWindowRef() {
  return typeof window !== 'undefined' ? window : null;
}

function safeSetTarget(param, value, time, tc) {
  if (!param) return;
  const safeVal = Number.isFinite(value) ? value : 0.0001;
  try {
    if (typeof param.setTargetAtTime === 'function') {
      param.setTargetAtTime(safeVal, time, tc);
    } else if ('value' in param) {
      param.value = safeVal;
    }
  } catch (_err) {
    // Ignore audio param errors on closed/mocked contexts
  }
}

function safeSetPan(panner, value, time, tc) {
  if (!panner || !panner.pan) return;
  const clamped = Number.isFinite(value) ? clamp(value, -0.85, 0.85) : 0;
  safeSetTarget(panner.pan, clamped, time, tc);
}

/**
 * Seamlessly loopable pink and brown noise, always the same samples. A generator, so that the work can be spread over
 * idle moments: it pauses every few thousand samples and finally returns { pink, brown }.
 */
function* noiseSteps(length) {
  const CHUNK = 4096;
  const pink = new Float32Array(length);
  const brown = new Float32Array(length);
  const finish = (data, maxAbs) => {
    const scale = 0.85 / maxAbs;
    for (let i = 0; i < length; i++) data[i] *= scale;
    const fade = Math.min(384, Math.floor(length / 12));
    for (let i = 0; i < fade; i++) {
      const w = i / fade;
      const tail = length - fade + i;
      data[tail] = data[tail] * (1 - w) + data[i] * w;
    }
  };

  const rngPink = createMulberry32(0x4B494C43);
  let b0 = 0; let b1 = 0; let b2 = 0; let b3 = 0; let b4 = 0; let b5 = 0; let b6 = 0;
  let maxAbs = 0.001;
  for (let i = 0; i < length; i++) {
    if (i % CHUNK === CHUNK - 1) yield;
    const white = rngPink() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    const sample = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
    b6 = white * 0.115926;
    pink[i] = sample;
    const a = Math.abs(sample);
    if (a > maxAbs) maxAbs = a;
  }
  finish(pink, maxAbs);
  yield;

  const rngBrown = createMulberry32(0x5A555249);
  let lastOut = 0;
  maxAbs = 0.001;
  for (let i = 0; i < length; i++) {
    if (i % CHUNK === CHUNK - 1) yield;
    const white = rngBrown() * 2 - 1;
    lastOut = (lastOut + 0.02 * white) / 1.02;
    brown[i] = lastOut;
    const a = Math.abs(lastOut);
    if (a > maxAbs) maxAbs = a;
  }
  finish(brown, maxAbs);
  return { pink, brown };
}

const NOISE_LENGTH = 132300;       // three seconds at 44.1 kHz, also used at higher rates
let noise = null;                  // { length, steps, done }

function noiseOf(length) {
  if (!noise || noise.length !== length) noise = { length, steps: noiseSteps(length), done: null };
  return noise;
}

/** Works out the noise while the page is idle, so that the first touch, which starts the sound, need not wait for it. */
function prepareNoise() {
  if (typeof requestIdleCallback !== 'function') return;
  const n = noiseOf(NOISE_LENGTH);
  const go = (deadline) => {
    while (!n.done && deadline.timeRemaining() > 2) {
      const r = n.steps.next();
      if (r.done) n.done = r.value;
    }
    if (!n.done) requestIdleCallback(go);
  };
  requestIdleCallback(go);
}

function createDeterministicNoiseBuffers(ctx) {
  if (!ctx || typeof ctx.createBuffer !== 'function') return null;
  const sampleRate = Number.isFinite(ctx.sampleRate) && ctx.sampleRate > 0 ? ctx.sampleRate : 44100;
  const n = noiseOf(Math.max(4096, Math.min(sampleRate * 3, NOISE_LENGTH)));
  while (!n.done) {
    const r = n.steps.next();
    if (r.done) n.done = r.value;
  }
  const buffer = (data) => {
    const buf = ctx.createBuffer(1, n.length, sampleRate);
    if (buf.getChannelData) buf.getChannelData(0).set(data);
    return buf;
  };
  const made = { pinkBuf: buffer(n.done.pink), brownBuf: buffer(n.done.brown) };
  noise = null;                    // the buffers hold their own copy
  return made;
}

/**
 * Shortest distance from point (u, v) to a polyline of [u, v] vertices.
 */
function distPointToPolyline(u, v, pts) {
  let minD = Infinity;
  let nearestU = u;
  for (let i = 0; i < pts.length; i++) {
    const p0 = pts[i];
    if (!p0) continue;
    const dVert = Math.hypot(u - p0[0], (v - p0[1]) * 0.44);
    if (dVert < minD) {
      minD = dVert;
      nearestU = p0[0];
    }
    if (i + 1 < pts.length && pts[i + 1]) {
      const p1 = pts[i + 1];
      const dx = p1[0] - p0[0];
      const dy = p1[1] - p0[1];
      const lenSq = dx * dx + dy * dy;
      if (lenSq > 1e-9) {
        const t = clamp(((u - p0[0]) * dx + (v - p0[1]) * dy) / lenSq, 0, 1);
        const px = p0[0] + dx * t;
        const py = p0[1] + dy * t;
        const dSeg = Math.hypot(u - px, (v - py) * 0.44);
        if (dSeg < minD) {
          minD = dSeg;
          nearestU = px;
        }
      }
    }
  }
  return { dist: minD, nearestU };
}

/**
 * Positive when (u, v) lies SE of Kilchberg shoreline (over open Lake Zurich).
 */
function signedLakeSide(u, v) {
  const abx = SHORE_LINE_B[0] - SHORE_LINE_A[0];
  const aby = SHORE_LINE_B[1] - SHORE_LINE_A[1];
  const apx = u - SHORE_LINE_A[0];
  const apy = v - SHORE_LINE_A[1];
  return abx * apy - aby * apx;
}

/**
 * Smooth seasonal biological vitality (0..1) from dayOfYear or season name.
 */
function computeSeasonalProfile(season, dayOfYear) {
  if (Number.isFinite(dayOfYear) && dayOfYear >= 1 && dayOfYear <= 366) {
    // Peak spring birdsong ~day 125 (early May), peak summer insects ~day 205 (late July), peak foliage ~day 180
    const rad = ((dayOfYear - 1) / 365) * Math.PI * 2;
    const warmth = 0.5 - 0.5 * Math.cos(rad - 0.35); // trough mid-Jan, peak late July
    const birdActivity = clamp(0.18 + 0.82 * Math.pow(Math.max(0, Math.sin(((dayOfYear - 45) / 260) * Math.PI)), 0.75), 0.16, 1.0);
    const cricketActivity = clamp((warmth - 0.38) / 0.55, 0, 1);
    const foliageDensity = clamp(0.22 + 0.78 * Math.pow(Math.max(0, Math.sin(((dayOfYear - 65) / 255) * Math.PI)), 0.6), 0.22, 1.0);
    const cowbellActivity = (dayOfYear >= 95 && dayOfYear <= 305) ? clamp(0.35 + 0.65 * warmth, 0, 1) : 0.0;
    const swiftActivity = (dayOfYear >= 125 && dayOfYear <= 235) ? clamp(Math.sin(((dayOfYear - 125) / 110) * Math.PI), 0, 1) : 0.0;
    const frogActivity = (dayOfYear >= 85 && dayOfYear <= 245) ? clamp(Math.sin(((dayOfYear - 85) / 160) * Math.PI), 0, 1) : 0.0;
    return { warmth, birdActivity, cricketActivity, foliageDensity, cowbellActivity, swiftActivity, frogActivity };
  }
  if (season === 'spring') {
    return { warmth: 0.62, birdActivity: 1.0, cricketActivity: 0.35, foliageDensity: 0.78, cowbellActivity: 0.75, swiftActivity: 0.45, frogActivity: 0.85 };
  }
  if (season === 'summer') {
    return { warmth: 1.0, birdActivity: 0.88, cricketActivity: 1.0, foliageDensity: 1.0, cowbellActivity: 1.0, swiftActivity: 1.0, frogActivity: 0.90 };
  }
  if (season === 'autumn') {
    return { warmth: 0.48, birdActivity: 0.48, cricketActivity: 0.42, foliageDensity: 0.68, cowbellActivity: 0.65, swiftActivity: 0.0, frogActivity: 0.15 };
  }
  // winter
  return { warmth: 0.08, birdActivity: 0.22, cricketActivity: 0.0, foliageDensity: 0.25, cowbellActivity: 0.0, swiftActivity: 0.0, frogActivity: 0.0 };
}

/**
 * Diurnal traffic curve (rush hours ~07:45 and ~17:45, quiet 01:00–05:00).
 */
function computeDiurnalTrafficFactor(zurichSec, isNight) {
  if (zurichSec == null) return isNight ? 0.45 : 1.0;
  const h = zurichSec / 3600;
  const morningPeak = Math.exp(-0.5 * Math.pow((h - 7.8) / 1.6, 2));
  const eveningPeak = Math.exp(-0.5 * Math.pow((h - 17.6) / 1.9, 2));
  const dayBase = (h >= 6.0 && h <= 21.5) ? 0.68 : 0.24;
  return clamp(dayBase + 0.36 * morningPeak + 0.40 * eveningPeak, 0.20, 1.15);
}

/**
 * Check if Zurich clock is in a Swiss weekday school recess / dismissal window.
 */
function computeSchoolRecessLevel(clockSnap, isNight, weatherCondition) {
  if (!clockSnap || isNight || weatherCondition === 'rain' || weatherCondition === 'snow') return 0;
  const dow = clockSnap.dayOfWeek; // 0=Sun, 1=Mon..5=Fri, 6=Sat
  if (dow === 0 || dow === 6) return 0;
  const sec = clockSnap.zurichSecOfDay;
  if (!Number.isFinite(sec)) return 0;
  const minOfDay = sec / 60;
  // Morning Znüni break 09:50–10:20, Noon dismissal 11:45–12:15, Afternoon dismissal 15:15–15:40
  const windows = [
    [590, 620, 1.0],
    [705, 735, 0.85],
    [915, 940, 0.72],
  ];
  for (let i = 0; i < windows.length; i++) {
    const [a, b, peak] = windows[i];
    if (minOfDay >= a && minOfDay <= b) {
      const phase = (minOfDay - a) / (b - a);
      return Math.sin(phase * Math.PI) * peak;
    }
  }
  return 0;
}

export function createAudioEngine(options = {}) {
  const {
    assetVer = '20.0',
    defaultEnabled = true,
    getCamera = () => ({ scale: 1, offsetX: 0, offsetY: 0, width: 1280, height: 800, dpr: 1 }),
    getMode = () => 'day',
    getWorldSize = () => ({ width: 12331, height: 8000 }),
    getAnimData = () => null,
    getTrafficSim = null,
    getLivingAudioSignals = null,
    getAnimTimeSec = () => 0,
    getClockSnapshot = null,
    getWeatherSnapshot = null,
    getRailTelemetry = null,
  } = options;

  let soundEnabled = (options.defaultEnabled !== undefined) ? Boolean(options.defaultEnabled) : Boolean(defaultEnabled);
  if (soundEnabled) prepareNoise();
  let autoplayPending = false;
  let autoplayAttempted = false;
  let gestureListenersAttached = false;
  let suppressNextToggleClick = false;
  let suppressNextToggleClickAt = 0;
  let uiBound = false;

  let audioCtx = null;
  let audioCompressor = null;
  let audioMasterLpf = null;
  let audioMasterGain = null;
  let soundLoading = false;
  let soundReady = false;
  let mp3TracksLoaded = false;
  let lastAudioUpdateMs = 0;
  let audioSuspendTimer = null;
  let clockTimer = null;
  const soundChannels = {};

  // Procedural Web Audio graph nodes
  let proceduralNodes = null;
  let activeOneShotVoices = 0;

  // Deterministic seeded PRNGs (zero Math.random)
  const birdRng = createMulberry32(0x42495244);
  const natureRng = createMulberry32(0x4E415455);
  const villageRng = createMulberry32(0x56494C4C);
  const soccerRng = createMulberry32(0x534F4343);

  // One-shot schedulers (timestamps in ms)
  let nextBirdChirpAtMs = 0;
  let nextSwiftCallAtMs = 0;
  let nextWaterfowlAtMs = 0;
  let nextCowbellAtMs = 0;
  let nextOwlAtMs = 0;
  let nextFrogAtMs = 0;
  let nextVillageDetailAtMs = 0;
  let nextRainDripAtMs = 0;
  let lastSteamerHornMs = -60000;
  let lastDoorChimeMs = -30000;

  // Reactive telemetry & anti-spam state
  let lastBellHour = null;
  let lastBellKey = null;
  let lastQuarterKey = null;
  let lastPealKey = null;
  let lastJumpNonce = null;
  let bellActiveUntilMs = 0;
  let prevTrainU = null;
  let prevTrainDist = null;
  let prevTrainDwelling = false;
  let prevSteamerDocked = false;
  let boatWakeEnergy = 0;
  let trainProximity = 0;
  let lakeProximity = 0;
  let soccerProximity = 0;
  let ridgeProximity = 0;
  let crowdProximity = 0;
  let cowbellProximity = 0;
  const soccerPitchState = new Map();
  const soccerEventsTriggered = { kicks: 0, whistles: 0, cheers: 0 };
  const triggeredEvents = {
    churchBells: 0,
    quarterChimes: 0,
    peals: 0,
    doorChimes: 0,
    steamerHorns: 0,
    cowbells: 0,
    birds: 0,
    swifts: 0,
    waterfowl: 0,
    frogs: 0,
    owls: 0,
    villageDetails: 0,
  };
  let weatherCondition = 'sunny';
  let currentSeason = 'summer';
  let activeLayers = [];

  const mixLevels = { master: 1, lake: 1, nature: 1, traffic: 1, rail: 1, water: 1, bells: 1 };
  const audioGainReport = {};
  Object.keys(SOUND_TRACKS).forEach((k) => { audioGainReport[k] = 0; });
  audioGainReport.soccer = 0;
  audioGainReport.wet_tyres = 0;
  audioGainReport.ridge_hum = 0;
  audioGainReport.wind = 0;
  audioGainReport.rain = 0;
  audioGainReport.crowd = 0;

  function masterTarget() {
    return soundEnabled ? SOUND_MASTER_LEVEL * mixLevels.master : 0.0001;
  }

  function acquireVoiceSlot(estimatedDurMs) {
    if (activeOneShotVoices >= MAX_ONESHOT_VOICES) return null;
    activeOneShotVoices += 1;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      activeOneShotVoices = Math.max(0, activeOneShotVoices - 1);
    };
    setTimeout(release, Math.max(250, Math.round(estimatedDurMs + 250)));
    return release;
  }

  function syncToggleButton() {
    const doc = getDocumentRef();
    if (!doc) return;
    const btn = doc.getElementById('btn-toggle-sound');
    if (!btn) return;
    btn.textContent = soundEnabled ? 'Sound: On' : 'Sound: Off';
    btn.classList.toggle('active', soundEnabled);
    btn.setAttribute('aria-pressed', soundEnabled ? 'true' : 'false');
    if (soundLoading) {
      btn.setAttribute('aria-busy', 'true');
    } else {
      btn.removeAttribute('aria-busy');
    }
  }

  function suspendAudioSoon() {
    if (audioSuspendTimer) clearTimeout(audioSuspendTimer);
    audioSuspendTimer = setTimeout(() => {
      audioSuspendTimer = null;
      if (!soundEnabled && audioCtx && audioCtx.state === 'running' && typeof audioCtx.suspend === 'function') {
        try {
          const p = audioCtx.suspend();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch (_err) {
          // Ignore suspend error
        }
      }
    }, 110);
  }

  function detachGestureListeners() {
    if (!gestureListenersAttached) return;
    gestureListenersAttached = false;
    const target = getWindowRef() || getDocumentRef();
    if (!target || typeof target.removeEventListener !== 'function') return;
    target.removeEventListener('pointerup', onFirstUserGesture, false);
    target.removeEventListener('keydown', onFirstUserGesture, true);
    target.removeEventListener('wheel', onFirstUserGesture, true);
  }

  function attachGestureListeners() {
    if (gestureListenersAttached) return;
    const target = getWindowRef() || getDocumentRef();
    if (!target || typeof target.addEventListener !== 'function') return;
    gestureListenersAttached = true;
    const opts = { capture: true, passive: true };
    // Opening the sound device takes a moment: not while a drag begins, and only after the release has set the view gliding.
    target.addEventListener('pointerup', onFirstUserGesture, { capture: false, passive: true });
    target.addEventListener('keydown', onFirstUserGesture, opts);
    target.addEventListener('wheel', onFirstUserGesture, opts);
  }

  function onFirstUserGesture(ev) {
    // turning the wheel alone does not permit sound yet; the next click, touch or key does
    const activation = typeof navigator !== 'undefined' && navigator ? navigator.userActivation : null;
    if (ev && ev.type === 'wheel' && activation && !activation.hasBeenActive) return;
    detachGestureListeners();
    if (!soundEnabled) {
      autoplayPending = false;
      return;
    }
    try {
      const isToggleActivation = ev && (
        ev.type === 'pointerup'
        || (ev.type === 'keydown' && (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar'))
      );
      if (isToggleActivation && ev.target) {
        const tgt = ev.target;
        const isToggleBtn = (tgt.id === 'btn-toggle-sound')
          || (typeof tgt.closest === 'function' && !!tgt.closest('#btn-toggle-sound'));
        if (isToggleBtn) {
          suppressNextToggleClick = true;
          suppressNextToggleClickAt = nowMs();
        }
      }
    } catch (_err) {
      // Ignore event target inspection errors
    }
    unlockAndStartAudio();
  }

  /**
   * Build persistent continuous procedural Web Audio beds (low CPU, warm filtering).
   */
  function buildProceduralLayers(ctx, dest) {
    if (proceduralNodes || !ctx || !dest) return;
    try {
      const bufs = createDeterministicNoiseBuffers(ctx);
      if (!bufs) return;

      const makeLoopSource = (buffer) => {
        if (typeof ctx.createBufferSource !== 'function') return null;
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.loop = true;
        return src;
      };

      const makeFilter = (type, freq, Q = 1.0) => {
        if (typeof ctx.createBiquadFilter !== 'function') return null;
        const f = ctx.createBiquadFilter();
        f.type = type;
        if (f.frequency) f.frequency.value = freq;
        if (f.Q) f.Q.value = Q;
        return f;
      };

      const makeGain = (val = 0.0001) => {
        const g = ctx.createGain();
        if (g.gain) g.gain.value = val;
        return g;
      };

      const makePanner = () => (typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null);

      const connectChain = (nodes) => {
        const valid = nodes.filter(Boolean);
        for (let i = 0; i < valid.length - 1; i++) {
          if (typeof valid[i].connect === 'function') {
            valid[i].connect(valid[i + 1]);
          }
        }
      };

      // 1. SBB Train Pass-By (Doppler bandpass whoosh + rhythmic rail-clack + soft pneumatic brake)
      const trainWhooshSrc = makeLoopSource(bufs.brownBuf);
      const trainWhooshFilter = makeFilter('bandpass', 440, 1.8);
      const trainPanner = makePanner();
      const trainWhooshGain = makeGain(0.0001);
      connectChain([trainWhooshSrc, trainWhooshFilter, trainPanner, trainWhooshGain, dest]);

      const trainClackSrc = makeLoopSource(bufs.pinkBuf);
      const trainClackFilter = makeFilter('bandpass', 195, 3.0);
      const trainClackModGain = makeGain(0.5);
      const trainClackGain = makeGain(0.0001);
      connectChain([trainClackSrc, trainClackFilter, trainClackModGain, trainClackGain, dest]);

      let trainClackLfo = null;
      if (typeof ctx.createOscillator === 'function') {
        trainClackLfo = ctx.createOscillator();
        trainClackLfo.type = 'triangle';
        if (trainClackLfo.frequency) trainClackLfo.frequency.value = 5.2;
        const clackDepth = makeGain(0.42);
        trainClackLfo.connect(clackDepth);
        if (trainClackModGain.gain) clackDepth.connect(trainClackModGain.gain);
        trainClackLfo.start();
      }

      const trainBrakeSrc = makeLoopSource(bufs.pinkBuf);
      const trainBrakeFilter = makeFilter('bandpass', 2150, 1.25);
      const trainBrakePanner = makePanner();
      const trainBrakeGain = makeGain(0.0001);
      connectChain([trainBrakeSrc, trainBrakeFilter, trainBrakePanner, trainBrakeGain, dest]);

      // 2. Distant A3 Motorway Ridge Hum
      const ridgeHumSrc = makeLoopSource(bufs.brownBuf);
      const ridgeHumFilter = makeFilter('lowpass', 240, 0.7);
      const ridgeHumPanner = makePanner();
      const ridgeHumGain = makeGain(0.0001);
      connectChain([ridgeHumSrc, ridgeHumFilter, ridgeHumPanner, ridgeHumGain, dest]);

      // 3. Wet Road Tyre Spray
      const wetTyresSrc = makeLoopSource(bufs.pinkBuf);
      const wetTyresFilter = makeFilter('bandpass', 1420, 0.75);
      const wetTyresPanner = makePanner();
      const wetTyresGain = makeGain(0.0001);
      connectChain([wetTyresSrc, wetTyresFilter, wetTyresPanner, wetTyresGain, dest]);

      // 4. Rain & Snow Weather Textures (warm, zero harshness)
      const rainBodySrc = makeLoopSource(bufs.pinkBuf);
      const rainBodyFilter = makeFilter('bandpass', 1120, 0.7);
      const rainBodyGain = makeGain(0.0001);
      connectChain([rainBodySrc, rainBodyFilter, rainBodyGain, dest]);

      const rainShimmerSrc = makeLoopSource(bufs.pinkBuf);
      const rainShimmerFilter = makeFilter('bandpass', 2550, 0.85);
      const rainShimmerGain = makeGain(0.0001);
      connectChain([rainShimmerSrc, rainShimmerFilter, rainShimmerGain, dest]);

      // 5. Wind in Trees (brown trunk gusts + pink seasonal foliage rustle)
      const windSrc = makeLoopSource(bufs.brownBuf);
      const windFilter = makeFilter('bandpass', 300, 1.2);
      const windGain = makeGain(0.0001);
      connectChain([windSrc, windFilter, windGain, dest]);

      const foliageSrc = makeLoopSource(bufs.pinkBuf);
      const foliageFilter = makeFilter('bandpass', 920, 0.9);
      const foliagePanner = makePanner();
      const foliageGain = makeGain(0.0001);
      connectChain([foliageSrc, foliageFilter, foliagePanner, foliageGain, dest]);

      let windLfo = null;
      if (typeof ctx.createOscillator === 'function' && windFilter && windFilter.frequency) {
        windLfo = ctx.createOscillator();
        windLfo.type = 'sine';
        if (windLfo.frequency) windLfo.frequency.value = 0.13;
        const windLfoDepth = makeGain(95);
        windLfo.connect(windLfoDepth);
        windLfoDepth.connect(windFilter.frequency);
        windLfo.start();
      }

      // 6. Lake Zurich Shore-Lapping & Boat Wake Wash
      const lakeSrc = makeLoopSource(bufs.pinkBuf);
      const lakeFilter = makeFilter('lowpass', 380, 0.78);
      const lakePanner = makePanner();
      const lakeModGain = makeGain(0.76);
      const lakeGain = makeGain(0.0001);
      connectChain([lakeSrc, lakeFilter, lakePanner, lakeModGain, lakeGain, dest]);

      let lakeLfo = null;
      if (typeof ctx.createOscillator === 'function') {
        lakeLfo = ctx.createOscillator();
        lakeLfo.type = 'sine';
        if (lakeLfo.frequency) lakeLfo.frequency.value = 0.19;
        if (lakeFilter && lakeFilter.frequency) {
          const lakeCutDepth = makeGain(135);
          lakeLfo.connect(lakeCutDepth);
          lakeCutDepth.connect(lakeFilter.frequency);
        }
        if (lakeModGain && lakeModGain.gain) {
          const lakeAmpDepth = makeGain(0.22);
          lakeLfo.connect(lakeAmpDepth);
          lakeAmpDepth.connect(lakeModGain.gain);
        }
        lakeLfo.start();
      }

      // 7. Human & Village Life Crowd Bed (Lindt Plaza, Village, Schoolyard Recess)
      const crowdSrc = makeLoopSource(bufs.pinkBuf);
      const crowdF1 = makeFilter('bandpass', 450, 1.35);
      const crowdF2 = makeFilter('bandpass', 960, 1.5);
      const crowdPanner = makePanner();
      const crowdGain = makeGain(0.0001);
      if (crowdSrc && crowdF1 && crowdF2 && crowdGain) {
        crowdSrc.connect(crowdF1);
        crowdSrc.connect(crowdF2);
        const target = crowdPanner || crowdGain;
        crowdF1.connect(target);
        crowdF2.connect(target);
        if (crowdPanner) crowdPanner.connect(crowdGain);
        crowdGain.connect(dest);
      }

      // 8. Soccer Pitch Distant Turf & Player-Chatter Bed
      const soccerSrc = makeLoopSource(bufs.pinkBuf);
      const soccerFilter = makeFilter('bandpass', 580, 0.8);
      const soccerPanner = makePanner();
      const soccerGain = makeGain(0.0001);
      connectChain([soccerSrc, soccerFilter, soccerPanner, soccerGain, dest]);

      // Start looping noise sources at staggered deterministic offsets
      [
        trainWhooshSrc,
        trainClackSrc,
        trainBrakeSrc,
        ridgeHumSrc,
        wetTyresSrc,
        rainBodySrc,
        rainShimmerSrc,
        windSrc,
        foliageSrc,
        lakeSrc,
        crowdSrc,
        soccerSrc,
      ].forEach((src, i) => {
        if (src && typeof src.start === 'function') {
          try {
            src.start(0, (i * 0.23) % 2.4);
          } catch (_err) {
            try { src.start(); } catch (_err2) {}
          }
        }
      });

      proceduralNodes = {
        noiseBufs: bufs,
        trainWhooshFilter,
        trainPanner,
        trainWhooshGain,
        trainClackFilter,
        trainClackGain,
        trainClackLfo,
        trainBrakePanner,
        trainBrakeGain,
        ridgeHumFilter,
        ridgeHumPanner,
        ridgeHumGain,
        wetTyresFilter,
        wetTyresPanner,
        wetTyresGain,
        rainBodyFilter,
        rainBodyGain,
        rainShimmerGain,
        windFilter,
        windGain,
        windLfo,
        foliageFilter,
        foliagePanner,
        foliageGain,
        lakeFilter,
        lakePanner,
        lakeGain,
        lakeLfo,
        crowdF1,
        crowdF2,
        crowdPanner,
        crowdGain,
        soccerFilter,
        soccerPanner,
        soccerGain,
      };
    } catch (_err) {
      // Gracefully skip procedural graph if Web Audio primitives are unavailable
    }
  }

  // ── One-Shot Synthesis Helpers ─────────────────────────────────────────────

  /**
   * Football boot-on-ball kick (low membrane thump + leather/grass slap).
   * Strictly NO referee whistle anywhere.
   */
  function triggerSoccerKick(level, pan, power = 0.65) {
    if (!audioCtx || !audioCompressor || audioCtx.state !== 'running' || !soundEnabled) return;
    if (typeof audioCtx.createOscillator !== 'function') return;
    const lvl = clamp(level, 0, 1) * clamp(power, 0.3, 1.0);
    if (lvl < 0.02) return;
    const release = acquireVoiceSlot(180);
    if (!release) return;
    try {
      const now = audioCtx.currentTime || 0;
      const natureTrim = mixLevels.nature != null ? mixLevels.nature : 1;
      const panner = typeof audioCtx.createStereoPanner === 'function' ? audioCtx.createStereoPanner() : null;
      if (panner && panner.pan) panner.pan.value = clamp(pan, -0.85, 0.85);
      const busGain = audioCtx.createGain();
      busGain.gain.value = clamp(lvl * 0.24 * natureTrim, 0.0001, 0.32);
      if (panner) {
        panner.connect(busGain);
        busGain.connect(audioCompressor);
      } else {
        busGain.connect(audioCompressor);
      }
      const destNode = panner || busGain;

      const thumpOsc = audioCtx.createOscillator();
      const thumpGain = audioCtx.createGain();
      thumpOsc.type = 'sine';
      const basePitch = 126 + soccerRng() * 22;
      thumpOsc.frequency.setValueAtTime(basePitch, now);
      thumpOsc.frequency.exponentialRampToValueAtTime(44, now + 0.085);
      thumpGain.gain.setValueAtTime(0.0001, now);
      thumpGain.gain.linearRampToValueAtTime(0.92, now + 0.006);
      thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
      thumpOsc.connect(thumpGain);
      thumpGain.connect(destNode);
      thumpOsc.start(now);
      thumpOsc.stop(now + 0.12);

      if (proceduralNodes && proceduralNodes.noiseBufs && proceduralNodes.noiseBufs.pinkBuf) {
        const slapSrc = audioCtx.createBufferSource();
        slapSrc.buffer = proceduralNodes.noiseBufs.pinkBuf;
        const slapFilter = audioCtx.createBiquadFilter();
        slapFilter.type = 'bandpass';
        slapFilter.frequency.value = 780 + soccerRng() * 240;
        slapFilter.Q.value = 1.1;
        const slapGain = audioCtx.createGain();
        slapGain.gain.setValueAtTime(0.0001, now);
        slapGain.gain.linearRampToValueAtTime(0.42, now + 0.004);
        slapGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.042);
        slapSrc.connect(slapFilter);
        slapFilter.connect(slapGain);
        slapGain.connect(destNode);
        slapSrc.start(now, soccerRng() * 1.2);
        slapSrc.stop(now + 0.05);
      }
      soccerEventsTriggered.kicks += 1;
      setTimeout(() => {
        try { if (panner) panner.disconnect(); } catch (_e) {}
        try { busGain.disconnect(); } catch (_e) {}
        release();
      }, 200);
    } catch (_err) {
      release();
    }
  }

  /**
   * Warm crowd & teammate goal cheer swell (dual formant pink noise).
   */
  function triggerSoccerCheer(level, pan) {
    if (!audioCtx || !audioCompressor || audioCtx.state !== 'running' || !soundEnabled) return;
    if (!proceduralNodes || !proceduralNodes.noiseBufs || !proceduralNodes.noiseBufs.pinkBuf) return;
    const lvl = clamp(level, 0, 1);
    if (lvl < 0.02) return;
    const release = acquireVoiceSlot(2000);
    if (!release) return;
    try {
      const now = audioCtx.currentTime || 0;
      const dur = 1.85;
      const natureTrim = mixLevels.nature != null ? mixLevels.nature : 1;
      const panner = typeof audioCtx.createStereoPanner === 'function' ? audioCtx.createStereoPanner() : null;
      if (panner && panner.pan) panner.pan.value = clamp(pan, -0.85, 0.85);
      const envGain = audioCtx.createGain();
      const peak = clamp(lvl * 0.20 * natureTrim, 0.0001, 0.26);
      envGain.gain.setValueAtTime(0.0001, now);
      envGain.gain.linearRampToValueAtTime(peak, now + 0.24);
      envGain.gain.exponentialRampToValueAtTime(peak * 0.45, now + 0.95);
      envGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      if (panner) {
        panner.connect(envGain);
        envGain.connect(audioCompressor);
      } else {
        envGain.connect(audioCompressor);
      }
      const destNode = panner || envGain;

      const src = audioCtx.createBufferSource();
      src.buffer = proceduralNodes.noiseBufs.pinkBuf;
      src.loop = true;
      const f1 = audioCtx.createBiquadFilter();
      f1.type = 'bandpass';
      f1.frequency.setValueAtTime(510, now);
      f1.frequency.linearRampToValueAtTime(660, now + 0.35);
      f1.frequency.linearRampToValueAtTime(450, now + dur);
      f1.Q.value = 1.4;
      const f2 = audioCtx.createBiquadFilter();
      f2.type = 'bandpass';
      f2.frequency.setValueAtTime(1120, now);
      f2.frequency.linearRampToValueAtTime(1350, now + 0.30);
      f2.frequency.linearRampToValueAtTime(920, now + dur);
      f2.Q.value = 1.8;
      src.connect(f1);
      src.connect(f2);
      f1.connect(destNode);
      f2.connect(destNode);
      src.start(now, soccerRng() * 1.5);
      src.stop(now + dur + 0.05);
      soccerEventsTriggered.cheers += 1;
      setTimeout(() => {
        try { if (panner) panner.disconnect(); } catch (_e) {}
        try { f1.disconnect(); f2.disconnect(); envGain.disconnect(); } catch (_e) {}
        release();
      }, Math.round((dur + 0.2) * 1000));
    } catch (_err) {
      release();
    }
  }

  /**
   * Authentic Swiss bronze church bell strike sequence (Reformierte Kirche / St. Elisabeth).
   */
  function triggerChurchBellSequence(
    strikeCount,
    spatialLevel,
    spatialPan,
    spatialBrightness,
    fundamentalHz = REF_KIRCHE_BELL_HZ,
    startDelaySec = 0.04,
    gainScale = 1.0,
  ) {
    if (!audioCtx || !audioCompressor || audioCtx.state !== 'running' || !soundEnabled) return;
    if (typeof audioCtx.createOscillator !== 'function') return;
    const bellTrim = mixLevels.bells != null ? mixLevels.bells : 1;
    const baseAmp = clamp(spatialLevel, 0.06, 1.0) * 0.21 * gainScale * bellTrim;
    if (baseAmp <= 0.0005) return;

    const strikes = clamp(Math.round(strikeCount), 1, 12);
    const strikeInterval = 1.72;
    const release = acquireVoiceSlot((startDelaySec + strikes * strikeInterval + 3.8) * 1000);
    if (!release) return;

    const now = audioCtx.currentTime || 0;
    try {
      const lpf = typeof audioCtx.createBiquadFilter === 'function' ? audioCtx.createBiquadFilter() : null;
      if (lpf) {
        lpf.type = 'lowpass';
        if (lpf.frequency) lpf.frequency.value = 820 + clamp(spatialBrightness, 0, 1) * 2200;
        if (lpf.Q) lpf.Q.value = 0.55;
      }
      const panner = typeof audioCtx.createStereoPanner === 'function' ? audioCtx.createStereoPanner() : null;
      if (panner && panner.pan) panner.pan.value = clamp(spatialPan, -0.85, 0.85);

      const seqGain = audioCtx.createGain();
      if (seqGain.gain) seqGain.gain.value = 1.0;

      if (lpf && panner) {
        lpf.connect(panner);
        panner.connect(seqGain);
      } else if (lpf) {
        lpf.connect(seqGain);
      } else if (panner) {
        panner.connect(seqGain);
      }
      seqGain.connect(audioCompressor);
      const inputNode = lpf || panner || seqGain;

      let remainingPartials = strikes * BELL_PARTIALS.length;
      let cleanedUpBus = false;
      const cleanupBus = () => {
        if (cleanedUpBus) return;
        cleanedUpBus = true;
        try { if (lpf && typeof lpf.disconnect === 'function') lpf.disconnect(); } catch (_err) {}
        try { if (panner && typeof panner.disconnect === 'function') panner.disconnect(); } catch (_err) {}
        try { if (seqGain && typeof seqGain.disconnect === 'function') seqGain.disconnect(); } catch (_err) {}
        release();
      };

      for (let s = 0; s < strikes; s++) {
        const t0 = now + startDelaySec + s * strikeInterval;
        for (let p = 0; p < BELL_PARTIALS.length; p++) {
          const part = BELL_PARTIALS[p];
          const osc = audioCtx.createOscillator();
          osc.type = 'sine';
          if (osc.frequency) osc.frequency.value = fundamentalHz * part.ratio;

          const pGain = audioCtx.createGain();
          const peak = Math.max(0.0002, baseAmp * part.gain * 0.34);
          if (pGain.gain && typeof pGain.gain.setValueAtTime === 'function') {
            pGain.gain.setValueAtTime(0.0001, t0);
            if (typeof pGain.gain.linearRampToValueAtTime === 'function') {
              pGain.gain.linearRampToValueAtTime(peak, t0 + 0.011);
            }
            if (typeof pGain.gain.exponentialRampToValueAtTime === 'function') {
              pGain.gain.exponentialRampToValueAtTime(0.0001, t0 + part.decay);
            }
          }

          let partialEnded = false;
          osc.onended = () => {
            if (partialEnded) return;
            partialEnded = true;
            try { if (typeof osc.disconnect === 'function') osc.disconnect(); } catch (_err) {}
            try { if (typeof pGain.disconnect === 'function') pGain.disconnect(); } catch (_err) {}
            remainingPartials -= 1;
            if (remainingPartials <= 0) cleanupBus();
          };

          osc.connect(pGain);
          pGain.connect(inputNode);
          osc.start(t0);
          osc.stop(t0 + part.decay + 0.08);
        }
      }
    } catch (_err) {
      release();
    }
  }

  /**
   * Swiss Feierabendgeläut / Sunday service 3-bell peal (warm alternating E4, G4, B4).
   */
  function triggerChurchPeal(spatialLevel, spatialPan, spatialBrightness) {
    const notes = [REF_KIRCHE_BELL_HZ, ST_ELISABETH_BELL_HZ, QUARTER_BELL_HZ, ST_ELISABETH_BELL_HZ, REF_KIRCHE_BELL_HZ];
    for (let i = 0; i < notes.length; i++) {
      triggerChurchBellSequence(1, spatialLevel, spatialPan, spatialBrightness, notes[i], 0.08 + i * 0.85, 0.72);
    }
    triggeredEvents.peals += 1;
  }

  /**
   * S-Bahn SBB door chime at Bahnhof Kilchberg (warm, gentle 2-note chime, never shrill).
   */
  function triggerSBahnDoorChime(spatialLevel, spatialPan) {
    if (!audioCtx || !audioCompressor || audioCtx.state !== 'running' || !soundEnabled) return;
    if (typeof audioCtx.createOscillator !== 'function') return;
    const railTrim = mixLevels.rail != null ? mixLevels.rail : 1;
    const amp = clamp(spatialLevel, 0, 1) * 0.068 * railTrim;
    if (amp < 0.001) return;
    const release = acquireVoiceSlot(900);
    if (!release) return;
    try {
      const now = audioCtx.currentTime || 0;
      const lpf = typeof audioCtx.createBiquadFilter === 'function' ? audioCtx.createBiquadFilter() : null;
      if (lpf) { lpf.type = 'lowpass'; lpf.frequency.value = 1950; lpf.Q.value = 0.5; }
      const panner = typeof audioCtx.createStereoPanner === 'function' ? audioCtx.createStereoPanner() : null;
      if (panner && panner.pan) panner.pan.value = clamp(spatialPan, -0.85, 0.85);
      const target = lpf || panner || audioCompressor;
      if (lpf && panner) { lpf.connect(panner); panner.connect(audioCompressor); }
      else if (lpf) { lpf.connect(audioCompressor); }
      else if (panner) { panner.connect(audioCompressor); }

      const chimeFreqs = [739.99, 587.33]; // Warm F#5 -> D5 Swiss chime
      for (let i = 0; i < chimeFreqs.length; i++) {
        const t0 = now + 0.03 + i * 0.24;
        const osc = audioCtx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(chimeFreqs[i], t0);
        const env = audioCtx.createGain();
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.linearRampToValueAtTime(amp, t0 + 0.015);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.34);
        osc.connect(env);
        env.connect(target);
        osc.start(t0);
        osc.stop(t0 + 0.38);
      }
      triggeredEvents.doorChimes += 1;
      setTimeout(() => {
        try { if (lpf) lpf.disconnect(); if (panner) panner.disconnect(); } catch (_e) {}
        release();
      }, 850);
    } catch (_err) {
      release();
    }
  }

  /**
   * ZSG Lake Zurich Steamer Horn (warm dual-tone low brassy ship horn with lake echo decay).
   */
  function triggerSteamerHorn(spatialLevel, spatialPan) {
    if (!audioCtx || !audioCompressor || audioCtx.state !== 'running' || !soundEnabled) return;
    if (typeof audioCtx.createOscillator !== 'function') return;
    const waterTrim = mixLevels.water != null ? mixLevels.water : 1;
    const amp = clamp(spatialLevel, 0, 1) * 0.11 * waterTrim;
    if (amp < 0.0015) return;
    const release = acquireVoiceSlot(2500);
    if (!release) return;
    try {
      const now = audioCtx.currentTime || 0;
      const dur = 2.05;
      const lpf = audioCtx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.setValueAtTime(580, now);
      lpf.frequency.exponentialRampToValueAtTime(340, now + dur);
      lpf.Q.value = 0.8;

      const panner = typeof audioCtx.createStereoPanner === 'function' ? audioCtx.createStereoPanner() : null;
      if (panner && panner.pan) panner.pan.value = clamp(spatialPan, -0.85, 0.85);

      const env = audioCtx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(amp, now + 0.18);
      env.gain.setValueAtTime(amp * 0.92, now + 1.05);
      env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      lpf.connect(env);
      if (panner) { env.connect(panner); panner.connect(audioCompressor); }
      else { env.connect(audioCompressor); }

      // Dual warm steam-horn chord (F3 174.6 Hz + A3 220 Hz)
      const freqs = [174.61, 220.0];
      for (let i = 0; i < freqs.length; i++) {
        const osc = audioCtx.createOscillator();
        osc.type = i === 0 ? 'sawtooth' : 'triangle';
        osc.frequency.setValueAtTime(freqs[i], now);
        osc.frequency.linearRampToValueAtTime(freqs[i] * 0.988, now + dur);
        const g = audioCtx.createGain();
        g.gain.value = i === 0 ? 0.55 : 0.45;
        osc.connect(g);
        g.connect(lpf);
        osc.start(now);
        osc.stop(now + dur + 0.08);
      }
      triggeredEvents.steamerHorns += 1;
      setTimeout(() => {
        try { lpf.disconnect(); env.disconnect(); if (panner) panner.disconnect(); } catch (_e) {}
        release();
      }, 2400);
    } catch (_err) {
      release();
    }
  }

  /**
   * Stockengut Swiss Cowbells (Treichel / Kuhglocke) — warm dull metallic grazing clanks.
   */
  function triggerCowbellBurst(spatialLevel, spatialPan) {
    if (!audioCtx || !audioCompressor || audioCtx.state !== 'running' || !soundEnabled) return;
    if (typeof audioCtx.createOscillator !== 'function') return;
    const natureTrim = mixLevels.nature != null ? mixLevels.nature : 1;
    const amp = clamp(spatialLevel, 0, 1) * 0.055 * natureTrim;
    if (amp < 0.001) return;
    const clanks = 1 + Math.floor(natureRng() * 3); // 1–3 grazing clanks
    const release = acquireVoiceSlot(clanks * 600 + 600);
    if (!release) return;
    try {
      const now = audioCtx.currentTime || 0;
      const lpf = audioCtx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.value = 1380;
      lpf.Q.value = 0.6;
      const panner = typeof audioCtx.createStereoPanner === 'function' ? audioCtx.createStereoPanner() : null;
      if (panner && panner.pan) panner.pan.value = clamp(spatialPan + (natureRng() - 0.5) * 0.2, -0.85, 0.85);
      if (panner) { lpf.connect(panner); panner.connect(audioCompressor); }
      else { lpf.connect(audioCompressor); }

      const baseHz = 295 + natureRng() * 85; // Each cow has its own bell pitch
      const ratios = [1.0, 1.56, 2.28];
      let tOff = 0.02;
      for (let c = 0; c < clanks; c++) {
        const t0 = now + tOff;
        const clankAmp = amp * (0.65 + natureRng() * 0.35);
        for (let r = 0; r < ratios.length; r++) {
          const osc = audioCtx.createOscillator();
          osc.type = 'triangle';
          osc.frequency.value = baseHz * ratios[r];
          const env = audioCtx.createGain();
          const decay = r === 0 ? 0.42 : (r === 1 ? 0.26 : 0.14);
          env.gain.setValueAtTime(0.0001, t0);
          env.gain.linearRampToValueAtTime(clankAmp * (r === 0 ? 0.65 : 0.30), t0 + 0.007);
          env.gain.exponentialRampToValueAtTime(0.0001, t0 + decay);
          osc.connect(env);
          env.connect(lpf);
          osc.start(t0);
          osc.stop(t0 + decay + 0.04);
        }
        tOff += 0.32 + natureRng() * 0.42;
      }
      triggeredEvents.cowbells += 1;
      setTimeout(() => {
        try { lpf.disconnect(); if (panner) panner.disconnect(); } catch (_e) {}
        release();
      }, Math.round((tOff + 0.6) * 1000));
    } catch (_err) {
      release();
    }
  }

  /**
   * Seasonal Swiss Songbird Phrases (Blackbird, Robin, Great Tit) — warm, natural, non-shrill.
   */
  function triggerSongbirdPhrase(level, pan, season, isDawn) {
    if (!audioCtx || !audioCompressor || audioCtx.state !== 'running' || !soundEnabled) return;
    if (typeof audioCtx.createOscillator !== 'function') return;
    const natureTrim = mixLevels.nature != null ? mixLevels.nature : 1;
    const amp = clamp(level, 0, 1) * (isDawn ? 0.048 : 0.036) * natureTrim;
    if (amp <= 0.0005) return;
    const release = acquireVoiceSlot(1300);
    if (!release) return;

    const now = audioCtx.currentTime || 0;
    const roll = birdRng();
    // Winter: mostly Robin; Spring/Summer: Blackbird, Great Tit, Robin; Autumn: Robin & Blackbird
    let species = 'blackbird';
    if (season === 'winter') {
      species = roll < 0.72 ? 'robin' : 'great_tit';
    } else if (season === 'autumn') {
      species = roll < 0.55 ? 'robin' : 'blackbird';
    } else {
      species = roll < 0.44 ? 'blackbird' : (roll < 0.74 ? 'robin' : 'great_tit');
    }

    try {
      const lpf = audioCtx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.value = 3400; // Warm ceiling, never piercing
      lpf.Q.value = 0.5;
      const panner = typeof audioCtx.createStereoPanner === 'function' ? audioCtx.createStereoPanner() : null;
      const finalPan = clamp((Number.isFinite(pan) ? pan : 0) + (birdRng() - 0.5) * 0.7, -0.85, 0.85);
      if (panner && panner.pan) panner.pan.value = finalPan;
      if (panner) { lpf.connect(panner); panner.connect(audioCompressor); }
      else { lpf.connect(audioCompressor); }

      let notes = [];
      if (species === 'blackbird') {
        // Flutey mellow melodic phrase (1550–2550 Hz)
        const base = 1650 + birdRng() * 480;
        const count = 3 + Math.floor(birdRng() * 2);
        let t = 0.02;
        for (let i = 0; i < count; i++) {
          const dur = 0.14 + birdRng() * 0.11;
          const f0 = clamp(base + (birdRng() - 0.4) * 520, 1450, 2600);
          const f1 = clamp(f0 + (birdRng() > 0.45 ? 280 : -260), 1400, 2680);
          notes.push({ t, dur, f0, f1, modHz: 14 + birdRng() * 10, modDepth: 18 });
          t += dur + 0.05 + birdRng() * 0.06;
        }
      } else if (species === 'robin') {
        // Delicate cascading liquid warble (1950–2950 Hz)
        let f = 2750 + birdRng() * 220;
        const count = 3 + Math.floor(birdRng() * 2);
        let t = 0.02;
        for (let i = 0; i < count; i++) {
          const dur = 0.08 + birdRng() * 0.05;
          const fNext = clamp(f - (180 + birdRng() * 220), 1850, 3050);
          notes.push({ t, dur, f0: f, f1: fNext, modHz: 28 + birdRng() * 14, modDepth: 36 });
          f = fNext + 90;
          t += dur + 0.035;
        }
      } else {
        // Great Tit: classic rhythmic "zee-too, zee-too" (2600 <-> 2120 Hz)
        const hi = 2520 + birdRng() * 220;
        const lo = hi - (420 + birdRng() * 120);
        const pairs = 2 + (birdRng() > 0.55 ? 1 : 0);
        let t = 0.02;
        for (let i = 0; i < pairs; i++) {
          notes.push({ t, dur: 0.085, f0: hi, f1: hi * 0.98, modHz: 0, modDepth: 0 });
          notes.push({ t: t + 0.11, dur: 0.095, f0: lo, f1: lo * 0.97, modHz: 0, modDepth: 0 });
          t += 0.27;
        }
      }

      let maxEnd = 0.4;
      for (let i = 0; i < notes.length; i++) {
        const n = notes[i];
        const t0 = now + n.t;
        const osc = audioCtx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(n.f0, t0);
        osc.frequency.exponentialRampToValueAtTime(n.f1, t0 + n.dur);

        if (n.modHz > 0 && n.modDepth > 0) {
          const mod = audioCtx.createOscillator();
          mod.type = 'sine';
          mod.frequency.value = n.modHz;
          const modG = audioCtx.createGain();
          modG.gain.value = n.modDepth;
          mod.connect(modG);
          modG.connect(osc.frequency);
          mod.start(t0);
          mod.stop(t0 + n.dur + 0.03);
        }

        const env = audioCtx.createGain();
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.linearRampToValueAtTime(amp, t0 + Math.min(0.02, n.dur * 0.25));
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + n.dur);
        osc.connect(env);
        env.connect(lpf);
        osc.start(t0);
        osc.stop(t0 + n.dur + 0.03);
        if (n.t + n.dur > maxEnd) maxEnd = n.t + n.dur;
      }

      triggeredEvents.birds += 1;
      setTimeout(() => {
        try { lpf.disconnect(); if (panner) panner.disconnect(); } catch (_e) {}
        release();
      }, Math.round((maxEnd + 0.2) * 1000));
    } catch (_err) {
      release();
    }
  }

  /**
   * Summer evening Common Swifts (distant gentle descending swoop, soft & non-piercing).
   */
  function triggerSwiftCall(level, pan) {
    if (!audioCtx || !audioCompressor || audioCtx.state !== 'running' || !soundEnabled) return;
    if (typeof audioCtx.createOscillator !== 'function') return;
    const natureTrim = mixLevels.nature != null ? mixLevels.nature : 1;
    const amp = clamp(level, 0, 1) * 0.022 * natureTrim;
    if (amp < 0.0004) return;
    const release = acquireVoiceSlot(700);
    if (!release) return;
    try {
      const now = audioCtx.currentTime || 0;
      const dur = 0.36 + natureRng() * 0.14;
      const lpf = audioCtx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.value = 2900;
      const panner = typeof audioCtx.createStereoPanner === 'function' ? audioCtx.createStereoPanner() : null;
      if (panner && panner.pan) {
        const p0 = clamp(pan - 0.25, -0.85, 0.85);
        const p1 = clamp(pan + 0.25, -0.85, 0.85);
        panner.pan.setValueAtTime(p0, now);
        panner.pan.linearRampToValueAtTime(p1, now + dur);
      }
      const osc = audioCtx.createOscillator();
      osc.type = 'sine';
      const fStart = 2550 + natureRng() * 260;
      osc.frequency.setValueAtTime(fStart, now);
      osc.frequency.exponentialRampToValueAtTime(fStart * 0.82, now + dur);

      const env = audioCtx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(amp, now + 0.06);
      env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      osc.connect(env);
      env.connect(lpf);
      if (panner) { lpf.connect(panner); panner.connect(audioCompressor); }
      else { lpf.connect(audioCompressor); }
      osc.start(now);
      osc.stop(now + dur + 0.04);
      triggeredEvents.swifts += 1;
      setTimeout(() => {
        try { lpf.disconnect(); env.disconnect(); if (panner) panner.disconnect(); } catch (_e) {}
        release();
      }, Math.round((dur + 0.2) * 1000));
    } catch (_err) {
      release();
    }
  }

  /**
   * Lake Zurich Waterfowl (Black-headed Gull, Mallard Duck, Mute Swan splash).
   */
  function triggerWaterfowlCall(level, pan, speciesHint = null) {
    if (!audioCtx || !audioCompressor || audioCtx.state !== 'running' || !soundEnabled) return;
    const natureTrim = mixLevels.nature != null ? mixLevels.nature : 1;
    const lvl = clamp(level, 0, 1) * natureTrim;
    if (lvl < 0.02) return;

    const r = natureRng();
    const species = speciesHint || (r < 0.45 ? 'gull' : (r < 0.82 ? 'duck' : 'swan'));
    const release = acquireVoiceSlot(900);
    if (!release) return;

    try {
      const now = audioCtx.currentTime || 0;
      const panner = typeof audioCtx.createStereoPanner === 'function' ? audioCtx.createStereoPanner() : null;
      if (panner && panner.pan) panner.pan.value = clamp(pan, -0.85, 0.85);
      if (panner) panner.connect(audioCompressor);
      const dest = panner || audioCompressor;

      if (species === 'gull' && typeof audioCtx.createOscillator === 'function') {
        // Distant soft nasal gull "kree-ah" (filtered low-mid, never screechy)
        const dur = 0.42;
        const osc = audioCtx.createOscillator();
        osc.type = 'triangle';
        const f0 = 1080 + natureRng() * 180;
        osc.frequency.setValueAtTime(f0 * 0.92, now);
        osc.frequency.linearRampToValueAtTime(f0, now + 0.09);
        osc.frequency.exponentialRampToValueAtTime(f0 * 0.68, now + dur);

        const bp = audioCtx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1150;
        bp.Q.value = 2.2;

        const env = audioCtx.createGain();
        const peak = clamp(lvl * 0.032, 0.0002, 0.045);
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(peak, now + 0.06);
        env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

        osc.connect(bp);
        bp.connect(env);
        env.connect(dest);
        osc.start(now);
        osc.stop(now + dur + 0.04);
      } else if ((species === 'duck' || species === 'coot' || species === 'grebe') && typeof audioCtx.createOscillator === 'function') {
        // Warm woody Mallard quack (2–3 soft nasal pulses)
        const count = 2 + (natureRng() > 0.6 ? 1 : 0);
        const peak = clamp(lvl * 0.042, 0.0002, 0.055);
        for (let i = 0; i < count; i++) {
          const t0 = now + i * 0.19;
          const dur = 0.12;
          const osc = audioCtx.createOscillator();
          osc.type = 'sawtooth';
          const base = 240 + natureRng() * 35;
          osc.frequency.setValueAtTime(base, t0);
          osc.frequency.exponentialRampToValueAtTime(base * 0.84, t0 + dur);

          const bp = audioCtx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.setValueAtTime(980, t0);
          bp.frequency.linearRampToValueAtTime(660, t0 + dur);
          bp.Q.value = 2.6;

          const env = audioCtx.createGain();
          env.gain.setValueAtTime(0.0001, t0);
          env.gain.linearRampToValueAtTime(peak, t0 + 0.015);
          env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

          osc.connect(bp);
          bp.connect(env);
          env.connect(dest);
          osc.start(t0);
          osc.stop(t0 + dur + 0.03);
        }
      } else if (proceduralNodes && proceduralNodes.noiseBufs && proceduralNodes.noiseBufs.pinkBuf) {
        // Mute swan / diving grebe soft water splash
        const dur = 0.36;
        const src = audioCtx.createBufferSource();
        src.buffer = proceduralNodes.noiseBufs.pinkBuf;
        const bp = audioCtx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(720, now);
        bp.frequency.exponentialRampToValueAtTime(360, now + dur);
        bp.Q.value = 1.1;
        const env = audioCtx.createGain();
        const peak = clamp(lvl * 0.065, 0.0002, 0.08);
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(peak, now + 0.035);
        env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        src.connect(bp);
        bp.connect(env);
        env.connect(dest);
        src.start(now, natureRng() * 1.8);
        src.stop(now + dur + 0.04);
      }

      triggeredEvents.waterfowl += 1;
      setTimeout(() => {
        try { if (panner) panner.disconnect(); } catch (_e) {}
        release();
      }, 750);
    } catch (_err) {
      release();
    }
  }

  /**
   * Spring/Summer dusk-night pond frogs (soft low woody croak).
   */
  function triggerFrogCroak(level, pan) {
    if (!audioCtx || !audioCompressor || audioCtx.state !== 'running' || !soundEnabled) return;
    if (typeof audioCtx.createOscillator !== 'function') return;
    const natureTrim = mixLevels.nature != null ? mixLevels.nature : 1;
    const amp = clamp(level, 0, 1) * 0.034 * natureTrim;
    if (amp < 0.0006) return;
    const release = acquireVoiceSlot(600);
    if (!release) return;
    try {
      const now = audioCtx.currentTime || 0;
      const panner = typeof audioCtx.createStereoPanner === 'function' ? audioCtx.createStereoPanner() : null;
      if (panner && panner.pan) panner.pan.value = clamp(pan, -0.85, 0.85);
      const lpf = audioCtx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.value = 820;
      if (panner) { lpf.connect(panner); panner.connect(audioCompressor); }
      else { lpf.connect(audioCompressor); }

      const pulses = 2;
      for (let i = 0; i < pulses; i++) {
        const t0 = now + i * 0.21;
        const osc = audioCtx.createOscillator();
        osc.type = 'triangle';
        const f0 = 220 + natureRng() * 45;
        osc.frequency.setValueAtTime(f0, t0);
        osc.frequency.exponentialRampToValueAtTime(f0 * 1.42, t0 + 0.12);
        const env = audioCtx.createGain();
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.linearRampToValueAtTime(amp, t0 + 0.02);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.14);
        osc.connect(env);
        env.connect(lpf);
        osc.start(t0);
        osc.stop(t0 + 0.16);
      }
      triggeredEvents.frogs += 1;
      setTimeout(() => {
        try { lpf.disconnect(); if (panner) panner.disconnect(); } catch (_e) {}
        release();
      }, 550);
    } catch (_err) {
      release();
    }
  }

  /**
   * Nocturnal Tawny Owl (Waldkauz) — soft hollow "hoo... hoo-hoooo".
   */
  function triggerNightOwl(level, pan) {
    if (!audioCtx || !audioCompressor || audioCtx.state !== 'running' || !soundEnabled) return;
    if (typeof audioCtx.createOscillator !== 'function') return;
    const natureTrim = mixLevels.nature != null ? mixLevels.nature : 1;
    const amp = clamp(level, 0, 1) * 0.044 * natureTrim;
    if (amp < 0.0008) return;
    const release = acquireVoiceSlot(2300);
    if (!release) return;
    try {
      const now = audioCtx.currentTime || 0;
      const panner = typeof audioCtx.createStereoPanner === 'function' ? audioCtx.createStereoPanner() : null;
      if (panner && panner.pan) panner.pan.value = clamp(pan, -0.85, 0.85);
      const dest = panner || audioCompressor;
      if (panner) panner.connect(audioCompressor);

      const base = 455 + natureRng() * 35;
      const hoots = [
        { t: 0.02, dur: 0.42, f0: base * 1.03, f1: base * 0.96, g: 0.85 },
        { t: 0.95, dur: 0.16, f0: base * 0.92, f1: base * 0.90, g: 0.55 },
        { t: 1.18, dur: 0.72, f0: base * 0.98, f1: base * 0.87, g: 1.00 },
      ];
      for (let i = 0; i < hoots.length; i++) {
        const h = hoots[i];
        const t0 = now + h.t;
        const osc = audioCtx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(h.f0, t0);
        osc.frequency.exponentialRampToValueAtTime(h.f1, t0 + h.dur);

        const vib = audioCtx.createOscillator();
        vib.type = 'sine';
        vib.frequency.value = 5.5;
        const vibG = audioCtx.createGain();
        vibG.gain.value = 4.5;
        vib.connect(vibG);
        vibG.connect(osc.frequency);

        const env = audioCtx.createGain();
        env.gain.setValueAtTime(0.0001, t0);
        env.gain.linearRampToValueAtTime(amp * h.g, t0 + 0.07);
        env.gain.exponentialRampToValueAtTime(0.0001, t0 + h.dur);

        osc.connect(env);
        env.connect(dest);
        osc.start(t0);
        vib.start(t0);
        osc.stop(t0 + h.dur + 0.05);
        vib.stop(t0 + h.dur + 0.05);
      }
      triggeredEvents.owls += 1;
      setTimeout(() => {
        try { if (panner) panner.disconnect(); } catch (_e) {}
        release();
      }, 2200);
    } catch (_err) {
      release();
    }
  }

  /**
   * Subtle close-zoom village details (soft footsteps on cobbles/plaza or schoolyard ball bounce).
   */
  function triggerVillageDetail(level, pan, kind = 'footstep') {
    if (!audioCtx || !audioCompressor || audioCtx.state !== 'running' || !soundEnabled) return;
    const natureTrim = mixLevels.nature != null ? mixLevels.nature : 1;
    const lvl = clamp(level, 0, 1) * natureTrim;
    if (lvl < 0.04) return;
    const release = acquireVoiceSlot(420);
    if (!release) return;
    try {
      const now = audioCtx.currentTime || 0;
      const panner = typeof audioCtx.createStereoPanner === 'function' ? audioCtx.createStereoPanner() : null;
      if (panner && panner.pan) panner.pan.value = clamp(pan + (villageRng() - 0.5) * 0.35, -0.85, 0.85);
      if (panner) panner.connect(audioCompressor);
      const dest = panner || audioCompressor;

      if (kind === 'bounce' && typeof audioCtx.createOscillator === 'function') {
        const osc = audioCtx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(165, now);
        osc.frequency.exponentialRampToValueAtTime(82, now + 0.08);
        const env = audioCtx.createGain();
        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(clamp(lvl * 0.05, 0.0002, 0.06), now + 0.006);
        env.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
        osc.connect(env);
        env.connect(dest);
        osc.start(now);
        osc.stop(now + 0.13);
      } else if (proceduralNodes && proceduralNodes.noiseBufs && proceduralNodes.noiseBufs.pinkBuf) {
        // 2 soft distant footsteps
        for (let s = 0; s < 2; s++) {
          const t0 = now + s * (0.44 + villageRng() * 0.08);
          const src = audioCtx.createBufferSource();
          src.buffer = proceduralNodes.noiseBufs.pinkBuf;
          const bp = audioCtx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.value = 390 + villageRng() * 140;
          bp.Q.value = 1.2;
          const env = audioCtx.createGain();
          env.gain.setValueAtTime(0.0001, t0);
          env.gain.linearRampToValueAtTime(clamp(lvl * 0.028, 0.0002, 0.036), t0 + 0.008);
          env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.055);
          src.connect(bp);
          bp.connect(env);
          env.connect(dest);
          src.start(t0, villageRng() * 1.5);
          src.stop(t0 + 0.07);
        }
      }
      triggeredEvents.villageDetails += 1;
      setTimeout(() => {
        try { if (panner) panner.disconnect(); } catch (_e) {}
        release();
      }, 700);
    } catch (_err) {
      release();
    }
  }

  /**
   * Subtle rain eaves/water drip plink when zoomed in during rain.
   */
  function triggerRainDrip(level) {
    if (!audioCtx || !audioCompressor || audioCtx.state !== 'running' || !soundEnabled) return;
    if (typeof audioCtx.createOscillator !== 'function') return;
    const natureTrim = mixLevels.nature != null ? mixLevels.nature : 1;
    const amp = clamp(level, 0, 1) * 0.018 * natureTrim;
    if (amp < 0.0004) return;
    const release = acquireVoiceSlot(160);
    if (!release) return;
    try {
      const now = audioCtx.currentTime || 0;
      const panner = typeof audioCtx.createStereoPanner === 'function' ? audioCtx.createStereoPanner() : null;
      if (panner && panner.pan) panner.pan.value = (natureRng() * 1.4) - 0.7;
      const osc = audioCtx.createOscillator();
      osc.type = 'sine';
      const f0 = 760 + natureRng() * 440;
      osc.frequency.setValueAtTime(f0, now);
      osc.frequency.exponentialRampToValueAtTime(f0 * 1.45, now + 0.042);
      const env = audioCtx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(amp, now + 0.004);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
      osc.connect(env);
      if (panner) { env.connect(panner); panner.connect(audioCompressor); }
      else { env.connect(audioCompressor); }
      osc.start(now);
      osc.stop(now + 0.065);
      setTimeout(() => {
        try { if (panner) panner.disconnect(); } catch (_e) {}
        release();
      }, 120);
    } catch (_err) {
      release();
    }
  }

  function ensureAudioGraphBase() {
    if (audioCtx) return true;
    const AC = getAudioContextCtor();
    if (!AC) return false;
    try {
      audioCtx = new AC();
      const comp = typeof audioCtx.createDynamicsCompressor === 'function'
        ? audioCtx.createDynamicsCompressor()
        : audioCtx.createGain();
      if (comp.threshold) comp.threshold.value = -16;
      if (comp.knee) comp.knee.value = 18;
      if (comp.ratio) comp.ratio.value = 3.5;
      if (comp.attack) comp.attack.value = 0.015;
      if (comp.release) comp.release.value = 0.24;

      audioCompressor = comp;
      audioMasterLpf = typeof audioCtx.createBiquadFilter === 'function' ? audioCtx.createBiquadFilter() : null;
      if (audioMasterLpf) {
        audioMasterLpf.type = 'lowpass';
        if (audioMasterLpf.frequency) audioMasterLpf.frequency.value = 6000;
        if (audioMasterLpf.Q) audioMasterLpf.Q.value = 0.5;
      }
      audioMasterGain = audioCtx.createGain();
      if (audioMasterGain.gain) audioMasterGain.gain.value = 0.0001;

      if (audioMasterLpf) {
        audioCompressor.connect(audioMasterLpf);
        audioMasterLpf.connect(audioMasterGain);
      } else {
        audioCompressor.connect(audioMasterGain);
      }
      audioMasterGain.connect(audioCtx.destination);

      if (audioCtx.state === 'running') {
        buildProceduralLayers(audioCtx, audioCompressor);
      }
      return true;
    } catch (_err) {
      audioCtx = null;
      audioCompressor = null;
      audioMasterLpf = null;
      audioMasterGain = null;
      return false;
    }
  }

  function computeSpatialFactor(u, v, u0, u1, v0, v1, uC, halfVisU, zoomNorm, maxOffscreenRange) {
    const dxOut = u < u0 ? (u0 - u) : (u > u1 ? (u - u1) : 0);
    const dyOut = v < v0 ? (v0 - v) : (v > v1 ? (v - v1) : 0);
    const dOut = Math.hypot(dxOut, dyOut * 0.44);
    const inView = dOut === 0;

    // Keep physical hearing radius consistent across zoom levels instead of collapsing at high zoom.
    const effRange = maxOffscreenRange * (0.95 + 0.15 * Math.min(1.0, zoomNorm));
    if (!inView && dOut >= effRange) {
      return { level: 0, brightness: 0.08, pan: 0, inView: false, dOut };
    }

    const pan = Math.max(-0.85, Math.min(0.85, (u - uC) / Math.max(0.035, halfVisU * 1.1)));
    const normD = inView ? 0 : (dOut / effRange);
    const offFalloff = inView ? 1.0 : Math.pow(1.0 - normD, 2.0) * 0.48;
    const centerDist = Math.hypot(u - uC, (v - (v0 + v1) * 0.5) * 0.44) / Math.max(0.05, halfVisU * 1.4);
    const inFocus = 0.78 + 0.22 * Math.max(0, 1.0 - centerDist);

    const level = inView
      ? (0.48 + 0.52 * Math.min(1.0, zoomNorm / 1.35)) * inFocus
      : offFalloff;
    const brightness = inView
      ? (0.42 + 0.58 * Math.min(1.0, zoomNorm / 1.4))
      : Math.max(0.10, 0.42 * (1.0 - normD));

    return { level: Math.max(0, Math.min(1, level)), brightness, pan, inView, dOut };
  }

  function applyChannelSpatial(key, level, brightness, pan, weatherBrightMul = 1.0) {
    const ch = soundChannels[key];
    const cfg = SOUND_TRACKS[key];
    const trim = mixLevels[MIX_GROUPS[key]] != null ? mixLevels[MIX_GROUPS[key]] : 1;
    const targetGain = Math.max(0.0001, level * cfg.baseGain * trim);
    audioGainReport[key] = targetGain;
    if (!ch || !audioCtx) return;
    const now = audioCtx.currentTime || 0;
    const targetHz = 320 + clamp(brightness * weatherBrightMul, 0, 1) * (ch.cfg.maxHz - 320);
    safeSetTarget(ch.gain && ch.gain.gain, targetGain, now, 0.18);
    safeSetTarget(ch.lpf && ch.lpf.frequency, targetHz, now, 0.20);
    if (ch.panner) {
      safeSetPan(ch.panner, pan, now, 0.16);
    }
  }

  function update(force = false) {
    const tNowMs = nowMs();
    if (!force && tNowMs - lastAudioUpdateMs < 100) return;            // levels glide over about 0.2 s anyway
    lastAudioUpdateMs = tNowMs;

    const animData = typeof getAnimData === 'function' ? getAnimData() : null;
    const worldSize = (typeof getWorldSize === 'function' ? getWorldSize() : null) || { width: 12331, height: 8000 };
    const worldW = worldSize.width || 12331;
    const worldH = worldSize.height || 8000;
    const cam = (typeof getCamera === 'function' ? getCamera() : null)
      || { scale: 1, offsetX: 0, offsetY: 0, width: 1280, height: 800, dpr: 1 };
    const { scale = 1, offsetX = 0, offsetY = 0, width: canvasW = 1280, height: canvasH = 800, dpr = 1 } = cam;
    const tSec = typeof getAnimTimeSec === 'function' ? (getAnimTimeSec() || 0) : 0;
    const mode = typeof getMode === 'function' ? (getMode() || 'day') : 'day';

    const clockSnap = typeof getClockSnapshot === 'function' ? getClockSnapshot() : null;
    const weatherSnap = typeof getWeatherSnapshot === 'function' ? getWeatherSnapshot() : null;
    const railTelemetry = typeof getRailTelemetry === 'function' ? getRailTelemetry() : null;

    const safeScale = Math.max(1e-5, scale);
    const u0 = (-offsetX) / (worldW * safeScale);
    const u1 = (canvasW - offsetX) / (worldW * safeScale);
    const v0 = (-offsetY) / (worldH * safeScale);
    const v1 = (canvasH - offsetY) / (worldH * safeScale);
    const uC = (u0 + u1) * 0.5;
    const vC = (v0 + v1) * 0.5;
    const halfVisU = Math.max(0.02, (u1 - u0) * 0.5);
    const mppMaster = (animData && typeof animData.mpp === 'number') ? animData.mpp : 0.25;
    const wScale = (worldW / ((animData && animData.canvas_width) || 12331)) * (0.25 / mppMaster);
    const zoomNorm = clamp((safeScale * wScale) / Math.max(1, dpr), 0.15, 4.0);
    const isNight = mode === 'night';
    const isSunset = mode === 'sunset';

    // ── Weather, Season & Clock Suppression State ───────────────────────────
    const rawCond = weatherSnap && typeof weatherSnap.condition === 'string' ? weatherSnap.condition : 'sunny';
    weatherCondition = (rawCond === 'rain' || rawCond === 'snow' || rawCond === 'cloudy' || rawCond === 'fog' || rawCond === 'sunny')
      ? rawCond
      : 'sunny';
    const windSpeedKmh = (weatherSnap && Number.isFinite(weatherSnap.windSpeedKmh)) ? Math.max(0, weatherSnap.windSpeedKmh) : 6;
    const precipIntensity = (weatherSnap && Number.isFinite(weatherSnap.precipIntensity))
      ? clamp(weatherSnap.precipIntensity, 0, 1)
      : (weatherSnap && Number.isFinite(weatherSnap.precipMm)
        ? clamp(weatherSnap.precipMm / 6, 0, 1)
        : (weatherCondition === 'rain' ? 0.65 : (weatherCondition === 'snow' ? 0.35 : 0)));
    const wetness = (weatherSnap && Number.isFinite(weatherSnap.wetness))
      ? clamp(weatherSnap.wetness, 0, 1)
      : (weatherCondition === 'rain' ? 0.72 : 0);
    const season = (weatherSnap && weatherSnap.season) || (clockSnap && clockSnap.season) || 'summer';
    currentSeason = season;
    const dayOfYear = (clockSnap && Number.isFinite(clockSnap.dayOfYear)) ? clockSnap.dayOfYear : null;
    const seasonProf = computeSeasonalProfile(season, dayOfYear);

    const zurichSec = (clockSnap && Number.isFinite(clockSnap.zurichSecOfDay))
      ? ((clockSnap.zurichSecOfDay % 86400) + 86400) % 86400
      : null;
    const zurichHour = zurichSec != null ? (zurichSec / 3600) : (isNight ? 23.0 : (isSunset ? 19.5 : 13.0));
    const diurnalTraffic = computeDiurnalTrafficFactor(zurichSec, isNight);

    // Snow & fog softly damp high frequencies (realistic acoustic absorption)
    const weatherBrightMul = weatherCondition === 'snow'
      ? 0.68
      : (weatherCondition === 'fog' ? 0.80 : (weatherCondition === 'rain' ? 0.86 : 1.0));
    const masterLpfHz = weatherCondition === 'snow'
      ? 4300
      : (weatherCondition === 'fog' ? 4900 : (weatherCondition === 'rain' ? 5200 : 6000));

    // Time-jump / rewind / pause / timelapse suppression for one-shot triggers
    let oneShotsSuppressed = false;
    let didJump = false;
    if (clockSnap) {
      const curJump = clockSnap.jumpNonce != null ? clockSnap.jumpNonce : 0;
      didJump = lastJumpNonce !== null && curJump !== lastJumpNonce;
      lastJumpNonce = curJump;
      const speedMul = Number.isFinite(clockSnap.speedMultiplier) ? clockSnap.speedMultiplier : 1;
      oneShotsSuppressed = didJump
        || Boolean(clockSnap.isPaused)
        || Boolean(clockSnap.isRewinding)
        || speedMul < 0
        || Math.abs(speedMul) > 4;
    }

    // Collect single-source-of-truth signals from LivingEngine plugins
    const livingSignals = (typeof getLivingAudioSignals === 'function')
      ? (getLivingAudioSignals(worldW, worldH, tSec, mode) || [])
      : [];
    const livingLayerActive = livingSignals.length > 0;

    // ── 1. Lake Zurich Shore-Lapping & Boat Wakes ───────────────────────────
    const shorePts = (animData && animData.ambient && animData.ambient.shoreline && animData.ambient.shoreline.length > 0)
      ? animData.ambient.shoreline
      : FALLBACK_SHORELINE;
    const shoreInfo = distPointToPolyline(uC, vC, shorePts);
    const overOpenWater = signedLakeSide(uC, vC) > 0;
    let bestWave = { level: 0, brightness: 0.08, pan: 0 };
    for (let i = 0; i < shorePts.length; i++) {
      const sp = computeSpatialFactor(shorePts[i][0], shorePts[i][1], u0, u1, v0, v1, uC, halfVisU, zoomNorm, 0.042);
      if (sp.level > bestWave.level) bestWave = sp;
    }
    const shoreProx = clamp(1 - shoreInfo.dist / 0.22, 0, 1);
    const windWaveBoost = 0.85 + 0.35 * clamp(windSpeedKmh / 35, 0, 1);
    lakeProximity = clamp(
      Math.max(shoreProx, overOpenWater ? clamp(0.65 + 0.35 * shoreProx, 0, 1) : 0, bestWave.level * 0.85),
      0,
      1,
    );

    // ── 2. S-Bahn Train Pass-By, Brakes & Door Chimes at Bahnhof Kilchberg ──
    let bestTrain = { level: 0, brightness: 0.08, pan: 0 };
    let closestTrainToBahnhof = Infinity;
    let closestTrainU = null;
    let trainSpeedFactor = 0;
    let trainBraking = false;
    let trainDwelling = false;
    let trainPan = 0;

    if (railTelemetry && Array.isArray(railTelemetry.trains)) {
      for (let i = 0; i < railTelemetry.trains.length; i++) {
        const tr = railTelemetry.trains[i];
        if (!tr) continue;
        const tu = Number.isFinite(tr.u) ? tr.u : (tr.pos && Number.isFinite(tr.pos.wx) ? tr.pos.wx / worldW : NaN);
        const tv = Number.isFinite(tr.v) ? tr.v : (tr.pos && Number.isFinite(tr.pos.wy) ? tr.pos.wy / worldH : NaN);
        if (!Number.isFinite(tu) || !Number.isFinite(tv)) continue;
        const dBahnhof = Math.hypot(tu - BAHNHOF_KILCHBERG[0], (tv - BAHNHOF_KILCHBERG[1]) * 0.44);
        if (dBahnhof < closestTrainToBahnhof) {
          closestTrainToBahnhof = dBahnhof;
          closestTrainU = tu;
          trainSpeedFactor = Number.isFinite(tr.speedRatio) ? clamp(tr.speedRatio, 0, 1) : (tr.isDwelling ? 0.1 : 0.85);
          trainDwelling = Boolean(tr.isDwelling || (dBahnhof < 0.035 && trainSpeedFactor < 0.20));
          trainBraking = Boolean(tr.braking || (dBahnhof < 0.08 && trainSpeedFactor < 0.45 && !trainDwelling));
          trainPan = clamp((tu - uC) / Math.max(0.035, halfVisU * 1.1), -0.85, 0.85);
        }
      }
    }

    for (let i = 0; i < livingSignals.length; i++) {
      const sig = livingSignals[i];
      if (!sig || sig.channel !== 'train' || !Number.isFinite(sig.u) || !Number.isFinite(sig.v)) continue;
      const dBahnhof = Math.hypot(sig.u - BAHNHOF_KILCHBERG[0], (sig.v - BAHNHOF_KILCHBERG[1]) * 0.44);
      if (dBahnhof < closestTrainToBahnhof) {
        closestTrainToBahnhof = dBahnhof;
        closestTrainU = sig.u;
        trainSpeedFactor = Number.isFinite(sig.weight) ? clamp(sig.weight, 0, 1) : 0.75;
        trainDwelling = dBahnhof < 0.045 && trainSpeedFactor <= 0.18;
        trainBraking = dBahnhof < 0.075 && trainSpeedFactor < 0.42 && !trainDwelling;
        trainPan = clamp((sig.u - uC) / Math.max(0.035, halfVisU * 1.1), -0.85, 0.85);
      }
    }

    if (!livingLayerActive && animData && Array.isArray(animData.trains)) {
      for (const tr of animData.trains) {
        const st = evalTrainState(tr, tSec);
        if (st.headFrac < 0.01 || st.headFrac > 1.12) continue;
        const isMoving = !st.isDwelling && st.speedRatio > 0.05;
        const midF = clamp(st.midFrac, 0.01, 0.99);
        const pos = samplePathAt(tr.pts, midF, worldW, worldH, 2);
        if (!pos) continue;
        const tu = pos.wx / worldW;
        const tv = pos.wy / worldH;
        const sp = computeSpatialFactor(tu, tv, u0, u1, v0, v1, uC, halfVisU, zoomNorm, 0.14);
        const lvl = sp.level * (isMoving ? (0.35 + 0.65 * st.speedRatio) : 0.12);
        if (lvl > bestTrain.level) {
          bestTrain = { level: lvl, brightness: sp.brightness * (isMoving ? 1.0 : 0.4), pan: sp.pan };
        }
        const dBahnhof = Math.hypot(tu - BAHNHOF_KILCHBERG[0], (tv - BAHNHOF_KILCHBERG[1]) * 0.44);
        if (dBahnhof < closestTrainToBahnhof) {
          closestTrainToBahnhof = dBahnhof;
          closestTrainU = tu;
          trainSpeedFactor = isMoving ? clamp(st.speedRatio, 0, 1) : 0.12;
          trainDwelling = Boolean(st.isDwelling);
          trainBraking = Boolean(!st.isDwelling && dBahnhof < 0.07 && st.speedRatio < 0.42);
          trainPan = sp.pan;
        }
      }
    }

    const bahnhofSpatial = computeSpatialFactor(
      BAHNHOF_KILCHBERG[0], BAHNHOF_KILCHBERG[1], u0, u1, v0, v1, uC, halfVisU, zoomNorm, 0.35,
    );
    let computedTrainProx = 0;
    if (Number.isFinite(closestTrainToBahnhof) && closestTrainToBahnhof < 0.28) {
      computedTrainProx = clamp(1 - closestTrainToBahnhof / 0.28, 0, 1) * (0.45 + 0.55 * Math.max(bahnhofSpatial.level, 0.35));
    }
    if (railTelemetry) {
      if (railTelemetry.passingNow) {
        computedTrainProx = Math.max(computedTrainProx, 0.72 * (0.5 + 0.5 * Math.max(bahnhofSpatial.level, 0.4)));
        if (trainSpeedFactor <= 0) trainSpeedFactor = 0.85;
      } else if (Number.isFinite(railTelemetry.activeTrains) && railTelemetry.activeTrains > 0 && computedTrainProx === 0) {
        computedTrainProx = clamp(0.28 * Math.min(2, railTelemetry.activeTrains) * Math.max(bahnhofSpatial.level, 0.35), 0, 0.65);
        if (trainSpeedFactor <= 0) trainSpeedFactor = 0.65;
      }
    }
    trainProximity = clamp(computedTrainProx, 0, 1);

    // SBB door chime when a train begins or finishes dwelling at Bahnhof Kilchberg
    if (!oneShotsSuppressed && trainDwelling !== prevTrainDwelling && bahnhofSpatial.level > 0.15) {
      if (tNowMs - lastDoorChimeMs > 24000) {
        lastDoorChimeMs = tNowMs;
        triggerSBahnDoorChime(bahnhofSpatial.level, bahnhofSpatial.pan);
      }
    }
    prevTrainDwelling = trainDwelling;

    let dopplerShift = 0;
    if (closestTrainU != null && Number.isFinite(closestTrainToBahnhof)) {
      if (prevTrainDist != null) {
        const deltaD = prevTrainDist - closestTrainToBahnhof;
        dopplerShift = clamp(deltaD * 18, -1, 1);
      }
      prevTrainU = closestTrainU;
      prevTrainDist = closestTrainToBahnhof;
    } else {
      prevTrainU = null;
      prevTrainDist = null;
    }

    // ── 3. Authentic Swiss Church Bells (Reformierte Kirche & St. Elisabeth) ─
    const vig = (animData && animData.ambient && animData.ambient.vignettes) || {};
    const rkUv = (vig.reformierte_kirche && vig.reformierte_kirche.belfry) || REFORMIERTE_KIRCHE;
    const seUv = (vig.st_elisabeth && vig.st_elisabeth.belfry) || ST_ELISABETH;
    const rkSpatial = computeSpatialFactor(rkUv[0], rkUv[1], u0, u1, v0, v1, uC, halfVisU, zoomNorm, 0.40);
    const seSpatial = computeSpatialFactor(seUv[0], seUv[1], u0, u1, v0, v1, uC, halfVisU, zoomNorm, 0.36);

    if (clockSnap && Number.isFinite(clockSnap.hours) && Number.isFinite(clockSnap.minutes)) {
      const hrs = Math.floor(clockSnap.hours);
      const mins = Math.floor(clockSnap.minutes);
      const dow = clockSnap.dayOfWeek != null ? clockSnap.dayOfWeek : 1;
      const dayToken = clockSnap.dayOfMonth != null ? clockSnap.dayOfMonth : dow;
      const hourKey = `${dayToken}:${hrs}`;
      const quarterKey = `${dayToken}:${hrs}:${mins}`;

      if (didJump && mins === 0) {
        lastBellKey = hourKey;
      }
      if (didJump) {
        lastQuarterKey = quarterKey;
      }

      if (!oneShotsSuppressed && hrs >= 7 && hrs <= 22) {
        // Full hour strikes (07:00–22:00)
        if (mins === 0 && hourKey !== lastBellKey) {
          lastBellKey = hourKey;
          lastBellHour = hrs;
          const strikes = (hrs % 12) || 12;
          bellActiveUntilMs = tNowMs + strikes * 1720 + 3500;
          if (audioCtx && audioCtx.state === 'running' && soundEnabled) {
            triggerChurchBellSequence(
              strikes,
              Math.max(0.16, rkSpatial.level),
              rkSpatial.pan,
              rkSpatial.brightness,
              REF_KIRCHE_BELL_HZ,
              0.04,
              1.0,
            );
            triggeredEvents.churchBells += 1;
            // St. Elisabeth echoes softly ~1.15s later if within hearing range
            if (seSpatial.level > 0.14) {
              triggerChurchBellSequence(
                Math.min(strikes, 6),
                seSpatial.level * 0.72,
                seSpatial.pan,
                seSpatial.brightness,
                ST_ELISABETH_BELL_HZ,
                1.18,
                0.78,
              );
            }
          }
        }
        // Quarter-hour chimes (:15, :30, :45 between 07:15 and 21:45)
        if (hrs <= 21 && (mins === 15 || mins === 30 || mins === 45) && quarterKey !== lastQuarterKey) {
          lastQuarterKey = quarterKey;
          const qStrikes = mins / 15;
          bellActiveUntilMs = Math.max(bellActiveUntilMs, tNowMs + qStrikes * 1500 + 2000);
          if (audioCtx && audioCtx.state === 'running' && soundEnabled) {
            const bestChurch = rkSpatial.level >= seSpatial.level ? rkSpatial : seSpatial;
            if (bestChurch.level > 0.12) {
              triggerChurchBellSequence(
                qStrikes,
                bestChurch.level * 0.65,
                bestChurch.pan,
                bestChurch.brightness,
                QUARTER_BELL_HZ,
                0.05,
                0.62,
              );
              triggeredEvents.quarterChimes += 1;
            }
          }
        }
        // Swiss Feierabendgeläut (Sat 19:00 / Sun 09:30 / daily 18:00 brief evening peal)
        const isPealTime = (dow === 6 && hrs === 19 && mins === 0)
          || (dow === 0 && hrs === 9 && mins === 30)
          || (hrs === 18 && mins === 0);
        const pealKey = `${dayToken}:${hrs}:${mins}`;
        if (isPealTime && pealKey !== lastPealKey) {
          lastPealKey = pealKey;
          bellActiveUntilMs = Math.max(bellActiveUntilMs, tNowMs + 6500);
          if (audioCtx && audioCtx.state === 'running' && soundEnabled && rkSpatial.level > 0.14) {
            triggerChurchPeal(rkSpatial.level * 0.85, rkSpatial.pan, rkSpatial.brightness);
          }
        }
      }
    }

    // ── 4. Distant A3 Motorway Ridge Hum ────────────────────────────────────
    const a3Info = distPointToPolyline(uC, vC, FALLBACK_A3_RIDGE);
    ridgeProximity = clamp(1 - a3Info.dist / 0.34, 0, 1);
    const ridgePan = clamp((a3Info.nearestU - uC) / Math.max(0.04, halfVisU * 1.1), -0.85, 0.85);

    // ── 5. Rain, Snow & Wind in Trees ───────────────────────────────────────
    const rainLevel = weatherCondition === 'rain'
      ? clamp(Math.max(0.28, precipIntensity, wetness * 0.8), 0, 1)
      : (weatherCondition === 'snow' ? clamp(0.14 * Math.max(0.35, precipIntensity), 0, 0.18) : 0);
    const windWeatherMul = weatherCondition === 'rain'
      ? 1.0
      : (weatherCondition === 'snow' ? 0.85 : (weatherCondition === 'cloudy' ? 0.65 : 0.38));
    const windLevel = clamp((0.12 + 0.88 * clamp(windSpeedKmh / 45, 0, 1)) * windWeatherMul, 0, 1);

    let bestWoodland = { level: 0, brightness: 0.1, pan: 0 };
    for (let i = 0; i < WOODLAND_ZONES.length; i++) {
      const wz = WOODLAND_ZONES[i];
      const sp = computeSpatialFactor(wz[0], wz[1], u0, u1, v0, v1, uC, halfVisU, zoomNorm, 0.16);
      if (sp.level > bestWoodland.level) bestWoodland = sp;
    }

    // ── 6. Dawn Birdsong & Seasonal Songbirds ───────────────────────────────
    let dawnBirdLevel = 0;
    if (zurichSec != null && zurichSec >= DAWN_START_SEC && zurichSec <= DAWN_END_SEC) {
      if (weatherCondition !== 'rain' && weatherCondition !== 'snow' && !isNight) {
        const phase = (zurichSec - DAWN_START_SEC) / (DAWN_END_SEC - DAWN_START_SEC);
        dawnBirdLevel = clamp(Math.sin(phase * Math.PI) * seasonProf.birdActivity, 0, 1);
      }
    }
    const daytimeBirdLevel = (!isNight && weatherCondition !== 'rain' && weatherCondition !== 'snow')
      ? clamp(bestWoodland.level * seasonProf.birdActivity * (isSunset ? 0.42 : 0.65), 0, 1)
      : 0;

    // ── 7. Living Plugin Nature & Boat Signals ──────────────────────────────
    let bestWaterfowlSig = { level: 0, pan: 0, species: null };
    let bestSwiftSig = { level: 0, pan: 0 };
    let bestFrogSig = { level: 0, pan: 0 };
    let bestOwlSig = { level: 0, pan: 0 };
    let bestCattleSig = { level: 0, pan: 0 };
    let steamerNearPier = false;
    let steamerPan = 0;
    let steamerLevel = 0;
    let activeBoatWake = 0;

    for (let i = 0; i < livingSignals.length; i++) {
      const sig = livingSignals[i];
      if (!sig || !Number.isFinite(sig.u) || !Number.isFinite(sig.v)) continue;
      const ch = sig.channel;
      if (ch === 'waterfowl' || ch === 'gulls' || ch === 'ducks' || ch === 'swans') {
        const sp = computeSpatialFactor(sig.u, sig.v, u0, u1, v0, v1, uC, halfVisU, zoomNorm, sig.offscreenRange || 0.14);
        const lvl = sp.level * clamp(sig.weight != null ? sig.weight : 0.8, 0, 1);
        if (lvl > bestWaterfowlSig.level) {
          const hint = sig.species || (ch === 'gulls' ? 'gull' : (ch === 'ducks' ? 'duck' : (ch === 'swans' ? 'swan' : null)));
          bestWaterfowlSig = { level: lvl, pan: sp.pan, species: hint };
        }
      } else if (ch === 'swifts') {
        const sp = computeSpatialFactor(sig.u, sig.v, u0, u1, v0, v1, uC, halfVisU, zoomNorm, sig.offscreenRange || 0.20);
        const lvl = sp.level * clamp(sig.weight != null ? sig.weight : 0.8, 0, 1);
        if (lvl > bestSwiftSig.level) bestSwiftSig = { level: lvl, pan: sp.pan };
      } else if (ch === 'frogs') {
        const sp = computeSpatialFactor(sig.u, sig.v, u0, u1, v0, v1, uC, halfVisU, zoomNorm, sig.offscreenRange || 0.12);
        const lvl = sp.level * clamp(sig.weight != null ? sig.weight : 0.8, 0, 1);
        if (lvl > bestFrogSig.level) bestFrogSig = { level: lvl, pan: sp.pan };
      } else if (ch === 'owls' || ch === 'owl') {
        const sp = computeSpatialFactor(sig.u, sig.v, u0, u1, v0, v1, uC, halfVisU, zoomNorm, sig.offscreenRange || 0.22);
        const lvl = sp.level * clamp(sig.weight != null ? sig.weight : 0.8, 0, 1);
        if (lvl > bestOwlSig.level) bestOwlSig = { level: lvl, pan: sp.pan };
      } else if (ch === 'cattle') {
        const sp = computeSpatialFactor(sig.u, sig.v, u0, u1, v0, v1, uC, halfVisU, zoomNorm, sig.offscreenRange || 0.16);
        const lvl = sp.level * clamp(sig.weight != null ? sig.weight : 0.85, 0, 1);
        if (lvl > bestCattleSig.level) bestCattleSig = { level: lvl, pan: sp.pan };
      } else if (ch === 'boat') {
        const sp = computeSpatialFactor(sig.u, sig.v, u0, u1, v0, v1, uC, halfVisU, zoomNorm, 0.18);
        const w = clamp(sig.weight != null ? sig.weight : 0.5, 0, 1);
        if (w > 0.28) {
          activeBoatWake = Math.max(activeBoatWake, sp.level * w);
        }
        const dPier = Math.hypot(sig.u - BENDLIKON_PIER[0], (sig.v - BENDLIKON_PIER[1]) * 0.44);
        if (dPier < 0.042 && sp.level > 0.12) {
          steamerNearPier = true;
          steamerPan = sp.pan;
          steamerLevel = Math.max(steamerLevel, sp.level);
        }
      }
    }

    // Smooth boat wake trail (rises quickly when a boat passes, decays slowly over ~4s)
    boatWakeEnergy = activeBoatWake > boatWakeEnergy
      ? boatWakeEnergy + (activeBoatWake - boatWakeEnergy) * 0.25
      : boatWakeEnergy * 0.94;

    // ZSG Steamer Horn on docking/departure transition at Bendlikon Pier
    if (!oneShotsSuppressed && steamerNearPier !== prevSteamerDocked && steamerLevel > 0.14 && !isNight) {
      if (tNowMs - lastSteamerHornMs > 48000) {
        lastSteamerHornMs = tNowMs;
        triggerSteamerHorn(steamerLevel, steamerPan);
      }
    }
    prevSteamerDocked = steamerNearPier;

    // Fallback spatial zones for cowbells, waterfowl, swifts, frogs, owls
    const stockenSp = computeSpatialFactor(STOCKENGUT_FARM[0], STOCKENGUT_FARM[1], u0, u1, v0, v1, uC, halfVisU, zoomNorm, 0.14);
    const pastureSp = computeSpatialFactor(STOCKENGUT_PASTURE[0], STOCKENGUT_PASTURE[1], u0, u1, v0, v1, uC, halfVisU, zoomNorm, 0.14);
    const stockenBest = stockenSp.level >= pastureSp.level ? stockenSp : pastureSp;
    const cowbellDayGate = (!isNight && zurichHour >= 7.0 && zurichHour <= 19.5 && weatherCondition !== 'snow')
      ? (weatherCondition === 'rain' ? 0.35 : 1.0)
      : 0;
    cowbellProximity = Math.max(bestCattleSig.level, stockenBest.level * seasonProf.cowbellActivity * cowbellDayGate);
    const cowbellPan = bestCattleSig.level > 0.05 ? bestCattleSig.pan : stockenBest.pan;

    let bestWaterfowl = bestWaterfowlSig;
    if (bestWaterfowl.level < 0.05 && !isNight && weatherCondition !== 'snow') {
      for (let i = 0; i < WATERFOWL_ZONES.length; i++) {
        const sp = computeSpatialFactor(WATERFOWL_ZONES[i][0], WATERFOWL_ZONES[i][1], u0, u1, v0, v1, uC, halfVisU, zoomNorm, 0.11);
        if (sp.level * 0.8 > bestWaterfowl.level) {
          bestWaterfowl = { level: sp.level * 0.8, pan: sp.pan, species: null };
        }
      }
    }

    let bestFrog = bestFrogSig;
    const frogTimeGate = (isNight || isSunset) && weatherCondition !== 'snow' && seasonProf.frogActivity > 0.1;
    if (bestFrog.level < 0.05 && frogTimeGate) {
      for (let i = 0; i < FROG_ZONES.length; i++) {
        const sp = computeSpatialFactor(FROG_ZONES[i][0], FROG_ZONES[i][1], u0, u1, v0, v1, uC, halfVisU, zoomNorm, 0.10);
        const l = sp.level * seasonProf.frogActivity * 0.75;
        if (l > bestFrog.level) bestFrog = { level: l, pan: sp.pan };
      }
    }

    let bestOwl = bestOwlSig;
    const owlTimeGate = (isNight || zurichHour >= 22.0 || zurichHour <= 4.5) && weatherCondition !== 'rain';
    if (bestOwl.level < 0.05 && owlTimeGate) {
      for (let i = 0; i < OWL_ZONES.length; i++) {
        const sp = computeSpatialFactor(OWL_ZONES[i][0], OWL_ZONES[i][1], u0, u1, v0, v1, uC, halfVisU, zoomNorm, 0.18);
        if (sp.level * 0.85 > bestOwl.level) bestOwl = { level: sp.level * 0.85, pan: sp.pan };
      }
    }

    const swiftTimeGate = !isNight && zurichHour >= 17.8 && zurichHour <= 21.4 && weatherCondition !== 'rain' && weatherCondition !== 'snow';
    const swiftLevel = Math.max(
      bestSwiftSig.level,
      swiftTimeGate ? seasonProf.swiftActivity * 0.65 * Math.max(0.3, bestWoodland.level) : 0,
    );
    const swiftPan = bestSwiftSig.level > 0.05 ? bestSwiftSig.pan : ((natureRng() - 0.5) * 0.9);

    // ── 8. Village Crowds, Lindt Plaza & Schoolyard Recess ──────────────────
    const zoomDetailGate = clamp((zoomNorm - 0.35) / 0.65, 0, 1);
    const crowdWeatherMul = weatherCondition === 'rain' ? 0.25 : (weatherCondition === 'snow' ? 0.35 : 1.0);
    let bestCrowd = { level: 0, pan: 0, f1: 440, f2: 920, kind: 'village' };

    // Lindt Home of Chocolate Plaza (10:00–19:00)
    const lindtOpen = !isNight && zurichHour >= 9.8 && zurichHour <= 19.2;
    if (lindtOpen) {
      const sp = computeSpatialFactor(LINDT_PLAZA[0], LINDT_PLAZA[1], u0, u1, v0, v1, uC, halfVisU, zoomNorm, 0.11);
      const isWeekend = clockSnap && (clockSnap.dayOfWeek === 0 || clockSnap.dayOfWeek === 6);
      const lvl = sp.level * (isWeekend ? 1.0 : 0.78) * crowdWeatherMul * (0.35 + 0.65 * zoomDetailGate);
      if (lvl > bestCrowd.level) {
        bestCrowd = { level: lvl, pan: sp.pan, f1: 430, f2: 940, kind: 'lindt' };
      }
    }

    // Weekday Schoolyard Recess (Schulhaus Dorfstrasse & Schulhaus Alte Landstrasse)
    const recessLvl = computeSchoolRecessLevel(clockSnap, isNight, weatherCondition);
    if (recessLvl > 0.02) {
      const sp1 = computeSpatialFactor(SCHULHAUS_DORF[0], SCHULHAUS_DORF[1], u0, u1, v0, v1, uC, halfVisU, zoomNorm, 0.11);
      const sp2 = computeSpatialFactor(SCHULHAUS_ALTE[0], SCHULHAUS_ALTE[1], u0, u1, v0, v1, uC, halfVisU, zoomNorm, 0.11);
      const sp = sp1.level >= sp2.level ? sp1 : sp2;
      const lvl = sp.level * recessLvl * (0.45 + 0.55 * zoomDetailGate);
      if (lvl > bestCrowd.level) {
        bestCrowd = { level: lvl, pan: sp.pan, f1: 560, f2: 1220, kind: 'school' };
      }
    }

    // Village plazas, pier, Seebad & Mönchhof terrace
    if (!isNight && zurichHour >= 7.5 && zurichHour <= 21.5) {
      for (let i = 0; i < VILLAGE_CROWD_ZONES.length; i++) {
        const z = VILLAGE_CROWD_ZONES[i];
        if (z.summerOnly && (season !== 'summer' || zurichHour < 9.5 || zurichHour > 20.0)) continue;
        if (z.warmOnly && season === 'winter') continue;
        const sp = computeSpatialFactor(z.uv[0], z.uv[1], u0, u1, v0, v1, uC, halfVisU, zoomNorm, z.range);
        const lvl = sp.level * z.weight * crowdWeatherMul * zoomDetailGate * 0.72;
        if (lvl > bestCrowd.level) {
          bestCrowd = { level: lvl, pan: sp.pan, f1: 450, f2: 960, kind: 'village' };
        }
      }
    }
    crowdProximity = bestCrowd.level;

    // ── 9. Soccer Pitch Spatial Events (kicks & goal cheers — ZERO whistle) ─
    let bestSoccer = { level: 0, brightness: 0.1, pan: 0 };
    const activeSoccerPids = new Set();
    for (let i = 0; i < livingSignals.length; i++) {
      const sig = livingSignals[i];
      if (!sig || sig.channel !== 'soccer') continue;
      if (!Number.isFinite(sig.u) || !Number.isFinite(sig.v)) continue;
      const range = Number.isFinite(sig.offscreenRange) ? sig.offscreenRange : 0.14;
      const sp = computeSpatialFactor(sig.u, sig.v, u0, u1, v0, v1, uC, halfVisU, zoomNorm, range);
      const lvl = sp.level * Math.min(1.0, sig.weight || 1.0);
      if (lvl > bestSoccer.level) {
        bestSoccer = { level: lvl, brightness: sp.brightness, pan: sp.pan };
      }
      const pid = sig.id || `pitch_${i}`;
      activeSoccerPids.add(pid);
      const prev = soccerPitchState.get(pid);
      const curKicks = sig.kickCount || 0;
      const curGoals = sig.goalCount || 0;
      if (prev && !oneShotsSuppressed && lvl > 0.03 && audioCtx && soundEnabled && audioCtx.state === 'running') {
        if (curGoals > prev.goals) {
          triggerSoccerCheer(lvl, sp.pan);
        } else if (curKicks > prev.kicks) {
          triggerSoccerKick(lvl, sp.pan, sig.lastKickPower || 0.65);
        }
      }
      soccerPitchState.set(pid, { kicks: curKicks, goals: curGoals });
    }
    for (const pid of Array.from(soccerPitchState.keys())) {
      if (!activeSoccerPids.has(pid)) soccerPitchState.delete(pid);
    }
    soccerProximity = bestSoccer.level;
    const soccerTrim = mixLevels.nature != null ? mixLevels.nature : 1;
    audioGainReport.soccer = Math.max(0.0001, bestSoccer.level * 0.24 * soccerTrim);

    // ── 10. Traffic & Wet Road Tyre Calculation ─────────────────────────────
    let bestBus = { level: 0, brightness: 0.08, pan: 0 };
    let bestMwCar = { level: 0, brightness: 0.08, pan: 0 };
    let mwSumLvl = 0;
    let mwPanSum = 0;
    let bestTownCar = { level: 0, brightness: 0.08, pan: 0 };
    let townSumLvl = 0;
    let townPanSum = 0;

    const trafficSim = getTrafficSim ? getTrafficSim() : null;
    if (trafficSim) {
      if (force) trafficSim.updateToTime(tSec, mode);
      const drawables = trafficSim.getDrawableVehicles(worldW, worldH, wScale);
      for (const b of drawables.buses) {
        if (!b.pos) continue;
        const sp = computeSpatialFactor(b.pos.wx / worldW, b.pos.wy / worldH, u0, u1, v0, v1, uC, halfVisU, zoomNorm, 0.075);
        const busLvl = sp.level * (b.isDwelling ? 0.35 : (0.5 + 0.5 * (b.speedRatio != null ? b.speedRatio : 1.0)));
        if (busLvl > bestBus.level) bestBus = { level: busLvl, brightness: sp.brightness, pan: sp.pan };
      }
      for (const c of drawables.cars) {
        if (!c.pos) continue;
        const isMotorway = !!(c.id && c.id.includes('motorway'));
        const sp = computeSpatialFactor(
          c.pos.wx / worldW, c.pos.wy / worldH, u0, u1, v0, v1, uC, halfVisU, zoomNorm,
          isMotorway ? 0.062 : 0.085,
        );
        if (sp.level <= 0.002) continue;
        const spdMul = 0.55 + 0.45 * (c.signals && c.signals.speedRatio != null ? c.signals.speedRatio : 1.0);
        if (isMotorway) {
          const cl = sp.level * 0.90 * spdMul;
          mwSumLvl += cl * cl;
          mwPanSum += sp.pan * cl;
          if (cl > bestMwCar.level) bestMwCar = { level: cl, brightness: sp.brightness, pan: sp.pan };
        } else {
          const cl = sp.level * 0.95 * spdMul;
          townSumLvl += cl * cl;
          townPanSum += sp.pan * cl;
          if (cl > bestTownCar.level) bestTownCar = { level: cl, brightness: sp.brightness, pan: sp.pan };
        }
      }
    } else if (animData && Array.isArray(animData.roads)) {
      for (let rIdx = 0; rIdx < animData.roads.length; rIdx++) {
        const rd = animData.roads[rIdx];
        const isMotorway = rd.kind === 'motorway';
        const busCount = rd.bus_count != null ? rd.bus_count : (rd.has_bus ? 1 : 0);
        const carCount = rd.car_count || 3;

        for (let bIdx = 0; bIdx < busCount; bIdx++) {
          if (isNight && bIdx > 0) continue;
          const st = evalBusScheduleState(rd, bIdx, tSec);
          if (st.frac < 0.001 || st.frac > 0.999) continue;
          const pos = samplePathAt(rd.pts, st.frac, worldW, worldH, 2);
          if (!pos) continue;
          const sp = computeSpatialFactor(pos.wx / worldW, pos.wy / worldH, u0, u1, v0, v1, uC, halfVisU, zoomNorm, 0.075);
          const busLvl = sp.level * (st.isDwelling ? 0.35 : (0.5 + 0.5 * st.speedRatio));
          if (busLvl > bestBus.level) bestBus = { level: busLvl, brightness: sp.brightness, pan: sp.pan };
        }

        const laneSpeed = Math.max(1.0, rd.speed_mps * (busCount > 0 ? 0.88 : 0.96));
        const cyc = rd.length_m / laneSpeed;
        const maxJitter = Math.min(0.011, 0.24 / Math.max(1, carCount));
        for (let cIdx = 0; cIdx < carCount; cIdx++) {
          const vIdx = busCount + cIdx;
          if (isNight && ((vIdx * 7 + rIdx * 3) % 20) >= 9) continue;
          const jitter = Math.sin(tSec * 0.28 + vIdx * 2.17 + rIdx * 1.3) * maxJitter;
          const frac = ((((tSec / cyc) + (rd.phase || 0) + (cIdx + 0.35) / Math.max(1, carCount) + jitter) % 1) + 1) % 1;
          if (frac < 0.001 || frac > 0.999) continue;
          const pos = samplePathAt(rd.pts, frac, worldW, worldH, 2);
          if (!pos) continue;
          const sp = computeSpatialFactor(
            pos.wx / worldW, pos.wy / worldH, u0, u1, v0, v1, uC, halfVisU, zoomNorm,
            isMotorway ? 0.062 : 0.085,
          );
          if (sp.level <= 0.002) continue;
          if (isMotorway) {
            const cl = sp.level * 0.90;
            mwSumLvl += cl * cl;
            mwPanSum += sp.pan * cl;
            if (cl > bestMwCar.level) bestMwCar = { level: cl, brightness: sp.brightness, pan: sp.pan };
          } else {
            const cl = sp.level * 0.95;
            townSumLvl += cl * cl;
            townPanSum += sp.pan * cl;
            if (cl > bestTownCar.level) bestTownCar = { level: cl, brightness: sp.brightness, pan: sp.pan };
          }
        }
      }
    }

    const nightTrafficMul = isNight ? 0.52 : clamp(diurnalTraffic, 0.45, 1.12);
    const mwFinalLvl = Math.min(1.0, Math.sqrt(mwSumLvl)) * nightTrafficMul;
    const mwPan = bestMwCar.level > 0.001 ? clamp(mwPanSum / Math.max(0.001, Math.sqrt(mwSumLvl)), -0.85, 0.85) : ridgePan;
    const townFinalLvl = Math.min(1.0, Math.sqrt(townSumLvl)) * nightTrafficMul;
    const townPan = bestTownCar.level > 0.001 ? clamp(townPanSum / Math.max(0.001, Math.sqrt(townSumLvl)), -0.85, 0.85) : 0;

    // Wet-road tyre spray combines town & motorway traffic with weather wetness
    const wetRoadActivity = Math.max(townFinalLvl, mwFinalLvl * 0.85, bestBus.level * 0.7);
    const wetTyreLevel = clamp(wetness * wetRoadActivity, 0, 1);
    const wetTyrePan = clamp(townFinalLvl >= mwFinalLvl ? townPan : mwPan, -0.85, 0.85);

    // ── Telemetry: activeLayers ─────────────────────────────────────────────
    const nextLayers = [];
    if (trainProximity > 0.04) nextLayers.push('train');
    if (tNowMs < bellActiveUntilMs) nextLayers.push('bells');
    if (weatherCondition === 'rain' && rainLevel > 0.04) nextLayers.push('rain');
    if (weatherCondition === 'snow') nextLayers.push('snow');
    if (windLevel > 0.08) nextLayers.push('wind');
    if (lakeProximity > 0.08) nextLayers.push('lake');
    if (boatWakeEnergy > 0.08) nextLayers.push('boat_wake');
    if (ridgeProximity > 0.14) nextLayers.push('ridge_hum');
    if (wetTyreLevel > 0.05) nextLayers.push('wet_tyres');
    if (dawnBirdLevel > 0.04) nextLayers.push('dawn_birds');
    if (cowbellProximity > 0.08) nextLayers.push('cowbells');
    if (crowdProximity > 0.06) nextLayers.push(bestCrowd.kind === 'school' ? 'schoolyard' : (bestCrowd.kind === 'lindt' ? 'lindt_plaza' : 'crowd'));
    if (soccerProximity > 0.04) nextLayers.push('soccer');
    if (bestOwl.level > 0.08 && owlTimeGate) nextLayers.push('owl');
    if (swiftLevel > 0.08) nextLayers.push('swifts');
    activeLayers = nextLayers;

    // Update procedural gain report entries
    const trafficTrim = mixLevels.traffic != null ? mixLevels.traffic : 1;
    const natureTrim = mixLevels.nature != null ? mixLevels.nature : 1;
    audioGainReport.ridge_hum = Math.max(0.0001, ridgeProximity * diurnalTraffic * 0.075 * trafficTrim);
    audioGainReport.wet_tyres = Math.max(0.0001, wetTyreLevel * 0.095 * trafficTrim);
    audioGainReport.wind = Math.max(0.0001, Math.max(0.12, windLevel) * 0.11 * natureTrim);
    audioGainReport.rain = Math.max(0.0001, rainLevel * (weatherCondition === 'rain' ? 0.13 : 0.04) * natureTrim);
    audioGainReport.crowd = Math.max(0.0001, crowdProximity * 0.068 * natureTrim);

    // ── Drive Web Audio Procedural Nodes (when running & enabled) ───────────
    if (audioCtx && soundEnabled && proceduralNodes && audioCtx.state === 'running') {
      const now = audioCtx.currentTime || 0;
      const railTrim = mixLevels.rail != null ? mixLevels.rail : 1;
      const lakeTrim = mixLevels.lake != null ? mixLevels.lake : 1;

      if (audioMasterLpf) {
        safeSetTarget(audioMasterLpf.frequency, masterLpfHz, now, 0.35);
      }

      // Train whoosh, rail-clack, pneumatic brake release
      const tWhooshGain = Math.max(0.0001, trainProximity * (0.32 + 0.68 * trainSpeedFactor) * 0.145 * railTrim);
      const tWhooshHz = clamp(440 + dopplerShift * 165 + trainSpeedFactor * 150, 210, 880);
      safeSetTarget(proceduralNodes.trainWhooshGain && proceduralNodes.trainWhooshGain.gain, tWhooshGain, now, 0.14);
      safeSetTarget(proceduralNodes.trainWhooshFilter && proceduralNodes.trainWhooshFilter.frequency, tWhooshHz, now, 0.12);
      safeSetPan(proceduralNodes.trainPanner, trainPan, now, 0.14);

      const tClackGain = Math.max(0.0001, trainProximity * trainSpeedFactor * 0.078 * railTrim);
      safeSetTarget(proceduralNodes.trainClackGain && proceduralNodes.trainClackGain.gain, tClackGain, now, 0.14);
      if (proceduralNodes.trainClackLfo) {
        safeSetTarget(proceduralNodes.trainClackLfo.frequency, 3.6 + trainSpeedFactor * 5.0, now, 0.16);
      }

      const tBrakeGain = Math.max(0.0001, (trainBraking ? trainProximity * 0.052 * railTrim : 0.0001));
      safeSetTarget(proceduralNodes.trainBrakeGain && proceduralNodes.trainBrakeGain.gain, tBrakeGain, now, 0.15);
      safeSetPan(proceduralNodes.trainBrakePanner, trainPan, now, 0.15);

      // Distant A3 motorway ridge hum
      const ridgeGain = Math.max(0.0001, ridgeProximity * diurnalTraffic * (0.068 + 0.025 * wetness) * trafficTrim);
      const ridgeHz = clamp(180 + diurnalTraffic * 95 + wetness * 110, 160, 380);
      safeSetTarget(proceduralNodes.ridgeHumGain && proceduralNodes.ridgeHumGain.gain, ridgeGain, now, 0.28);
      safeSetTarget(proceduralNodes.ridgeHumFilter && proceduralNodes.ridgeHumFilter.frequency, ridgeHz, now, 0.28);
      safeSetPan(proceduralNodes.ridgeHumPanner, ridgePan, now, 0.24);

      // Wet-road car tyre spray
      const wetGain = Math.max(0.0001, wetTyreLevel * 0.092 * trafficTrim);
      const wetHz = clamp(1150 + wetness * 580, 1000, 1850);
      safeSetTarget(proceduralNodes.wetTyresGain && proceduralNodes.wetTyresGain.gain, wetGain, now, 0.22);
      safeSetTarget(proceduralNodes.wetTyresFilter && proceduralNodes.wetTyresFilter.frequency, wetHz, now, 0.22);
      safeSetPan(proceduralNodes.wetTyresPanner, wetTyrePan, now, 0.18);

      // Rain patter & soft snow hush
      const isRain = weatherCondition === 'rain';
      const rainBodyTarget = Math.max(0.0001, rainLevel * (isRain ? 0.135 : 0.042) * natureTrim);
      const rainShimmerTarget = Math.max(0.0001, (isRain ? rainLevel * 0.055 * natureTrim : 0.0001));
      safeSetTarget(proceduralNodes.rainBodyFilter && proceduralNodes.rainBodyFilter.frequency, isRain ? 1150 : 440, now, 0.28);
      safeSetTarget(proceduralNodes.rainBodyGain && proceduralNodes.rainBodyGain.gain, rainBodyTarget, now, 0.25);
      safeSetTarget(proceduralNodes.rainShimmerGain && proceduralNodes.rainShimmerGain.gain, rainShimmerTarget, now, 0.25);

      // Wind gusts + seasonal foliage rustle in trees
      const windTarget = Math.max(0.0001, Math.max(0.11, windLevel) * 0.11 * natureTrim);
      const windHz = clamp(220 + windSpeedKmh * 5.8, 200, 560);
      safeSetTarget(proceduralNodes.windFilter && proceduralNodes.windFilter.frequency, windHz, now, 0.28);
      safeSetTarget(proceduralNodes.windGain && proceduralNodes.windGain.gain, windTarget, now, 0.28);

      const foliageTarget = Math.max(0.0001, windLevel * bestWoodland.level * seasonProf.foliageDensity * 0.058 * natureTrim);
      const foliageHz = season === 'autumn' ? 1120 : (season === 'winter' ? 680 : 920);
      safeSetTarget(proceduralNodes.foliageFilter && proceduralNodes.foliageFilter.frequency, foliageHz, now, 0.28);
      safeSetTarget(proceduralNodes.foliageGain && proceduralNodes.foliageGain.gain, foliageTarget, now, 0.26);
      safeSetPan(proceduralNodes.foliagePanner, bestWoodland.pan, now, 0.22);

      // Lake shore-lapping + boat wake wash
      const lakeTarget = Math.max(0.0001, clamp(lakeProximity * windWaveBoost + boatWakeEnergy * 0.45, 0, 1.2) * 0.088 * lakeTrim);
      const lakeCutHz = clamp(320 + windSpeedKmh * 4.0 + boatWakeEnergy * 210, 260, 620);
      safeSetTarget(proceduralNodes.lakeFilter && proceduralNodes.lakeFilter.frequency, lakeCutHz, now, 0.24);
      safeSetTarget(proceduralNodes.lakeGain && proceduralNodes.lakeGain.gain, lakeTarget, now, 0.22);
      safeSetPan(proceduralNodes.lakePanner, bestWave.pan || 0.25, now, 0.20);

      // Crowd / Lindt Plaza / Schoolyard Recess bed
      const crowdTarget = Math.max(0.0001, bestCrowd.level * 0.062 * natureTrim);
      safeSetTarget(proceduralNodes.crowdF1 && proceduralNodes.crowdF1.frequency, bestCrowd.f1, now, 0.26);
      safeSetTarget(proceduralNodes.crowdF2 && proceduralNodes.crowdF2.frequency, bestCrowd.f2, now, 0.26);
      safeSetTarget(proceduralNodes.crowdGain && proceduralNodes.crowdGain.gain, crowdTarget, now, 0.24);
      safeSetPan(proceduralNodes.crowdPanner, bestCrowd.pan, now, 0.20);

      // Soccer pitch turf bed
      const soccerBedTarget = Math.max(0.0001, bestSoccer.level * 0.038 * natureTrim);
      safeSetTarget(proceduralNodes.soccerGain && proceduralNodes.soccerGain.gain, soccerBedTarget, now, 0.20);
      safeSetTarget(proceduralNodes.soccerFilter && proceduralNodes.soccerFilter.frequency, 480 + bestSoccer.brightness * 380, now, 0.22);
      safeSetPan(proceduralNodes.soccerPanner, bestSoccer.pan, now, 0.16);

      // ── Deterministic One-Shot Schedulers (suppressed on jump/pause/fast-forward) ──
      if (!oneShotsSuppressed) {
        // Songbirds (dawn chorus or gentler daytime woodland birdsong)
        const effBirdLvl = Math.max(dawnBirdLevel, daytimeBirdLevel * 0.72);
        if (effBirdLvl > 0.04 && tNowMs >= nextBirdChirpAtMs) {
          const isDawnNow = dawnBirdLevel >= daytimeBirdLevel * 0.72;
          triggerSongbirdPhrase(effBirdLvl, bestWoodland.pan, season, isDawnNow);
          const baseInt = isDawnNow ? 1500 : 3200;
          const spanInt = isDawnNow ? (2200 - dawnBirdLevel * 850) : 4400;
          nextBirdChirpAtMs = tNowMs + baseInt + birdRng() * Math.max(600, spanInt);
        }

        // Summer evening swifts
        if (swiftLevel > 0.08 && tNowMs >= nextSwiftCallAtMs) {
          triggerSwiftCall(swiftLevel, swiftPan);
          nextSwiftCallAtMs = tNowMs + 3800 + natureRng() * 5200;
        }

        // Lake Zurich waterfowl (gulls, mallards, swans)
        if (bestWaterfowl.level > 0.08 && tNowMs >= nextWaterfowlAtMs) {
          triggerWaterfowlCall(bestWaterfowl.level, bestWaterfowl.pan, bestWaterfowl.species);
          nextWaterfowlAtMs = tNowMs + 4200 + natureRng() * 6800;
        }

        // Stockengut cowbells
        if (cowbellProximity > 0.10 && tNowMs >= nextCowbellAtMs) {
          triggerCowbellBurst(cowbellProximity, cowbellPan);
          nextCowbellAtMs = tNowMs + 5200 + natureRng() * 8400;
        }

        // Spring/Summer dusk-night frogs
        if (bestFrog.level > 0.08 && tNowMs >= nextFrogAtMs) {
          triggerFrogCroak(bestFrog.level, bestFrog.pan);
          nextFrogAtMs = tNowMs + 3400 + natureRng() * 5600;
        }

        // Nocturnal tawny owl
        if (bestOwl.level > 0.10 && owlTimeGate && tNowMs >= nextOwlAtMs) {
          triggerNightOwl(bestOwl.level, bestOwl.pan);
          nextOwlAtMs = tNowMs + 19000 + natureRng() * 26000;
        }

        // Close-zoom village footsteps / schoolyard ball bounce
        if (bestCrowd.level > 0.12 && zoomDetailGate > 0.35 && tNowMs >= nextVillageDetailAtMs) {
          const kind = bestCrowd.kind === 'school' && villageRng() > 0.45 ? 'bounce' : 'footstep';
          triggerVillageDetail(bestCrowd.level, bestCrowd.pan, kind);
          nextVillageDetailAtMs = tNowMs + 2800 + villageRng() * 4200;
        }

        // Close-zoom rain eaves drips
        if (isRain && rainLevel > 0.25 && zoomDetailGate > 0.35 && tNowMs >= nextRainDripAtMs) {
          triggerRainDrip(rainLevel * zoomDetailGate);
          nextRainDripAtMs = tNowMs + 900 + natureRng() * 2100;
        }
      }
    }

    // ── Existing 9-Channel MP3 Spatial Mixer ────────────────────────────────
    if (!soundReady || !audioCtx || !animData || !soundEnabled) return;

    if (audioCtx.state === 'suspended' && !autoplayPending) {
      try {
        const p = audioCtx.resume();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (_err) {}
    }

    if (!livingLayerActive) {
      applyChannelSpatial('train', bestTrain.level, bestTrain.brightness, bestTrain.pan, weatherBrightMul);
    }

    applyChannelSpatial('bus', bestBus.level * nightTrafficMul, bestBus.brightness, bestBus.pan, weatherBrightMul);
    applyChannelSpatial('traffic', mwFinalLvl, bestMwCar.brightness, mwPan, weatherBrightMul);
    applyChannelSpatial('town_traffic', townFinalLvl, bestTownCar.brightness, townPan, weatherBrightMul);

    // Lake Zurich ZSG Steamer & Boats
    let bestBoat = { level: 0, brightness: 0.08, pan: 0 };
    if (!livingLayerActive) {
      for (const ship of (animData.ships || [])) {
        const st = evalShipState(ship, tSec, mode);
        if (!st.visible || st.frac < 0 || st.frac > 1) continue;
        const pos = samplePathAt(ship.pts, st.frac, worldW, worldH, 2);
        if (!pos) continue;
        const sp = computeSpatialFactor(pos.wx / worldW, pos.wy / worldH, u0, u1, v0, v1, uC, halfVisU, zoomNorm, 0.09);
        const mul = ship.kind === 'zsg_steamer' ? (st.isDocked ? 0.35 : 1.0) : 0.28;
        if (sp.level * mul > bestBoat.level) {
          bestBoat = { level: sp.level * mul, brightness: sp.brightness, pan: sp.pan };
        }
      }
      applyChannelSpatial('boat', bestBoat.level, bestBoat.brightness, bestBoat.pan, weatherBrightMul);
    }

    // Lake Zurich Shoreline Waves (shore-strict: silent inland, present near shore)
    const waveZoomGate = Math.min(1, Math.max(0.26, 0.26 + (zoomNorm - 0.15) * 0.74));
    const wavePulse = 0.85 + 0.15 * Math.sin(tSec * (Math.PI * 2 / 5.6));
    applyChannelSpatial(
      'lake_waves',
      bestWave.level * wavePulse * waveZoomGate * windWaveBoost,
      bestWave.brightness,
      bestWave.pan,
      weatherBrightMul,
    );

    // Virtual Songbird Tree Perches & Night Crickets
    let bestBird = { level: 0, brightness: 0.08, pan: 0 };
    let bestCricket = { level: 0, brightness: 0.08, pan: 0 };
    for (const [tu, tv, ph] of TREE_BIRD_PERCHES) {
      const sp = computeSpatialFactor(tu, tv, u0, u1, v0, v1, uC, halfVisU, zoomNorm, 0.068);
      if (sp.level <= 0.002) continue;
      const singCycle = Math.sin(tSec * 0.22 + ph * Math.PI * 2);
      const singEnv = 0.62 + 0.38 * (0.5 + 0.5 * singCycle);
      const bLvl = sp.level * singEnv;
      if (bLvl > bestBird.level) bestBird = { level: bLvl, brightness: sp.brightness, pan: sp.pan };
      if (sp.level > bestCricket.level) bestCricket = sp;
    }
    const weatherBirdGate = (weatherCondition === 'rain' || weatherCondition === 'snow') ? 0.0 : 1.0;
    const birdMul = (isNight ? 0.0 : (isSunset ? 0.52 : 1.0)) * weatherBirdGate * seasonProf.birdActivity;
    const cricketMul = (isNight ? 1.0 : (isSunset ? 0.32 : 0.0)) * weatherBirdGate * seasonProf.cricketActivity;
    applyChannelSpatial('birds', bestBird.level * birdMul, bestBird.brightness, bestBird.pan, weatherBrightMul);
    applyChannelSpatial('crickets', bestCricket.level * cricketMul, bestCricket.brightness, bestCricket.pan, weatherBrightMul);

    // Authentic Swiss Church Bells MP3 bed (only when bell schedule envelope is active)
    const bellAudioSt = evalBellState(tSec, mode);
    const bellEnv = bellAudioSt.envelope;
    let bestBell = { level: 0, brightness: 0.08, pan: 0 };
    if (bellEnv > 0.01 && !isNight) {
      const churches = [rkUv, seUv];
      for (const [cu, cv] of churches) {
        const sp = computeSpatialFactor(cu, cv, u0, u1, v0, v1, uC, halfVisU, zoomNorm, 0.28);
        const lvl = sp.level * bellEnv * (isSunset ? 1.0 : 0.85);
        if (lvl > bestBell.level) bestBell = { level: lvl, brightness: sp.brightness, pan: sp.pan };
      }
    }

    if (livingLayerActive) {
      const CHANNEL_MAX_RANGE = {
        train: 0.14,
        bus: 0.075,
        traffic: 0.062,
        town_traffic: 0.085,
        boat: 0.09,
        lake_waves: 0.042,
        birds: 0.050,
        crickets: 0.050,
        bells: 0.28,
      };
      for (let i = 0; i < livingSignals.length; i++) {
        const sig = livingSignals[i];
        if (!sig || !SOUND_TRACKS[sig.channel]) continue;
        if (!Number.isFinite(sig.u) || !Number.isFinite(sig.v) || !Number.isFinite(sig.weight) || sig.weight <= 0) continue;
        const maxRange = CHANNEL_MAX_RANGE[sig.channel] || 0.08;
        const range = Math.min(maxRange, Number.isFinite(sig.offscreenRange) ? sig.offscreenRange : maxRange);
        const sp = computeSpatialFactor(sig.u, sig.v, u0, u1, v0, v1, uC, halfVisU, zoomNorm, range);
        if (sp.level <= 0.002) continue;
        const bMul = Number.isFinite(sig.brightnessMul) ? sig.brightnessMul : 1.0;
        const lvl = sp.level * Math.min(1.0, sig.weight);
        if (sig.channel === 'train' && lvl > bestTrain.level) {
          bestTrain = { level: lvl, brightness: sp.brightness * bMul, pan: sp.pan };
        } else if (sig.channel === 'bus' && lvl > bestBus.level) {
          bestBus = { level: lvl, brightness: sp.brightness * bMul, pan: sp.pan };
        } else if (sig.channel === 'boat' && lvl > bestBoat.level) {
          bestBoat = { level: lvl, brightness: sp.brightness * bMul, pan: sp.pan };
        } else if (sig.channel === 'lake_waves' && lvl > bestWave.level) {
          bestWave = { level: lvl, brightness: sp.brightness * bMul, pan: sp.pan };
        } else if (sig.channel === 'birds' && lvl > bestBird.level) {
          bestBird = { level: lvl, brightness: sp.brightness * bMul, pan: sp.pan };
        } else if (sig.channel === 'crickets' && lvl > bestCricket.level) {
          bestCricket = { level: lvl, brightness: sp.brightness * bMul, pan: sp.pan };
        } else if (sig.channel === 'bells' && !isNight && lvl > bestBell.level) {
          bestBell = { level: lvl, brightness: sp.brightness * bMul, pan: sp.pan };
        }
      }
      applyChannelSpatial('train', bestTrain.level, bestTrain.brightness, bestTrain.pan, weatherBrightMul);
      applyChannelSpatial('bus', bestBus.level * nightTrafficMul, bestBus.brightness, bestBus.pan, weatherBrightMul);
      applyChannelSpatial('boat', bestBoat.level, bestBoat.brightness, bestBoat.pan, weatherBrightMul);
      applyChannelSpatial(
        'lake_waves',
        bestWave.level * wavePulse * waveZoomGate * windWaveBoost,
        bestWave.brightness,
        bestWave.pan,
        weatherBrightMul,
      );
      applyChannelSpatial('birds', bestBird.level * birdMul, bestBird.brightness, bestBird.pan, weatherBrightMul);
      applyChannelSpatial('crickets', bestCricket.level * cricketMul, bestCricket.brightness, bestCricket.pan, weatherBrightMul);
      applyChannelSpatial('bells', bestBell.level, bestBell.brightness, bestBell.pan, weatherBrightMul);
    } else {
      applyChannelSpatial('bells', bestBell.level, bestBell.brightness, bestBell.pan, weatherBrightMul);
    }
  }

  async function initSoundscape() {
    if (mp3TracksLoaded || soundLoading) return;
    soundLoading = true;
    const doc = getDocumentRef();
    const btn = doc ? doc.getElementById('btn-toggle-sound') : null;
    if (btn) btn.setAttribute('aria-busy', 'true');
    try {
      if (!ensureAudioGraphBase()) {
        autoplayPending = soundEnabled;
        return;
      }
      if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
        try {
          const p = audioCtx.resume();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch (_err) {}
      }

      if (typeof fetch === 'function' && typeof audioCtx.decodeAudioData === 'function') {
        const entries = Object.entries(SOUND_TRACKS);
        await Promise.all(entries.map(async ([key, cfg], idx) => {
          try {
            const resp = await fetch(`assets/audio/${cfg.file}?v=${assetVer}`);
            if (!resp || !resp.ok) return;
            const arrBuf = await resp.arrayBuffer();
            const audioBuf = await audioCtx.decodeAudioData(arrBuf);
            const src = audioCtx.createBufferSource();
            src.buffer = audioBuf;
            src.loop = true;

            const lpf = audioCtx.createBiquadFilter();
            lpf.type = 'lowpass';
            lpf.frequency.value = 1200;
            lpf.Q.value = 0.50;

            const panner = typeof audioCtx.createStereoPanner === 'function' ? audioCtx.createStereoPanner() : null;
            const gain = audioCtx.createGain();
            gain.gain.value = 0.0001;

            src.connect(lpf);
            if (panner) {
              lpf.connect(panner);
              panner.connect(gain);
            } else {
              lpf.connect(gain);
            }
            gain.connect(audioCompressor);
            const startOffset = ((idx * 0.13) % 0.7) * Math.max(0.5, audioBuf.duration || 1);
            src.start(0, startOffset);
            soundChannels[key] = { src, lpf, panner, gain, cfg };
          } catch (_err) {
            // Gracefully skip any track that fails to decode
          }
        }));
      }
      mp3TracksLoaded = true;
      soundReady = true;
    } catch (_err) {
      soundEnabled = false;
    } finally {
      soundLoading = false;
      syncToggleButton();
      if (audioCtx.state === 'running' && !proceduralNodes) {
        buildProceduralLayers(audioCtx, audioCompressor);
      }
      if (soundReady && audioCtx && audioMasterGain) {
        const now = audioCtx.currentTime || 0;
        safeSetTarget(audioMasterGain.gain, masterTarget(), now, soundEnabled ? 0.25 : 0.03);
        if (soundEnabled) {
          if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
            try {
              const p = audioCtx.resume();
              if (p && typeof p.catch === 'function') p.catch(() => {});
            } catch (_err) {}
          }
          lastAudioUpdateMs = 0;
          update(true);
        } else {
          suspendAudioSoon();
        }
      }
    }
  }

  function unlockAndStartAudio() {
    detachGestureListeners();
    if (!soundEnabled) return;
    if (audioSuspendTimer) { clearTimeout(audioSuspendTimer); audioSuspendTimer = null; }
    if (!ensureAudioGraphBase()) {
      autoplayPending = true;
      attachGestureListeners();
      return;
    }
    autoplayPending = false;
    if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
      try {
        const p = audioCtx.resume();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            if (audioCtx && audioCtx.state === 'running' && soundEnabled) {
              autoplayPending = false;
              if (!proceduralNodes) buildProceduralLayers(audioCtx, audioCompressor);
              lastAudioUpdateMs = 0;
              update(true);
            }
          }).catch(() => {});
        }
      } catch (_err) {}
    }
    if (!mp3TracksLoaded && !soundLoading) {
      initSoundscape();
    } else if (audioMasterGain) {
      const now = audioCtx.currentTime || 0;
      if (audioMasterGain.gain && typeof audioMasterGain.gain.cancelScheduledValues === 'function') {
        audioMasterGain.gain.cancelScheduledValues(now);
      }
      safeSetTarget(audioMasterGain.gain, masterTarget(), now, 0.25);
      lastAudioUpdateMs = 0;
      update(true);
    }
    syncToggleButton();
  }

  function attemptAutoplayStart() {
    if (autoplayAttempted || !soundEnabled) return;
    autoplayAttempted = true;
    // Defer AudioContext creation & resume until first user gesture when browser
    // reports no user activation yet, keeping the boot console 100% warning-free.
    const hasActivationApi = typeof navigator !== 'undefined' && navigator && navigator.userActivation;
    if (hasActivationApi && !navigator.userActivation.hasBeenActive) {
      autoplayPending = true;
      attachGestureListeners();
      syncToggleButton();
      return;
    }
    if (!ensureAudioGraphBase()) {
      autoplayPending = true;
      attachGestureListeners();
      syncToggleButton();
      return;
    }
    if (audioCtx.state === 'suspended') {
      autoplayPending = true;
      attachGestureListeners();
      syncToggleButton();
    } else if (audioCtx.state === 'running') {
      autoplayPending = false;
      if (!proceduralNodes) buildProceduralLayers(audioCtx, audioCompressor);
      initSoundscape();
    }
  }

  function setEnabled(on) {
    soundEnabled = !!on;
    syncToggleButton();
    if (soundEnabled) {
      if (audioSuspendTimer) { clearTimeout(audioSuspendTimer); audioSuspendTimer = null; }
      if (!ensureAudioGraphBase()) {
        autoplayPending = true;
        attachGestureListeners();
        return;
      }
      if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
        try {
          const p = audioCtx.resume();
          if (p && typeof p.then === 'function') {
            p.then(() => {
              if (audioCtx && audioCtx.state === 'running' && soundEnabled) {
                autoplayPending = false;
                detachGestureListeners();
                if (!proceduralNodes) buildProceduralLayers(audioCtx, audioCompressor);
                lastAudioUpdateMs = 0;
                update(true);
              } else if (audioCtx && audioCtx.state === 'suspended' && soundEnabled) {
                autoplayPending = true;
                attachGestureListeners();
              }
            }).catch(() => {});
          }
        } catch (_err) {}
      }
      autoplayPending = false;
      if (!mp3TracksLoaded && !soundLoading) {
        initSoundscape();
      } else if (audioCtx && audioMasterGain) {
        const now = audioCtx.currentTime || 0;
        if (audioMasterGain.gain && typeof audioMasterGain.gain.cancelScheduledValues === 'function') {
          audioMasterGain.gain.cancelScheduledValues(now);
        }
        safeSetTarget(audioMasterGain.gain, masterTarget(), now, 0.25);
        lastAudioUpdateMs = 0;
        update(true);
      }
    } else {
      autoplayPending = false;
      suppressNextToggleClick = false;
      suppressNextToggleClickAt = 0;
      detachGestureListeners();
      if (audioCtx && audioMasterGain) {
        const now = audioCtx.currentTime || 0;
        if (audioMasterGain.gain && typeof audioMasterGain.gain.cancelScheduledValues === 'function') {
          audioMasterGain.gain.cancelScheduledValues(now);
        }
        safeSetTarget(audioMasterGain.gain, 0.0001, now, 0.03);
        suspendAudioSoon();
      }
    }
  }

  function toggle() {
    setEnabled(!soundEnabled);
    return soundEnabled;
  }

  function forceUpdate() {
    lastAudioUpdateMs = 0;
    if (soundEnabled) {
      update(true);
    }
  }

  function handleVisibilityChange(hidden) {
    if (audioCtx && audioMasterGain && soundEnabled) {
      const target = hidden ? 0.0001 : masterTarget();
      safeSetTarget(audioMasterGain.gain, target, audioCtx.currentTime || 0, 0.15);
    }
  }

  function bindUI() {
    if (uiBound) return;
    const doc = getDocumentRef();
    if (!doc) {
      if (soundEnabled) attemptAutoplayStart();
      return;
    }
    uiBound = true;
    const btnToggleSound = doc.getElementById('btn-toggle-sound');
    if (btnToggleSound) {
      syncToggleButton();
      btnToggleSound.addEventListener('click', () => {
        if (suppressNextToggleClick) {
          const withinGuard = (nowMs() - suppressNextToggleClickAt) < 5000;
          suppressNextToggleClick = false;
          suppressNextToggleClickAt = 0;
          if (withinGuard) {
            if (soundEnabled && (!mp3TracksLoaded || (audioCtx && audioCtx.state === 'suspended'))) {
              unlockAndStartAudio();
            }
            return;
          }
        }
        if (soundEnabled && autoplayPending) {
          unlockAndStartAudio();
          return;
        }
        setEnabled(!soundEnabled);
      });
    }

    const btnMixer = doc.getElementById('btn-audio-mixer');
    const mixerPop = doc.getElementById('mixer-popover');
    if (btnMixer && mixerPop) {
      btnMixer.addEventListener('click', (e) => {
        e.stopPropagation();
        const open = mixerPop.classList.toggle('hidden') === false;
        btnMixer.classList.toggle('active', open);
        btnMixer.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
      mixerPop.addEventListener('click', (e) => e.stopPropagation());
      doc.addEventListener('click', () => {
        if (!mixerPop.classList.contains('hidden')) {
          mixerPop.classList.add('hidden');
          btnMixer.classList.remove('active');
          btnMixer.setAttribute('aria-expanded', 'false');
        }
      });
      doc.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !mixerPop.classList.contains('hidden')) {
          mixerPop.classList.add('hidden');
          btnMixer.classList.remove('active');
          btnMixer.setAttribute('aria-expanded', 'false');
          btnMixer.focus();
        }
      });
      mixerPop.querySelectorAll('input[type="range"][data-mix]').forEach((slider) => {
        slider.addEventListener('input', () => {
          const key = slider.dataset.mix;
          mixLevels[key] = Math.max(0, Math.min(1.5, Number(slider.value) / 100));
          const out = slider.parentElement && slider.parentElement.querySelector('output');
          if (out) out.textContent = `${Math.round(mixLevels[key] * 100)}%`;
          if (key === 'master' && audioCtx && audioMasterGain) {
            safeSetTarget(audioMasterGain.gain, masterTarget(), audioCtx.currentTime || 0, 0.08);
          }
          forceUpdate();
        });
      });
    }

    if (soundEnabled) {
      attemptAutoplayStart();
    }
  }

  function startClock() {
    if (soundEnabled && !autoplayAttempted) {
      attemptAutoplayStart();
    }
    if (clockTimer) return;
    // Spatial audio follows the camera on its own clock so Live: Off keeps updating on pan/zoom/mode-switch
    clockTimer = setInterval(() => {
      const doc = getDocumentRef();
      if (!soundEnabled || (doc && doc.hidden)) return;
      update(false);
    }, 90);
  }

  function getDebugState() {
    return {
      enabled: soundEnabled,
      autoplayPending,
      activeLayers: [...activeLayers],
      lastBellHour,
      trainProximity,
      lakeProximity,
      soccerProximity,
      ridgeProximity,
      crowdProximity,
      cowbellProximity,
      boatWakeEnergy,
      soccerEvents: { ...soccerEventsTriggered },
      triggeredEvents: { ...triggeredEvents },
      activeOneShotVoices,
      weatherCondition,
      season: currentSeason,
    };
  }

  return {
    toggle,
    setEnabled,
    isEnabled: () => soundEnabled,
    isAutoplayPending: () => autoplayPending,
    getDebugState,
    isReady: () => soundReady,
    getStateName: () => (audioCtx ? audioCtx.state : 'uninitialized'),
    getGainReport: () => ({ ...audioGainReport }),
    forceUpdate,
    update,
    handleVisibilityChange,
    bindUI,
    startClock,
  };
}
