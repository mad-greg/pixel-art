/**
 * The ways of Kilchberg, read from data/kilchberg_town.json (written by pipeline/town_network.py from the drawn streets).
 *
 * All positions are metres east / north of the middle of the model and metres above 400 m. `project` puts them on the picture.
 */

export const WAY = Object.freeze({
  PAVE: 0, EDGE: 1, PATH: 2, STEPS: 3, STATION: 4, ZEBRA: 5, MOUTH: 6, CROSS: 7, DOOR: 8, LINK: 9, TUNNEL: 10,
});

// the camera of the picture (pipeline/config.py, IsometricCamera at 102 degrees)
const PIC = { W: 27971, H: 12293, MPP: 0.11, SX: 0, SY: 0, Z_EX: 1.16, Z0: 348 - 400 };
const AZ = (102 * Math.PI) / 180;
const RX = -Math.cos(AZ), RY = Math.sin(AZ);          // to the right in the picture
const DX = -Math.sin(AZ), DY = -Math.cos(AZ);         // away from the eye
const SP = 0.5, CP = Math.cos(Math.PI / 6);

/** Straight pieces with their running length, heights and smooth normals. */
export class Line {
  constructor(x, y, z) {
    const n = x.length;
    this.n = n; this.x = x; this.y = y; this.z = z;
    this.s = new Float32Array(n);
    this.nx = new Float32Array(n);                    // to the right of the way
    this.ny = new Float32Array(n);
    for (let i = 1; i < n; i++) this.s[i] = this.s[i - 1] + Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1]);
    this.len = this.s[n - 1];
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      const dx = x[b] - x[a], dy = y[b] - y[a], l = Math.hypot(dx, dy) || 1;
      this.nx[i] = dy / l; this.ny[i] = -dx / l;
    }
  }

  find(s) {
    let a = 0, b = this.n - 1;
    const S = this.s;
    while (b - a > 1) { const m = (a + b) >> 1; if (S[m] <= s) a = m; else b = m; }
    return a;
  }

  /** Place at a distance along the way, `side` metres to the right of it; also the direction there. */
  at(s, side, out) {
    const i = this.find(s), j = i + 1 < this.n ? i + 1 : i;
    const l = this.s[j] - this.s[i];
    const w = l > 0 ? (s < 0 ? 0 : s > this.len ? 1 : (s - this.s[i]) / l) : 0;
    let nx = this.nx[i] + (this.nx[j] - this.nx[i]) * w, ny = this.ny[i] + (this.ny[j] - this.ny[i]) * w;
    const q = Math.hypot(nx, ny) || 1; nx /= q; ny /= q;
    out.x = this.x[i] + (this.x[j] - this.x[i]) * w + nx * side;
    out.y = this.y[i] + (this.y[j] - this.y[i]) * w + ny * side;
    out.z = this.z[i] + (this.z[j] - this.z[i]) * w;
    out.tx = -ny; out.ty = nx;
    return out;
  }

  reversed() {
    const r = (a) => Float32Array.from(a).reverse();
    return new Line(r(this.x), r(this.y), r(this.z));
  }

  shifted(off) {
    const x = new Float32Array(this.n), y = new Float32Array(this.n);
    for (let i = 0; i < this.n; i++) { x[i] = this.x[i] + this.nx[i] * off; y[i] = this.y[i] + this.ny[i] * off; }
    return new Line(x, y, this.z);
  }
}

/** Line from an array of [x, y, z] points. */
export function lineOf(pts) {
  return new Line(Float32Array.from(pts, (p) => p[0]), Float32Array.from(pts, (p) => p[1]), Float32Array.from(pts, (p) => p[2]));
}

/** A curve that leaves and arrives in given directions. */
export function bend(a, b, reach = 0.5) {
  const gap = Math.hypot(b.x - a.x, b.y - a.y), k = gap * reach, n = Math.max(4, Math.ceil(gap / 0.7));
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t, c0 = u * u * u, c1 = 3 * u * u * t, c2 = 3 * u * t * t, c3 = t * t * t;
    pts.push([c0 * a.x + c1 * (a.x + a.tx * k) + c2 * (b.x - b.tx * k) + c3 * b.x, c0 * a.y + c1 * (a.y + a.ty * k) + c2 * (b.y - b.ty * k) + c3 * b.y, a.z + (b.z - a.z) * t]);
  }
  return lineOf(pts);
}

