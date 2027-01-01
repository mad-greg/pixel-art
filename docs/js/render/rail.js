/**
 * The trains on the lake line: S8 DPZ Plus (Re 450 push-pull loco + double-deckers),
 * S24 Stadler KISS (RABe 511), and IC3 (Pininfarina Re 460 "Lok 2000" + IC coaches).
 *
 * Each vehicle is a solid model in metres (solid.js), painted once per heading and light and kept.
 * Gangways, open doors, lamps and their beams are drawn live.
 */

import { LIGHT, beam, block, blit, frameOf, indexOf, level, loft, makeStage, onGround, part, plan } from './solid.js?v=33.13';

const HEADINGS = 256;
const HALF = 9.05;                                                     // a vehicle is 18.1 m long
const W = 1.42;
const SBB_RED = [220, 30, 34];
const SBB_WHITE = [242, 245, 248];
const SBB_BLUE = [24, 88, 178];
const SBB_ROOF = [190, 198, 208];
const SBB_BAND = [28, 33, 42];
const SBB_YELLOW = [246, 202, 28];
const DARK = [46, 50, 60];
const PANES = { day: [46, 68, 92], sunset: [168, 124, 96], night: [255, 216, 134] };
const SCREEN = { day: [26, 34, 48], sunset: [78, 60, 70], night: [52, 66, 94] };

function outlineStd(HALF_, W_, z, inset, cab, H, leanScale = 1.5, rCab = 0.44) {
  const lean = z < 1.65 ? 0.06 * (z < 0.8 ? 1 : 0) : Math.min(2.2, (z - 1.65) * (leanScale / (H - 1.85)));
  const l1 = HALF_ - (cab === 1 ? lean : 0);
  const l0 = -HALF_ + (cab === -1 ? lean : 0);
  const f = plan(l0, l1, W_ - inset, cab === 1 ? rCab : 0.05);
  const b = plan(l0, l1, W_ - inset, cab === -1 ? rCab : 0.05);
  return level([...f.slice(0, 8), ...b.slice(8)], z);
}

function bogies(st, W_ = W, cs = [-6.0, 6.0]) {
  for (const s of [-1, 1]) {
    if (st.near([0, s, 0]) <= 0.02) continue;
    for (const c of cs) {
      for (const l of [c - 1.15, c + 1.15]) {
        st.face(Array.from({ length: 14 }, (_, i) => {
          const a = (i / 14) * 6.2832;
          return [l + Math.cos(a) * 0.44, s * (W_ - 0.16), 0.46 + Math.sin(a) * 0.44];
        }), [0, s, 0], [64, 68, 78]);
      }
      st.face([[c - 1.55, s * (W_ - 0.11), 0.36], [c + 1.55, s * (W_ - 0.11), 0.36], [c + 1.25, s * (W_ - 0.11), 0.68], [c - 1.25, s * (W_ - 0.11), 0.68]], [0, s, 0], [50, 54, 64]);
    }
  }
}

function panto(st, l, H) {
  const steel = [148, 158, 174];
  block(st, l - 0.72, l + 0.72, -0.52, 0.52, H, H + 0.11, [128, 138, 154]);
  for (const y of [-0.30, 0.30]) st.line([[l - 0.58, y, H + 0.10], [l + 0.68, y * 0.58, H + 0.64]], steel, 0.095);
  for (const y of [-0.18, 0.18]) st.line([[l + 0.68, y, H + 0.64], [l - 0.32, y * 2.4, H + 1.18]], steel, 0.075);
  st.line([[l - 0.32, -0.88, H + 1.10], [l - 0.32, -0.60, H + 1.20], [l - 0.32, 0.60, H + 1.20], [l - 0.32, 0.88, H + 1.10]], [96, 106, 122], 0.10);
}

function sbbCross(st, x, y, z, sideY, sz = 0.24) {
  const n = [0, sideY, 0];
  st.plain([[x - sz, y, z - sz * 0.3], [x + sz, y, z - sz * 0.3], [x + sz, y, z + sz * 0.3], [x - sz, y, z + sz * 0.3]], n, 'rgb(248,250,252)');
  st.plain([[x - sz * 0.3, y, z - sz], [x + sz * 0.3, y, z - sz], [x + sz * 0.3, y, z + sz], [x - sz * 0.3, y, z + sz]], n, 'rgb(248,250,252)');
}

