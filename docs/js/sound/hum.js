/**
 * A group of children humming the song of the Räbeliechtli, made here voice by voice. It is a traditional folk song; no recording of it
 * is used. Each child has a pitch, a timbre and a timing of its own, slides into the notes, breathes between the phrases and now and then
 * leaves one out; a grown-up hums along an octave lower.
 *
 * The song comes in four phrases, and each phrase in several takes by different children, so that it can begin anywhere and never sounds quite the
 * same twice.
 */
export const BEAT = 60 / 106, TAKES = 4, LEAD = 0.15, LONG = [8, 6, 9, 6];                   // seconds; LEAD: how long before its first beat a part begins; LONG: beats of each phrase
// [half tones above the keynote, beats]
const TUNE = [
  [[7, 1], [7, 1], [4, 1], [0, 1], [7, 1], [7, 1], [4, 1], [0, 1]],
  [[7, 2], [9, 2], [7, 2]],
  [[7, 0.5], [7, 0.5], [12, 1], [12, 1], [11, 1], [11, 0.5], [11, 0.5], [9, 1], [9, 1], [7, 1], [7, 1]],
  [[9, 1], [9, 1], [11, 1], [11, 1], [12, 2]],
];
export const STARTS = [0, 8, 15, 24], BEATS = 32;                       // on which beat of the verse each phrase begins
const KEY = 293.66, TABLE = 512, VOICES = 7, STEP = 24;

/** How strongly a mouth lets a frequency through. Closed: a murmur through the nose; half open: a soft "o". */
function mouth(f, open, size) {
  const at = (c, w, a) => a / (1 + ((f / size - c) / w) ** 2), hum = at(300, 130, 1) + at(1050, 230, 0.75) + at(2350, 340, 0.32) + at(3400, 420, 0.05), o = at(470, 130, 1) + at(980, 210, 1.15) + at(2900, 360, 0.32);
  return hum * (1 - open) + o * open;
}

/** The four phrases of one take. */
export function choir(RATE, seeded, take) {
  const parts = [];
  {
    const r = seeded(900 + take * 31), bell = () => (r() + r() + r() - 1.5) / 1.5;
    const who = Array.from({ length: VOICES + 1 }, (_, i) => {
      const grown = i === VOICES;
      return { grown, cents: grown ? bell() * 8 : bell() * (i === 3 ? 60 : 34), late: 0.02 + bell() * 0.075, open: grown ? 0.1 : 0.25 + 0.6 * r(), size: grown ? 0.86 : 1.1 + 0.25 * r(), loud: grown ? 0.45 : 0.55 + 0.45 * r(), air: 0.015 + 0.03 * r(), scoop: 30 + 90 * r(), wide: 14 + 18 * r(), fast: 4.6 + 1.4 * r() };
    });
    TUNE.forEach((notes, phrase) => {
      const beats = notes.reduce((n, q) => n + q[1], 0), len = Math.floor((LEAD + beats * BEAT + 0.35) * RATE), y = new Float32Array(len);
      for (const w of who) {
        if (!w.grown && r() < 0.12) continue;                            // this one is looking at the lantern
        const base = (KEY * (w.grown ? 0.5 : 1)) * 2 ** (w.cents / 1200), late = LEAD + w.late + bell() * 0.02, tables = new Map();
        const table = (tone) => {
          let t = tables.get(tone); if (t) return t;
          t = new Float32Array(TABLE); const f = base * 2 ** (tone / 12);
          for (let h = 1; h * f < 5200; h++) { const a = mouth(h * f, w.open, w.size) / h ** 0.7, p = r() * 6.2832; for (let i = 0; i < TABLE; i++) t[i] += a * Math.sin((6.2832 * h * i) / TABLE + p); }
          let q = 0; for (const v of t) q += v * v; q = 1 / Math.sqrt(q / TABLE); for (let i = 0; i < TABLE; i++) t[i] *= q;
          tables.set(tone, t); return t;
        };
        // the notes with the small unevenness of somebody who walks while humming
        let at = late; const list = notes.map(([tone, b], i) => { const n = { tone, f: base * 2 ** ((tone + bell() * 0.24) / 12), from: at + (i ? bell() * 0.035 : 0), beats: b, loud: (0.82 + 0.18 * r()) * (i === 0 ? 1.08 : 1) }; at += b * BEAT; return n; });
        const end = at - 0.06 - 0.12 * r(), ph0 = r() * 6.2832; let phase = r(), wander = 0, goal = 0, k = 0, hiss = 0, turn = 0, loud = 0;
        let cur = table(list[0].tone), old = cur;
        for (let i = Math.max(0, Math.floor((list[0].from - 0.03) * RATE)); i < len; i += STEP) {      // pitch and strength change a thousand times a second, not with every sample
          const t = i / RATE; if (t > end + 0.22) break;
          if (k < list.length - 1 && t >= list[k + 1].from) { k++; old = cur; cur = table(list[k].tone); }
          if (++turn % 50 === 1) goal = bell() * w.wide; wander += (goal - wander) * 0.028;
          const n = list[k], p = list[k - 1], since = t - n.from, x = Math.min(1, Math.max(0, since / 0.075)), s = x * x * (3 - 2 * x);
          const from = p && p.tone !== n.tone ? p.f : n.f * 2 ** (-(w.scoop * (p ? 0.35 : 1)) / 1200), held = Math.max(0, since - 0.35);
          const f = (from * (n.f / from) ** s * (1 + (wander + Math.min(1, held * 2) * 9 * Math.sin(6.2832 * w.fast * t + ph0)) * 0.000578)) / RATE;
          const next = list[k + 1], left = (next ? next.from : end) - t;      // every syllable is a small push, the lips close in between
          const push = (p ? 0.16 + 0.84 * Math.min(1, since / 0.07) : Math.min(1, Math.max(0, since + 0.03) / 0.09)) * (next ? 0.16 + 0.84 * Math.min(1, left / 0.06) : 1) * (0.72 + 0.28 * Math.exp(-Math.max(0, since) * 3.2));
          const goes = w.loud * n.loud * push * (t > end ? Math.max(0, 1 - (t - end) / 0.2) ** 2 : 1), more = (goes - loud) / STEP;
          for (let m = i, e = Math.min(len, i + STEP); m < e; m++) {
            phase += f; if (phase >= 1) phase -= 1;
            const q = phase * TABLE, a = q | 0, b = (a + 1) % TABLE, z = q - a, now = cur[a] * (1 - z) + cur[b] * z;
            loud += more; hiss += (r() * 2 - 1 - hiss) * 0.45;
            y[m] += loud * ((s < 1 ? (old[a] * (1 - z) + old[b] * z) * (1 - s) + now * s : now) + hiss * w.air * 3);
          }
        }
        if (phrase < 3 && r() < 0.5) { const a = Math.floor((end + 0.1) * RATE), m = Math.floor(0.17 * RATE); for (let i = 0; i < m && a + i < len; i++) { hiss += ((r() * 2 - 1) - hiss) * 0.6; y[a + i] += 0.09 * w.loud * hiss * Math.sin((3.1416 * i) / m); } }      // a breath
      }
      let top = 0; for (const v of y) top = Math.max(top, Math.abs(v)); for (let i = 0; i < len; i++) y[i] *= 0.6 / top;
      parts.push(y);
    });
  }
  return parts;
}
