/**
 * Small figures painted once and then only placed: animals, birds, people, far boats.
 *
 * A figure of a few pixels is a dozen or more curves. Painted anew for every picture they cost far more than they show, so each
 * pose (kind, direction, step, size, light) is painted once at twice its size on a sheet, and pictures take it from there.
 * What is painted depends on the pose alone, never on what was shown before, so a frozen picture is always the same.
 */

const SHEET = 256;                                                     // small sheets: a new figure changes only the newest one
const MOST = 48;                                                       // sheets kept; the one unused for longest makes room
const FINE = 2;                                                        // painted this many times larger than shown
const LARGEST = 120;                                                   // larger figures are drawn directly

let sheets = [];
let book = new Map();
let open = null;
let turn = 0;
let fresh = Infinity;
const stats = { placed: 0, painted: 0, direct: 0 };

/** At the start of each picture: how many figures it may paint for the first time; the others are drawn directly. */
export function newStamps(most) { turn++; fresh = most; }

export function stampStats() { return { ...stats, sheets: sheets.length, figures: book.size }; }
export function forgetStamps() { sheets = []; book = new Map(); open = null; }

/** Sizes in steps of a sixth of a doubling. */
const stepOf = (k) => Math.ceil(Math.log2(k) * 6 - 1e-6);

/** Number of the nearest of `count` directions, and the direction itself. */
export const facing = (a, count) => ((Math.round((a / 6.283185307) * count) % count) + count) % count;

function room(w, h) {
  if (open) {
    if (open.x + w > SHEET) { open.x = 0; open.y += open.row; open.row = 0; }
    if (open.y + h > SHEET) open = null;
  }
  if (!open) {
    if (sheets.length >= MOST) {
      let old = sheets[0];
      for (const s of sheets) if (s.used < old.used) old = s;
      for (const key of old.keys) book.delete(key);
      sheets.splice(sheets.indexOf(old), 1);
    }
    const c = document.createElement('canvas');
    c.width = SHEET; c.height = SHEET;
    open = { c, g: c.getContext('2d', { willReadFrequently: true }), x: 0, y: 0, row: 0, used: turn, keys: [] };
    sheets.push(open);
  }
  const at = [open.x, open.y];
  open.x += w; open.row = Math.max(open.row, h);
  return at;
}

/**
 * Places the figure `key` with its foot at (x, y), `k` canvas points to its unit. `box(k)` gives how far it reaches from the foot
 * [left, up, right, down] in canvas points at size k, `paint(g, k)` draws it with its foot at (0, 0).
 * False: the caller must draw it directly (too large, or this picture has painted enough new ones).
 */
export function place(g, key, x, y, k, box, paint) {
  const step = stepOf(k); const id = `${step}|${key}`;
  let s = book.get(id);
  if (!s) {
    if (s === null || fresh <= 0) { stats.direct++; return false; }
    const kk = 2 ** (step / 6); const b = box(kk);
    const l = Math.ceil((b[0] + 1) * FINE); const u = Math.ceil((b[1] + 1) * FINE);
    const w = l + Math.ceil((b[2] + 1) * FINE); const h = u + Math.ceil((b[3] + 1) * FINE);
    if (w > LARGEST || h > LARGEST) { if (book.size < 20000) book.set(id, null); stats.direct++; return false; }
    fresh--; stats.painted++;
    const [cx, cy] = room(w + 1, h + 1);                               // a free line between neighbours
    const q = open.g;
    q.save();
    q.beginPath(); q.rect(cx, cy, w, h); q.clip();
    q.translate(cx + l, cy + u); q.scale(FINE, FINE);
    paint(q, kk);
    q.restore();
    s = { sheet: open, cx, cy, w, h, l, u, kk };
    open.keys.push(id);
    book.set(id, s);
  }
  const f = k / (s.kk * FINE);
  s.sheet.used = turn;
  if (!g.imageSmoothingEnabled) g.imageSmoothingEnabled = true;
  g.drawImage(s.sheet.c, s.cx, s.cy, s.w, s.h, x - s.l * f, y - s.u * f, s.w * f, s.h * f);
  stats.placed++;
  return true;
}
