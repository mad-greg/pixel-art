/**
 * People of the two lake scenes, in metres and with hands that hold something: passengers of 1835 in top hats and bonnets, boatmen, sailors, and the two
 * scientists of the lake station at their work. `x, y` are the feet (or the seat) on the canvas, `k` canvas points per metre.
 */
import { shadeHex } from './vehicles.js?v=33.12';
import { place } from './stamps.js?v=33.12';

const pick = (l, n) => l[((n % l.length) + l.length) % l.length];
const COATS = ['#2f3b57', '#3d3a38', '#4a5a3c', '#5a3a2e', '#6b2f38', '#33505a', '#54436a', '#7a6446'], LEGS = ['#d8ccb0', '#8d8674', '#5c5a5e', '#b8a98c', '#403d42'], HATS = ['#26242a', '#26242a', '#3a332e', '#7c7a78', '#d6c8a8'];
const GOWNS = ['#a8434a', '#3f6c94', '#c98a3c', '#5c7f56', '#7d5a94', '#b86a80', '#c9bfa6', '#48707a'], SHAWLS = ['#f0e6d0', '#c94f3f', '#e2c25a', '#dcd6e6', '#7fa7b5', '#e9d9c4'], BONNETS = ['#e9d6a6', '#f1ead8', '#c8a05c', '#dfe3ee'], RIBBONS = ['#c23a44', '#3f6fae', '#4f8a5b', '#8a4a86'];
const HAIR = ['#4a3426', '#2c2622', '#8a6238', '#6d6a68', '#b08a50'];

/** A passenger of 1835 for a number: a man in a tail coat, a woman in a wide skirt, a child. */
export function passenger(n) {
  const h = Math.imul(n + 17, 2654435761) >>> 0, a = h % 997, b = (h >>> 10) % 991, c = (h >>> 5) % 983, kind = a % 9 < 4 ? 'lady' : a % 9 < 8 ? 'man' : 'boy';
  if (kind === 'lady') return { id: `l${n}`, kind, coat: pick(GOWNS, b), shawl: b % 3 ? pick(SHAWLS, c) : null, hat: 'bonnet', hatCol: pick(BONNETS, c), ribbon: pick(RIBBONS, a + b), hair: pick(HAIR, a), tall: 0.95 };
  if (kind === 'boy') return { id: `b${n}`, kind: 'man', coat: pick(COATS, b), legs: pick(LEGS, c), hat: 'cap', hatCol: '#5a4636', hair: pick(HAIR, a), tall: 0.74 };
  return { id: `m${n}`, kind, coat: pick(COATS, b), tails: true, legs: pick(LEGS, c), vest: pick(['#d9b765', '#e8e2d2', '#9a4a44'], a), hat: 'top', hatCol: pick(HATS, a + c), hair: pick(HAIR, b), tall: 1 };
}
export const BOATMEN = ['#c9553f', '#2f5f86', '#4c6b43'].map((vest, i) => ({ id: `w${i}`, kind: 'man', coat: '#ece4d0', vest, legs: ['#4c4a50', '#5b4a3a', '#3d4654'][i], hat: 'straw', hatCol: '#e4c680', hair: HAIR[i], tall: 1.02 }));
export const CAPTAIN = { id: 'captain', kind: 'man', coat: '#22304f', tails: true, legs: '#e4dcc6', vest: '#e8e2d2', hat: 'top', hatCol: '#26242a', hair: '#8b8784', tall: 1.04 };
export const SAILOR = { id: 'sailor', kind: 'man', coat: '#4a6e94', legs: '#e0d8c4', hat: 'cap', hatCol: '#2a3550', hair: '#6a4a2c', tall: 1 };
/** The two of the lake station: rubber trousers, life vests; a cap or, when it is cold, a woollen hat; hoods in the rain. */
export const crew = (cold, wet) => [
  { id: `s0${+cold}${+wet}`, kind: 'crew', coat: wet ? '#e2b63a' : cold ? '#2d5f7c' : '#5f9fbf', legs: '#35506a', vest: '#e8622c', hat: wet ? 'hood' : cold ? 'wool' : 'cap', hatCol: wet ? '#e2b63a' : cold ? '#d9dfe6' : '#f0f0ea', hair: '#6a4526', tail: !wet, tall: 0.98 },
  { id: `s1${+cold}${+wet}`, kind: 'crew', coat: wet ? '#d2532f' : cold ? '#5a4a6e' : '#e6e2d6', legs: '#3b3f3a', vest: '#f0a52c', hat: wet ? 'hood' : cold ? 'wool' : 'sun', hatCol: wet ? '#d2532f' : cold ? '#b8443c' : '#c9b988', hair: '#2f2824', tall: 1.03 },
];
const MODERN = ['#d2574a', '#3f7fc0', '#efb13d', '#4e9b6a', '#e9e6de', '#5a4f8f', '#2f8f9b', '#d77fa0'];
export const onlooker = (n, cold) => ({ id: `o${n}${+cold}`, kind: 'crew', coat: pick(MODERN, n * 7 + (n >> 3)), legs: pick(['#39455c', '#c4b594', '#4d4a48', '#5f7892'], n >> 2), hat: n % 5 < 2 ? 'cap' : n % 5 === 2 ? 'sun' : 'none', hatCol: pick(['#f2efe6', '#30415f', '#b9433a', '#d8c48e'], n >> 4), hair: pick(HAIR, n >> 1), tail: n % 3 === 0, tall: n % 7 === 0 ? 0.72 : 0.94 + (n % 5) * 0.02 });

