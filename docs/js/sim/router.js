/**
 * Unified Multimodal Routing Graph for Kilchberg ZH (v15).
 *
 * Builds a single connected routing graph over non-motorway roads, junctions,
 * feeders, footpaths, crosswalks, animation POIs, semantic places, extra sports
 * venues, and lazily-resolved residential building driveway/walkway spurs.
 *
 * Supports 'walk', 'bike', 'car', and 'post' modes with cached A* shortest-path
 * search and O(log N) deterministic analytical route interpolation (`evalRouteAtFrac`).
 * Purely deterministic (zero PRNG/non-deterministic calls).
 */

import { uvToMeters } from './spatial.js?v=20.0';

const MODE_BITS = Object.freeze({
  walk: 1,
  bike: 2,
  car: 4,
  post: 8,
});

const WALK_ONLY = MODE_BITS.walk;
const WALK_BIKE = MODE_BITS.walk | MODE_BITS.bike;
const ALL_MODES = MODE_BITS.walk | MODE_BITS.bike | MODE_BITS.car | MODE_BITS.post;

const OPPOSING_ROAD_PAIRS = Object.freeze([
  ['seestrasse_sb', 'seestrasse_nb'],
  ['dorfstrasse_viaduct_up', 'dorfstrasse_viaduct_dn'],
  ['alte_landstrasse_eb', 'alte_landstrasse_wb'],
]);

const ROUTE_CACHE_LIMIT = 8000;
const POLYLINE_SAMPLE_STEP_M = 36;

function distMeters(ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  return Math.sqrt(dx * dx + dy * dy);
}

function polylineLengthMeters(pts) {
  if (!pts || pts.length < 2) return 0;
  let total = 0;
  const a = { xM: 0, yM: 0 };
  const b = { xM: 0, yM: 0 };
  uvToMeters(pts[0][0], pts[0][1], a);
  for (let i = 1; i < pts.length; i++) {
    uvToMeters(pts[i][0], pts[i][1], b);
    total += distMeters(a.xM, a.yM, b.xM, b.yM);
    a.xM = b.xM;
    a.yM = b.yM;
  }
  return total;
}

function buildSegCumMeters(pts) {
  const n = pts.length;
  const cum = new Array(n);
  if (n === 0) return cum;
  cum[0] = 0;
  const a = { xM: 0, yM: 0 };
  const b = { xM: 0, yM: 0 };
  uvToMeters(pts[0][0], pts[0][1], a);
  for (let i = 1; i < n; i++) {
    uvToMeters(pts[i][0], pts[i][1], b);
    cum[i] = cum[i - 1] + distMeters(a.xM, a.yM, b.xM, b.yM);
    a.xM = b.xM;
    a.yM = b.yM;
  }
  return cum;
}

function reversePolyline(pts) {
  const n = pts.length;
  const out = new Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = pts[n - 1 - i];
  }
  return out;
}

function normalizeMode(mode) {
  if (mode === 'walk' || mode === 'bike' || mode === 'car' || mode === 'post') {
    return mode;
  }
  return 'walk';
}

/**
 * Compact binary min-heap keyed by fScore for A* search.
 */
class MinHeap {
  constructor() {
    this.nodes = [];
    this.scores = [];
  }
  get size() {
    return this.nodes.length;
  }
  push(nodeId, score) {
    const nodes = this.nodes;
    const scores = this.scores;
    let i = nodes.length;
    nodes.push(nodeId);
    scores.push(score);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (scores[p] <= score) break;
      nodes[i] = nodes[p];
      scores[i] = scores[p];
      i = p;
    }
    nodes[i] = nodeId;
    scores[i] = score;
  }
  pop() {
    const nodes = this.nodes;
    const scores = this.scores;
    const top = nodes[0];
    const lastNode = nodes.pop();
    const lastScore = scores.pop();
    const len = nodes.length;
    if (len > 0) {
      let i = 0;
      const half = len >> 1;
      while (i < half) {
        let child = (i << 1) + 1;
        const right = child + 1;
        if (right < len && scores[right] < scores[child]) {
          child = right;
        }
        if (lastScore <= scores[child]) break;
        nodes[i] = nodes[child];
        scores[i] = scores[child];
        i = child;
      }
      nodes[i] = lastNode;
      scores[i] = lastScore;
    }
    return top;
  }
}

/**
 * Pure deterministic analytical interpolation along a route at fraction `frac` in [0, 1].
 * @param {{ pts: number[][], totalMeters: number, segCumMeters: number[] }} route
 * @param {number} frac
 * @returns {{ u: number, v: number, d16: number, headingRad: number, roadFlag: number } | null}
 */
