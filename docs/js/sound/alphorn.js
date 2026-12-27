/**
 * Three alphorns, made here tone by tone. An alphorn has neither holes nor valves: it plays only the natural harmonics of its length, some three and a half metres
 * for this one in F sharp; the eleventh lies between two notes of the piano, which is what one knows it by. The phrases are invented for this place.
 */
const BASE = 46.25, STEP = 24, TABLE = 1024;
export const LEAD = 0.1;
// [seconds of a beat, first horn, second horn, third horn]; each note: [harmonic, beats], 0 is a rest
const PHRASES = [
  [0.62, [[6, 1.5], [8, 0.5], [10, 2], [9, 1], [8, 1], [9, 1], [8, 3]], [[4, 2], [8, 2], [6, 1], [6, 1], [6, 1], [5, 3]], [[4, 4], [3, 3], [4, 3]]],
  [0.54, [[8, 1], [10, 1], [12, 3], [11, 1], [10, 1], [9, 1], [10, 1], [8, 4]], [[6, 1], [8, 1], [10, 3], [9, 1], [8, 1], [6, 1], [6, 1], [6, 4]], [[4, 2], [4, 3], [3, 3], [3, 1], [4, 4]]],
  [0.7, [[0, 1], [10, 1.5], [9, 0.5], [8, 1], [6, 2], [8, 1], [9, 1], [8, 3]], [[5, 1], [8, 2], [6, 1], [4, 2], [6, 1], [6, 1], [5, 3]], [[4, 4], [4, 2], [3, 2], [4, 3]]],
  [0.5, [[8, 1], [8, 0.5], [9, 0.5], [10, 1], [8, 1], [10, 1], [10, 0.5], [11, 0.5], [12, 2], [10, 1], [9, 1], [10, 1], [8, 3]], [[6, 2], [8, 1], [6, 1], [8, 2], [10, 2], [8, 1], [6, 1], [8, 1], [6, 3]], [[4, 4], [4, 4], [3, 3], [4, 3]]],
  [0.78, [[12, 2], [11, 1], [10, 2], [9, 1], [8, 1], [9, 1], [10, 3]], [[10, 2], [9, 1], [8, 2], [6, 1], [6, 1], [6, 1], [8, 3]], [[4, 3], [4, 3], [4, 1], [3, 1], [5, 3]]],
  [0.58, [[4, 1], [5, 1], [6, 1], [8, 2], [6, 1], [8, 1], [10, 1], [9, 2], [8, 4]], [[4, 2], [5, 1], [6, 2], [5, 1], [6, 1], [8, 1], [6, 2], [6, 4]], [[3, 3], [4, 3], [4, 2], [3, 2], [4, 4]]],
  [0.66, [[10, 0.75], [9, 0.25], [8, 1], [9, 0.75], [8, 0.25], [6, 2], [8, 1], [10, 1], [12, 1], [10, 1], [9, 1], [8, 3]], [[8, 1], [5, 1], [6, 1], [5, 2], [6, 1], [8, 1], [10, 1], [8, 1], [6, 1], [5, 3]], [[4, 2], [3, 1], [4, 2], [4, 3], [4, 1], [3, 1], [4, 3]]],
];
/** Seconds each phrase lasts, without the tail. */
export const LASTS = PHRASES.map(([b, one]) => LEAD + b * one.reduce((n, q) => n + q[1], 0));

