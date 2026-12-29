/**
 * The music of the Dorffest, made here note by note: a band that plays for dancing, village music with tuba, horns, clarinets and trumpets, and the organ of the
 * carousel. The tunes are our own. Every sound is a phrase; what is played after what is told by `tuneAt`. Also the bump and the horn of the dodgems.
 */
const TAU = 6.283185307;
export const BAR = 8, WALTZ = 9.6;      // seconds a phrase lasts: four bars at 120 a minute, eight bars of a waltz
// a song: verse, verse, chorus, chorus, verse, chorus, chorus, middle, chorus, chorus, end; then a phrase of applause
const SONGS = [[0, 1, 0, 1, 2, 3, 2, 3, 0, 1, 2, 3, 4, 4, 2, 3, 2, 5, -1], [4, 0, 0, 1, 2, 3, 0, 1, 2, 3, 2, 3, 4, 1, 2, 3, 2, 3, 5, -1], [2, 3, 0, 1, 0, 1, 2, 3, 4, 0, 1, 2, 3, 2, 5, -1]], LIST = SONGS.flat();
export const tuneAt = (t) => (t < 0 ? -1 : LIST[Math.floor(t / BAR + 1e-6) % LIST.length]);

const SCALE = [0, 2, 4, 5, 7, 9, 11], hz = (key, d) => 440 * 2 ** ((key - 69 + 12 * Math.floor(d / 7) + SCALE[((d % 7) + 7) % 7]) / 12);
/** One period of a tone as a table: its harmonics with their strength. */
const wave = (h) => { const N = 1024, w = new Float32Array(N + 1); let m = 0; for (let i = 0; i <= N; i++) { let v = 0; h.forEach((a, k) => { if (a) v += a * Math.sin((TAU * (k + 1) * i) / N + k * 0.7); }); w[i] = v; m = Math.max(m, Math.abs(v)); } for (let i = 0; i <= N; i++) w[i] /= m; return w; };
const WAVES = {
  bass: wave([1, 0.5, 0.28, 0.14, 0.07]), guitar: wave([0.8, 0.7, 0.55, 0.42, 0.3, 0.22, 0.15, 0.1]), lead: wave([1, 0.25, 0.6, 0.12, 0.34, 0.06, 0.16]), tuba: wave([1, 0.62, 0.3, 0.12, 0.05]), horn: wave([1, 0.75, 0.45, 0.24, 0.12, 0.06]),
  trumpet: wave([0.7, 0.8, 0.85, 0.7, 0.5, 0.34, 0.22, 0.13, 0.07]), clarinet: wave([1, 0.05, 0.62, 0.06, 0.36, 0.05, 0.18, 0.03, 0.08]), pipe: wave([1, 0.55, 0.12, 0.3, 0.04, 0.08]), flute: wave([1, 0.3, 0.08]),
};
/** A phrase: `add` puts a tone into it, `hit` a drum. */
function sheet(RATE, sec, r) {
  const n = Math.floor((sec + 0.3) * RATE), y = new Float32Array(n);
  return {
    y,
    add(name, t, len, f, a, { up = 0.012, off = 0.06, fade = 0, vib = 0, wide = 0 } = {}) {
      const w = WAVES[name], i0 = Math.max(0, Math.floor((t + 0.006 * r()) * RATE)), m = Math.floor((len + off) * RATE), k = (1024 * f * (1 + 0.003 * (r() - 0.5))) / RATE; let ph = 1024 * r(), p2 = 1024 * r();
      for (let i = 0; i < m && i0 + i < n; i++) {
        const s = i / RATE; let e = Math.min(1, s / up) * (fade ? Math.exp(-s * fade) : 1 - 0.18 * Math.min(1, s * 4)); if (s > len) e *= 1 - (s - len) / off; const v = vib ? 1 + vib * Math.sin(TAU * 5.4 * s) * Math.min(1, s * 3) : 1;
        ph += k * v; if (ph >= 1024) ph -= 1024; const j = ph | 0; let q = w[j] + (w[j + 1] - w[j]) * (ph - j); if (wide) { p2 += k * v * (1 + wide); if (p2 >= 1024) p2 -= 1024; q = 0.6 * (q + w[p2 | 0]); } y[i0 + i] += a * e * q;
      }
    },
    hit(kind, t, a) {
      const i0 = Math.floor(t * RATE), m = Math.floor({ kick: 0.24, snare: 0.2, hat: 0.05, open: 0.22, crash: 1.2, drum: 0.3 }[kind] * RATE); let ph = 0, l = 0;
      for (let i = 0; i < m && i0 + i < n; i++) {
        const s = i / RATE, q = r() * 2 - 1; l += (q - l) * 0.5; const high = q - l; let v = 0;
        if (kind === 'kick') { ph += (TAU * (48 + 110 * Math.exp(-s * 34))) / RATE; v = Math.sin(ph) * Math.exp(-s * 15) + 0.2 * high * Math.exp(-s * 260); } else if (kind === 'drum') { ph += (TAU * (62 + 40 * Math.exp(-s * 30))) / RATE; v = Math.sin(ph) * Math.exp(-s * 11) + 0.1 * l * Math.exp(-s * 40); } else if (kind === 'snare') { ph += (TAU * 196) / RATE; v = 0.45 * Math.sin(ph) * Math.exp(-s * 28) + 0.8 * high * Math.exp(-s * 21); } else v = high * Math.exp(-s * (kind === 'hat' ? 90 : kind === 'open' ? 18 : 3.4)) * (kind === 'crash' ? 0.8 : 1);
        y[i0 + i] += a * v * Math.min(1, i / 12);
      }
    },
  };
}
const soft = (y) => { for (let i = 0; i < y.length; i++) y[i] = Math.tanh(y[i] * 1.25) * 0.72; return y; };