function paintRe450(st, cab) {
  const H = 4.02, dir = cab === -1 ? -1 : 1, m = (l) => l * dir;
  const ring = (z, inset) => {
    const lean = z < 1.7 ? (z < 0.8 ? 0.14 : 0) : Math.min(1.65, (z - 1.7) * 0.72);
    const f = plan(-HALF, HALF - lean, W - inset, 0.24);
    const b = plan(-HALF, HALF - lean, W - inset, 0.06);
    return level([...f.slice(0, 8), ...b.slice(8)], z).map((p) => [m(p[0]), p[1], p[2]]);
  };
  const zs = [0.72, 0.94, 1.45, 2.02, 3.12, 3.52, H];
  const rings = zs.map((z, i) => ring(z, i === 0 ? 0.12 : i === zs.length - 1 ? 0.36 : i === zs.length - 2 ? 0.06 : 0));
  st.shade([ring(H, 0.36), ring(3.1, 0)], ring(0, 0.1), true);
  block(st, -HALF + 1.2, HALF - 1.2, -W + 0.28, W - 0.28, 0.30, 0.76, DARK);
  bogies(st, W, [-5.6, 5.6]);
  const layers = ['sill', 'blue', 'blue', 'blue', 'blue', 'roof'];
  loft(st, rings, (i, side) => {
    if (layers[i] === 'roof') return [124, 132, 142];
    if (layers[i] === 'sill') return [58, 64, 74];
    const isCab = (dir === 1 && (side === 'front' || side === 'fr' || side === 'fl')) || (dir === -1 && (side === 'rear' || side === 'rr' || side === 'rl'));
    const isBack = (dir === 1 && side === 'rear') || (dir === -1 && side === 'front');
    if (isCab) return SBB_RED;
    if (isBack) return [54, 60, 72];
    return SBB_BLUE;
  }, [118, 126, 138]);
  const fx = m(HALF), lamps = st.mode === 'night' ? 'rgb(252,250,236)' : 'rgb(248,246,232)';
  st.glass([[fx - m(0.22), -1.10, 2.12], [fx - m(0.22), 1.10, 2.12], [fx - m(1.05), 0.96, 3.10], [fx - m(1.05), -0.96, 3.10]], [dir * 0.85, 0, 0.52], SCREEN[st.mode]);
  for (const y of [-0.90, 0.90]) st.plain([[fx + m(0.01), y - 0.16, 1.24], [fx + m(0.01), y + 0.16, 1.24], [fx + m(0.01), y + 0.16, 1.48], [fx + m(0.01), y - 0.16, 1.48]], [dir, 0, 0], dir === 1 ? lamps : 'rgb(184,30,32)');
  st.plain([[fx - m(1.02), -0.14, 3.22], [fx - m(1.02), 0.14, 3.22], [fx - m(1.12), 0.14, 3.42], [fx - m(1.12), -0.14, 3.42]], [dir * 0.9, 0, 0.4], dir === 1 ? lamps : 'rgb(184,30,32)');
  st.plain([[fx + m(0.02), -0.62, 0.96], [fx + m(0.02), 0.62, 0.96], [fx + m(0.02), 0.62, 1.12], [fx + m(0.02), -0.62, 1.12]], [dir, 0, 0], 'rgb(236,240,244)');
  for (const y of [-1, 1]) {
    if (st.near([0, y, 0]) <= 0.01) continue;
    const n = [0, y, 0], q = (a, b, z0, z1, k = 0.012) => [[m(a), y * (W + k), z0], [m(b), y * (W + k), z0], [m(b), y * (W + k), z1], [m(a), y * (W + k), z1]];
    st.face(q(HALF - 3.6, HALF - 0.5, 0.95, 3.35), n, SBB_RED);
    st.glass(q(HALF - 2.35, HALF - 1.20, 2.15, 2.94, 0.02), n, SCREEN[st.mode]);
    st.face(q(-HALF + 0.3, HALF - 3.6, 1.48, 1.82), n, SBB_WHITE);
    sbbCross(st, m(-HALF + 2.8), y * (W + 0.018), 2.45, y, 0.30);
    for (let x = -7.2; x < 3.6; x += 1.45) st.line([[m(x), y * (W + 0.014), 2.15], [m(x), y * (W + 0.014), 3.22]], [14, 58, 128], 0.14);
  }
  block(st, -3.5, 3.0, -0.78, 0.78, H, H + 0.24, [82, 88, 98], [104, 112, 124]);
  const pl = m(-5.2);
  panto(st, pl, H);
  return { doors: [], doorTop: 0, roof: H, collector: [pl - 0.35, 0, H + 1.18] };
}