const SKIN_ = '#ecc29c', ROBES = ['#e8e4da', '#4f8fb8', '#d9705a', '#f0c04a', '#6aa583', '#8a76a8', '#dfe6ec', '#3f5f8a'], SUITS = ['#1d3f86', '#b3273a', '#22252d', '#0d7a74', '#6a3fa0', '#d9662c', '#2f6f3f'], CAPS = ['#ff7a2f', '#ffd23f', '#ff4f7b', '#f7f7f2', '#49c6e5'];
/** The colours of a swimmer for a number. */
export const swimColours = (n) => ({ suit: pick(SUITS, n * 5 + (n >> 2)), cap: pick(CAPS, n * 3 + (n >> 3)), robe: pick(ROBES, n * 3 + (n >> 1)) });
/** A swimmer on land: `wear` is 'robe' (a bathrobe or a large towel) or 'suit' (just out of the water, or in the boat with the cap on). */
export function bather(n, wear) {
  const q = swimColours(n), robe = wear === 'robe';
  return { id: `c${n}${robe ? 'r' : 's'}`, kind: 'crew', coat: robe ? q.robe : q.suit, arms: robe ? undefined : SKIN_, legs: SKIN_, boot: SKIN_, hat: robe ? 'none' : 'swim', hatCol: q.cap, hair: pick(HAIR, n >> 1), tail: robe && n % 3 === 0, tall: 0.92 + (n % 5) * 0.025 };
}
export const RESCUERS = [0, 1].map((i) => ({ id: `rescue${i}`, kind: 'crew', coat: '#c8322b', legs: '#2f3947', vest: '#f0a52c', hat: i ? 'none' : 'cap', hatCol: '#c8322b', hair: HAIR[i * 2], tail: !!i, tall: 1 }));
export const CLUB = [0, 1, 2, 3].map((i) => ({ id: `club${i}`, kind: 'crew', coat: '#1f5f8b', legs: ['#39455c', '#c4b594', '#4d4a48', '#39455c'][i], hat: i % 2 ? 'none' : 'cap', hatCol: '#f2efe6', hair: HAIR[(i * 3 + 1) % 5], tail: i === 1, tall: 0.96 + i * 0.02 }));

const dark = new Map();
const darker = (c, f) => { const key = `${c}|${f}`; let d = dark.get(key); if (!d) { if (dark.size > 600) dark.clear(); d = `rgb(${c.slice(4, -1).split(',').map((v) => Math.round(v * f)).join(',')})`; dark.set(key, d); } return d; };