export function evalRouteAtFrac(route, frac) {
  if (!route || !Array.isArray(route.pts) || route.pts.length === 0) return null;
  const pts = route.pts;
  const n = pts.length;
  const clamped = Number.isFinite(frac) ? (frac <= 0 ? 0 : (frac >= 1 ? 1 : frac)) : 0;

  if (n === 1 || !route.totalMeters || route.totalMeters <= 1e-6) {
    const p = pts[0];
    return {
      u: p[0],
      v: p[1],
      d16: p[3] ?? 32000,
      headingRad: 0,
      roadFlag: route.ptRoadSide ? route.ptRoadSide[0] : 0,
    };
  }

  const cum = route.segCumMeters;
  const targetM = clamped * route.totalMeters;

  // Binary search for segment index i where cum[i] <= targetM <= cum[i + 1]
  let lo = 0;
  let hi = n - 2;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid + 1] < targetM) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }

  const i = lo;
  const p0 = pts[i];
  const p1 = pts[i + 1];
  const segLen = cum[i + 1] - cum[i];
  const t = segLen > 1e-6 ? Math.max(0, Math.min(1, (targetM - cum[i]) / segLen)) : 0;

  const u = p0[0] + (p1[0] - p0[0]) * t;
  const v = p0[1] + (p1[1] - p0[1]) * t;
  const d0 = (p0[3] && p0[3] !== 32000) ? p0[3] : ((p1[3] && p1[3] !== 32000) ? p1[3] : 31500);
  const d1 = (p1[3] && p1[3] !== 32000) ? p1[3] : d0;
  const d16 = Math.round(d0 + (d1 - d0) * t);
  const side0 = route.ptRoadSide ? route.ptRoadSide[i] : 0;
  const side1 = route.ptRoadSide ? route.ptRoadSide[i + 1] : 0;
  const roadFlag = side0 + (side1 - side0) * t;

  let du = p1[0] - p0[0];
  let dv = p1[1] - p0[1];
  if (Math.abs(du) < 1e-9 && Math.abs(dv) < 1e-9) {
    // Search nearby for non-degenerate tangent
    for (let k = i + 1; k < n - 1; k++) {
      du = pts[k + 1][0] - pts[k][0];
      dv = pts[k + 1][1] - pts[k][1];
      if (Math.abs(du) >= 1e-9 || Math.abs(dv) >= 1e-9) break;
    }
  }
  const headingRad = (Math.abs(du) >= 1e-9 || Math.abs(dv) >= 1e-9) ? Math.atan2(dv, du) : 0;

  return { u, v, d16, headingRad, roadFlag };
}

/**
 * Create the unified Kilchberg multimodal router.
 * @param {object} animData - Parsed `kilchberg_animations.json`
 * @param {object} interactiveData - Parsed `kilchberg_interactive.json`
 * @param {object} placesData - Parsed `kilchberg_places.json`
 */