function paintDpzCoach(st, cab) {
  const H = 4.42, lit = PANES[st.mode], doors = [-4.7, 4.7];
  const zs = [0.72, 0.94, 1.18, 1.28, 2.02, 2.58, 3.40, 3.74, 3.96, H];
  const rings = zs.map((z, i) => outlineStd(HALF, W, z, i === 0 ? 0.10 : i === zs.length - 1 ? 0.42 : i === zs.length - 2 ? 0.04 : 0, cab, H));
  st.shade([rings[rings.length - 1], rings[5]], outlineStd(HALF, W, 0, 0.1, 0, H), true);
  block(st, -HALF + 1.3, HALF - 1.3, -W + 0.3, W - 0.3, 0.30, 0.74, DARK);
  bogies(st, W);
  const layers = ['sill', 'blue', 'white', 'band', 'white', 'band', 'white', 'red', 'roof'];
  const tones = { sill: [60, 66, 78], blue: SBB_BLUE, white: SBB_WHITE, band: SBB_BAND, red: SBB_RED, roof: SBB_ROOF };
  loft(st, rings, (i, side) => {
    if (layers[i] === 'roof') return SBB_ROOF;
    if (layers[i] === 'sill') return tones.sill;
    if (cab === 1 && ['front', 'fr', 'fl'].includes(side)) return SBB_RED;
    if (cab === -1 && ['rear', 'rr', 'rl'].includes(side)) return SBB_RED;
    if (side === 'front' || side === 'rear') return [54, 60, 72];
    return tones[layers[i]];
  }, SBB_ROOF);
  if (cab) {
    const dir = cab, lAt = (z) => { const o = outlineStd(HALF, W, z, 0, cab, H); return dir === 1 ? Math.max(...o.map((p) => p[0])) : Math.min(...o.map((p) => p[0])); };
    st.glass([[lAt(2.10) + 0.01 * dir, -1.10, 2.10], [lAt(2.10) + 0.01 * dir, 1.10, 2.10], [lAt(3.34) + 0.01 * dir, 0.98, 3.34], [lAt(3.34) + 0.01 * dir, -0.98, 3.34]], [dir * 0.85, 0, 0.5], SCREEN[st.mode]);
    const x = dir * (HALF + 0.01);
    for (const y of [-0.94, 0.94]) st.plain([[x, y - 0.17, 1.18], [x, y + 0.17, 1.18], [x, y + 0.17, 1.40], [x, y - 0.17, 1.40]], [dir, 0, 0], dir === 1 ? 'rgb(252,250,236)' : 'rgb(184,30,32)');
    st.plain([[x, -0.62, 0.98], [x, 0.62, 0.98], [x, 0.62, 1.10], [x, -0.62, 1.10]], [dir, 0, 0], 'rgb(232,236,240)');
  }
  const l0 = -HALF + (cab === -1 ? 2.8 : 0.6), l1 = HALF - (cab === 1 ? 2.8 : 0.6);
  for (const y of [-1, 1]) {
    if (st.near([0, y, 0]) <= 0.01) continue;
    const n = [0, y, 0];
    st.face([[-HALF + 0.4, y * (W + 0.014), 3.44], [HALF - 0.4, y * (W + 0.014), 3.44], [HALF - 0.4, y * (W + 0.014), 3.60], [-HALF + 0.4, y * (W + 0.014), 3.60]], n, SBB_YELLOW);
    for (let x = l0; x <= l1 - 1.3; x += 1.56) {
      if (doors.every((d) => Math.abs(x + 0.66 - d) > 1.1)) st.glass([[x, y * (W + 0.015), 1.32], [x + 1.32, y * (W + 0.015), 1.32], [x + 1.32, y * (W + 0.015), 1.98], [x, y * (W + 0.015), 1.98]], n, lit);
      st.glass([[x, y * (W + 0.015), 2.66], [x + 1.32, y * (W + 0.015), 2.66], [x + 1.32, y * (W + 0.015), 3.34], [x, y * (W + 0.015), 3.34]], n, lit);
    }
    for (const d of doors) {
      const q = [[d - 0.76, y * (W + 0.02), 0.92], [d + 0.76, y * (W + 0.02), 0.92], [d + 0.76, y * (W + 0.02), 2.50], [d - 0.76, y * (W + 0.02), 2.50]];
      st.face(q, n, SBB_RED);
      for (const [a, b] of [[0.10, 0.44], [0.56, 0.90]]) st.glass(part(q, a, b, 0.44, 0.90), n, lit);
      st.line([[d, y * (W + 0.03), 0.92], [d, y * (W + 0.03), 2.50]], [148, 22, 26], 0.035);
    }
    st.face([[-1.2, y * (W + 0.02), 0.94], [1.2, y * (W + 0.02), 0.94], [1.2, y * (W + 0.02), 1.18], [-1.2, y * (W + 0.02), 1.18]], n, SBB_BLUE);
  }
  for (const [a, b] of [[-6.2, -3.2], [3.0, 6.0]]) block(st, a, b, -0.74, 0.74, H, H + 0.22, [160, 168, 180], [202, 210, 218]);
  return { doors, doorTop: 2.5, roof: H, collector: null };
}

