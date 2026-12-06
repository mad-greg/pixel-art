/**
 * Spatial Kilchberg Soundscape Engine (9-channel Web Audio spatial mixer
 * + 5 pure-procedural Web Audio reactive layers).
 *
 * Features:
 * - Unmuted / enabled by default with graceful browser autoplay policy handling
 *   (resumes AudioContext and loads tracks seamlessly on first user gesture).
 * - Preserves all 9 field recordings, 7 mixer groups, shore-strict lake_waves,
 *   continuous updates when Live: Off, and live simulation coupling.
 * - 5 pure-procedural reactive layers (deterministic PRNG, zero extra assets):
 *   1. SBB train pass-by at Bahnhof Kilchberg (Doppler whoosh, rail-clack, brake hiss)
 *   2. Kirche Kilchberg hourly bronze church bells (inharmonic partials + anti-spam guard)
 *   3. Weather-reactive rain patter & wind gusts
 *   4. Lake Zurich shore-lapping water bed
 *   5. Dawn birdsong (05:30-08:30, seasonal, muted in rain/snow/night)
 */

import {
  evalBellState,
  evalBusScheduleState,
  evalShipState,
  evalTrainState,
  samplePathAt,
} from './sim/schedule.js';

export const SOUND_TRACKS = {
  lake_waves:   { file: 'lake_waves.mp3',   baseGain: 0.085, maxHz: 3200 },
  birds:        { file: 'birds.mp3',        baseGain: 0.11,  maxHz: 4600 },
  crickets:     { file: 'crickets.mp3',     baseGain: 0.10,  maxHz: 4800 },
  train:        { file: 'train.mp3',        baseGain: 0.26,  maxHz: 4200 },
  traffic:      { file: 'traffic.mp3',      baseGain: 0.12,  maxHz: 3200 },
  town_traffic: { file: 'town_traffic.mp3', baseGain: 0.30,  maxHz: 2000 },
  bus:          { file: 'bus.mp3',          baseGain: 0.14,  maxHz: 2400 },
  boat:         { file: 'boat.mp3',         baseGain: 0.18,  maxHz: 3000 },
  bells:        { file: 'bells.mp3',        baseGain: 0.22,  maxHz: 3400 },
};

const SOUND_MASTER_LEVEL = 0.48;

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

const TREE_BIRD_PERCHES = [
  [0.296, 0.324, 0.45],
  [0.29, 0.34, 0.0], [0.35, 0.43, 0.17], [0.41, 0.36, 0.33], [0.47, 0.46, 0.51],
  [0.52, 0.39, 0.68], [0.58, 0.43, 0.82], [0.64, 0.35, 0.11], [0.71, 0.33, 0.44],
  [0.37, 0.58, 0.25], [0.44, 0.55, 0.62], [0.54, 0.52, 0.77], [0.62, 0.48, 0.08],
  [0.26, 0.45, 0.39], [0.76, 0.28, 0.58],
];

const BAHNHOF_KILCHBERG = [0.5575, 0.4993];
const KIRCHE_KILCHBERG = [0.29732, 0.32408];
const SHORE_LINE_A = [0.318, 0.792];
const SHORE_LINE_B = [0.955, 0.260];

const FALLBACK_SHORELINE = Array.from({ length: 11 }, (_, idx) => {
  const f = idx / 10;
  return [
    SHORE_LINE_A[0] + (SHORE_LINE_B[0] - SHORE_LINE_A[0]) * f,
    SHORE_LINE_A[1] + (SHORE_LINE_B[1] - SHORE_LINE_A[1]) * f,
  ];
});

const DAWN_START_SEC = 19800; // 05:30
const DAWN_END_SEC = 30600;   // 08:30
const BELL_FUNDAMENTAL_HZ = 392.0; // G4 Swiss bronze church bell
const BELL_PARTIALS = [
  { ratio: 0.5, gain: 0.44, decay: 3.3 },
  { ratio: 1.0, gain: 1.00, decay: 2.5 },
  { ratio: 1.2, gain: 0.54, decay: 2.0 },
  { ratio: 1.5, gain: 0.36, decay: 1.5 },
  { ratio: 2.0, gain: 0.46, decay: 1.15 },
];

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

/**
 * Build seamlessly loopable deterministic pink & brown noise buffers.
 */
function createDeterministicNoiseBuffers(ctx) {
  if (!ctx || typeof ctx.createBuffer !== 'function') return null;
  const sampleRate = Number.isFinite(ctx.sampleRate) && ctx.sampleRate > 0 ? ctx.sampleRate : 44100;
  const length = Math.max(4096, Math.min(sampleRate * 3, 132300));
  const fadeSamples = Math.min(256, Math.floor(length / 16));

  const pinkBuf = ctx.createBuffer(1, length, sampleRate);
  const brownBuf = ctx.createBuffer(1, length, sampleRate);
  const pinkData = pinkBuf.getChannelData ? pinkBuf.getChannelData(0) : null;
  const brownData = brownBuf.getChannelData ? brownBuf.getChannelData(0) : null;

  if (pinkData) {
    const rngPink = createMulberry32(0x4B494C43);
    let b0 = 0; let b1 = 0; let b2 = 0; let b3 = 0; let b4 = 0; let b5 = 0; let b6 = 0;
    let maxAbs = 0.001;
    for (let i = 0; i < length; i++) {
      const white = rngPink() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      const sample = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
      b6 = white * 0.115926;
      pinkData[i] = sample;
      const a = Math.abs(sample);
      if (a > maxAbs) maxAbs = a;
    }
    const scale = 0.85 / maxAbs;
    for (let i = 0; i < length; i++) pinkData[i] *= scale;
    for (let i = 0; i < fadeSamples; i++) {
      const w = i / fadeSamples;
      const tailIdx = length - fadeSamples + i;
      pinkData[tailIdx] = pinkData[tailIdx] * (1 - w) + pinkData[i] * w;
    }
  }

  if (brownData) {
    const rngBrown = createMulberry32(0x5A555249);
    let lastOut = 0;
    let maxAbs = 0.001;
    for (let i = 0; i < length; i++) {
      const white = rngBrown() * 2 - 1;
      lastOut = (lastOut + 0.02 * white) / 1.02;
      brownData[i] = lastOut;
      const a = Math.abs(lastOut);
      if (a > maxAbs) maxAbs = a;
    }
    const scale = 0.85 / maxAbs;
    for (let i = 0; i < length; i++) brownData[i] *= scale;
    for (let i = 0; i < fadeSamples; i++) {
      const w = i / fadeSamples;
      const tailIdx = length - fadeSamples + i;
      brownData[tailIdx] = brownData[tailIdx] * (1 - w) + brownData[i] * w;
    }
  }

  return { pinkBuf, brownBuf };
}