/**
 * Paints somebody. `p`: face (-1 to the left, 1 to the right), sit, walk (phase of the step, or undefined), lean (0..1, towards where one looks), crouch
 * (0..1), hands: two points [metres to where one looks, metres up] or null for arms that hang.
 */
export function paintFigure(g, x, y, k, o, p, mode) {
  const s = k * (o.tall || 1), f = p.face < 0 ? -1 : 1, c = (h, m = 1) => (m === 1 ? shadeHex(h, 1, mode) : darker(shadeHex(h, 1, mode), m)), skin = c('#ecc29c'), lean = p.lean || 0, low = p.crouch || 0, sit = !!p.sit;
  const X = (a) => x + a * f * s, Y = (b) => y - b * s, S = (a) => x + a * s;                     // S: to the right whatever way one looks
  const line = (x0, y0, x1, y1, w, col) => { g.strokeStyle = col; g.lineWidth = w * s; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
  const cap = g.lineCap, join = g.lineJoin; g.lineCap = 'round'; g.lineJoin = 'round';
  const step = p.walk === undefined ? 0 : Math.sin(p.walk), rise = (sit ? 0 : Math.abs(step) * 0.04) - low * 0.34, hip = (sit ? 0.2 : 0.64) + rise, neck = hip + 0.52 - lean * 0.12, hx = 0.02, nx = hx + lean * 0.34;
  if (!p.bare) { g.fillStyle = mode === 'night' ? 'rgba(6,10,20,0.36)' : 'rgba(14,18,30,0.30)'; g.beginPath(); g.ellipse(x + 0.08 * s, y, 0.34 * s, 0.13 * s, 0, 0, 6.2832); g.fill(); }
  const coat = c(o.coat), shade = c(o.coat, 0.78);
  // the far arm
  const arm = (side, hand, col) => {
    const ax = X(nx) + side * 0.21 * s, ay = Y(neck - 0.1); let ex, ey, qx, qy;
    if (hand) { qx = X(hand[0]); qy = Y(hand[1]); const mx = (ax + qx) / 2, my = (ay + qy) / 2, l = Math.hypot(qx - ax, qy - ay), bend = Math.sqrt(Math.max(0.004, 0.34 ** 2 - (Math.min(0.66, l / s) / 2) ** 2)) * s * 0.75; ex = mx - f * bend * 0.3; ey = my + bend; } else { const w = side * f * step * 0.16; ex = ax + side * 0.05 * s; ey = ay + 0.24 * s; qx = ax + (side * 0.04 + w) * s; qy = ay + 0.46 * s; }
    g.strokeStyle = col; g.lineWidth = 0.15 * s; g.beginPath(); g.moveTo(ax, ay); g.lineTo(ex, ey); g.lineTo(qx, qy); g.stroke();
    g.fillStyle = skin; g.beginPath(); g.arc(qx, qy, 0.075 * s, 0, 6.2832); g.fill();
  };
  const hands = p.hands || [null, null];
  if (o.kind === 'lady') {
    arm(-f, hands[1], shade);
    // a wide skirt to the ground, or spread over the bench
    const hem = sit ? 0.33 : 0.36, foot = sit ? -0.16 : 0.02, front = sit ? 0.3 : 0.02 + step * 0.03;
    const skirt = (col, a, b) => { g.fillStyle = col; g.beginPath(); g.moveTo(S(a * 0.13), Y(hip + 0.12)); g.quadraticCurveTo(S(a * 0.3) + f * front * 0.3 * s, Y(hip * 0.7), S(a * hem) + f * front * s, Y(foot)); g.quadraticCurveTo(X(front), Y(foot - 0.07), S(b * hem) + f * front * s, Y(foot)); g.quadraticCurveTo(S(b * 0.3) + f * front * 0.3 * s, Y(hip * 0.7), S(b * 0.13), Y(hip + 0.12)); g.closePath(); g.fill(); };
    skirt(coat, -1, 1);
    g.save(); g.globalAlpha *= 0.55; g.fillStyle = shade; g.beginPath(); g.moveTo(S(0.03), Y(hip + 0.12)); g.quadraticCurveTo(S(0.22), Y(hip * 0.6), S(hem * 0.55) + f * front * s, Y(foot - 0.03)); g.lineTo(S(hem) + f * front * s, Y(foot)); g.quadraticCurveTo(S(0.3), Y(hip * 0.7), S(0.13), Y(hip + 0.12)); g.fill(); g.restore();
    line(X(hx), Y(hip + 0.1), X(nx), Y(neck - 0.1), 0.3, coat);
    if (o.shawl) { g.fillStyle = c(o.shawl); g.beginPath(); g.moveTo(X(nx) - 0.24 * s, Y(neck - 0.14)); g.quadraticCurveTo(X(nx), Y(neck + 0.12), X(nx) + 0.24 * s, Y(neck - 0.14)); g.lineTo(X(nx + 0.02), Y(hip + 0.13)); g.closePath(); g.fill(); g.strokeStyle = c(o.shawl, 0.8); g.lineWidth = 0.035 * s; g.beginPath(); g.moveTo(X(nx + 0.05), Y(neck - 0.02)); g.lineTo(X(nx + 0.02), Y(hip + 0.15)); g.stroke(); }
    arm(f, hands[0], o.shawl ? c(o.shawl, 0.9) : coat);
  } else {
    const legs = c(o.legs), legs2 = c(o.legs, 0.76), boot = c(o.boot || '#2d2a2c');
    if (sit) for (const [d, col] of [[0.07, legs2], [-0.07, legs]]) { g.strokeStyle = col; g.lineWidth = 0.19 * s; g.beginPath(); g.moveTo(X(hx) + d * s, Y(hip)); g.lineTo(X(0.36) + d * s, Y(hip + 0.02)); g.lineTo(X(0.38) + d * s, Y(-0.12)); g.stroke(); }
    else for (const [d, col, way] of [[0.09, legs2, -1], [-0.09, legs, 1]]) { const ft = way * step * 0.2; g.strokeStyle = col; g.lineWidth = 0.19 * s; g.beginPath(); g.moveTo(X(hx) + d * s, Y(hip)); g.lineTo(X(low * 0.3 + ft * 0.6) + d * s, Y(hip * 0.5 + low * 0.1)); g.lineTo(X(ft) + d * s, Y(0.09)); g.stroke(); line(X(ft) + d * s, Y(0.06), X(ft + 0.09) + d * s, Y(0.05), 0.13, boot); }
    arm(-f, hands[1], o.arms ? c(o.arms, 0.84) : shade);
    if (o.tails && !sit) { g.fillStyle = shade; g.beginPath(); g.moveTo(X(-0.02), Y(hip + 0.16)); g.lineTo(X(-0.26), Y(hip - 0.28)); g.lineTo(X(-0.04), Y(hip - 0.24)); g.closePath(); g.fill(); }
    line(X(hx) + 0.03 * s, Y(hip + 0.1), X(nx) + 0.03 * s, Y(neck - 0.13), 0.44, shade); line(X(hx) - 0.05 * s, Y(hip + 0.1), X(nx) - 0.05 * s, Y(neck - 0.12), 0.32, coat);
    if (o.vest) {
      const v = c(o.vest);
      if (o.kind === 'crew') { line(X(hx + 0.02), Y(hip + 0.17), X(nx + 0.02), Y(neck - 0.13), 0.36, v); line(X(hx + 0.02) - 0.15 * s, Y(hip + 0.27), X(hx + 0.02) + 0.15 * s, Y(hip + 0.27), 0.05, c('#e8ecee')); line(X(hx + 0.03), Y(hip + 0.06), X(nx + 0.03), Y(neck - 0.04), 0.035, c(o.vest, 0.6)); } else line(X(hx + 0.07), Y(hip + 0.08), X(nx + 0.07), Y(neck - 0.16), o.tails ? 0.13 : 0.3, v);
      if (o.tails) line(X(nx + 0.06), Y(neck - 0.04), X(nx + 0.08), Y(neck - 0.12), 0.09, c('#f4f0e6'));      // a white neckcloth
    }
    arm(f, hands[0], c(o.arms || o.coat, 0.93));
  }
  // head and hat
  const qx = X(nx + 0.02 + lean * 0.06), qy = Y(neck + 0.16 - lean * 0.05), r = 0.185 * s;
  if (o.tail) line(qx - f * 0.12 * s, qy - 0.04 * s, qx - f * 0.24 * s, qy + 0.13 * s, 0.11, c(o.hair));
  g.fillStyle = skin; g.beginPath(); g.arc(qx, qy, r, 0, 6.2832); g.fill();
  g.fillStyle = c(o.hair); g.beginPath(); g.arc(qx, qy, r * 1.05, f > 0 ? 1.9 : 3.5, f > 0 ? 5.9 : 7.5); g.quadraticCurveTo(qx - f * 0.03 * s, qy - 0.05 * s, qx - f * r * 0.35, qy + r * 0.98); g.closePath(); g.fill();
  const hat = o.hatCol ? c(o.hatCol) : null, hat2 = o.hatCol ? c(o.hatCol, 0.76) : null, t = lean * 0.5 * f;
  g.save(); g.translate(qx, qy); g.rotate(t); const q = s;
  if (o.hat === 'top') {
    g.fillStyle = hat2; g.beginPath(); g.moveTo(-0.155 * q, -0.1 * q); g.lineTo(-0.175 * q, -0.43 * q); g.quadraticCurveTo(0, -0.47 * q, 0.175 * q, -0.43 * q); g.lineTo(0.155 * q, -0.1 * q); g.closePath(); g.fill();
    g.fillStyle = hat; g.beginPath(); g.moveTo(-0.155 * q, -0.1 * q); g.lineTo(-0.175 * q, -0.43 * q); g.lineTo(0.03 * q, -0.45 * q); g.lineTo(0.02 * q, -0.1 * q); g.closePath(); g.fill();
    g.fillStyle = hat2; g.beginPath(); g.ellipse(0, -0.1 * q, 0.27 * q, 0.065 * q, 0, 0, 6.2832); g.fill(); g.strokeStyle = shadeHex('#8d8a90', 1, mode); g.lineWidth = 0.03 * q; g.beginPath(); g.moveTo(-0.16 * q, -0.17 * q); g.lineTo(0.16 * q, -0.17 * q); g.stroke();
  } else if (o.hat === 'bonnet') {
    g.fillStyle = hat; g.beginPath(); g.ellipse(-f * 0.07 * q, -0.05 * q, 0.2 * q, 0.2 * q, 0, 0, 6.2832); g.fill();
    g.fillStyle = hat2; g.beginPath(); g.ellipse(f * 0.05 * q, -0.06 * q, 0.1 * q, 0.255 * q, f * 0.22, 0, 6.2832); g.fill();
    g.fillStyle = skin; g.beginPath(); g.ellipse(f * 0.085 * q, 0.0, 0.085 * q, 0.15 * q, f * 0.1, 0, 6.2832); g.fill();
    g.strokeStyle = shadeHex(o.ribbon, 1, mode); g.lineWidth = 0.05 * q; g.beginPath(); g.moveTo(-f * 0.02 * q, -0.25 * q); g.lineTo(-f * 0.02 * q, 0.1 * q); g.lineTo(f * 0.05 * q, 0.2 * q); g.stroke();
  } else if (o.hat === 'straw' || o.hat === 'sun') {
    g.fillStyle = hat2; g.beginPath(); g.ellipse(0, -0.07 * q, 0.33 * q, 0.09 * q, 0, 0, 6.2832); g.fill();
    g.fillStyle = hat; g.beginPath(); g.ellipse(-0.01 * q, -0.09 * q, 0.31 * q, 0.075 * q, 0, 0, 6.2832); g.fill(); g.beginPath(); g.arc(0, -0.11 * q, 0.165 * q, Math.PI, 0); g.closePath(); g.fill();
    g.strokeStyle = shadeHex(o.hat === 'sun' ? '#8b7d5a' : '#a4412f', 1, mode); g.lineWidth = 0.045 * q; g.beginPath(); g.moveTo(-0.16 * q, -0.13 * q); g.lineTo(0.16 * q, -0.13 * q); g.stroke();
  } else if (o.hat === 'cap') {
    g.fillStyle = hat; g.beginPath(); g.arc(0, -0.03 * q, 0.2 * q, Math.PI, 0); g.closePath(); g.fill(); g.strokeStyle = hat2; g.lineWidth = 0.06 * q; g.beginPath(); g.moveTo(0, -0.04 * q); g.lineTo(f * 0.29 * q, -0.03 * q); g.stroke();
  } else if (o.hat === 'swim') {                                         // a bathing cap
    g.fillStyle = hat; g.beginPath(); g.arc(-f * 0.01 * q, -0.015 * q, 0.198 * q, Math.PI * 0.97, Math.PI * 2.03); g.quadraticCurveTo(0, -0.05 * q, -0.198 * q, 0); g.closePath(); g.fill(); g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.ellipse(-0.06 * q, -0.13 * q, 0.06 * q, 0.03 * q, -0.5, 0, 6.2832); g.fill();
  } else if (o.hat === 'wool') {
    g.fillStyle = hat; g.beginPath(); g.arc(0, -0.04 * q, 0.205 * q, Math.PI, 0); g.closePath(); g.fill(); g.strokeStyle = hat2; g.lineWidth = 0.08 * q; g.beginPath(); g.moveTo(-0.18 * q, -0.05 * q); g.lineTo(0.18 * q, -0.05 * q); g.stroke(); g.fillStyle = hat2; g.beginPath(); g.arc(0, -0.26 * q, 0.07 * q, 0, 6.2832); g.fill();
  } else if (o.hat === 'hood') {
    g.fillStyle = hat; g.beginPath(); g.arc(-f * 0.02 * q, -0.01 * q, 0.225 * q, 0, 6.2832); g.fill(); g.fillStyle = skin; g.beginPath(); g.ellipse(f * 0.075 * q, 0.02 * q, 0.11 * q, 0.13 * q, 0, 0, 6.2832); g.fill();
  }
  g.restore();
  g.lineCap = cap; g.lineJoin = join;
}

/** Somebody who only stands, sits or walks: taken from the sheets of figures while small enough, else painted. */
export function drawFigure(g, x, y, k, o, p, mode) {
  // hands and backs move in small steps, so that every pose is painted once only
  const near = (v, by) => (v ? Math.round(v / by) * by : 0), hands = p.hands && p.hands.map((h) => h && h.map((v) => near(v, 0.07))), lean = near(p.lean, 0.06), crouch = near(p.crouch, 0.08);
  const step = p.walk === undefined ? -1 : ((Math.round((p.walk / 6.2832) * 8) % 8) + 8) % 8, key = `lake|${o.id}|${p.face < 0 ? 1 : 0}${p.sit ? 1 : 0}${p.bare ? 1 : 0}|${step}|${mode}${hands || lean || crouch ? `|${hands ? hands.map((h) => (h ? h.map((v) => Math.round(v * 100)).join() : '')).join('/') : ''}|${Math.round(lean * 100)}|${Math.round(crouch * 100)}` : ''}`;
  const pose = { ...p, walk: step < 0 ? undefined : (step / 8) * 6.2832 }; if (hands) pose.hands = hands; if (p.lean) pose.lean = lean; if (p.crouch) pose.crouch = crouch;
  if (place(g, key, x, y, k, (kk) => [1.15 * kk, 2.3 * kk, 1.15 * kk, 0.36 * kk], (q, kk) => paintFigure(q, 0, 0, kk, o, pose, mode))) return;
  paintFigure(g, x, y, k, o, p, mode);
}