function paintKiss(st, cab) {
  const H = 4.46, lit = PANES[st.mode], dir = cab === -1 ? -1 : 1, m = (l) => (cab === -1 ? -l : l);
  const kissOutline = (z, inset) => {
    if (!cab) return level(plan(-HALF, HALF, W - inset, 0.05), z);
    const lean = z < 1.35 ? 0.14 : (z < 2.25 ? (z - 1.35) * 0.42 : (z < 3.4 ? 0.38 + (z - 2.25) * 1.45 : 2.05 + (z - 3.4) * 1.25));
    const f = plan(-HALF, HALF - lean, W - inset, 0.72, 4);
    const b = plan(-HALF, HALF - lean, W - inset, 0.05, 4);
    return level([...f.slice(0, 10), ...b.slice(10)], z).map((p) => [m(p[0]), p[1], p[2]]);
  };
  const zs = [0.68, 0.96, 1.26, 2.00, 2.54, 3.42, 3.84, 4.10, H];
  const rings = zs.map((z, i) => kissOutline(z, i === 0 ? 0.10 : i === zs.length - 1 ? 0.44 : i === zs.length - 2 ? 0.08 : 0));
  st.shade([kissOutline(H, 0.44), kissOutline(3.4, 0)], kissOutline(0, 0.1), true);
  block(st, -HALF + 1.4, HALF - 1.4, -W + 0.3, W - 0.3, 0.30, 0.74, DARK);
  bogies(st, W);
  const layers = ['sill', 'white', 'band', 'white', 'band', 'white', 'red', 'roof'];
  const tones = { sill: [54, 58, 68], white: SBB_WHITE, band: SBB_BAND, red: SBB_RED, roof: SBB_ROOF };
  loft(st, rings, (i, side) => {
    if (layers[i] === 'roof') return SBB_ROOF;
    if (layers[i] === 'sill') return tones.sill;
    const isCab = cab && ((dir === 1 && ['front', 'fr', 'fl'].includes(side)) || (dir === -1 && ['rear', 'rr', 'rl'].includes(side)));
    if (isCab) {
      if (i <= 1) return SBB_RED;
      if (i === 2 || i === 3) return [32, 36, 46];
      if (i === 4) return SCREEN[st.mode];
      return SBB_WHITE;
    }
    if (side === 'front' || side === 'rear') return [52, 58, 70];
    return tones[layers[i]];
  }, SBB_ROOF, 4);
  if (cab) {
    st.plain([[m(HALF - 1.65), -0.62, 3.30], [m(HALF - 1.65), 0.62, 3.30], [m(HALF - 1.82), 0.62, 3.52], [m(HALF - 1.82), -0.62, 3.52]], [dir * 0.85, 0, 0.5], 'rgb(255,176,36)');
    for (const y of [-0.90, 0.90]) st.plain([[m(HALF - 0.06), y - 0.16, 1.32], [m(HALF - 0.06), y + 0.16, 1.32], [m(HALF - 0.06), y + 0.16, 1.54], [m(HALF - 0.06), y - 0.16, 1.54]], [dir, 0, 0], dir === 1 ? 'rgb(254,252,238)' : 'rgb(184,30,32)');
    st.plain([[m(HALF - 1.98), -0.14, 3.58], [m(HALF - 1.98), 0.14, 3.58], [m(HALF - 2.08), 0.14, 3.74], [m(HALF - 2.08), -0.14, 3.74]], [dir * 0.8, 0, 0.6], dir === 1 ? 'rgb(254,252,238)' : 'rgb(184,30,32)');
  }
  const doors = cab ? [m(-4.8), m(3.6)] : [-4.7, 4.7];
  const xEnd = cab ? HALF - 3.6 : HALF - 0.6;
  for (const y of [-1, 1]) {
    if (st.near([0, y, 0]) <= 0.01) continue;
    const n = [0, y, 0];
    if (cab) {
      st.face([[m(4.8), y * (W + 0.015), 0.96], [m(8.0), y * (W + 0.015), 0.96], [m(7.1), y * (W + 0.015), 1.85], [m(5.7), y * (W + 0.015), 1.85]], n, SBB_RED);
      sbbCross(st, m(6.1), y * (W + 0.02), 2.50, y, 0.24);
    }
    st.face([[-HALF + 0.3, y * (W + 0.014), 3.46], [HALF - 0.3, y * (W + 0.014), 3.46], [HALF - 0.3, y * (W + 0.014), 3.62], [-HALF + 0.3, y * (W + 0.014), 3.62]], n, SBB_YELLOW);
    for (let x = -8.2; x <= xEnd - 1.2; x += 1.48) {
      const mx = m(x), mx1 = m(x + 1.28), xa = Math.min(mx, mx1), xb = Math.max(mx, mx1);
      if (doors.every((d) => Math.abs((xa + xb) / 2 - d) > 1.1)) st.glass([[xa, y * (W + 0.016), 1.28], [xb, y * (W + 0.016), 1.28], [xb, y * (W + 0.016), 1.98], [xa, y * (W + 0.016), 1.98]], n, lit);
      st.glass([[xa, y * (W + 0.016), 2.58], [xb, y * (W + 0.016), 2.58], [xb, y * (W + 0.016), 3.36], [xa, y * (W + 0.016), 3.36]], n, lit);
    }
    for (const d of doors) {
      const q = [[d - 0.78, y * (W + 0.022), 0.90], [d + 0.78, y * (W + 0.022), 0.90], [d + 0.78, y * (W + 0.022), 2.54], [d - 0.78, y * (W + 0.022), 2.54]];
      st.face(q, n, SBB_RED);
      for (const [a, b] of [[0.10, 0.44], [0.56, 0.90]]) st.glass(part(q, a, b, 0.42, 0.90), n, lit);
      st.line([[d, y * (W + 0.03), 0.90], [d, y * (W + 0.03), 2.54]], [148, 22, 26], 0.035);
    }
  }
  block(st, -6.2, -2.6, -0.82, 0.82, H, H + 0.20, [160, 168, 178], SBB_ROOF);
  const collector = cab === 1;
  if (collector) panto(st, -0.8, H);
  return { doors, doorTop: 2.54, roof: H, collector: collector ? [-1.15, 0, H + 1.18] : null };
}