// ---- the band: G major. Melodies as [beat, length in beats, step of the scale] --------------------------------------------------------------------------------
const VERSE = [[0, 1, 4], [1, 0.5, 5], [1.5, 1.5, 4], [3.5, 0.5, 2], [4, 1.5, 3], [5.5, 0.5, 2], [6, 1.5, 1], [8, 1, 2], [9, 0.5, 3], [9.5, 1.5, 4], [11.5, 0.5, 4], [12, 1, 5], [13, 1, 4], [14, 1.6, 2]];
const VERSE2 = [[0, 1, 4], [1, 0.5, 5], [1.5, 1, 7], [2.5, 1, 5], [3.5, 0.5, 4], [4, 1.5, 3], [5.5, 0.5, 4], [6, 1.5, 5], [8, 0.5, 4], [8.5, 0.5, 3], [9, 1, 2], [10, 1, 1], [11, 1, 2], [12, 2.6, 1], [15, 0.5, 2], [15.5, 0.5, 4]];
const CHORUS = [[0, 1.5, 7], [1.5, 0.5, 8], [2, 1, 9], [3, 1, 7], [4, 1.5, 8], [5.5, 1.5, 6], [7.5, 0.5, 4], [8, 1.5, 9], [9.5, 0.5, 8], [10, 1, 7], [11, 1, 5], [12, 1.5, 7], [13.5, 1.8, 5]];
const CHORUS2 = [[0, 1.5, 7], [1.5, 0.5, 8], [2, 1, 9], [3, 1, 11], [4, 1.5, 10], [5.5, 1.5, 8], [7.5, 0.5, 8], [8, 1, 9], [9, 1, 8], [10, 1, 7], [11, 1, 6], [12, 2.8, 7]];
const PARTS = [[VERSE, [0, 3, 5, 3], 0.7], [VERSE2, [0, 3, 1, 4], 0.75], [CHORUS, [0, 4, 5, 3], 1], [CHORUS2, [0, 4, 3, 0], 1], [[[0, 0.4, 9], [0.5, 0.4, 8], [1, 0.4, 7], [2, 1.4, 9], [4, 0.4, 8], [4.5, 0.4, 7], [5, 0.4, 5], [6, 1.4, 8], [8, 0.4, 7], [8.5, 0.4, 5], [9, 0.4, 4], [10, 1.4, 5], [12, 0.5, 4], [12.5, 0.5, 5], [13, 0.5, 7], [13.5, 0.5, 8], [14, 1.5, 9]], [5, 3, 0, 4], 0.85], [[[0, 1.5, 7], [1.5, 0.5, 8], [2, 1, 9], [3, 1, 8], [4, 3, 7], [8, 5, 7]], [3, 4, 0, 0], 1]];
export function band(RATE, seeded) {
  return PARTS.map(([tune, chords, full], v) => {
    const r = seeded(700 + v), s = sheet(RATE, BAR, r), B = 0.5, end = v === 5, low = v < 2;
    for (let bar = 0; bar < 4; bar++) {
      const c = chords[bar], t0 = bar * 4 * B; if (end && bar === 2) { s.hit('crash', t0, 0.32); s.hit('kick', t0, 0.8); for (const d of [0, 2, 4, 7]) s.add('guitar', t0, 1.8, hz(55, d), 0.12, { fade: 1.6, off: 0.5, wide: 0.004 }); s.add('bass', t0, 1.8, hz(31, 0), 0.4, { fade: 1.2, off: 0.5 }); break; }
      for (let q = 0; q < 4; q++) { const t = t0 + q * B; if (q % 2 === 0 || (full === 1 && q === 3 && bar % 2)) s.hit('kick', t, 0.85); if (q % 2) s.hit('snare', t, 0.42 * (0.8 + 0.2 * full)); s.hit('hat', t, 0.17); s.hit(q === 3 && full === 1 ? 'open' : 'hat', t + B / 2, 0.12); }
      if (bar === 3 && v % 2) for (let i = 0; i < 4; i++) s.hit('snare', t0 + (3 + i * 0.25) * B, 0.2 + 0.07 * i); if (bar === 0 && (v === 2 || v === 4)) s.hit('crash', 0, 0.24);
      for (const [q, d, l] of [[0, 0, 0.9], [1.5, 0, 0.45], [2, 4, 0.8], [3, 0, 0.45], [3.5, bar < 3 ? 1 : 4, 0.4]]) s.add('bass', t0 + q * B, l * B, hz(31, c + d - (c > 3 ? 7 : 0)), 0.36, { fade: 1.4 });
      for (const q of low ? [1, 2.5, 3] : [0, 1, 1.5, 2.5, 3, 3.5]) for (const d of [0, 2, 4]) s.add('guitar', t0 + q * B, low ? 0.12 : 0.2, hz(55, c + d - (c > 3 ? 7 : 0)), (low ? 0.06 : 0.075) * (q % 1 ? 0.85 : 1), { up: 0.004, fade: 7, wide: 0.005 });
      if (!low) for (const d of [0, 2, 4]) s.add('flute', t0, 4 * B, hz(67, c + d - (c > 3 ? 7 : 0)), 0.03, { up: 0.08, off: 0.12, wide: 0.004 });
    }
    for (const [b, l, d] of tune) { s.add('lead', b * B, l * B * 0.92, hz(67, d - (low ? 0 : 0)), low ? 0.15 : 0.17, { up: 0.018, vib: 0.005 }); if (v === 3 || v === 2) s.add('lead', b * B, l * B * 0.92, hz(67, d - 2), 0.08, { up: 0.02, vib: 0.005 }); }
    return soft(s.y);
  });
}