/**
 * Shortest distance from point (u, v) to a polyline of [u, v] vertices.
 */
function distPointToPolyline(u, v, pts) {
  let minD = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const p0 = pts[i];
    if (!p0) continue;
    const dVert = Math.hypot(u - p0[0], (v - p0[1]) * 0.44);
    if (dVert < minD) minD = dVert;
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
        if (dSeg < minD) minD = dSeg;
      }
    }
  }
  return minD;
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

export function createAudioEngine(options = {}) {
  const {
    assetVer = '13.0',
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
  let autoplayPending = false;
  let autoplayAttempted = false;
  let gestureListenersAttached = false;
  let suppressNextToggleClick = false;
  let suppressNextToggleClickAt = 0;
  let uiBound = false;

  let audioCtx = null;
  let audioCompressor = null;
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
  const birdRng = createMulberry32(0x42495244);
  const soccerRng = createMulberry32(0x534F4343);
  let nextBirdChirpAtMs = 0;

  // Reactive telemetry & anti-spam state
  let lastBellHour = null;
  let lastBellKey = null;
  let lastJumpNonce = null;
  let bellActiveUntilMs = 0;
  let prevTrainU = null;
  let prevTrainDist = null;
  let trainProximity = 0;
  let lakeProximity = 0;
  let soccerProximity = 0;
  const soccerPitchState = new Map();
  const soccerEventsTriggered = { kicks: 0, whistles: 0, cheers: 0 };
  let weatherCondition = 'sunny';
  let activeLayers = [];

  const mixLevels = { master: 1, lake: 1, nature: 1, traffic: 1, rail: 1, water: 1, bells: 1 };
  const audioGainReport = {};
  Object.keys(SOUND_TRACKS).forEach((k) => { audioGainReport[k] = 0; });
  audioGainReport.soccer = 0;

  function masterTarget() {
    return soundEnabled ? SOUND_MASTER_LEVEL * mixLevels.master : 0.0001;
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
    target.removeEventListener('pointerdown', onFirstUserGesture, true);
    target.removeEventListener('keydown', onFirstUserGesture, true);
    target.removeEventListener('wheel', onFirstUserGesture, true);
  }

  function attachGestureListeners() {
    if (gestureListenersAttached) return;
    const target = getWindowRef() || getDocumentRef();
    if (!target || typeof target.addEventListener !== 'function') return;
    gestureListenersAttached = true;
    const opts = { capture: true, passive: true };
    target.addEventListener('pointerdown', onFirstUserGesture, opts);
    target.addEventListener('keydown', onFirstUserGesture, opts);
    target.addEventListener('wheel', onFirstUserGesture, opts);
  }

  function onFirstUserGesture(ev) {
    detachGestureListeners();
    if (!soundEnabled) {
      autoplayPending = false;
      return;
    }
    // Guard against pointerdown -> click and keydown (Enter/Space) -> click race on #btn-toggle-sound
    try {
      const isToggleActivation = ev && (
        ev.type === 'pointerdown'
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
   * Build procedural Web Audio synthesis graph (all 5 reactive layers).
   * Connected into audioCompressor so master gain, dynamics, and mixLevels apply cleanly.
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

      // Layer 1: SBB Train Pass-By (Doppler bandpass whoosh + rhythmic rail-clack + brake hiss)
      const trainWhooshSrc = makeLoopSource(bufs.brownBuf);
      const trainWhooshFilter = makeFilter('bandpass', 480, 2.0);
      const trainPanner = makePanner();
      const trainWhooshGain = makeGain(0.0001);
      connectChain([trainWhooshSrc, trainWhooshFilter, trainPanner, trainWhooshGain, dest]);

      const trainClackSrc = makeLoopSource(bufs.pinkBuf);
      const trainClackFilter = makeFilter('bandpass', 210, 3.2);
      const trainClackModGain = makeGain(0.5);
      const trainClackGain = makeGain(0.0001);
      connectChain([trainClackSrc, trainClackFilter, trainClackModGain, trainClackGain, dest]);

      let trainClackLfo = null;
      if (typeof ctx.createOscillator === 'function') {
        trainClackLfo = ctx.createOscillator();
        trainClackLfo.type = 'triangle';
        if (trainClackLfo.frequency) trainClackLfo.frequency.value = 5.5;
        const clackDepth = makeGain(0.45);
        trainClackLfo.connect(clackDepth);
        if (trainClackModGain.gain) clackDepth.connect(trainClackModGain.gain);
        trainClackLfo.start();
      }

      const trainBrakeSrc = makeLoopSource(bufs.pinkBuf);
      const trainBrakeFilter = makeFilter('highpass', 3200, 1.4);
      const trainBrakeGain = makeGain(0.0001);
      connectChain([trainBrakeSrc, trainBrakeFilter, trainBrakeGain, dest]);

      // Layer 3a: Rain patter (bandpass body + highpass shimmer)
      const rainBodySrc = makeLoopSource(bufs.pinkBuf);
      const rainBodyFilter = makeFilter('bandpass', 1400, 0.7);
      const rainBodyGain = makeGain(0.0001);
      connectChain([rainBodySrc, rainBodyFilter, rainBodyGain, dest]);

      const rainShimmerSrc = makeLoopSource(bufs.pinkBuf);
      const rainShimmerFilter = makeFilter('highpass', 3800, 0.6);
      const rainShimmerGain = makeGain(0.0001);
      connectChain([rainShimmerSrc, rainShimmerFilter, rainShimmerGain, dest]);

      // Layer 3b: Wind gusts (brown noise + slow LFO filter sweep)
      const windSrc = makeLoopSource(bufs.brownBuf);
      const windFilter = makeFilter('bandpass', 320, 1.3);
      const windGain = makeGain(0.0001);
      connectChain([windSrc, windFilter, windGain, dest]);

      let windLfo = null;
      if (typeof ctx.createOscillator === 'function' && windFilter && windFilter.frequency) {
        windLfo = ctx.createOscillator();
        windLfo.type = 'sine';
        if (windLfo.frequency) windLfo.frequency.value = 0.14;
        const windLfoDepth = makeGain(110);
        windLfo.connect(windLfoDepth);
        windLfoDepth.connect(windFilter.frequency);
        windLfo.start();
      }

      // Layer 4: Lake Zurich shore-lapping water bed (pink noise + slow ~0.22 Hz LFO)
      const lakeSrc = makeLoopSource(bufs.pinkBuf);
      const lakeFilter = makeFilter('lowpass', 420, 0.8);
      const lakePanner = makePanner();
      const lakeModGain = makeGain(0.75);
      const lakeGain = makeGain(0.0001);
      connectChain([lakeSrc, lakeFilter, lakePanner, lakeModGain, lakeGain, dest]);

      let lakeLfo = null;
      if (typeof ctx.createOscillator === 'function') {
        lakeLfo = ctx.createOscillator();
        lakeLfo.type = 'sine';
        if (lakeLfo.frequency) lakeLfo.frequency.value = 0.22;
        if (lakeFilter && lakeFilter.frequency) {
          const lakeCutDepth = makeGain(155);
          lakeLfo.connect(lakeCutDepth);
          lakeCutDepth.connect(lakeFilter.frequency);
        }
        if (lakeModGain && lakeModGain.gain) {
          const lakeAmpDepth = makeGain(0.24);
          lakeLfo.connect(lakeAmpDepth);
          lakeAmpDepth.connect(lakeModGain.gain);
        }
        lakeLfo.start();
      }

      // Layer 6: Soccer pitch distant turf & player-chatter bed (soft formant-filtered pink noise)
      const soccerSrc = makeLoopSource(bufs.pinkBuf);
      const soccerFilter = makeFilter('bandpass', 620, 0.75);
      const soccerPanner = makePanner();
      const soccerGain = makeGain(0.0001);
      connectChain([soccerSrc, soccerFilter, soccerPanner, soccerGain, dest]);

      // Start looping noise sources
      [
        trainWhooshSrc,
        trainClackSrc,
        trainBrakeSrc,
        rainBodySrc,
        rainShimmerSrc,
        windSrc,
        lakeSrc,
        soccerSrc,
      ].forEach((src, i) => {
        if (src && typeof src.start === 'function') {
          try {
            src.start(0, (i * 0.37) % 1.5);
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
        trainBrakeGain,
        rainBodyFilter,
        rainBodyGain,
        rainShimmerGain,
        windFilter,
        windGain,
        windLfo,
        lakeFilter,
        lakePanner,
        lakeGain,
        lakeLfo,
        soccerFilter,
        soccerPanner,
        soccerGain,
      };
    } catch (_err) {
      // Gracefully skip procedural graph if Web Audio primitives are unavailable
    }
  }

  /**
   * Layer 6a synthesis: Football boot-on-ball kick (low membrane thump + leather/grass slap).
   */
  function triggerSoccerKick(level, pan, power = 0.65) {
    if (!audioCtx || !audioCompressor || audioCtx.state !== 'running' || !soundEnabled) return;
    if (typeof audioCtx.createOscillator !== 'function') return;
    const lvl = clamp(level, 0, 1) * clamp(power, 0.3, 1.0);
    if (lvl < 0.02) return;
    try {
      const now = audioCtx.currentTime || 0;
      const natureTrim = mixLevels.nature != null ? mixLevels.nature : 1;
      const panner = typeof audioCtx.createStereoPanner === 'function' ? audioCtx.createStereoPanner() : null;
      if (panner && panner.pan) panner.pan.value = clamp(pan, -0.85, 0.85);
      const busGain = audioCtx.createGain();
      busGain.gain.value = clamp(lvl * 0.28 * natureTrim, 0.0001, 0.36);
      if (panner) {
        panner.connect(busGain);
        busGain.connect(audioCompressor);
      } else {
        busGain.connect(audioCompressor);
      }
      const destNode = panner || busGain;

      // Low leather thump (138 Hz -> 46 Hz)
      const thumpOsc = audioCtx.createOscillator();
      const thumpGain = audioCtx.createGain();
      thumpOsc.type = 'sine';
      const basePitch = 128 + soccerRng() * 24;
      thumpOsc.frequency.setValueAtTime(basePitch, now);
      thumpOsc.frequency.exponentialRampToValueAtTime(44, now + 0.085);
      thumpGain.gain.setValueAtTime(0.0001, now);
      thumpGain.gain.linearRampToValueAtTime(0.95, now + 0.006);
      thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
      thumpOsc.connect(thumpGain);
      thumpGain.connect(destNode);
      thumpOsc.start(now);
      thumpOsc.stop(now + 0.12);

      // Short crisp leather/turf slap from precomputed pink noise
      if (proceduralNodes && proceduralNodes.noiseBufs && proceduralNodes.noiseBufs.pinkBuf) {
        const slapSrc = audioCtx.createBufferSource();
        slapSrc.buffer = proceduralNodes.noiseBufs.pinkBuf;
        const slapFilter = audioCtx.createBiquadFilter();
        slapFilter.type = 'bandpass';
        slapFilter.frequency.value = 820 + soccerRng() * 260;
        slapFilter.Q.value = 1.1;
        const slapGain = audioCtx.createGain();
        slapGain.gain.setValueAtTime(0.0001, now);
        slapGain.gain.linearRampToValueAtTime(0.45, now + 0.004);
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
      }, 220);
    } catch (_err) {
      // Ignore synthesis error
    }
  }

  /**
   * Layer 6b synthesis: Referee pea-whistle (dual detuned carriers + 34 Hz trill AM).
   */
  function triggerSoccerWhistle(level, pan, isGoal = false) {
    if (!audioCtx || !audioCompressor || audioCtx.state !== 'running' || !soundEnabled) return;
    if (typeof audioCtx.createOscillator !== 'function') return;
    const lvl = clamp(level, 0, 1);
    if (lvl < 0.02) return;
    try {
      const now = audioCtx.currentTime || 0;
      const dur = isGoal ? 0.42 : 0.22;
      const natureTrim = mixLevels.nature != null ? mixLevels.nature : 1;
      const panner = typeof audioCtx.createStereoPanner === 'function' ? audioCtx.createStereoPanner() : null;
      if (panner && panner.pan) panner.pan.value = clamp(pan, -0.85, 0.85);
      const bpf = audioCtx.createBiquadFilter();
      bpf.type = 'bandpass';
      bpf.frequency.value = 2850;
      bpf.Q.value = 2.6;
      const envGain = audioCtx.createGain();
      const peak = clamp(lvl * (isGoal ? 0.12 : 0.085) * natureTrim, 0.0001, 0.16);
      envGain.gain.setValueAtTime(0.0001, now);
      envGain.gain.linearRampToValueAtTime(peak, now + 0.018);
      envGain.gain.setValueAtTime(peak * 0.92, now + dur - 0.04);
      envGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      if (panner) {
        bpf.connect(panner);
        panner.connect(envGain);
      } else {
        bpf.connect(envGain);
      }
      envGain.connect(audioCompressor);

      const trillGain = audioCtx.createGain();
      trillGain.gain.value = 0.78;
      trillGain.connect(bpf);

      const trillLfo = audioCtx.createOscillator();
      const trillDepth = audioCtx.createGain();
      trillLfo.type = 'sine';
      trillLfo.frequency.value = 33 + soccerRng() * 5;
      trillDepth.gain.value = 0.22;
      trillLfo.connect(trillDepth);
      trillDepth.connect(trillGain.gain);

      const f0 = 2780 + soccerRng() * 140;
      const osc1 = audioCtx.createOscillator();
      const osc2 = audioCtx.createOscillator();
      osc1.type = 'sine';
      osc2.type = 'triangle';
      osc1.frequency.setValueAtTime(f0, now);
      osc2.frequency.setValueAtTime(f0 + 58, now);
      const o2Gain = audioCtx.createGain();
      o2Gain.gain.value = 0.32;
      osc1.connect(trillGain);
      osc2.connect(o2Gain);
      o2Gain.connect(trillGain);

      trillLfo.start(now);
      osc1.start(now);
      osc2.start(now);
      trillLfo.stop(now + dur + 0.02);
      osc1.stop(now + dur + 0.02);
      osc2.stop(now + dur + 0.02);
      soccerEventsTriggered.whistles += 1;
      setTimeout(() => {
        try { if (panner) panner.disconnect(); } catch (_e) {}
        try { bpf.disconnect(); envGain.disconnect(); } catch (_e) {}
      }, Math.round((dur + 0.15) * 1000));
    } catch (_err) {
      // Ignore synthesis error
    }
  }

  /**
   * Layer 6c synthesis: Warm crowd & teammate goal cheer swell (dual formant pink noise).
   */
  function triggerSoccerCheer(level, pan) {
    if (!audioCtx || !audioCompressor || audioCtx.state !== 'running' || !soundEnabled) return;
    if (!proceduralNodes || !proceduralNodes.noiseBufs || !proceduralNodes.noiseBufs.pinkBuf) return;
    const lvl = clamp(level, 0, 1);
    if (lvl < 0.02) return;
    try {
      const now = audioCtx.currentTime || 0;
      const dur = 1.85;
      const natureTrim = mixLevels.nature != null ? mixLevels.nature : 1;
      const panner = typeof audioCtx.createStereoPanner === 'function' ? audioCtx.createStereoPanner() : null;
      if (panner && panner.pan) panner.pan.value = clamp(pan, -0.85, 0.85);
      const envGain = audioCtx.createGain();
      const peak = clamp(lvl * 0.22 * natureTrim, 0.0001, 0.28);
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
      f1.frequency.setValueAtTime(520, now);
      f1.frequency.linearRampToValueAtTime(680, now + 0.35);
      f1.frequency.linearRampToValueAtTime(460, now + dur);
      f1.Q.value = 1.4;
      const f2 = audioCtx.createBiquadFilter();
      f2.type = 'bandpass';
      f2.frequency.setValueAtTime(1180, now);
      f2.frequency.linearRampToValueAtTime(1420, now + 0.30);
      f2.frequency.linearRampToValueAtTime(980, now + dur);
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
      }, Math.round((dur + 0.2) * 1000));
    } catch (_err) {
      // Ignore synthesis error
    }
  }

  /**
   * Layer 2 synthesis: Kirche Kilchberg hourly bronze church bells (inharmonic partials).
   */
  function triggerChurchBellSequence(strikeCount, spatialLevel, spatialPan, spatialBrightness) {
    if (!audioCtx || !audioCompressor || audioCtx.state !== 'running' || !soundEnabled) return;
    if (typeof audioCtx.createOscillator !== 'function') return;
    const bellTrim = mixLevels.bells != null ? mixLevels.bells : 1;
    const baseAmp = clamp(spatialLevel, 0.08, 1.0) * 0.24 * bellTrim;
    if (baseAmp <= 0.0005) return;

    const now = audioCtx.currentTime || 0;
    const strikes = clamp(Math.round(strikeCount), 1, 12);
    const strikeInterval = 1.65;

    try {
      const lpf = typeof audioCtx.createBiquadFilter === 'function' ? audioCtx.createBiquadFilter() : null;
      if (lpf) {
        lpf.type = 'lowpass';
        if (lpf.frequency) lpf.frequency.value = 900 + clamp(spatialBrightness, 0, 1) * 2800;
        if (lpf.Q) lpf.Q.value = 0.6;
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
      };

      for (let s = 0; s < strikes; s++) {
        const t0 = now + 0.04 + s * strikeInterval;
        for (let p = 0; p < BELL_PARTIALS.length; p++) {
          const part = BELL_PARTIALS[p];
          const osc = audioCtx.createOscillator();
          osc.type = 'sine';
          if (osc.frequency) osc.frequency.value = BELL_FUNDAMENTAL_HZ * part.ratio;

          const pGain = audioCtx.createGain();
          const peak = Math.max(0.0002, baseAmp * part.gain * 0.35);
          if (pGain.gain && typeof pGain.gain.setValueAtTime === 'function') {
            pGain.gain.setValueAtTime(0.0001, t0);
            if (typeof pGain.gain.linearRampToValueAtTime === 'function') {
              pGain.gain.linearRampToValueAtTime(peak, t0 + 0.009);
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
            if (remainingPartials <= 0) {
              cleanupBus();
            }
          };

          osc.connect(pGain);
          pGain.connect(inputNode);
          osc.start(t0);
          osc.stop(t0 + part.decay + 0.08);
        }
      }
    } catch (_err) {
      // Gracefully ignore scheduling errors on mock/closed contexts
    }
  }

  /**
   * Layer 5 synthesis: Deterministic dawn birdsong chirp cluster (FM sine sweeps).
   */
  function triggerDawnBirdChirp(dawnLevel) {
    if (!audioCtx || !audioCompressor || audioCtx.state !== 'running' || !soundEnabled) return;
    if (typeof audioCtx.createOscillator !== 'function') return;
    const natureTrim = mixLevels.nature != null ? mixLevels.nature : 1;
    const amp = clamp(dawnLevel, 0, 1) * 0.055 * natureTrim;
    if (amp <= 0.0004) return;

    const now = audioCtx.currentTime || 0;
    const noteCount = 2 + Math.floor(birdRng() * 2); // 2 or 3 notes
    const panVal = (birdRng() * 1.3) - 0.65;
    const baseFreq = 2450 + birdRng() * 1750;

    try {
      const panner = typeof audioCtx.createStereoPanner === 'function' ? audioCtx.createStereoPanner() : null;
      if (panner && panner.pan) panner.pan.value = clamp(panVal, -0.85, 0.85);
      const busGain = audioCtx.createGain();
      if (busGain.gain) busGain.gain.value = 1.0;

      if (panner) {
        panner.connect(busGain);
        busGain.connect(audioCompressor);
      } else {
        busGain.connect(audioCompressor);
      }
      const targetNode = panner || busGain;

      let remainingOscs = noteCount * 2;
      let cleanedUpBus = false;
      const cleanupBus = () => {
        if (cleanedUpBus) return;
        cleanedUpBus = true;
        try { if (panner && typeof panner.disconnect === 'function') panner.disconnect(); } catch (_err) {}
        try { if (busGain && typeof busGain.disconnect === 'function') busGain.disconnect(); } catch (_err) {}
      };

      for (let n = 0; n < noteCount; n++) {
        const t0 = now + 0.02 + n * (0.14 + birdRng() * 0.09);
        const dur = 0.09 + birdRng() * 0.08;
        const fStart = clamp(baseFreq + (birdRng() - 0.5) * 450, 2300, 4700);
        const fEnd = clamp(fStart + (birdRng() > 0.45 ? 420 : -380), 2200, 4900);

        const carrier = audioCtx.createOscillator();
        carrier.type = 'sine';
        if (carrier.frequency && typeof carrier.frequency.setValueAtTime === 'function') {
          carrier.frequency.setValueAtTime(fStart, t0);
          if (typeof carrier.frequency.exponentialRampToValueAtTime === 'function') {
            carrier.frequency.exponentialRampToValueAtTime(fEnd, t0 + dur);
          }
        }

        const mod = audioCtx.createOscillator();
        mod.type = 'sine';
        if (mod.frequency) mod.frequency.value = 34 + birdRng() * 24;
        const modGain = audioCtx.createGain();
        if (modGain.gain) modGain.gain.value = 48 + birdRng() * 42;
        mod.connect(modGain);
        if (carrier.frequency) modGain.connect(carrier.frequency);

        const env = audioCtx.createGain();
        if (env.gain && typeof env.gain.setValueAtTime === 'function') {
          env.gain.setValueAtTime(0.0001, t0);
          if (typeof env.gain.linearRampToValueAtTime === 'function') {
            env.gain.linearRampToValueAtTime(amp, t0 + 0.016);
          }
          if (typeof env.gain.exponentialRampToValueAtTime === 'function') {
            env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
          }
        }

        let carrierEnded = false;
        carrier.onended = () => {
          if (carrierEnded) return;
          carrierEnded = true;
          try { if (typeof carrier.disconnect === 'function') carrier.disconnect(); } catch (_err) {}
          try { if (typeof env.disconnect === 'function') env.disconnect(); } catch (_err) {}
          remainingOscs -= 1;
          if (remainingOscs <= 0) {
            cleanupBus();
          }
        };

        let modEnded = false;
        mod.onended = () => {
          if (modEnded) return;
          modEnded = true;
          try { if (typeof mod.disconnect === 'function') mod.disconnect(); } catch (_err) {}
          try { if (typeof modGain.disconnect === 'function') modGain.disconnect(); } catch (_err) {}
          remainingOscs -= 1;
          if (remainingOscs <= 0) {
            cleanupBus();
          }
        };

        carrier.connect(env);
        env.connect(targetNode);
        carrier.start(t0);
        mod.start(t0);
        carrier.stop(t0 + dur + 0.03);
        mod.stop(t0 + dur + 0.03);
      }
    } catch (_err) {
      // Gracefully ignore chirp scheduling errors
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
      if (comp.threshold) comp.threshold.value = -18;
      if (comp.knee) comp.knee.value = 20;
      if (comp.ratio) comp.ratio.value = 3.0;
      if (comp.attack) comp.attack.value = 0.02;
      if (comp.release) comp.release.value = 0.28;

      audioCompressor = comp;
      audioMasterGain = audioCtx.createGain();
      if (audioMasterGain.gain) audioMasterGain.gain.value = 0.0001;
      audioCompressor.connect(audioMasterGain);
      audioMasterGain.connect(audioCtx.destination);

      buildProceduralLayers(audioCtx, audioCompressor);
      return true;
    } catch (_err) {
      audioCtx = null;
      audioCompressor = null;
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

  function applyChannelSpatial(key, level, brightness, pan) {
    const ch = soundChannels[key];
    const cfg = SOUND_TRACKS[key];
    const trim = mixLevels[MIX_GROUPS[key]] != null ? mixLevels[MIX_GROUPS[key]] : 1;
    const targetGain = Math.max(0.0001, level * cfg.baseGain * trim);
    audioGainReport[key] = targetGain;
    if (!ch || !audioCtx) return;
    const now = audioCtx.currentTime || 0;
    const targetHz = 340 + brightness * (ch.cfg.maxHz - 340);
    safeSetTarget(ch.gain && ch.gain.gain, targetGain, now, 0.16);
    safeSetTarget(ch.lpf && ch.lpf.frequency, targetHz, now, 0.18);
    if (ch.panner) {
      safeSetTarget(ch.panner.pan, clamp(pan, -0.85, 0.85), now, 0.14);
    }
  }

  function update(force = false) {
    const tNowMs = nowMs();
    if (!force && tNowMs - lastAudioUpdateMs < 60) return;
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

    // Always compute weather & reactive state deterministically (even before AudioContext unlock)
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
      : (weatherCondition === 'rain' ? 0.7 : 0);
    const season = (weatherSnap && weatherSnap.season) || (clockSnap && clockSnap.season) || 'summer';

    // Collect single-source-of-truth signals from LivingEngine plugins
    const livingSignals = (typeof getLivingAudioSignals === 'function')
      ? (getLivingAudioSignals(worldW, worldH, tSec, mode) || [])
      : [];
    const livingLayerActive = livingSignals.length > 0;

    // ── Procedural Layer 4: Lake Zurich Proximity ────────────────────────────
    const shorePts = (animData && animData.ambient && animData.ambient.shoreline && animData.ambient.shoreline.length > 0)
      ? animData.ambient.shoreline
      : FALLBACK_SHORELINE;
    const shoreDist = distPointToPolyline(uC, vC, shorePts);
    const overOpenWater = signedLakeSide(uC, vC) > 0;
    let bestWave = { level: 0, brightness: 0.08, pan: 0 };
    for (let i = 0; i < shorePts.length; i++) {
      const sp = computeSpatialFactor(shorePts[i][0], shorePts[i][1], u0, u1, v0, v1, uC, halfVisU, zoomNorm, 0.042);
      if (sp.level > bestWave.level) bestWave = sp;
    }
    const shoreProx = clamp(1 - shoreDist / 0.22, 0, 1);
    lakeProximity = clamp(
      Math.max(shoreProx, overOpenWater ? clamp(0.65 + 0.35 * shoreProx, 0, 1) : 0, bestWave.level * 0.85),
      0,
      1,
    );

    // ── Procedural Layer 1: SBB Train Pass-By Proximity at Bahnhof Kilchberg ─
    let bestTrain = { level: 0, brightness: 0.08, pan: 0 };
    let closestTrainToBahnhof = Infinity;
    let closestTrainU = null;
    let trainSpeedFactor = 0;
    let trainBraking = false;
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
          trainBraking = Boolean(tr.isDwelling || tr.braking || (dBahnhof < 0.08 && trainSpeedFactor < 0.45));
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
        trainBraking = dBahnhof < 0.06 && trainSpeedFactor < 0.35;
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
          trainBraking = Boolean(st.isDwelling || (dBahnhof < 0.07 && st.speedRatio < 0.4));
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

    let dopplerShift = 0;
    if (closestTrainU != null && Number.isFinite(closestTrainToBahnhof)) {
      if (prevTrainDist != null) {
        const deltaD = prevTrainDist - closestTrainToBahnhof; // >0 approaching, <0 receding
        dopplerShift = clamp(deltaD * 18, -1, 1);
      }
      prevTrainU = closestTrainU;
      prevTrainDist = closestTrainToBahnhof;
    } else {
      prevTrainU = null;
      prevTrainDist = null;
    }

    // ── Procedural Layer 2: Kirche Kilchberg Hourly Church Bells ─────────────
    const kircheSpatial = computeSpatialFactor(
      KIRCHE_KILCHBERG[0], KIRCHE_KILCHBERG[1], u0, u1, v0, v1, uC, halfVisU, zoomNorm, 0.38,
    );
    if (clockSnap && Number.isFinite(clockSnap.hours) && Number.isFinite(clockSnap.minutes)) {
      const curJump = clockSnap.jumpNonce != null ? clockSnap.jumpNonce : 0;
      const didJump = lastJumpNonce !== null && curJump !== lastJumpNonce;
      lastJumpNonce = curJump;

      const speedMul = Number.isFinite(clockSnap.speedMultiplier) ? clockSnap.speedMultiplier : 1;
      const speedAbs = Math.abs(speedMul);
      const suppressed = didJump
        || Boolean(clockSnap.isPaused)
        || Boolean(clockSnap.isRewinding)
        || speedMul < 0
        || speedAbs > 4;

      const hrs = Math.floor(clockSnap.hours);
      const mins = Math.floor(clockSnap.minutes);
      const dayToken = clockSnap.dayOfMonth != null
        ? clockSnap.dayOfMonth
        : (clockSnap.dayOfWeek != null ? clockSnap.dayOfWeek : 0);
      const hourKey = `${dayToken}:${hrs}`;

      if (didJump && mins === 0) {
        // Stamp lastBellKey without updating lastBellHour so the immediate next tick
        // still within minutes === 0 does not spuriously ring right after a time jump.
        lastBellKey = hourKey;
      }

      if (!suppressed && mins === 0 && hrs >= 7 && hrs <= 22 && hourKey !== lastBellKey) {
        lastBellKey = hourKey;
        lastBellHour = hrs;
        const strikes = (hrs % 12) || 12;
        bellActiveUntilMs = tNowMs + strikes * 1650 + 2800;
        if (audioCtx && audioCtx.state === 'running' && soundEnabled) {
          triggerChurchBellSequence(
            strikes,
            Math.max(0.18, kircheSpatial.level),
            kircheSpatial.pan,
            kircheSpatial.brightness,
          );
        }
      }
    }

    // ── Procedural Layer 3: Rain & Wind levels ───────────────────────────────
    const rainLevel = weatherCondition === 'rain'
      ? clamp(Math.max(0.28, precipIntensity, wetness * 0.8), 0, 1)
      : (weatherCondition === 'snow' ? clamp(0.12 * Math.max(0.3, precipIntensity), 0, 0.16) : 0);
    const windWeatherMul = weatherCondition === 'rain'
      ? 1.0
      : (weatherCondition === 'snow' ? 0.9 : (weatherCondition === 'cloudy' ? 0.65 : 0.35));
    const windLevel = clamp((0.12 + 0.88 * clamp(windSpeedKmh / 45, 0, 1)) * windWeatherMul, 0, 1);

    // ── Procedural Layer 5: Dawn Birdsong (05:30 - 08:30) ────────────────────
    const zurichSec = (clockSnap && Number.isFinite(clockSnap.zurichSecOfDay))
      ? ((clockSnap.zurichSecOfDay % 86400) + 86400) % 86400
      : null;
    let dawnBirdLevel = 0;
    if (zurichSec != null && zurichSec >= DAWN_START_SEC && zurichSec <= DAWN_END_SEC) {
      if (weatherCondition !== 'rain' && weatherCondition !== 'snow' && !isNight) {
        const phase = (zurichSec - DAWN_START_SEC) / (DAWN_END_SEC - DAWN_START_SEC); // 0..1
        const dawnEnv = Math.sin(phase * Math.PI);
        const seasonMul = season === 'spring'
          ? 1.0
          : (season === 'summer' ? 0.88 : (season === 'autumn' ? 0.36 : 0.16));
        dawnBirdLevel = clamp(dawnEnv * seasonMul, 0, 1);
      }
    }

    // ── Procedural Layer 6: Soccer Pitch Spatial Events (kicks, whistles, goal cheers) ──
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
      const curWhistles = sig.whistleCount || 0;
      if (prev && lvl > 0.03 && audioCtx && soundEnabled && audioCtx.state === 'running') {
        if (curGoals > prev.goals) {
          triggerSoccerWhistle(lvl, sp.pan, true);
          triggerSoccerCheer(lvl, sp.pan);
        } else if (curWhistles > prev.whistles) {
          triggerSoccerWhistle(lvl, sp.pan, false);
        } else if (curKicks > prev.kicks) {
          triggerSoccerKick(lvl, sp.pan, sig.lastKickPower || 0.65);
        }
      }
      soccerPitchState.set(pid, { kicks: curKicks, goals: curGoals, whistles: curWhistles });
    }
    for (const pid of Array.from(soccerPitchState.keys())) {
      if (!activeSoccerPids.has(pid)) soccerPitchState.delete(pid);
    }
    soccerProximity = bestSoccer.level;
    const soccerTrim = mixLevels.nature != null ? mixLevels.nature : 1;
    audioGainReport.soccer = Math.max(0.0001, bestSoccer.level * 0.28 * soccerTrim);

    // Update activeLayers telemetry deterministically
    const nextLayers = [];
    if (trainProximity > 0.04) nextLayers.push('train');
    if (tNowMs < bellActiveUntilMs) nextLayers.push('bells');
    if (weatherCondition === 'rain' && rainLevel > 0.04) nextLayers.push('rain');
    if (windLevel > 0.08) nextLayers.push('wind');
    if (lakeProximity > 0.08) nextLayers.push('lake');
    if (dawnBirdLevel > 0.04) nextLayers.push('dawn_birds');
    if (soccerProximity > 0.04) nextLayers.push('soccer');
    activeLayers = nextLayers;

    // ── Drive Web Audio Procedural Nodes (when running & enabled) ────────────
    if (audioCtx && soundEnabled && proceduralNodes && audioCtx.state === 'running') {
      const now = audioCtx.currentTime || 0;
      const railTrim = mixLevels.rail != null ? mixLevels.rail : 1;
      const natureTrim = mixLevels.nature != null ? mixLevels.nature : 1;
      const lakeTrim = mixLevels.lake != null ? mixLevels.lake : 1;

      // Layer 1: Train procedural whoosh, clack, brake hiss
      const tWhooshGain = Math.max(0.0001, trainProximity * (0.35 + 0.65 * trainSpeedFactor) * 0.16 * railTrim);
      const tWhooshHz = clamp(460 + dopplerShift * 170 + trainSpeedFactor * 160, 220, 920);
      safeSetTarget(proceduralNodes.trainWhooshGain && proceduralNodes.trainWhooshGain.gain, tWhooshGain, now, 0.12);
      safeSetTarget(proceduralNodes.trainWhooshFilter && proceduralNodes.trainWhooshFilter.frequency, tWhooshHz, now, 0.10);
      if (proceduralNodes.trainPanner) {
        safeSetTarget(proceduralNodes.trainPanner.pan, trainPan, now, 0.12);
      }
      const tClackGain = Math.max(0.0001, trainProximity * trainSpeedFactor * 0.085 * railTrim);
      safeSetTarget(proceduralNodes.trainClackGain && proceduralNodes.trainClackGain.gain, tClackGain, now, 0.12);
      if (proceduralNodes.trainClackLfo) {
        safeSetTarget(proceduralNodes.trainClackLfo.frequency, 3.8 + trainSpeedFactor * 5.2, now, 0.15);
      }
      const tBrakeGain = Math.max(0.0001, (trainBraking ? trainProximity * 0.055 * railTrim : 0.0001));
      safeSetTarget(proceduralNodes.trainBrakeGain && proceduralNodes.trainBrakeGain.gain, tBrakeGain, now, 0.14);

      // Layer 3a: Rain patter (or soft muffled snow hush)
      const isRain = weatherCondition === 'rain';
      const rainBodyTarget = Math.max(0.0001, rainLevel * (isRain ? 0.15 : 0.045) * natureTrim);
      const rainShimmerTarget = Math.max(0.0001, (isRain ? rainLevel * 0.075 * natureTrim : 0.0001));
      safeSetTarget(proceduralNodes.rainBodyFilter && proceduralNodes.rainBodyFilter.frequency, isRain ? 1400 : 520, now, 0.25);
      safeSetTarget(proceduralNodes.rainBodyGain && proceduralNodes.rainBodyGain.gain, rainBodyTarget, now, 0.22);
      safeSetTarget(proceduralNodes.rainShimmerGain && proceduralNodes.rainShimmerGain.gain, rainShimmerTarget, now, 0.22);

      // Layer 3b: Wind gusts (maintain gentle outdoor air presence across all zoom levels)
      const windTarget = Math.max(0.0001, Math.max(0.14, windLevel) * 0.13 * natureTrim);
      const windHz = clamp(240 + windSpeedKmh * 6.5, 220, 620);
      safeSetTarget(proceduralNodes.windFilter && proceduralNodes.windFilter.frequency, windHz, now, 0.25);
      safeSetTarget(proceduralNodes.windGain && proceduralNodes.windGain.gain, windTarget, now, 0.25);

      // Layer 4: Lake shore-lapping bed
      const lakeTarget = Math.max(0.0001, lakeProximity * 0.095 * lakeTrim);
      safeSetTarget(proceduralNodes.lakeGain && proceduralNodes.lakeGain.gain, lakeTarget, now, 0.20);
      if (proceduralNodes.lakePanner) {
        safeSetTarget(proceduralNodes.lakePanner.pan, bestWave.pan || 0.25, now, 0.18);
      }

      // Layer 5: Dawn birdsong deterministic chirp scheduler
      if (dawnBirdLevel > 0.03 && tNowMs >= nextBirdChirpAtMs) {
        triggerDawnBirdChirp(dawnBirdLevel);
        const intervalMs = 1500 + birdRng() * (2400 - dawnBirdLevel * 850);
        nextBirdChirpAtMs = tNowMs + intervalMs;
      }

      // Layer 6: Soccer pitch continuous turf & distant player-chatter bed
      const soccerBedTarget = Math.max(0.0001, bestSoccer.level * 0.042 * natureTrim);
      safeSetTarget(proceduralNodes.soccerGain && proceduralNodes.soccerGain.gain, soccerBedTarget, now, 0.18);
      safeSetTarget(proceduralNodes.soccerFilter && proceduralNodes.soccerFilter.frequency, 480 + bestSoccer.brightness * 420, now, 0.20);
      if (proceduralNodes.soccerPanner) {
        safeSetTarget(proceduralNodes.soccerPanner.pan, clamp(bestSoccer.pan, -0.85, 0.85), now, 0.15);
      }
    }

    // ── Existing 9-channel MP3 Spatial Mixer ─────────────────────────────────
    if (!soundReady || !audioCtx || !animData || !soundEnabled) return;

    if (audioCtx.state === 'suspended' && !autoplayPending) {
      try {
        const p = audioCtx.resume();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (_err) {
        // Ignore resume error
      }
    }

    if (!livingLayerActive) {
      applyChannelSpatial('train', bestTrain.level, bestTrain.brightness, bestTrain.pan);
    }

    // 2. ZVV Buses, 3a. A3 Motorway Traffic & 3b. Town Street Traffic
    let bestBus = { level: 0, brightness: 0.08, pan: 0 };
    let bestMwCar = { level: 0, brightness: 0.08, pan: 0 };
    let mwSumLvl = 0;
    let mwPanSum = 0;
    let bestTownCar = { level: 0, brightness: 0.08, pan: 0 };
    let townSumLvl = 0;
    let townPanSum = 0;

    const trafficSim = getTrafficSim ? getTrafficSim() : null;
    if (trafficSim) {
      if (force) {
        trafficSim.updateToTime(tSec, mode);
      }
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
          c.pos.wx / worldW,
          c.pos.wy / worldH,
          u0, u1, v0, v1, uC, halfVisU, zoomNorm,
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
    } else {
      for (let rIdx = 0; rIdx < (animData.roads || []).length; rIdx++) {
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

    const nightTrafficMul = isNight ? 0.55 : 1.0;
    applyChannelSpatial('bus', bestBus.level * nightTrafficMul, bestBus.brightness, bestBus.pan);
    const mwFinalLvl = Math.min(1.0, Math.sqrt(mwSumLvl)) * nightTrafficMul;
    const mwPan = bestMwCar.level > 0.001 ? (mwPanSum / Math.max(0.001, Math.sqrt(mwSumLvl))) : 0;
    applyChannelSpatial('traffic', mwFinalLvl, bestMwCar.brightness, mwPan);
    const townFinalLvl = Math.min(1.0, Math.sqrt(townSumLvl)) * nightTrafficMul;
    const townPan = bestTownCar.level > 0.001 ? (townPanSum / Math.max(0.001, Math.sqrt(townSumLvl))) : 0;
    applyChannelSpatial('town_traffic', townFinalLvl, bestTownCar.brightness, townPan);

    // 4. Lake Zurich ZSG Steamer & Boats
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
      applyChannelSpatial('boat', bestBoat.level, bestBoat.brightness, bestBoat.pan);
    }

    // 5. Lake Zurich Shoreline Waves (shore-strict: silent inland, present across all zoom levels near shore)
    const waveZoomGate = Math.min(1, Math.max(0.26, 0.26 + (zoomNorm - 0.15) * 0.74));
    const wavePulse = 0.85 + 0.15 * Math.sin(tSec * (Math.PI * 2 / 5.6));
    applyChannelSpatial('lake_waves', bestWave.level * wavePulse * waveZoomGate, bestWave.brightness, bestWave.pan);

    // 6. Virtual Songbird Tree Perches & Night Crickets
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
    const seasonBirdGate = season === 'winter' ? 0.32 : (season === 'autumn' ? 0.68 : 1.0);
    const seasonCricketGate = season === 'winter' ? 0.0 : (season === 'autumn' ? 0.45 : 1.0);
    const birdMul = (isNight ? 0.0 : (isSunset ? 0.55 : 1.0)) * weatherBirdGate * seasonBirdGate;
    const cricketMul = (isNight ? 1.0 : (isSunset ? 0.30 : 0.0)) * weatherBirdGate * seasonCricketGate;
    applyChannelSpatial('birds', bestBird.level * birdMul, bestBird.brightness, bestBird.pan);
    applyChannelSpatial('crickets', bestCricket.level * cricketMul, bestCricket.brightness, bestCricket.pan);

    // 7. Authentic Swiss Church Bells
    const bellAudioSt = evalBellState(tSec, mode);
    const bellEnv = bellAudioSt.envelope;
    let bestBell = { level: 0, brightness: 0.08, pan: 0 };
    if (bellEnv > 0.01 && !isNight) {
      const vig = (animData.ambient && animData.ambient.vignettes) || {};
      const churches = [
        (vig.reformierte_kirche && vig.reformierte_kirche.belfry) || [0.29272, 0.3162],
        (vig.st_elisabeth && vig.st_elisabeth.belfry) || [0.40667, 0.3425],
      ];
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
      applyChannelSpatial('train', bestTrain.level, bestTrain.brightness, bestTrain.pan);
      applyChannelSpatial('bus', bestBus.level * nightTrafficMul, bestBus.brightness, bestBus.pan);
      applyChannelSpatial('boat', bestBoat.level, bestBoat.brightness, bestBoat.pan);
      applyChannelSpatial('lake_waves', bestWave.level * wavePulse * waveZoomGate, bestWave.brightness, bestWave.pan);
      applyChannelSpatial('birds', bestBird.level * birdMul, bestBird.brightness, bestBird.pan);
      applyChannelSpatial('crickets', bestCricket.level * cricketMul, bestCricket.brightness, bestCricket.pan);
      applyChannelSpatial('bells', bestBell.level, bestBell.brightness, bestBell.pan);
    } else {
      applyChannelSpatial('bells', bestBell.level, bestBell.brightness, bestBell.pan);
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
        } catch (_err) {
          // Ignore resume errors
        }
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
    if (!ensureAudioGraphBase()) {
      autoplayPending = true;
      attachGestureListeners();
      syncToggleButton();
      return;
    }
    if (audioCtx.state === 'suspended') {
      autoplayPending = true;
      attachGestureListeners();
      // Try non-blocking resume; defer MP3 fetching until actually unlocked/running
      if (typeof audioCtx.resume === 'function') {
        try {
          const p = audioCtx.resume();
          if (p && typeof p.then === 'function') {
            p.then(() => {
              if (audioCtx && audioCtx.state === 'running' && soundEnabled && autoplayPending) {
                autoplayPending = false;
                detachGestureListeners();
                initSoundscape();
              }
            }).catch(() => {});
          }
        } catch (_err) {}
      }
      syncToggleButton();
    } else if (audioCtx.state === 'running') {
      autoplayPending = false;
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
      soccerEvents: { ...soccerEventsTriggered },
      weatherCondition,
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