function paintRe460(st, cab) {
  const H = 4.02, dir = cab === -1 ? -1 : 1, m = (l) => l * dir;
  const ring = (z, inset) => {
    const lean = z < 1.55 ? 0.12 * (z < 0.8 ? 1 : 0) : Math.min(2.35, (z - 1.55) * 0.96);
    const l1 = HALF - lean, l0 = -HALF + (z > 1.8 ? (z - 1.8) * 0.3 : 0);
    const f = plan(l0, l1, W - inset, 0.62, 4);
    const b = plan(l0, l1, W - inset, 0.18, 4);
    return level([...f.slice(0, 10), ...b.slice(10)], z).map((p) => [m(p[0]), p[1], p[2]]);
  };
  const zs = [0.68, 0.96, 1.48, 2.02, 3.06, 3.48, H];
  const rings = zs.map((z, i) => ring(z, i === 0 ? 0.12 : i === zs.length - 1 ? 0.38 : i === zs.length - 2 ? 0.08 : 0));
  st.shade([ring(H, 0.38), ring(3.0, 0)], ring(0, 0.1), true);
  block(st, -HALF + 1.3, HALF - 1.4, -W + 0.28, W - 0.28, 0.28, 0.72, DARK);
  bogies(st, W, [-5.8, 5.8]);
  loft(st, rings, (i, side) => {
    if (i === 0) return [56, 62, 72];
    if (i === 5) return [150, 158, 168];
    const isCab = (dir === 1 && ['front', 'fr', 'fl'].includes(side)) || (dir === -1 && ['rear', 'rr', 'rl'].includes(side));
    if (isCab) return i === 1 ? [72, 78, 90] : (i === 3 ? [24, 28, 36] : SBB_RED);
    return SBB_RED;
  }, [158, 166, 176], 4);
  const fx = m(HALF);
  st.glass([[fx - m(0.45), -1.06, 2.04], [fx - m(0.45), 1.06, 2.04], [fx - m(1.42), 0.90, 3.04], [fx - m(1.42), -0.90, 3.04]], [dir * 0.76, 0, 0.65], SCREEN[st.mode]);
  for (const y of [-0.90, 0.90]) st.plain([[fx - m(0.02), y - 0.17, 1.24], [fx - m(0.02), y + 0.17, 1.24], [fx - m(0.02), y + 0.17, 1.44], [fx - m(0.02), y - 0.17, 1.44]], [dir, 0, 0], dir === 1 ? 'rgb(254,252,238)' : 'rgb(184,30,32)');
  st.plain([[fx - m(1.50), -0.15, 3.22], [fx - m(1.50), 0.15, 3.22], [fx - m(1.62), 0.15, 3.38], [fx - m(1.62), -0.15, 3.38]], [dir * 0.8, 0, 0.6], dir === 1 ? 'rgb(254,252,238)' : 'rgb(184,30,32)');
  for (const y of [-1, 1]) {
    if (st.near([0, y, 0]) <= 0.01) continue;
    const n = [0, y, 0];
    st.face([[-2.6, y * (W + 0.015), 1.62], [2.8, y * (W + 0.015), 1.62], [2.8, y * (W + 0.015), 2.12], [-2.6, y * (W + 0.015), 2.12]], n, SBB_WHITE);
    sbbCross(st, m(-3.5), y * (W + 0.018), 1.88, y, 0.28);
    for (let z = 2.48; z <= 3.16; z += 0.22) st.line([[-5.6, y * (W + 0.012), z], [4.4, y * (W + 0.012), z]], [142, 22, 26], 0.09);
    const x0 = m(HALF - 3.3), x1 = m(HALF - 1.6), x2 = m(HALF - 1.9);
    st.glass([[x0, y * (W + 0.018), 2.02], [x1, y * (W + 0.018), 2.02], [x2, y * (W + 0.018), 2.98], [x0, y * (W + 0.018), 2.98]], n, SCREEN[st.mode]);
  }
  block(st, -3.6, 3.2, -0.78, 0.78, H, H + 0.18, [118, 126, 138], [160, 168, 178]);
  const pl = m(-5.6);
  panto(st, pl, H);
  st.line([[m(4.8), -0.44, H + 0.08], [m(6.4), -0.44, H + 0.12], [m(6.4), 0.44, H + 0.12], [m(4.8), 0.44, H + 0.08]], [74, 80, 92], 0.08);
  return { doors: [], doorTop: 0, roof: H, collector: [pl - 0.35, 0, H + 1.18] };
}