/** All phrases; `horns` play from somewhat different places, so a little late and not quite in tune with one another. */
export function alphorns(RATE, seeded) {
  const table = new Map();
  /** One turn of the tone `n` played soft (0), middling (1) or full (2): a wooden bell lets little through above some 1200 Hz, the more the harder one blows. */
  const wave = (n, hard) => {
    const id = n * 4 + hard; let t = table.get(id); if (t) return t;
    t = new Float32Array(TABLE + 1); const f0 = BASE * n, top = [480, 760, 1150][hard]; let q = 0;
    for (let h = 1; h * f0 < 5000; h++) { const f = h * f0, a = (f / (f + 170)) / (1 + (f / top) ** 2.6) * (1 + 0.35 / (1 + ((f - 520) / 130) ** 2)); for (let i = 0; i <= TABLE; i++) t[i] += a * Math.sin((6.283185 * h * i) / TABLE + h * h * 0.7); }
    for (let i = 0; i < TABLE; i++) q += t[i] * t[i]; q = 1 / Math.sqrt(q / TABLE); for (let i = 0; i <= TABLE; i++) t[i] *= q; table.set(id, t); return t;
  };
  return PHRASES.map(([beat, ...voices], no) => {
    const n = Math.floor((LASTS[no] + 0.7) * RATE), y = new Float32Array(n);
    voices.forEach((notes, v) => {
      const r = seeded(4100 + no * 17 + v), detune = 2 ** ((v - 1) * 3.5 / 1200), late = LEAD + v * 0.022; let at = 0, phase = r(), hiss = 0;
      notes.forEach(([h, beats], i) => {
        const from = late + at * beat + (r() - 0.5) * 0.03, rest = notes[i + 1] === undefined, long = beats * beat - (beats >= 2 && !rest ? 0.13 : 0.035) - (rest ? 0.12 : 0); at += beats; if (!h) return;
        const f = BASE * h * detune, loud = (v ? 0.62 : 1) * (0.8 + 0.2 * r()) * (h > 9 ? 1.08 : 1), a = [0, 1, 2].map((k) => wave(h, k)), ph0 = r() * 6.28, p = notes[i - 1], slide = p && p[0] ? Math.sign(p[0] - h) * 45 : -70;
        const end = long + 0.22, i0 = Math.max(0, Math.floor(from * RATE)), i1 = Math.min(n, Math.floor((from + end) * RATE)); let g0 = 0, was = 0;
        for (let j = i0; j < i1; j += STEP) {
          const t = (j - i0) / RATE, rise = Math.min(1, t / 0.085), up = rise * rise * (3 - 2 * rise), fall = t > long ? Math.max(0, 1 - (t - long) / 0.22) ** 2 : 1, belly = 0.78 + 0.22 * Math.sin(Math.PI * Math.min(1, t / Math.max(0.3, long))) ;
          const g = up * fall * belly * loud, hard = Math.max(0, Math.min(1.999, 0.35 + 1.35 * g * (v ? 1.2 : 1))), k = hard | 0, w = hard - k, A = a[k], B = a[k + 1], cents = slide * Math.exp(-t * 26) + Math.min(1, Math.max(0, t - 0.45) * 2) * 5 * Math.sin(6.283 * 4.6 * t + ph0), df = (f * 2 ** (cents / 1200)) / RATE, dg = (g - was) / STEP;
          for (let m = j, e = Math.min(i1, j + STEP); m < e; m++) { phase += df; if (phase >= 1) phase -= 1; const x = phase * TABLE, u = x | 0, z = x - u; g0 += dg; hiss += (r() * 2 - 1 - hiss) * 0.12; y[m] += g0 * ((A[u] + (A[u + 1] - A[u]) * z) * (1 - w) + (B[u] + (B[u + 1] - B[u]) * z) * w + hiss * (0.05 + 0.5 * Math.exp(-t * 40))); }
          was = g; g0 = g;
        }
      });
    });
    // the meadow and the wood behind give a little back
    for (const [d, a] of [[0.043, 0.16], [0.117, 0.12], [0.31, 0.1]]) { const k = Math.floor(d * RATE); for (let i = n - 1; i >= k; i--) y[i] += a * y[i - k]; }
    let top = 0; for (let i = 0; i < n; i++) { const left = (n - i) / RATE; if (left < 0.1) y[i] *= left / 0.1; top = Math.max(top, Math.abs(y[i])); } for (let i = 0; i < n; i++) y[i] *= 0.7 / top;
    return y;
  });
}
