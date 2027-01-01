/**
 * Lamp heads and windows as they stand in the night picture (data/kilchberg_lights.json, written by
 * pipeline/render_tiles.py). Loaded once, on the first evening.
 * A window: x, y of the upper left corner, width, height, house, how much lower its right side lies,
 * and 0 dark in the picture, 1 lit at night, 2 lit in the evening picture as well.
 */

import { hashCoords } from '../sim/rng.js?v=33.14';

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
  // panes that lie side by side in one house belong to one room; two rooms next to each other in a house belong together
  const houses = new Map(), room = new Int32Array(windows.length).fill(-1), rooms = [], GAP = 5;
  windows.forEach((w, i) => { const l = houses.get(w[4]); if (l) l.push(i); else houses.set(w[4], [i]); });
  for (const [house, list] of houses) {
    const first = rooms.length;
    for (const i of list) {
      if (room[i] >= 0) continue;
      const todo = [i]; room[i] = rooms.length;
      while (todo.length) {
        const a = windows[todo.pop()];
        for (const j of list) {
          const b = windows[j];
          if (room[j] < 0 && Math.max(a[0] - b[0] - b[2], b[0] - a[0] - a[2]) <= GAP && Math.max(a[1] - b[1] - b[3], b[1] - a[1] - a[3]) <= GAP) { room[j] = rooms.length; todo.push(j); }
        }
      }
      rooms.push({ house, pair: first + ((rooms.length - first) >> 1), side: (rooms.length - first) & 1 });
    }
  }
  // when the people of a room go to bed (0 last, 1 first), and whether its light is usually on in the evening
  const turn = rooms.map((q, i) => (hashCoords(q.house, i, 0x5a17) & 0xffff) / 65536), often = rooms.map((q, i) => ((hashCoords(q.house, i, 0x5a29) >>> 5) & 1) === 1);
  return { W, H, lamps, windows, grid, cols, rows, room, rooms, turn, often };
}

/** The lights, or null while they load. */
export function townLights() {
  if (!state && !pending && typeof fetch === 'function') {
    pending = fetch('data/kilchberg_lights.json?v=33.14')
      .then((r) => (r.ok ? r.json() : null))
      .then((raw) => { if (raw) state = build(raw); })
      .catch(() => {});
  }
  return state;
}

/** Calls fn(window, index) for every window between two corners (0..1 of the picture). */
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
