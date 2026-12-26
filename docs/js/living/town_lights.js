/**
 * Lamp heads and lit windows as they stand in the night picture (data/kilchberg_lights.json, written by
 * pipeline/render_tiles.py). Loaded once, on the first evening.
 */

let state = null;
let pending = null;

const CELL = 512; // px of the full picture

function build(raw) {
  const { width: W, height: H, lamps, windows } = raw;
  const cols = Math.ceil(W / CELL);
  const rows = Math.ceil(H / CELL);
  const grid = Array.from({ length: cols * rows }, () => []);
  for (let i = 0; i < windows.length; i++) {
    const w = windows[i];
    const c = Math.min(cols - 1, Math.max(0, Math.floor((w[0] + w[2] / 2) / CELL)));
    const r = Math.min(rows - 1, Math.max(0, Math.floor((w[1] + w[3] / 2) / CELL)));
    grid[r * cols + c].push(i);
  }
  return { W, H, lamps, windows, grid, cols, rows };
}

/** The lights, or null while they load. */
export function townLights() {
  if (!state && !pending && typeof fetch === 'function') {
    pending = fetch('data/kilchberg_lights.json?v=20.2')
      .then((r) => (r.ok ? r.json() : null))
      .then((raw) => { if (raw) state = build(raw); })
      .catch(() => {});
  }
  return state;
}

/** Calls fn(window, index) for every lit window between two corners (0..1 of the picture). */
export function eachWindow(L, u0, v0, u1, v1, fn) {
  const c0 = Math.max(0, Math.floor((u0 * L.W) / CELL) - 0);
  const c1 = Math.min(L.cols - 1, Math.floor((u1 * L.W) / CELL));
  const r0 = Math.max(0, Math.floor((v0 * L.H) / CELL));
  const r1 = Math.min(L.rows - 1, Math.floor((v1 * L.H) / CELL));
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const list = L.grid[r * L.cols + c];
      for (let k = 0; k < list.length; k++) fn(L.windows[list[k]], list[k]);
    }
  }
}