function paintIcCoach(st, cab) {
  const H = 3.92, lit = PANES[st.mode];
  const doors = [cab === -1 ? -5.4 : -7.7, cab === 1 ? 5.4 : 7.7];
  const zs = [0.72, 0.96, 1.56, 2.74, 3.22, 3.44, H];
  const rings = zs.map((z, i) => outlineStd(HALF, W, z, i === 0 ? 0.10 : i === zs.length - 1 ? 0.40 : i === zs.length - 2 ? 0.04 : 0, cab, H));
  st.shade([rings[rings.length - 1], rings[4]], outlineStd(HALF, W, 0, 0.1, 0, H), true);
  block(st, -HALF + 1.4, HALF - 1.4, -W + 0.3, W - 0.3, 0.30, 0.74, DARK);
  bogies(st, W);
  const layers = ['sill', 'white', 'band', 'white', 'red', 'roof'];
  const tones = { sill: [58, 64, 74], white: SBB_WHITE, band: SBB_BAND, red: SBB_RED, roof: SBB_ROOF };
  loft(st, rings, (i, side) => {
    if (layers[i] === 'roof') return SBB_ROOF;
    if (layers[i] === 'sill') return tones.sill;
    if (cab === 1 && ['front', 'fr', 'fl'].includes(side)) return SBB_RED;
    if (cab === -1 && ['rear', 'rr', 'rl'].includes(side)) return SBB_RED;
    if (side === 'front' || side === 'rear') return [54, 60, 72];
    return tones[layers[i]];
  }, SBB_ROOF);
  if (cab) {
    const dir = cab, lAt = (z) => { const o = outlineStd(HALF, W, z, 0, cab, H); return dir === 1 ? Math.max(...o.map((p) => p[0])) : Math.min(...o.map((p) => p[0])); };
    st.glass([[lAt(2.02) + 0.01 * dir, -1.08, 2.02], [lAt(2.02) + 0.01 * dir, 1.08, 2.02], [lAt(3.12) + 0.01 * dir, 0.96, 3.12], [lAt(3.12) + 0.01 * dir, -0.96, 3.12]], [dir * 0.85, 0, 0.5], SCREEN[st.mode]);
    const x = dir * (HALF + 0.01);
    for (const y of [-0.94, 0.94]) st.plain([[x, y - 0.17, 1.18], [x, y + 0.17, 1.18], [x, y + 0.17, 1.40], [x, y - 0.17, 1.40]], [dir, 0, 0], dir === 1 ? 'rgb(252,250,236)' : 'rgb(184,30,32)');
  }
  for (const y of [-1, 1]) {
    if (st.near([0, y, 0]) <= 0.01) continue;
    const n = [0, y, 0];
    st.face([[-HALF + 0.4, y * (W + 0.015), 2.86], [HALF - 0.4, y * (W + 0.015), 2.86], [HALF - 0.4, y * (W + 0.015), 3.04], [-HALF + 0.4, y * (W + 0.015), 3.04]], n, SBB_YELLOW);
    for (let x = -6.2; x <= 5.0; x += 1.68) {
      if (doors.some((d) => Math.abs(x + 0.73 - d) < 1.0)) continue;
      st.glass([[x, y * (W + 0.016), 1.66], [x + 1.46, y * (W + 0.016), 1.66], [x + 1.46, y * (W + 0.016), 2.66], [x, y * (W + 0.016), 2.66]], n, lit);
      st.plain([[x + 0.25, y * (W + 0.02), 1.72], [x + 0.50, y * (W + 0.02), 1.72], [x + 0.50, y * (W + 0.02), 2.02], [x + 0.25, y * (W + 0.02), 2.02]], n, 'rgb(198,204,212)');
      st.plain([[x + 0.96, y * (W + 0.02), 1.72], [x + 1.21, y * (W + 0.02), 1.72], [x + 1.21, y * (W + 0.02), 2.02], [x + 0.96, y * (W + 0.02), 2.02]], n, 'rgb(198,204,212)');
    }
    for (const d of doors) {
      const q = [[d - 0.72, y * (W + 0.022), 0.96], [d + 0.72, y * (W + 0.022), 0.96], [d + 0.72, y * (W + 0.022), 2.98], [d - 0.72, y * (W + 0.022), 2.98]];
      st.face(q, n, SBB_RED);
      for (const [a, b] of [[0.10, 0.44], [0.56, 0.90]]) st.glass(part(q, a, b, 0.46, 0.88), n, lit);
      st.line([[d, y * (W + 0.03), 0.96], [d, y * (W + 0.03), 2.98]], [148, 22, 26], 0.035);
    }
  }
  for (const [a, b] of [[-5.6, -2.6], [2.4, 5.4]]) block(st, a, b, -0.74, 0.74, H, H + 0.20, [160, 168, 178], SBB_ROOF);
  return { doors, doorTop: 2.92, roof: H, collector: null };
}