// ---- village music: B flat, two to the bar ---------------------------------------------------------------------------------------------------------------------
const M1 = [[0, 0.75, 4], [0.75, 0.25, 5], [1, 1, 4], [2, 1, 2], [3, 1, 4], [4, 1, 7], [5, 1, 6], [6, 1.8, 5], [8, 0.75, 5], [8.75, 0.25, 6], [9, 1, 5], [10, 1, 3], [11, 1, 5], [12, 1, 4], [13, 1, 3], [14, 1.8, 2]];
const M2 = [[0, 0.75, 4], [0.75, 0.25, 5], [1, 1, 4], [2, 1, 2], [3, 1, 4], [4, 1, 7], [5, 1, 9], [6, 1.8, 8], [8, 0.5, 8], [8.5, 0.5, 7], [9, 0.5, 6], [9.5, 0.5, 5], [10, 1, 4], [11, 1, 6], [12, 2, 7], [14, 1, 4], [15, 0.8, 7]];
const M3 = [[0, 1.5, 9], [1.5, 0.5, 8], [2, 1, 7], [3, 1, 5], [4, 1.5, 7], [5.5, 0.5, 5], [6, 1.8, 4], [8, 0.5, 2], [8.5, 0.5, 3], [9, 1, 4], [10, 1, 5], [11, 1, 7], [12, 1.5, 8], [13.5, 0.5, 9], [14, 1.8, 8]];
const M4 = [[0, 1.5, 9], [1.5, 0.5, 8], [2, 1, 7], [3, 1, 5], [4, 1.5, 7], [5.5, 0.5, 5], [6, 1.8, 4], [8, 0.5, 4], [8.5, 0.5, 5], [9, 1, 6], [10, 1, 8], [11, 1, 6], [12, 1, 7], [13, 1, 4], [14, 1.6, 7]];
const M5 = [[0, 0.5, 0], [0.5, 0.5, 2], [1, 0.5, 4], [1.5, 0.5, 7], [2, 1.8, 9], [4, 0.5, 1], [4.5, 0.5, 3], [5, 0.5, 5], [5.5, 0.5, 8], [6, 1.8, 10], [8, 0.5, 9], [8.5, 0.5, 7], [9, 0.5, 4], [9.5, 0.5, 2], [10, 0.5, 8], [10.5, 0.5, 6], [11, 0.5, 4], [11.5, 0.5, 1], [12, 1, 7], [13, 1, 4], [14, 1.6, 7]];
const M6 = [[0, 1.5, 9], [1.5, 0.5, 8], [2, 1, 7], [3, 1, 5], [4, 1, 4], [5, 1, 6], [6, 1.8, 7], [8, 1, 7], [9, 1, 7], [10, 3, 7]];
const MARCH = [[M1, [0, 0, 0, 3, 3, 3, 0, 0]], [M2, [0, 0, 0, 4, 4, 4, 0, 0]], [M3, [0, 3, 0, 0, 0, 3, 4, 4]], [M4, [0, 3, 0, 0, 4, 4, 0, 0]], [M5, [0, 0, 1, 4, 0, 4, 0, 0]], [M6, [0, 3, 4, 0, 0, 0]]];
export function brass(RATE, seeded) {
  return MARCH.map(([tune, chords], v) => {
    const r = seeded(760 + v), s = sheet(RATE, BAR, r), B = 0.5;
    chords.forEach((c, i) => {
      const t = i * 2 * B, l = c > 3 ? 7 : 0; if (v === 5 && i > 3) { if (i === 5) { s.add('tuba', t, 1.4, hz(34, 0), 0.34); for (const d of [0, 2, 4]) s.add('horn', t, 1.4, hz(58, d), 0.08); s.hit('drum', t, 0.8); s.hit('crash', t, 0.16); } return; }
      s.add('tuba', t, 0.3, hz(34, c - l), 0.36, { up: 0.02 }); s.add('tuba', t + B, 0.26, hz(34, c - l + (i % 2 ? 2 : -3)), 0.3, { up: 0.02 }); s.hit('drum', t, 0.55); s.hit('drum', t + B, 0.34); s.hit('snare', t + B / 2, 0.13); s.hit('snare', t + 1.5 * B, 0.15); s.hit('hat', t + 1.75 * B, 0.07); s.hit('crash', t, 0.05);
      for (const q of [0.5, 1.5]) for (const d of [0, 2, 4]) s.add('horn', t + q * B, 0.13, hz(58, c + d - l), 0.085, { up: 0.012 });
      if (v >= 2 && v < 4) { const w = c - l + [4, 5, 4, 2][i % 4]; s.add('horn', t, 0.9, hz(46, w), 0.12, { up: 0.03, vib: 0.004 }); }
    });
    for (const [b, l, d] of tune) { const t = b * B, m = l * B * 0.88, high = v >= 2 && v !== 4; s.add(high ? 'trumpet' : 'clarinet', t, m, hz(70, d), high ? 0.12 : 0.16, { up: 0.016, vib: 0.004, wide: 0.004 }); s.add(high ? 'trumpet' : 'clarinet', t, m, hz(70, d - 2), high ? 0.08 : 0.1, { up: 0.018, vib: 0.004 }); if (high) s.add('clarinet', t, m, hz(82, d), 0.045, { up: 0.02, vib: 0.006 }); }
    return soft(s.y);
  });
}