function unpack(q, unit) {
  const n = q.length / 3, x = new Float32Array(n), y = new Float32Array(n), z = new Float32Array(n);
  let a = 0, b = 0, c = 0;
  for (let i = 0; i < n; i++) {
    a += q[3 * i]; b += q[3 * i + 1]; c += q[3 * i + 2];
    x[i] = a * unit; y[i] = b * unit; z[i] = c * unit;
  }
  return new Line(x, y, z);
}

/** How fast the bends of a line can be driven, at every point. */
function bendSpeeds(line, limit) {
  const v = new Float32Array(line.n).fill(limit);
  for (let i = 1; i < line.n - 1; i++) {
    const ax = line.x[i] - line.x[i - 1], ay = line.y[i] - line.y[i - 1], bx = line.x[i + 1] - line.x[i], by = line.y[i + 1] - line.y[i];
    const turn = Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by));
    const l = 0.5 * (Math.hypot(ax, ay) + Math.hypot(bx, by));
    if (turn > 0.01) v[i] = Math.min(limit, Math.max(2.4, Math.sqrt((1.9 * l) / turn)));
  }
  return v;
}

const LIMIT = { 9: 30, 6: 13.4, 5: 11.6, 4: 10, 3: 7.8, 2: 5 };

export function createNet(raw) {
  const unit = raw.unit;
  setPicture(...raw.picture);
  const lanes = [];
  const roads = raw.roads.map((r, i) => {
    const mid = unpack(r[7], unit);
    const road = { id: i, a: r[0], b: r[1], hw: r[2], sw: r[3], rank: r[4], off: r[5], name: r[6] >= 0 ? raw.streets[r[6]] : '', mid, len: mid.len, narrow: r[2] < 2.05, bus: !!r[8] };
    for (let w = 0; w < 2; w++) {
      const line = (w ? mid.reversed() : mid).shifted(r[5]);
      const limit = LIMIT[r[4]] || 7.8;
      lanes.push({ id: 2 * i + w, road, way: w, line, len: line.len, from: w ? r[1] : r[0], to: w ? r[0] : r[1], turns: [], back: [], limit, vmax: bendSpeeds(line, limit), cross: [], cars: [], fast: false });
    }
    return road;
  });
  const gates = new Set(raw.gates);
  const turns = raw.turns.map((t, i) => {
    const line = unpack(t[4], unit);
    const T = { id: i, node: t[0], src: t[1], dst: t[2], angle: t[3], line, len: line.len, bus: !!t[5], vmax: null, cross: [], foes: [], twins: [], cars: [], limit: 0 };
    T.limit = Math.min(lanes[t[1]].limit, lanes[t[2]].limit);
    T.vmax = bendSpeeds(line, T.limit);
    if (!T.bus) lanes[t[1]].turns.push(i);                               // nobody else finds the way to where only buses wait
    lanes[t[2]].back.push(i);
    return T;
  });
  // lanes from which one gets everywhere and that one can reach from everywhere (not the ends of blind alleys)
  const flood = (from, next) => { const seen = new Uint8Array(lanes.length), q = [from]; seen[from] = 1; while (q.length) for (const l of next(q.pop())) if (!seen[l]) { seen[l] = 1; q.push(l); } return seen; };
  let big = null, most = 0;
  for (let k = 0; k < lanes.length && most < lanes.length / 2; k += 37) {
    const f = flood(k, (l) => lanes[l].turns.map((t) => turns[t].dst)), b = flood(k, (l) => lanes[l].back.map((t) => turns[t].src));
    let n = 0; for (let i = 0; i < f.length; i++) n += f[i] & b[i];
    if (n > most) { most = n; big = f.map((v, i) => v & b[i]); }
  }
  for (const l of lanes) l.main = !!(big && big[l.id]);
  const beads = (T) => {                                               // points along a turn, less than a metre apart
    if (!T.beads) {
      const n = Math.max(2, Math.ceil(T.len / 0.8) + 1), o = {};
      T.gap = T.len / (n - 1); T.beads = new Float32Array(2 * n);
      for (let i = 0; i < n; i++) { T.line.at(i * T.gap, 0, o); T.beads[2 * i] = o.x; T.beads[2 * i + 1] = o.y; }
    }
    return T.beads;
  };
  // turns of one junction that come too close to each other, and where
  const byNode = new Map();
  for (const t of turns) { if (!byNode.has(t.node)) byNode.set(t.node, []); byNode.get(t.node).push(t); }
  for (const ts of byNode.values()) {
    for (let i = 0; i < ts.length; i++) {
      for (let j = i + 1; j < ts.length; j++) {
        const A = ts[i], B = ts[j];
        if (A.src === B.src) {                                         // they leave the same lane: how long they stay side by side
          const pa = beads(A), pb = beads(B);
          let ua = 0, ub = 0;
          for (let p = 0; p < pa.length; p += 2) {
            for (let q = 0; q < pb.length; q += 2) {
              if ((pa[p] - pb[q]) ** 2 + (pa[p + 1] - pb[q + 1]) ** 2 < 4.8) { ua = Math.max(ua, (p / 2) * A.gap); ub = Math.max(ub, (q / 2) * B.gap); }
            }
          }
          A.twins.push({ turn: B, until: ub }); B.twins.push({ turn: A, until: ua });
          continue;
        }
        let a0 = 1e9, a1 = -1, b0 = 1e9, b1 = -1;
        const pa = beads(A), pb = beads(B);
        if (Math.hypot(pa[0] - pb[0], pa[1] - pb[1]) > A.len + B.len + 3) continue;
        for (let p = 0; p < pa.length; p += 2) {
          for (let q = 0; q < pb.length; q += 2) {
            const dx = pa[p] - pb[q], dy = pa[p + 1] - pb[q + 1];
            if (dx * dx + dy * dy < 5.3) {
              const sa = (p / 2) * A.gap, sb = (q / 2) * B.gap;
              if (sa < a0) a0 = sa; if (sa > a1) a1 = sa;
              if (sb < b0) b0 = sb; if (sb > b1) b1 = sb;
            }
          }
        }
        if (a1 >= 0) {
          A.foes.push({ turn: B, own0: a0 - 1.2, own1: a1 + 1.2, foe0: b0 - 1.2, foe1: b1 + 1.2 });
          B.foes.push({ turn: A, own0: b0 - 1.2, own1: b1 + 1.2, foe0: a0 - 1.2, foe1: a1 + 1.2 });
        }
      }
    }
  }
  const P = raw.points, pn = P.length / 3;
  const points = { n: pn, x: new Float32Array(pn), y: new Float32Array(pn), z: new Float32Array(pn) };
  for (let i = 0; i < pn; i++) { points.x[i] = P[3 * i] * unit; points.y[i] = P[3 * i + 1] * unit; points.z[i] = P[3 * i + 2] * unit; }
  const links = Array.from({ length: pn }, () => []);
  const ways = raw.ways.map((w, i) => {
    const line = unpack(w[3], unit);
    links[w[0]].push(i); if (w[1] !== w[0]) links[w[1]].push(i);
    return { id: i, a: w[0], b: w[1], kind: w[2], line, len: line.len, cross: null, room: w[4] || 0, rank: 0 };
  });
  const crossings = raw.cross.map(([wi, hits]) => {
    const way = ways[wi];
    const c = { id: wi, way, kind: way.kind, on: [], near: [], wants: -1, hits: [], rank: 3 };
    for (const [ref, s, sw] of hits) {
      const L = ref >= 0 ? lanes[ref] : turns[-1 - ref];
      const h = { cross: c, lane: L, turn: ref < 0, zebra: way.kind === WAY.ZEBRA, s, sw, stop: way.kind === WAY.ZEBRA ? Math.max(2.35, Math.min(2.95, s - 3.6)) : 1.35 };
      c.hits.push(h); L.cross.push(h);
      c.rank = Math.max(c.rank, ref >= 0 ? L.road.rank : lanes[L.src].road.rank);
    }
    way.cross = c;
    return c;
  });
  for (const l of [...lanes, ...turns]) l.cross.sort((a, b) => a.s - b.s);
  const doors = raw.doors.map(([node, name], i) => ({ id: i, node, name }));
  const doorByName = new Map(doors.map((d) => [d.name, d]));
  const homes = new Map(Object.entries(raw.homes || {}).map(([part, list]) => [part, list.flatMap(([n, k]) => new Array(k).fill(n))]));
  /** '~Horn/7': a place on the street in that part of Kilchberg, among the houses; the same number is always the same place. Nobody's address. */
  const homeNode = (place) => { const [part, k] = place.slice(1).split('/'), l = homes.get(part) || homes.get('Schwelle'); return l && l.length ? l[(Math.imul(Number(k) || 0, 2654435761) >>> 0) % l.length] : -1; };
  const drives = raw.drives.map(([road, s, name, bay, q], i) => {
    const line = unpack(q, unit);
    return { id: i, road, s, door: name ? doorByName.get(name) || null : null, bay: !!bay, line, car: null, taken: false };
  });
  const spots = raw.spots.map(([node, tag, x, y, look], i) => ({ id: i, node, tag, x, y, look, taken: null, near: [] }));
  for (const [a, b] of raw.chase || []) { spots[a].near.push(spots[b]); spots[b].near.push(spots[a]); }
  const motorway = [];
  for (const q of raw.motorway) {
    const mid = unpack(q, unit);
    for (const off of [2.0, -1.8]) {
      const line = mid.shifted(off);
      const id = lanes.length;
      const lane = { id, road: { id: -1, rank: 9, name: 'A3', hw: 5.6, off: 0, narrow: false, sw: 0 }, way: 0, line, len: line.len, from: -1, to: -1, turns: [], back: [], limit: off > 0 ? 26 : 32, vmax: new Float32Array(line.n).fill(40), cross: [], cars: [], fast: true };
      lanes.push(lane); motorway.push(lane);
    }
  }
  // nearest street of a place
  const grid = new Map(), o = {};
  for (const r of roads) if (!r.bus) for (let s = 0; s <= r.len; s += 3) { r.mid.at(s, 0, o); const k = `${Math.floor(o.x / 25)},${Math.floor(o.y / 25)}`; let c = grid.get(k); if (!c) grid.set(k, c = []); c.push(r, s, o.x, o.y); }
  const nearRoad = (x, y, far = 60, ok = null) => {
    let best = null, bd = far;
    const n = Math.ceil(far / 25), a = Math.floor(x / 25), b = Math.floor(y / 25);
    for (let i = a - n; i <= a + n; i++) for (let j = b - n; j <= b + n; j++) {
      const c = grid.get(`${i},${j}`);
      if (c) for (let k = 0; k < c.length; k += 4) { const d = Math.hypot(c[k + 2] - x, c[k + 3] - y); if (d < bd && (!ok || ok(c[k], c[k + 1]))) { bd = d; best = { road: c[k], s: c[k + 1], d }; } }
    }
    return best;
  };
  // nearest point of the walking net that is not on a street
  const cellsOf = new Map(), off = new Uint8Array(pn);
  for (const w of ways) if (w.kind !== WAY.ZEBRA && w.kind !== WAY.MOUTH && w.kind !== WAY.CROSS && w.kind !== WAY.TUNNEL) { off[w.a] = 1; off[w.b] = 1; }
  for (let i = 0; i < pn; i++) if (off[i]) { const k = `${Math.floor(points.x[i] / 20)},${Math.floor(points.y[i] / 20)}`; let c = cellsOf.get(k); if (!c) cellsOf.set(k, c = []); c.push(i); }
  const nearPoint = (x, y, far = 40, ok = null) => {
    let best = -1, bd = far;
    const n = Math.ceil(far / 20), a = Math.floor(x / 20), b = Math.floor(y / 20);
    for (let i = a - n; i <= a + n; i++) for (let j = b - n; j <= b + n; j++) {
      const c = cellsOf.get(`${i},${j}`);
      if (c) for (const q of c) { const d = Math.hypot(points.x[q] - x, points.y[q] - y); if (d < bd && (!ok || ok(q))) { bd = d; best = q; } }
    }
    return best;
  };
  for (const w of ways) if (w.kind === WAY.EDGE) { w.line.at(w.len / 2, 0, o); const r = nearRoad(o.x, o.y, 9); w.rank = r ? r.road.rank : 3; }
  /** Corners of the town a walk can lead past, about a hundred metres apart, on footpaths before pavements: { place: '+Weinbergstrasse/1234', x, y, seat }. */
  let corners = null;
  function strolls() {
    if (corners) return corners;
    const worth = new Float32Array(pn), cells = new Map(), seats = spots.filter((s) => s.tag === 'bench' || s.tag === 'table');
    for (const w of ways) { const k = w.kind === WAY.PATH ? 3 : w.kind === WAY.PAVE ? 1.6 : w.kind === WAY.EDGE ? 1 : 0; if (k) for (const n of [w.a, w.b]) worth[n] = Math.max(worth[n], k); }
    for (let i = 0; i < pn; i++) {
      if (!worth[i] || links[i].length < 2) continue;
      const x = points.x[i] / 105, y = points.y[i] / 105, key = `${Math.round(x)},${Math.round(y)}`, v = worth[i] - 2 * Math.hypot(x - Math.round(x), y - Math.round(y)), c = cells.get(key);
      if (!c || v > c.v) cells.set(key, { v, i });
    }
    corners = [];
    for (const { i } of cells.values()) {
      const x = points.x[i], y = points.y[i], r = nearRoad(x, y, 60, (q) => !!q.name && !/tunnel/i.test(q.name));
      if (r) corners.push({ place: `+${r.road.name}/${i}`, x, y, seat: seats.some((s) => Math.hypot(s.x - x, s.y - y) < 60) });
    }
    return corners;
  }
  return { raw, unit, nearRoad, nearPoint, strolls, streets: raw.streets, roads, lanes, turns, byNode, gates, points, links, ways, crossings, doors, doorByName, homes, homeNode, drives, spots, places: raw.places, buses: raw.buses, motorway };
}