function paint(st, kind, cab) {
  if (kind === 're450') return paintRe450(st, cab);
  if (kind === 'dpz' || kind === 'double') return paintDpzCoach(st, cab);
  if (kind === 'kiss') return paintKiss(st, cab);
  if (kind === 'loco') return paintRe460(st, cab);
  return paintIcCoach(st, cab);
}

const kept = new Map();
export function carriage(kind, cab, index, mode) {
  const key = `${kind}:${cab}:${index}:${mode}`;
  let s = kept.get(key);
  if (s) return s;
  const st = makeStage({ reach: HALF + 2, height: 6.2 }, (index / HEADINGS) * Math.PI * 2, mode);
  const info = paint(st, kind, cab);
  s = Object.assign(st.done(), info);
  if (kept.size > 420) kept.delete(kept.keys().next().value);
  kept.set(key, s);
  return s;
}

function spot(g, p, r, rgb, a = 1) {
  g.fillStyle = `rgba(${rgb},${a})`;
  g.beginPath();
  g.arc(p[0], p[1], Math.max(0.6, r), 0, 6.2832);
  g.fill();
}

const fill = (g, pts, css) => { g.fillStyle = css; g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.closePath(); g.fill(); };
const colour = (rgb, mode, d) => `rgb(${rgb.map((v, i) => Math.min(255, Math.round(v * (LIGHT[mode].amb[i] + LIGHT[mode].sun[i] * d)))).join(',')})`;

function place(cam, rear, front, wScale) {
  const [gx, gy] = onGround(front.wx - rear.wx, front.wy - rear.wy);
  const index = indexOf(gx, gy, HEADINGS);
  return { index, f: frameOf(cam, (rear.wx + front.wx) / 2, (rear.wy + front.wy) / 2, index, wScale, 1, HEADINGS) };
}