// ---- the organ of the carousel: a waltz in F -------------------------------------------------------------------------------------------------------------------
const TURN = [
  [[[0, 2, 4], [2, 1, 5], [3, 2, 4], [5, 1, 2], [6, 1, 3], [7, 1, 4], [8, 1, 5], [9, 3, 4], [12, 2, 3], [14, 1, 4], [15, 2, 3], [17, 1, 1], [18, 1, 2], [19, 1, 3], [20, 1, 4], [21, 2.6, 2]], [0, 0, 3, 0, 4, 4, 0, 0]],
  [[[0, 2, 7], [2, 1, 6], [3, 2, 5], [5, 1, 4], [6, 1, 5], [7, 1, 4], [8, 1, 3], [9, 3, 2], [12, 1, 1], [13, 1, 2], [14, 1, 3], [15, 1, 4], [16, 1, 5], [17, 1, 6], [18, 3, 7], [21, 1, 4], [22, 1.6, 7]], [0, 3, 3, 0, 4, 4, 0, 0]],
  [[[0, 1, 9], [1, 1, 8], [2, 1, 7], [3, 3, 5], [6, 1, 8], [7, 1, 7], [8, 1, 6], [9, 3, 4], [12, 1, 7], [13, 1, 6], [14, 1, 5], [15, 1, 4], [16, 1, 3], [17, 1, 1], [18, 3, 2], [21, 2.6, 0]], [0, 3, 4, 0, 3, 4, 0, 0]],
];
export function waltz(RATE, seeded) {
  return TURN.map(([tune, chords], v) => {
    const r = seeded(790 + v), s = sheet(RATE, WALTZ, r), B = 0.4;
    chords.forEach((c, i) => { const t = i * 3 * B, l = c > 3 ? 7 : 0; s.add('pipe', t, 0.3, hz(41, c - l), 0.24, { up: 0.02 }); for (const q of [1, 2]) { for (const d of [0, 2, 4]) s.add('pipe', t + q * B, 0.16, hz(65, c + d - l), 0.055, { up: 0.012 }); s.hit('hat', t + q * B, 0.05); } });
    for (const [b, l, d] of tune) { s.add('pipe', b * B, l * B * 0.9, hz(77, d), 0.15, { up: 0.02, vib: 0.004, wide: 0.006 }); s.add('flute', b * B, l * B * 0.9, hz(89, d), 0.06, { up: 0.02 }); s.add('pipe', b * B, l * B * 0.9, hz(77, d - 2), 0.05, { up: 0.02 }); if (l > 1.5) for (let q = 0; q < l * 2; q++) s.add('flute', (b + q * 0.5) * B, 0.08, hz(89, d + (q % 2)), 0.03, { up: 0.006 }); }
    return soft(s.y);
  });
}
/** Rubber on rubber and a short shake of sheet metal. */
export const bumps = (RATE, seeded) => [0, 1, 2].map((v) => { const r = seeded(810 + v), n = Math.floor(0.4 * RATE), y = new Float32Array(n); let ph = 0, l = 0; for (let i = 0; i < n; i++) { const s = i / RATE; ph += (TAU * (74 + 12 * v + 70 * Math.exp(-s * 40))) / RATE; l += ((r() * 2 - 1) - l) * 0.22; y[i] = (0.8 * Math.sin(ph) * Math.exp(-s * 17) + 0.9 * l * Math.exp(-s * 30) + 0.1 * Math.sin(TAU * (410 + 60 * v) * s) * Math.exp(-s * 19)) * Math.min(1, i / 20); } return soft(y); });
export const horn = (RATE) => { const n = Math.floor(0.9 * RATE), y = new Float32Array(n), w = WAVES.trumpet; let a = 0, b = 0; for (let i = 0; i < n; i++) { const s = i / RATE; a = (a + (1024 * 311) / RATE) % 1024; b = (b + (1024 * 370) / RATE) % 1024; y[i] = 0.3 * (w[a | 0] + w[b | 0]) * Math.min(1, s * 40) * Math.min(1, (0.88 - s) * 14 > 0 ? (0.88 - s) * 14 : 0); } return y; };
