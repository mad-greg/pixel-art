/**
 * The ground as an animal sees it: where it is water, lawn, meadow or wood, how high it lies, and which crowns and roofs offer a seat.
 * Metres east (x), north (y) and up (z) from the origin of the town; the data comes from pipeline/habitats.py.
 */

export const KIND = { NONE: 0, SHORE: 1, BAY: 2, LAKE: 3, DEEP: 4, LAWN: 5, MEADOW: 6, WOOD: 7 };
export const LAKE_Z = 5.95;

export function createLand(raw) {
  const { cell, west, south, cols, rows, step, hcols } = raw;
  const kind = new Uint8Array(cols * rows);
  for (let i = 0, at = 0; i < raw.kinds.length; i += 2) { kind.fill(raw.kinds[i], at, at + raw.kinds[i + 1]); at += raw.kinds[i + 1]; }
  const high = new Float32Array(raw.heights.length);
  for (let r = 0; r * hcols < high.length; r++) {
    let v = r ? high[(r - 1) * hcols] * 4 : 0;
    for (let c = 0; c < hcols; c++) { v += raw.heights[r * hcols + c]; high[r * hcols + c] = v / 4; }
  }
  const wide = cell * step;

  function kindAt(x, y) {
    const c = Math.floor((x - west) / cell), r = Math.floor((y - south) / cell);
    return c < 0 || r < 0 || c >= cols || r >= rows ? 0 : kind[r * cols + c];
  }
  function zAt(x, y) {
    const a = Math.max(0, Math.min(hcols - 1.001, (x - west) / wide)), b = Math.max(0, Math.min(high.length / hcols - 1.001, (y - south) / wide));
    const c = Math.floor(a), r = Math.floor(b), f = a - c, g = b - r, i = r * hcols + c;
    return (high[i] * (1 - f) + high[i + 1] * f) * (1 - g) + (high[i + hcols] * (1 - f) + high[i + hcols + 1] * f) * g;
  }

  // places by kind, from south to north, so that n animals can be spread evenly over all of Kilchberg
  const cells = Array.from({ length: 8 }, () => []);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const k = kind[r * cols + c]; if (k) cells[k].push(west + (c + 0.5) * cell, south + (r + 0.5) * cell); }

  // seats: crowns (lifted a little below their highest point) and roof ridges
  const seats = [];
  for (let i = 0; i < raw.trees.length; i += 5) {
    const [x, y, z, h, species] = raw.trees.slice(i, i + 5);
    seats.push({ x: x / 10, y: y / 10, z: (z + h) / 10, ground: z / 10, high: h / 10, tree: true, species });
  }
  for (let i = 0; i < raw.roofs.length; i += 4) {
    const [x, y, z, h] = raw.roofs.slice(i, i + 4);
    seats.push({ x: x / 10, y: y / 10, z: (z + h) / 10, ground: z / 10, high: h / 10, tree: false });
  }
  const BIN = 40, bins = new Map();
  for (const s of seats) { const k = Math.floor(s.x / BIN) * 4096 + Math.floor(s.y / BIN); if (!bins.has(k)) bins.set(k, []); bins.get(k).push(s); }
  /** All seats within r metres that `ok` accepts. */
  function seatsNear(x, y, r, ok = null, out = []) {
    out.length = 0;
    for (let a = Math.floor((x - r) / BIN); a <= Math.floor((x + r) / BIN); a++) {
      for (let b = Math.floor((y - r) / BIN); b <= Math.floor((y + r) / BIN); b++) {
        for (const s of bins.get(a * 4096 + b) || []) if ((s.x - x) ** 2 + (s.y - y) ** 2 < r * r && (!ok || ok(s))) out.push(s);
      }
    }
    return out;
  }
  /** Up to n places of the given kinds nearest to (x, y), at least `apart` metres from each other: where a wood rustles or a meadow chirps. */
  const grids = new Map();
  function placesNear(kinds, x, y, n, apart) {
    const key = `${kinds}|${apart}`;
    let g = grids.get(key);
    if (!g) {                                                          // one place for each square of that size, in the middle of what is there
      const m = new Map();
      for (const k of kinds) for (let i = 0; i < cells[k].length; i += 2) { const a = cells[k][i], b = cells[k][i + 1], q = Math.floor(a / apart) * 4096 + Math.floor(b / apart), e = m.get(q) || { x: 0, y: 0, n: 0, id: q }; e.x += a; e.y += b; e.n++; m.set(q, e); }
      const need = ((apart / cell) ** 2) * 0.18;
      g = [...m.values()].filter((e) => e.n >= need).map((e) => ({ id: e.id, x: e.x / e.n, y: e.y / e.n, z: zAt(e.x / e.n, e.y / e.n), share: Math.min(1, e.n / (need * 4)) }));
      grids.set(key, g);
    }
    return g.map((p) => [Math.hypot(p.x - x, p.y - y), p]).sort((a, b) => a[0] - b[0]).slice(0, n).map((e) => e[1]);
  }
  const water = (k) => k >= 1 && k <= 4;
  return { kindAt, zAt, cells, seats, seatsNear, placesNear, isWater: (x, y) => water(kindAt(x, y)), cell };
}