let picture = { sx: 14158.18, sy: 6616.21, w: PIC.W, h: PIC.H, mpp: PIC.MPP };      // until the data is here

/** The app tells how the picture lies on the model (from the animation data of the same render). */
export function setPicture(shiftX, shiftY, w = PIC.W, h = PIC.H, mpp = PIC.MPP) {
  picture = { sx: shiftX, sy: shiftY, w, h, mpp };
}

/** Metres to picture fractions and the depth value that hides things behind houses (eye height of a small vehicle). */
export function project(x, y, z, out) {
  const p = picture;
  const d = x * DX + y * DY, dz = (z - PIC.Z0) * PIC.Z_EX;
  out.u = ((x * RX + y * RY) / p.mpp + p.sx) / p.w;
  out.v = (-(SP * d + CP * dz) / p.mpp + p.sy) / p.h;
  out.d16 = Math.max(1, Math.min(65534, Math.round(((CP * d - SP * (dz + 1.224 * PIC.Z_EX) + 2400) / 4800) * 65535)));
  return out;
}

const NEAR = 0.45;                                    // metres by which a body counts as nearer than it is: the cells of the depth picture are coarse
/**
 * The ground a stiff body stands on, as four corners [x, y, depth] in a world of W x H: `l` long and `w` wide around (x, y, z), climbing tz per
 * metre. The masks need all of it: a long bus on a climbing bend is neither level nor all in one place.
 */