/**
 * One vehicle of a train between two points of the track. `variant`: 0 first, 1 middle, 2 last.
 */
export function drawCarriage(g, cam, rear, front, kind, variant, wScale, mode, nextRear, nextFront, tSec = 0, dwelling = false, progress = 0) {
  const { f, index } = place(cam, rear, front, wScale);
  const reach = 14 * f.k + 20;
  if (f.ox < -reach || f.ox > cam.width + reach || f.oy < -reach || f.oy > cam.height + reach) return;
  const cab = variant === 0 ? 1 : (variant === 2 ? -1 : 0);
  const stock = kind === 'sbb_dpz' ? (variant === 0 ? 're450' : 'dpz') : (kind === 'sbb_kiss' ? 'kiss' : (variant === 0 ? 'loco' : 'coach'));
  const s = carriage(stock, cab, index, mode);
  const night = mode === 'night'; const dusk = night || mode === 'sunset';

  if (dusk && variant === 0) beam(g, f, HALF, 14, 1.5, '255,242,196', night ? 0.34 : 0.15);
  if (dusk && variant === 2) beam(g, f, -HALF, -3.6, 1.5, '255,44,38', night ? 0.30 : 0.15);

  if (nextRear && nextFront) {
    const o = place(cam, nextRear, nextFront, wScale).f;
    const ahead = Math.hypot(rear.wx - nextFront.wx, rear.wy - nextFront.wy) > Math.hypot(front.wx - nextRear.wx, front.wy - nextRear.wy);
    const a = ahead ? HALF - 0.05 : -HALF + 0.05; const y = (f.c >= 0 ? 1 : -1) * 0.98; const top = s.roof - 0.55;
    fill(g, [f.at(a, y, 0.8), o.at(-a, y, 0.8), o.at(-a, y, top), f.at(a, y, top)], colour([52, 57, 68], mode, 0.4));
    fill(g, [f.at(a, -y, top), o.at(-a, -y, top), o.at(-a, y, top), f.at(a, y, top)], colour([96, 104, 118], mode, 0.7));
  }

  blit(g, s, f);

  const side = f.c >= 0 ? 1 : -1;
  if (dwelling && progress >= 0 && s.doors.length) {
    const open = progress >= 0.12 && progress <= 0.78; const closing = progress > 0.62;
    for (const d of s.doors) {
      if (open) {
        fill(g, [f.at(d - 0.62, side * 1.45, 0.94), f.at(d + 0.62, side * 1.45, 0.94), f.at(d + 0.62, side * 1.45, s.doorTop - 0.06), f.at(d - 0.62, side * 1.45, s.doorTop - 0.06)], mode === 'day' ? 'rgb(236,228,204)' : 'rgb(255,232,168)');
        if (dusk) fill(g, [f.at(d - 0.7, side * 1.5), f.at(d + 0.7, side * 1.5), f.at(d + 1.0, side * 2.9), f.at(d - 1.0, side * 2.9)], `rgba(255,222,140,${night ? 0.28 : 0.14})`);
      }
      if (!closing || Math.floor(tSec * 8) % 2 === 0) { const p = f.at(d, side * 1.46, s.doorTop + 0.16); if (dusk) spot(g, p, 0.34 * f.k, '255,204,60', 0.34); spot(g, p, 0.10 * f.k, '255,206,64'); }
    }
  }
  if (variant === 0 && f.s > 0.04) for (const p of [f.at(HALF, -0.94, 1.29), f.at(HALF, 0.94, 1.29), f.at(HALF - 1.4, 0, s.roof - 0.5)]) { if (dusk) spot(g, p, 0.46 * f.k, '255,246,212', 0.26); spot(g, p, 0.16 * f.k, '255,253,240'); }
  if (variant === 2 && f.s < -0.04) for (const y of [-0.94, 0.94]) { const p = f.at(-HALF, y, 1.29); if (dusk) spot(g, p, 0.44 * f.k, '255,44,38', 0.3); spot(g, p, 0.13 * f.k, '255,60,52'); }
  if (s.collector && !dwelling) {
    const slot = Math.floor(tSec * 14); const h = Math.sin(slot * 127.1 + index * 31.7) * 43758.5453;
    if (h - Math.floor(h) > (night ? 0.95 : 0.985)) { const p = f.at(...s.collector); spot(g, p, 0.7 * f.k, '130,226,255', 0.35); spot(g, p, 0.16 * f.k, '244,254,255'); }
  }
}