export function createMultimodalRouter(animData, interactiveData, placesData) {
  const nodes = [];
  const adj = [];
  let edgeCount = 0;

  const roadNodes = [];     // Node IDs on non-motorway roads & feeders (car/post/bike/walk reachable)
  const footNodes = [];     // Node IDs on footpaths (walk/bike reachable)

  const anchorById = new Map();
  const buildingById = new Map();
  const buildingAnchorCache = new Map();
  const routeCache = new Map();

  const roadDataById = new Map();       // roadId -> { pts, cumM, totalM, indexToNode: Map<idx, nodeId> }
  const roadAnchorIndices = new Map();  // roadId -> Set<number>

  function addNode(u, v, d16, flag = 0, kind = 'generic') {
    const m = uvToMeters(u, v);
    const id = nodes.length;
    nodes.push({
      id,
      u,
      v,
      d16: Number.isFinite(d16) ? Math.round(d16) : 32000,
      flag: flag ? 1 : 0,
      xM: m.xM,
      yM: m.yM,
      kind,
    });
    adj.push([]);
    if (kind === 'road' || kind === 'feeder') {
      roadNodes.push(id);
    } else if (kind === 'footpath') {
      footNodes.push(id);
    }
    return id;
  }

  function addDirectedEdge(fromId, toId, distM, modes, pts, costMul = 1.0, isAnchorSpur = false) {
    if (fromId === toId) return;
    const safeDist = Math.max(0.05, Number.isFinite(distM) ? distM : 0.05);
    adj[fromId].push({
      to: toId,
      distM: safeDist,
      modes,
      pts,
      costMul,
      isAnchorSpur,
    });
    edgeCount++;
  }

  function addBidirectionalEdge(aId, bId, modes, ptsAB = null, costMul = 1.0, isAnchorSpur = false) {
    if (aId === bId) return;
    const na = nodes[aId];
    const nb = nodes[bId];
    const forwardPts = ptsAB && ptsAB.length >= 2
      ? ptsAB
      : [[na.u, na.v, na.flag, na.d16], [nb.u, nb.v, nb.flag, nb.d16]];
    const dM = ptsAB && ptsAB.length >= 2
      ? polylineLengthMeters(forwardPts)
      : distMeters(na.xM, na.yM, nb.xM, nb.yM);
    addDirectedEdge(aId, bId, dM, modes, forwardPts, costMul, isAnchorSpur);
    addDirectedEdge(bId, aId, dM, modes, reversePolyline(forwardPts), costMul, isAnchorSpur);
  }

  function findNearestNode(xM, yM, candidateIds) {
    let bestId = -1;
    let bestD2 = Infinity;
    for (let i = 0; i < candidateIds.length; i++) {
      const nid = candidateIds[i];
      const n = nodes[nid];
      const dx = n.xM - xM;
      const dy = n.yM - yM;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestId = nid;
      }
    }
    return { nodeId: bestId, distM: bestId >= 0 ? Math.sqrt(bestD2) : Infinity };
  }

  function fracToPointIndex(pts, frac) {
    if (!pts || pts.length === 0) return 0;
    const clamped = frac <= 0 ? 0 : (frac >= 1 ? 1 : frac);
    return Math.round(clamped * (pts.length - 1));
  }

  // 1. Collect all non-motorway roads
  const roads = Array.isArray(animData?.roads) ? animData.roads : [];
  for (let i = 0; i < roads.length; i++) {
    const r = roads[i];
    if (!r || r.kind === 'motorway' || !Array.isArray(r.pts) || r.pts.length < 2) continue;
    const cumM = buildSegCumMeters(r.pts);
    const totalM = cumM[cumM.length - 1] || 0;
    roadDataById.set(r.id, {
      road: r,
      pts: r.pts,
      cumM,
      totalM,
      indexToNode: new Map(),
      sortedIndices: [],
    });
    const idxSet = new Set([0, r.pts.length - 1]);
    // Sample evenly every POLYLINE_SAMPLE_STEP_M meters
    let nextSampleM = POLYLINE_SAMPLE_STEP_M;
    for (let k = 1; k < r.pts.length - 1; k++) {
      if (cumM[k] >= nextSampleM) {
        idxSet.add(k);
        nextSampleM = cumM[k] + POLYLINE_SAMPLE_STEP_M;
      }
    }
    roadAnchorIndices.set(r.id, idxSet);
  }

  // Register exact road indices needed by junctions, feeders, and crosswalks
  const network = animData?.network || {};
  const junctions = Array.isArray(network.junctions) ? network.junctions : [];
  const feeders = Array.isArray(network.feeders) ? network.feeders : [];
  const footpaths = Array.isArray(network.footpaths) ? network.footpaths : [];
  const crosswalks = Array.isArray(network.crosswalks) ? network.crosswalks : [];

  for (let i = 0; i < junctions.length; i++) {
    const links = junctions[i]?.links || [];
    for (let j = 0; j < links.length; j++) {
      const lk = links[j];
      const rd = roadDataById.get(lk.road_id);
      if (rd) {
        roadAnchorIndices.get(lk.road_id).add(fracToPointIndex(rd.pts, lk.frac));
      }
    }
  }
  for (let i = 0; i < feeders.length; i++) {
    const f = feeders[i];
    const rd = roadDataById.get(f?.connects_road);
    if (rd) {
      roadAnchorIndices.get(f.connects_road).add(fracToPointIndex(rd.pts, f.connects_frac));
    }
  }
  for (let i = 0; i < crosswalks.length; i++) {
    const cw = crosswalks[i];
    const rd = roadDataById.get(cw?.road_id);
    if (rd) {
      roadAnchorIndices.get(cw.road_id).add(fracToPointIndex(rd.pts, cw.frac));
    }
  }

  // Build opposing-lane lookup before materializing road edges so bikes
  // ALWAYS obey Swiss right-hand driving on two-way arterials (never reverse-lane).
  const opposingRoad = new Map();
  for (let i = 0; i < OPPOSING_ROAD_PAIRS.length; i++) {
    const [a, b] = OPPOSING_ROAD_PAIRS[i];
    opposingRoad.set(a, b);
    opposingRoad.set(b, a);
  }

  // 2. Materialize road nodes & segments
  for (const [roadId, rd] of roadDataById.entries()) {
    const indices = Array.from(roadAnchorIndices.get(roadId)).sort((a, b) => a - b);
    rd.sortedIndices = indices;
    const isPairedOneWayLane = opposingRoad.has(roadId);
    for (let i = 0; i < indices.length; i++) {
      const ptIdx = indices[i];
      const p = rd.pts[ptIdx];
      const nid = addNode(p[0], p[1], p[3], p[2], 'road');
      rd.indexToNode.set(ptIdx, nid);
    }
    for (let i = 0; i < indices.length - 1; i++) {
      const idxA = indices[i];
      const idxB = indices[i + 1];
      const nidA = rd.indexToNode.get(idxA);
      const nidB = rd.indexToNode.get(idxB);
      const subPts = rd.pts.slice(idxA, idxB + 1);
      const segM = Math.max(0.1, rd.cumM[idxB] - rd.cumM[idxA]);
      // Forward lane: all modes
      addDirectedEdge(nidA, nidB, segM, ALL_MODES, subPts, 1.0);
      // Reverse along sidewalk: walk-only on paired 2-way arterials (bikes use proper opposing lane), walk+bike on single-polyline lanes
      addDirectedEdge(nidB, nidA, segM, isPairedOneWayLane ? WALK_ONLY : WALK_BIKE, reversePolyline(subPts), 1.0);
    }
  }

  // Helper to get closest node on a specific road
  function getClosestNodeOnRoad(roadId, xM, yM) {
    const rd = roadDataById.get(roadId);
    if (!rd) return -1;
    let bestNid = -1;
    let bestD2 = Infinity;
    for (let i = 0; i < rd.sortedIndices.length; i++) {
      const nid = rd.indexToNode.get(rd.sortedIndices[i]);
      const n = nodes[nid];
      const dx = n.xM - xM;
      const dy = n.yM - yM;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestNid = nid;
      }
    }
    return bestNid;
  }

  // Connect opposing road pairs at their endpoints and periodic turnarounds (~160m)
  // so cars/post vans can turn into driveways/feeders on either side of Kilchberg's 2-lane roads.
  for (let i = 0; i < OPPOSING_ROAD_PAIRS.length; i++) {
    const [idA, idB] = OPPOSING_ROAD_PAIRS[i];
    const rdA = roadDataById.get(idA);
    const rdB = roadDataById.get(idB);
    if (!rdA || !rdB) continue;
    const step = 4; // every ~144m plus endpoints
    for (let k = 0; k < rdA.sortedIndices.length; k++) {
      if (k !== 0 && k !== rdA.sortedIndices.length - 1 && k % step !== 0) continue;
      const nidA = rdA.indexToNode.get(rdA.sortedIndices[k]);
      const na = nodes[nidA];
      const nidB = getClosestNodeOnRoad(idB, na.xM, na.yM);
      if (nidB >= 0) {
        const nb = nodes[nidB];
        if (distMeters(na.xM, na.yM, nb.xM, nb.yM) < 45) {
          addBidirectionalEdge(nidA, nidB, ALL_MODES, null, 1.05);
        }
      }
    }
  }

  // 3. Materialize junctions
  for (let i = 0; i < junctions.length; i++) {
    const j = junctions[i];
    if (!j || !Number.isFinite(j.u) || !Number.isFinite(j.v)) continue;
    const jNid = addNode(j.u, j.v, j.d16, 0, 'junction');
    const links = Array.isArray(j.links) ? j.links : [];
    for (let k = 0; k < links.length; k++) {
      const lk = links[k];
      const rd = roadDataById.get(lk.road_id);
      if (!rd) continue;
      const ptIdx = fracToPointIndex(rd.pts, lk.frac);
      const rNid = rd.indexToNode.get(ptIdx);
      if (rNid !== undefined) {
        addBidirectionalEdge(jNid, rNid, ALL_MODES, null, 1.0);
      }
    }
  }

  // 4. Materialize feeders (bidirectional ALL_MODES)
  for (let i = 0; i < feeders.length; i++) {
    const f = feeders[i];
    if (!f || !Array.isArray(f.pts) || f.pts.length < 2) continue;
    const cumM = buildSegCumMeters(f.pts);
    const indices = [0];
    let nextM = POLYLINE_SAMPLE_STEP_M;
    for (let k = 1; k < f.pts.length - 1; k++) {
      if (cumM[k] >= nextM) {
        indices.push(k);
        nextM = cumM[k] + POLYLINE_SAMPLE_STEP_M;
      }
    }
    indices.push(f.pts.length - 1);

    const fNodeIds = [];
    for (let k = 0; k < indices.length; k++) {
      const p = f.pts[indices[k]];
      fNodeIds.push(addNode(p[0], p[1], p[3], p[2], 'feeder'));
    }
    for (let k = 0; k < indices.length - 1; k++) {
      const subPts = f.pts.slice(indices[k], indices[k + 1] + 1);
      addBidirectionalEdge(fNodeIds[k], fNodeIds[k + 1], ALL_MODES, subPts, 1.0);
    }

    // Connect feeder to its road (whichever end is closer to connects_road @ connects_frac)
    const rd = roadDataById.get(f.connects_road);
    if (rd) {
      const ptIdx = fracToPointIndex(rd.pts, f.connects_frac);
      const rNid = rd.indexToNode.get(ptIdx);
      if (rNid !== undefined) {
        const rn = nodes[rNid];
        const firstN = nodes[fNodeIds[0]];
        const lastN = nodes[fNodeIds[fNodeIds.length - 1]];
        const dFirst = distMeters(rn.xM, rn.yM, firstN.xM, firstN.yM);
        const dLast = distMeters(rn.xM, rn.yM, lastN.xM, lastN.yM);
        const connNid = dFirst <= dLast ? fNodeIds[0] : fNodeIds[fNodeIds.length - 1];
        addBidirectionalEdge(connNid, rNid, ALL_MODES, null, 1.0);

        // Also link to opposing lane so cars can turn both directions
        const oppId = opposingRoad.get(f.connects_road);
        if (oppId) {
          const oppNid = getClosestNodeOnRoad(oppId, rn.xM, rn.yM);
          if (oppNid >= 0) {
            addBidirectionalEdge(connNid, oppNid, ALL_MODES, null, 1.05);
          }
        }
      }
    }
  }

  // 5. Materialize crosswalks (WALK_BIKE across opposing lanes)
  for (let i = 0; i < crosswalks.length; i++) {
    const cw = crosswalks[i];
    if (!cw || !Number.isFinite(cw.u) || !Number.isFinite(cw.v)) continue;
    const cwNid = addNode(cw.u, cw.v, cw.d16, 0, 'crosswalk');
    const rd = roadDataById.get(cw.road_id);
    if (rd) {
      const ptIdx = fracToPointIndex(rd.pts, cw.frac);
      const rNid = rd.indexToNode.get(ptIdx);
      if (rNid !== undefined) {
        addBidirectionalEdge(cwNid, rNid, WALK_BIKE, null, 0.95);
      }
      const oppId = opposingRoad.get(cw.road_id);
      if (oppId) {
        const cwn = nodes[cwNid];
        const oppNid = getClosestNodeOnRoad(oppId, cwn.xM, cwn.yM);
        if (oppNid >= 0) {
          addBidirectionalEdge(cwNid, oppNid, WALK_BIKE, null, 0.95);
        }
      }
    }
  }

  // 6. Materialize footpaths (bidirectional WALK_BIKE)
  const footpathEndpoints = [];
  for (let i = 0; i < footpaths.length; i++) {
    const fp = footpaths[i];
    if (!fp || !Array.isArray(fp.pts) || fp.pts.length < 2) continue;
    const cumM = buildSegCumMeters(fp.pts);
    const indices = [0];
    let nextM = POLYLINE_SAMPLE_STEP_M;
    for (let k = 1; k < fp.pts.length - 1; k++) {
      if (cumM[k] >= nextM) {
        indices.push(k);
        nextM = cumM[k] + POLYLINE_SAMPLE_STEP_M;
      }
    }
    indices.push(fp.pts.length - 1);

    const fpNodeIds = [];
    for (let k = 0; k < indices.length; k++) {
      const p = fp.pts[indices[k]];
      fpNodeIds.push(addNode(p[0], p[1], p[3], p[2], 'footpath'));
    }
    for (let k = 0; k < indices.length - 1; k++) {
      const subPts = fp.pts.slice(indices[k], indices[k + 1] + 1);
      addBidirectionalEdge(fpNodeIds[k], fpNodeIds[k + 1], WALK_BIKE, subPts, 0.90);
    }
    footpathEndpoints.push({
      fromPoi: fp.from_poi,
      toPoi: fp.to_poi,
      startNodeId: fpNodeIds[0],
      endNodeId: fpNodeIds[fpNodeIds.length - 1],
    });
  }

  const footpathPoiIds = new Set();
  for (let i = 0; i < footpathEndpoints.length; i++) {
    const fe = footpathEndpoints[i];
    if (fe.fromPoi) footpathPoiIds.add(fe.fromPoi);
    if (fe.toPoi) footpathPoiIds.add(fe.toPoi);
  }

  // Helper to attach an anchor node (POI / Place / Sport / Building) to road/feeder + footpath
  function registerAnchorNode(id, u, v, d16, kind) {
    const m = uvToMeters(u, v);
    const nearRoad = findNearestNode(m.xM, m.yM, roadNodes);
    const nearFoot = footNodes.length > 0 ? findNearestNode(m.xM, m.yM, footNodes) : { nodeId: -1, distM: Infinity };
    let resolvedD16 = 32000;
    if (Number.isFinite(d16)) {
      resolvedD16 = Math.round(d16);
    } else {
      const refNode = (nearFoot.nodeId >= 0 && nearFoot.distM < nearRoad.distM)
        ? nodes[nearFoot.nodeId]
        : (nearRoad.nodeId >= 0 ? nodes[nearRoad.nodeId] : null);
      if (refNode) {
        const dv = v - refNode.v;
        resolvedD16 = Math.max(1, Math.min(65534, Math.round(refNode.d16 - dv * 12293 * 5.89)));
      }
    }
    const nid = addNode(u, v, resolvedD16, 0, kind);
    nodes[nid].isAnchor = true;
    nodes[nid].anchorId = id;
    const isFpJunctionPoi = footpathPoiIds.has(id);
    if (nearRoad.nodeId >= 0) {
      // If a POI is already on the footpath network and > 20m from the road (e.g. poi_kirche),
      // only allow car/post on the direct road spur so walkers follow footpaths instead of cutting across roofs.
      const roadModes = (isFpJunctionPoi && nearRoad.distM > 20)
        ? (MODE_BITS.car | MODE_BITS.post)
        : ALL_MODES;
      addBidirectionalEdge(nid, nearRoad.nodeId, roadModes, null, 1.15, true);
    }
    if (nearFoot.nodeId >= 0 && (nearFoot.distM <= nearRoad.distM + 40 || isFpJunctionPoi)) {
      addBidirectionalEdge(nid, nearFoot.nodeId, WALK_BIKE, null, 0.95, true);
    }
    const anchor = { id, u, v, d16: resolvedD16, nodeId: nid };
    anchorById.set(id, anchor);
    return anchor;
  }

  // 7. Register all animation POIs
  const animPois = Array.isArray(network.pois) ? network.pois : [];
  let poiCount = 0;
  for (let i = 0; i < animPois.length; i++) {
    const p = animPois[i];
    if (!p || !p.id || !Number.isFinite(p.u) || !Number.isFinite(p.v)) continue;
    registerAnchorNode(p.id, p.u, p.v, p.d16, 'poi');
    poiCount++;
  }

  // 8. Register all semantic places from placesData
  const places = Array.isArray(placesData?.places)
    ? placesData.places
    : (Array.isArray(placesData) ? placesData : []);
  let placeCount = 0;
  for (let i = 0; i < places.length; i++) {
    const pl = places[i];
    if (!pl || !pl.id || !Array.isArray(pl.uv) || pl.uv.length < 2) continue;
    registerAnchorNode(pl.id, pl.uv[0], pl.uv[1], pl.d16, 'place');
    placeCount++;
  }

  // 9. Register extra_sports venues
  const extraSports = Array.isArray(network.extra_sports) ? network.extra_sports : [];
  for (let i = 0; i < extraSports.length; i++) {
    const sp = extraSports[i];
    if (!sp || !sp.id || !Number.isFinite(sp.u) || !Number.isFinite(sp.v)) continue;
    if (!anchorById.has(sp.id)) {
      registerAnchorNode(sp.id, sp.u, sp.v, sp.d16, 'sport');
    }
  }

  // Link footpath endpoints to their declared from_poi / to_poi anchors
  for (let i = 0; i < footpathEndpoints.length; i++) {
    const fe = footpathEndpoints[i];
    const fromA = fe.fromPoi ? anchorById.get(fe.fromPoi) : null;
    const toA = fe.toPoi ? anchorById.get(fe.toPoi) : null;
    if (fromA) {
      addBidirectionalEdge(fe.startNodeId, fromA.nodeId, WALK_BIKE, null, 0.90);
    } else if (roadNodes.length > 0) {
      const sn = nodes[fe.startNodeId];
      const nr = findNearestNode(sn.xM, sn.yM, roadNodes);
      if (nr.nodeId >= 0) addBidirectionalEdge(fe.startNodeId, nr.nodeId, WALK_BIKE, null, 0.95);
    }
    if (toA) {
      addBidirectionalEdge(fe.endNodeId, toA.nodeId, WALK_BIKE, null, 0.90);
    } else if (roadNodes.length > 0) {
      const en = nodes[fe.endNodeId];
      const nr = findNearestNode(en.xM, en.yM, roadNodes);
      if (nr.nodeId >= 0) addBidirectionalEdge(fe.endNodeId, nr.nodeId, WALK_BIKE, null, 0.95);
    }
  }

  // 10. Guarantee single connected component for every mode (walk, bike, car, post)
  function ensureSingleComponent(modeBit, targetNodes) {
    if (targetNodes.length < 2) return;
    const n = nodes.length;
    const comp = new Int32Array(n);
    comp.fill(-1);
    const components = [];
    const queue = [];

    for (let i = 0; i < targetNodes.length; i++) {
      const start = targetNodes[i];
      if (comp[start] !== -1) continue;
      const cid = components.length;
      const members = [];
      comp[start] = cid;
      queue.length = 0;
      queue.push(start);
      let head = 0;
      while (head < queue.length) {
        const cur = queue[head++];
        members.push(cur);
        const edges = adj[cur];
        for (let e = 0; e < edges.length; e++) {
          if ((edges[e].modes & modeBit) === 0) continue;
          const nxt = edges[e].to;
          if (comp[nxt] === -1) {
            comp[nxt] = cid;
            queue.push(nxt);
          }
        }
      }
      components.push(members);
    }

    if (components.length <= 1) return;

    // Sort components descending by size; bridge every smaller component to main component
    components.sort((a, b) => b.length - a.length);
    const main = components[0];
    for (let c = 1; c < components.length; c++) {
      const other = components[c];
      let bestA = -1;
      let bestB = -1;
      let bestD2 = Infinity;
      for (let i = 0; i < other.length; i++) {
        const na = nodes[other[i]];
        for (let j = 0; j < main.length; j++) {
          const nb = nodes[main[j]];
          const dx = na.xM - nb.xM;
          const dy = na.yM - nb.yM;
          const d2 = dx * dx + dy * dy;
          if (d2 < bestD2) {
            bestD2 = d2;
            bestA = other[i];
            bestB = main[j];
          }
        }
      }
      if (bestA >= 0 && bestB >= 0) {
        addBidirectionalEdge(bestA, bestB, modeBit, null, 1.05);
        for (let i = 0; i < other.length; i++) main.push(other[i]);
      }
    }
  }

  const allAnchorNodes = Array.from(anchorById.values()).map((a) => a.nodeId);
  const backboneWalkNodes = [...roadNodes, ...footNodes];
  ensureSingleComponent(MODE_BITS.car, roadNodes);
  ensureSingleComponent(MODE_BITS.post, roadNodes);
  ensureSingleComponent(MODE_BITS.walk, backboneWalkNodes);
  ensureSingleComponent(MODE_BITS.bike, backboneWalkNodes);
  const carTargetNodes = [...roadNodes, ...allAnchorNodes];
  const walkTargetNodes = [...backboneWalkNodes, ...allAnchorNodes];
  ensureSingleComponent(MODE_BITS.car, carTargetNodes);
  ensureSingleComponent(MODE_BITS.post, carTargetNodes);
  ensureSingleComponent(MODE_BITS.walk, walkTargetNodes);
  ensureSingleComponent(MODE_BITS.bike, walkTargetNodes);

  // 11. Index interactive buildings for lazy driveway spur resolution
  const buildings = Array.isArray(interactiveData?.buildings) ? interactiveData.buildings : [];
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (b && Number.isFinite(b.id) && Number.isFinite(b.u) && Number.isFinite(b.v)) {
      buildingById.set(b.id, b);
    }
  }

  function resolveBuilding(buildingId) {
    const existing = buildingAnchorCache.get(buildingId);
    if (existing) return existing;
    const b = buildingById.get(buildingId);
    if (!b) return null;
    const anchor = registerAnchorNode(`bldg_${b.id}`, b.u, b.v, undefined, 'building');
    anchor.buildingId = b.id;
    buildingAnchorCache.set(buildingId, anchor);
    return anchor;
  }

  function resolveAnchor(idOrObj) {
    if (idOrObj === null || idOrObj === undefined) return null;
    if (typeof idOrObj === 'number' && Number.isFinite(idOrObj)) {
      return resolveBuilding(idOrObj);
    }
    if (typeof idOrObj === 'string') {
      const trimmed = idOrObj.trim();
      if (!trimmed) return null;
      const direct = anchorById.get(trimmed);
      if (direct) return direct;
      if (trimmed.startsWith('bldg_')) {
        const num = Number(trimmed.slice(5));
        if (Number.isFinite(num)) return resolveBuilding(num);
      }
      return null;
    }
    if (typeof idOrObj === 'object') {
      if (typeof idOrObj.buildingId === 'number' && Number.isFinite(idOrObj.buildingId)) {
        const bAnchor = resolveBuilding(idOrObj.buildingId);
        if (bAnchor) return bAnchor;
      }
      if (typeof idOrObj.poiId === 'string' && idOrObj.poiId.trim()) {
        const pAnchor = anchorById.get(idOrObj.poiId.trim());
        if (pAnchor) return pAnchor;
      }
      if (Array.isArray(idOrObj.uv) && idOrObj.uv.length >= 2
        && Number.isFinite(idOrObj.uv[0]) && Number.isFinite(idOrObj.uv[1])) {
        const u = idOrObj.uv[0];
        const v = idOrObj.uv[1];
        const key = `uv_${u.toFixed(5)}_${v.toFixed(5)}`;
        const cached = anchorById.get(key);
        if (cached) return cached;
        return registerAnchorNode(key, u, v, idOrObj.d16, 'uv');
      }
    }
    return null;
  }

  function findRoute(fromAnchor, toAnchor, mode = 'walk') {
    const safeMode = normalizeMode(mode);
    const modeBit = MODE_BITS[safeMode];
    const startA = resolveAnchor(fromAnchor);
    const goalA = resolveAnchor(toAnchor);
    if (!startA || !goalA) return null;

    const cacheKey = `${safeMode}|${startA.id}|${goalA.id}`;
    const cached = routeCache.get(cacheKey);
    if (cached) return cached;

    if (startA.nodeId === goalA.nodeId) {
      const p = [startA.u, startA.v, 0, startA.d16];
      const trivial = {
        pts: [p],
        totalMeters: 0,
        segCumMeters: [0],
        mode: safeMode,
        fromId: startA.id,
        toId: goalA.id,
      };
      routeCache.set(cacheKey, trivial);
      return trivial;
    }

    const n = nodes.length;
    const goalNode = nodes[goalA.nodeId];
    const gScore = new Float64Array(n);
    gScore.fill(Infinity);
    const prevNode = new Int32Array(n);
    prevNode.fill(-1);
    const prevEdge = new Array(n);
    const closed = new Uint8Array(n);

    const open = new MinHeap();
    const startId = startA.nodeId;
    const goalId = goalA.nodeId;

    gScore[startId] = 0;
    const h0 = distMeters(nodes[startId].xM, nodes[startId].yM, goalNode.xM, goalNode.yM) * 0.85;
    open.push(startId, h0);

    let found = false;
    while (open.size > 0) {
      const cur = open.pop();
      if (closed[cur]) continue;
      if (cur === goalId) {
        found = true;
        break;
      }
      closed[cur] = 1;
      const curG = gScore[cur];
      const edges = adj[cur];
      for (let i = 0; i < edges.length; i++) {
        const edge = edges[i];
        if ((edge.modes & modeBit) === 0) continue;
        const nxt = edge.to;
        if (closed[nxt]) continue;
        // Never shortcut through off-network building/place/sport/residential anchors
        if (nxt !== goalId && nodes[nxt].isAnchor && !footpathPoiIds.has(nodes[nxt].anchorId)) {
          continue;
        }
        if (edge.isAnchorSpur && edge.distM > 20 && cur !== startId && nxt !== goalId) {
          continue;
        }
        const stepCost = edge.distM * (safeMode === 'walk' ? edge.costMul : 1.0);
        const tentG = curG + stepCost;
        if (tentG < gScore[nxt]) {
          gScore[nxt] = tentG;
          prevNode[nxt] = cur;
          prevEdge[nxt] = edge;
          const nn = nodes[nxt];
          const h = distMeters(nn.xM, nn.yM, goalNode.xM, goalNode.yM) * 0.85;
          open.push(nxt, tentG + h);
        }
      }
    }

    let pts;
    let ptRoadSideArr = null;
    if (found) {
      const edgeChain = [];
      const fromChain = [];
      let cur = goalId;
      while (cur !== startId && prevNode[cur] !== -1) {
        edgeChain.push(prevEdge[cur]);
        fromChain.push(prevNode[cur]);
        cur = prevNode[cur];
      }
      edgeChain.reverse();
      fromChain.reverse();
      // Trim off-road building/place/sport centroid spurs so cars start/stop at the curb and
      // walking/cycling citizens step out onto the roadside/footpath instead of walking across roofs.
      let startEdgeIdx = 0;
      let endEdgeIdx = edgeChain.length;
      if ((safeMode === 'car' || safeMode === 'post') && edgeChain.length >= 1) {
        const sKind = nodes[startId] && nodes[startId].kind;
        if (sKind !== 'road' && sKind !== 'feeder' && edgeChain.length >= 2) {
          startEdgeIdx = 1;
        }
        const gKind = nodes[goalId] && nodes[goalId].kind;
        if (gKind !== 'road' && gKind !== 'feeder' && endEdgeIdx - startEdgeIdx >= 2) {
          endEdgeIdx -= 1;
        }
      } else if ((safeMode === 'walk' || safeMode === 'bike') && edgeChain.length >= 1) {
        const sKind = nodes[startId] && nodes[startId].kind;
        const e0 = edgeChain[0];
        if ((sKind === 'building' || (e0 && e0.isAnchorSpur && e0.distM > 14)) && edgeChain.length >= 2) {
          startEdgeIdx = 1;
        }
        const gKind = nodes[goalId] && nodes[goalId].kind;
        const eLast = edgeChain[endEdgeIdx - 1];
        if (gKind === 'building' || (eLast && eLast.isAnchorSpur && eLast.distM > 14)) {
          if (endEdgeIdx - startEdgeIdx >= 2) {
            endEdgeIdx -= 1;
          } else if (endEdgeIdx - startEdgeIdx === 1 && eLast && eLast.isAnchorSpur && eLast.distM > 14) {
            // Single remaining edge is a long off-network spur across buildings: dwell at the curb endpoint
            const curbNode = nodes[fromChain[startEdgeIdx]];
            if (curbNode && (curbNode.kind === 'road' || curbNode.kind === 'feeder' || curbNode.kind === 'footpath')) {
              endEdgeIdx = startEdgeIdx;
            }
          }
        }
      }
      pts = [];
      const sideList = [];
      if (startEdgeIdx >= endEdgeIdx) {
        const curbIdx = startEdgeIdx < fromChain.length ? fromChain[startEdgeIdx] : startId;
        const cn = nodes[curbIdx] || nodes[startId];
        pts.push([cn.u, cn.v, cn.flag, cn.d16], [cn.u + 0.00012, cn.v + 0.00008, cn.flag, cn.d16]);
        sideList.push(0, 0);
      }
      for (let i = startEdgeIdx; i < endEdgeIdx; i++) {
        const edge = edgeChain[i];
        const ePts = edge.pts;
        const nFrom = nodes[fromChain[i]];
        const nTo = nodes[edge.to];
        const fromRoadLike = nFrom && (nFrom.kind === 'road' || nFrom.kind === 'feeder' || nFrom.kind === 'junction');
        const toRoadLike = nTo && (nTo.kind === 'road' || nTo.kind === 'feeder' || nTo.kind === 'junction');
        const isRoadOrFeeder = Boolean(
          fromRoadLike && toRoadLike && (nFrom.kind !== 'junction' || nTo.kind !== 'junction')
        );
        // Forward directional road lane -> right-hand outer sidewalk (+1)
        // Reverse sidewalk along directional road lane -> left-hand outer sidewalk (-1)
        // Footpaths / crosswalks / spurs -> 0 (walk on center of footpath)
        const roadSide = isRoadOrFeeder
          ? ((edge.modes & MODE_BITS.car) !== 0 ? 1 : -1)
          : 0;
        const startIdx = (i === startEdgeIdx) ? 0 : 1;
        for (let k = startIdx; k < ePts.length; k++) {
          pts.push(ePts[k]);
          sideList.push(roadSide);
        }
      }
      ptRoadSideArr = Int8Array.from(sideList);
    } else {
      // Defensive direct fallback (should not trigger given single-component guarantee)
      pts = [
        [startA.u, startA.v, 0, startA.d16],
        [goalA.u, goalA.v, 0, goalA.d16],
      ];
      ptRoadSideArr = new Int8Array(2);
    }

    const segCumMeters = buildSegCumMeters(pts);
    const totalMeters = segCumMeters.length > 0 ? segCumMeters[segCumMeters.length - 1] : 0;
    const route = {
      pts,
      ptRoadSide: ptRoadSideArr,
      totalMeters,
      segCumMeters,
      mode: safeMode,
      fromId: startA.id,
      toId: goalA.id,
    };

    if (routeCache.size >= ROUTE_CACHE_LIMIT) {
      const oldestKey = routeCache.keys().next().value;
      if (oldestKey !== undefined) routeCache.delete(oldestKey);
    }
    routeCache.set(cacheKey, route);
    return route;
  }

  return {
    resolveAnchor,
    findRoute,
    evalRouteAtFrac,
    getStats() {
      return {
        nodeCount: nodes.length,
        edgeCount,
        poiCount,
        placeCount,
        cacheSize: routeCache.size,
      };
    },
  };
}