export function groundOf(x, y, z, tx, ty, tz, l, w, W, H, out = new Float64Array(12)) {
  const p = picture;
  for (let i = 0; i < 4; i++) {
    const a = (i === 0 || i === 3 ? -l : l) / 2, b = (i < 2 ? -w : w) / 2;
    const d = (x + tx * a + ty * b) * DX + (y + ty * a - tx * b) * DY, r = (x + tx * a + ty * b) * RX + (y + ty * a - tx * b) * RY, dz = (z + tz * a - PIC.Z0) * PIC.Z_EX;
    out[i * 3] = ((r / p.mpp + p.sx) / p.w) * W;
    out[i * 3 + 1] = ((-(SP * d + CP * dz) / p.mpp + p.sy) / p.h) * H;
    out[i * 3 + 2] = ((CP * d - SP * dz - NEAR + 2400) / 4800) * 65535;
  }
  return out;
}

/** Direction on the ground (climbing tz per metre) as a direction in the picture (unit length). */
export function heading(tx, ty, out, tz = 0) {
  const a = tx * RX + ty * RY, b = -SP * (tx * DX + ty * DY) - CP * PIC.Z_EX * tz, l = Math.hypot(a, b) || 1;
  out.tx = a / l; out.ty = b / l;
  return out;
}

/** Rough inverse for things that only know a place in the picture: metres on ground of the given height. */
export function unproject(u, v, z, out) {
  const p = picture;
  const a = (u * p.w - p.sx) * p.mpp, b = -(v * p.h - p.sy) * p.mpp;
  const d = (b - CP * (z - PIC.Z0) * PIC.Z_EX) / SP;
  out.x = a * RX + d * DX; out.y = a * RY + d * DY;
  return out;
}

/** The same place on the lane of the other direction. In bends the two are not equally long: point by point, not by length. */
export function across(L, O, s) {
  if (s <= 0) return O.len - s;
  if (s >= L.len) return L.len - s;
  const i = L.line.find(s), j = Math.min(L.line.n - 1, i + 1), l = L.line.s[j] - L.line.s[i], n = O.line.n - 1;
  return O.line.s[n - i] + (O.line.s[n - j] - O.line.s[n - i]) * (l > 0 ? (s - L.line.s[i]) / l : 0);
}

/** Free room beside a way on the side away from the street, at s metres. */
export function roomAt(W, s) {
  const r = W.room;
  if (typeof r === 'number') return r;
  const f = Math.max(0, Math.min(1, s / W.len)) * (r.length - 1), i = Math.min(r.length - 2, Math.floor(f));
  return Math.min(r[i], r[i + 1]) + Math.abs(r[i + 1] - r[i]) * (r[i + 1] > r[i] ? f - i : 1 - f + i);
}
