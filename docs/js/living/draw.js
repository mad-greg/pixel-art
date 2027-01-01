/**
 * Shared pixel-art drawing primitives for the Kilchberg v13.0 Living Layer.
 *
 * Hard guardrails:
 *   - Deterministic seeded rendering only (no wall-clock or unseeded RNG)
 *   - Pre-baked 64x64 pixel-buffer glow sprites (no per-frame radial gradients)
 *   - Pure vector/pixel geometry (all building signage is baked via pipeline/signage.py)
 */

import { facing, place } from '../render/stamps.js?v=33.12';

const GLOW_SPRITE_SIZE = 64;
const GLOW_CACHE_MAX = 32;
const glowSpriteCache = new Map();

const GLOW_COLOR_PRESETS = {
  amber: [255, 198, 96],
  warm: [255, 224, 146],
  gold: [255, 212, 92],
  cool: [216, 236, 255],
  blue: [59, 130, 246],
  cyan: [120, 232, 255],
  green: [34, 229, 132],
  red: [255, 59, 59],
  moonlight: [186, 216, 255],
  white: [248, 250, 252],
};

function parseGlowRgb(colorKey) {
  if (GLOW_COLOR_PRESETS[colorKey]) return GLOW_COLOR_PRESETS[colorKey];
  if (typeof colorKey === 'string') {
    const parts = colorKey.split(',');
    if (parts.length >= 3) {
      const r = Math.max(0, Math.min(255, Math.round(Number(parts[0]) || 255)));
      const g = Math.max(0, Math.min(255, Math.round(Number(parts[1]) || 224)));
      const b = Math.max(0, Math.min(255, Math.round(Number(parts[2]) || 146)));
      return [r, g, b];
    }
  }
  return GLOW_COLOR_PRESETS.warm;
}

function getOrCreateGlowSprite(colorKey) {
  if (typeof document === 'undefined' || !document.createElement) return null;
  const key = String(colorKey || 'warm');
  let sprite = glowSpriteCache.get(key);
  if (sprite) return sprite;

  const [r, g, b] = parseGlowRgb(key);
  const canvas = document.createElement('canvas');
  canvas.width = GLOW_SPRITE_SIZE;
  canvas.height = GLOW_SPRITE_SIZE;
  const gctx = canvas.getContext('2d');
  if (!gctx || typeof gctx.createImageData !== 'function') return null;

  const img = gctx.createImageData(GLOW_SPRITE_SIZE, GLOW_SPRITE_SIZE);
  const data = img.data;
  const half = (GLOW_SPRITE_SIZE - 1) * 0.5;
  const invHalf = 1 / half;
  for (let y = 0; y < GLOW_SPRITE_SIZE; y++) {
    const dy = (y - half) * invHalf;
    for (let x = 0; x < GLOW_SPRITE_SIZE; x++) {
      const dx = (x - half) * invHalf;
      const dist = Math.hypot(dx, dy);
      if (dist >= 1.0) continue;
      const falloff = Math.pow(1.0 - dist, 2.15);
      const idx = (y * GLOW_SPRITE_SIZE + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = Math.round(falloff * 255);
    }
  }
  gctx.putImageData(img, 0, 0);

  if (glowSpriteCache.size >= GLOW_CACHE_MAX) {
    const oldest = glowSpriteCache.keys().next().value;
    if (oldest !== undefined) glowSpriteCache.delete(oldest);
  }
  glowSpriteCache.set(key, canvas);
  return canvas;
}

/**
 * Draw a soft pre-cached radial glow sprite (no per-frame radial gradient calls).
 * Gracefully falls back to concentric alpha arcs in non-DOM headless environments.
 */
export function blitGlow(ctx, x, y, radius, colorKey = 'warm', alpha = 0.42, radiusY = null, rotRad = 0) {
  const rx = Number.isFinite(radius) ? radius : 0;
  const ry = (radiusY != null && Number.isFinite(radiusY)) ? radiusY : rx;
  if (rx <= 0.5 || ry <= 0.5 || alpha <= 0.01) return;

  const sprite = getOrCreateGlowSprite(colorKey);
  if (sprite) {
    const a = Math.max(0, Math.min(1, alpha));
    if (rotRad) {
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(x, y);
      ctx.rotate(rotRad);
      ctx.drawImage(sprite, -rx, -ry, rx * 2, ry * 2);
      ctx.restore();
    } else {
      const prevAlpha = ctx.globalAlpha;
      ctx.globalAlpha = a;
      ctx.drawImage(sprite, x - rx, y - ry, rx * 2, ry * 2);
      ctx.globalAlpha = prevAlpha;
    }
    return;
  }

  // Headless / non-DOM canvas fallback: 3 concentric circles without radial gradients
  const [r, g, b] = parseGlowRgb(colorKey);
  ctx.save();
  ctx.translate(x, y);
  if (rotRad) ctx.rotate(rotRad);
  if (Math.abs(rx - ry) > 0.25 && rx > 0) ctx.scale(1, ry / rx);
  const rings = [
    [1.0, 0.22],
    [0.62, 0.36],
    [0.30, 0.58],
  ];
  for (let i = 0; i < rings.length; i++) {
    ctx.fillStyle = `rgba(${r},${g},${b},${(alpha * rings[i][1]).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(0, 0, rx * rings[i][0], 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

let _snapPersonPixels = false;
export function setDeterministicPersonSnap(snap) {
  _snapPersonPixels = !!snap;
}

const tones = new Map();
/** Side of a coloured thing that is turned away from the sun. */
function darker(colour, f = 0.78) {
  const key = colour + f;
  let t = tones.get(key);
  if (t) return t;
  let m = /^#([0-9a-f]{6})$/i.exec(colour);
  let rgb = m ? [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) : null;
  if (!rgb) { m = /^rgba?\(([^)]+)\)$/.exec(colour); rgb = m ? m[1].split(',').slice(0, 3).map(Number) : null; }
  t = rgb ? `rgb(${rgb.map((v) => Math.round(v * f)).join(',')})` : colour;
  if (tones.size > 800) tones.clear();
  tones.set(key, t);
  return t;
}

/**
 * A small person of rounded shapes, 6.4 units of `s` tall, feet at (x, y): legs and arms swing with the stride, the shadow
 * falls the way the painted shadows fall. Options: coat, trousers, hair, hat, scarf, sweatband, bag, umbrella; jogging,
 * chatting, waving; facing (-1 left, 1 right).
 */
export function drawMiniPersonV2(ctx, x, y, s, opts = {}) {
  const p = Math.max(0.75, s);
  const canvasW = opts.canvasW != null ? opts.canvasW : 4096;
  const canvasH = opts.canvasH != null ? opts.canvasH : 4096;
  const pad = 20 * p;
  if (x < -pad || x > canvasW + pad || y < -pad || y > canvasH + pad) return;
  if (_snapPersonPixels) { x = Math.round(x); y = Math.round(y); }

  // far away each step & heading of each person is painted once and then only placed
  if (p <= 3.2 && !opts.isWaving && !opts.isChatting) {
    const o = opts; const at = Number.isFinite(o.phase) ? o.phase : (Number.isFinite(o.stridePhase) ? o.stridePhase : 0);
    const step = facing(at, 16);
    const fbX = o.facing != null && o.facing < 0 ? -0.8944 : 0.8944;
    const rawX = (Number.isFinite(o.dirX) && Number.isFinite(o.dirY) && Math.hypot(o.dirX, o.dirY) > 0.01)
      ? o.dirX
      : (o.sitting && Number.isFinite(o.side) ? o.side : fbX);
    const rawY = (Number.isFinite(o.dirX) && Number.isFinite(o.dirY) && Math.hypot(o.dirX, o.dirY) > 0.01)
      ? o.dirY
      : (o.sitting ? 0.35 : 0.4472);
    const hdg = facing(Math.atan2(rawY * 2.0, rawX), 16);
    const hAng = (hdg / 16) * 6.283185307;
    const gdx = Math.cos(hAng);
    const gdy = Math.sin(hAng) * 0.5;
    const tall = !!(o.umbrellaCol || o.parasolCol);
    const key = `person3|${hdg}|${step}|${o.coatCol}|${o.pantsCol}|${o.hairCol}|${o.hatCol}|${o.scarfCol}|${o.sweatbandCol}|${o.bagCol || o.bag}|${o.umbrellaCol || o.parasolCol}|${o.isNight ? 1 : 0}${o.isSunset ? 1 : 0}${o.overcast ? 1 : 0}${o.isJogger ? 1 : 0}${o.sitting ? 1 : 0}|${o.seed ? (o.seed & 3) : 0}`;
    if (place(ctx, key, x, y, p, (k) => [(tall ? 4.3 : 2.8) * k, (tall ? 11.5 : 8.2) * k, (tall ? 4.6 : 4.1) * k, 1.8 * k], (g, k) => paintPerson(g, 0, 0, k, { ...o, phase: (step / 16) * 6.283185307, dirX: gdx, dirY: gdy }))) return;
  }
  paintPerson(ctx, x, y, p, opts);
}

/** The figure itself: 3D heading-oriented isometric anatomy with bent knees/elbows, shoes, hair/hats, and one-handed umbrella. */
export function paintPerson(ctx, x, y, p, opts) {
  const isNight = !!opts.isNight;
  const isSunset = !!opts.isSunset;
  const coat = opts.coatCol || '#2b6cb0';
  const pants = opts.pantsCol || '#243040';
  const hair = opts.hairCol || '#3a3430';
  const phase = Number.isFinite(opts.phase) ? opts.phase : (Number.isFinite(opts.stridePhase) ? opts.stridePhase : 0);
  const bag = opts.bagCol || opts.bag || null;
  const umbrella = opts.umbrellaCol || opts.parasolCol || null;
  const { hatCol, scarfCol, sweatbandCol } = opts;
  const jogging = !!opts.isJogger;
  const seated = !!opts.sitting;
  const fSign = opts.facing != null && opts.facing < 0 ? -1 : 1;
  const skin = isNight ? '#a88c72' : '#ecc29c';
  const skinShade = darker(skin, 0.84);
  const shoeCol = isNight ? '#1a1e26' : ((opts.seed || 0) % 3 === 1 ? '#4a3525' : '#1f242e');

  // Convert screen heading (dirX, dirY) to ground-plane unit vector (gx, gy), undoing 2:1 isometric foreshortening
  let sdx = fSign * 0.8944;
  let sdy = 0.4472;
  if (Number.isFinite(opts.dirX) && Number.isFinite(opts.dirY) && Math.hypot(opts.dirX, opts.dirY) > 0.01) {
    sdx = opts.dirX;
    sdy = opts.dirY;
  } else if (seated && Number.isFinite(opts.side)) {
    sdx = opts.side;
    sdy = 0.35;
  }
  const rawGx = sdx;
  const rawGy = sdy * 2.0;
  const gm = Math.hypot(rawGx, rawGy) || 1;
  const gx = rawGx / gm;
  const gy = rawGy / gm;

  // Local 3D character frame: fwd along walk, lat perpendicular (+lat = right shoulder), z up
  const px = x; const py = y;
  const pt = (fwd, lat, z) => [
    px + (gx * fwd - gy * lat) * p,
    py + (gy * fwd + gx * lat) * 0.5 * p - z * p,
  ];
  const dep = (fwd, lat) => gy * fwd + gx * lat;

  // Lighting cue: diorama sun arrives from left/front-left
  const shadeLat = (lat) => (gx * lat < 0 ? 0.90 : 1.0); // slight directional contrast
  const seg = (a, b, w, colour) => {
    ctx.strokeStyle = colour;
    ctx.lineWidth = Math.max(0.45, w * p);
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
  };
  const poly = (pts, fill) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
    ctx.fill();
  };
  const dot = (c, r, fill) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(c[0], c[1], Math.max(0.35, r * p), 0, 6.2832);
    ctx.fill();
  };

  const cap = ctx.lineCap;
  const join = ctx.lineJoin;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Cast shadow & ground contact AO
  const bob = seated ? 0 : Math.abs(Math.sin(phase)) * (jogging ? 0.42 : 0.16);
  const lean = jogging ? 0.34 : (seated ? 0.05 : 0.06);
  if (!isNight && !opts.overcast) {
    const sh = isSunset ? 0.78 : 1.0;
    ctx.strokeStyle = isSunset ? 'rgba(22, 20, 36, 0.22)' : 'rgba(18, 26, 48, 0.25)';
    ctx.lineWidth = Math.max(0.8, 1.45 * p);
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px + 2.35 * p, py - 2.65 * p * sh);
    ctx.stroke();
  }
  ctx.fillStyle = isNight ? 'rgba(6, 10, 20, 0.42)' : 'rgba(14, 18, 30, 0.34)';
  ctx.beginPath();
  ctx.ellipse(px, py + 0.06 * p, 1.18 * p, 0.52 * p, 0, 0, 6.2832);
  ctx.fill();

  const zHip = (seated ? 1.60 : 2.55) + bob;
  const zSh = (seated ? 3.55 : 4.38) + bob;
  const zNeck = zSh + 0.24;
  const zHead = zNeck + 0.72;
  const shFwd = lean;
  const strideAmp = jogging ? 1.05 : (Math.abs(Math.sin(phase)) + Math.abs(Math.cos(phase)) > 0.01 ? 0.68 : 0);
  const walking = !seated && Math.abs(phase) > 0.0001;

  // Draw a 2-segment leg + contrasting shoe
  const drawLeg = (lat, ph) => {
    const col = lat * gx > 0 ? darker(pants, 0.78) : pants;
    const hipP = pt(0, lat, zHip);
    if (seated) {
      const kneeP = pt(1.18, lat * 1.04, zHip - 0.08);
      const ankleP = pt(1.26, lat * 1.04, 0.22);
      const toeP = pt(1.62, lat * 1.04, 0.14);
      seg(hipP, kneeP, 0.72, col);
      seg(kneeP, ankleP, 0.62, col);
      seg(ankleP, toeP, 0.50, shoeCol);
      return;
    }
    const sw = walking ? Math.sin(ph) : 0;
    const lift = walking ? Math.max(0, Math.cos(ph)) : 0;
    const footFwd = sw * strideAmp;
    const footZ = 0.18 + lift * (jogging ? 0.68 : 0.28);
    const kneeFwd = footFwd * 0.55 + (jogging ? 0.36 : 0.22) * (0.45 + lift * 0.8);
    const kneeZ = (zHip + footZ) * 0.5 + 0.16 + lift * 0.14;
    const kneeP = pt(kneeFwd, lat, kneeZ);
    const ankleP = pt(footFwd, lat, footZ);
    const toeP = pt(footFwd + 0.38, lat, Math.max(0.10, footZ - 0.08));
    seg(hipP, kneeP, 0.72, col);
    seg(kneeP, ankleP, 0.60, col);
    seg(ankleP, toeP, 0.48, shoeCol);
  };

  // Holding arm for umbrella: strictly ONE hand (right hand, lat = +0.72) holds the shaft!
  const holdLat = 0.72;
  const drawArm = (lat, ph, isUmbrellaArm) => {
    const col = darker(coat, lat * gx > 0 ? 0.80 : 0.94);
    const shP = pt(shFwd, lat, zSh - 0.16);
    if (isUmbrellaArm) {
      // Bent elbow out slightly, forearm raised cleanly in front of chest (or just outside shoulder when walking away) gripping the shaft
      const elbowP = pt(shFwd + 0.20, lat * 0.98, zHip + 0.80);
      const gripP = facingAway
        ? pt(shFwd + 0.34, lat * 0.68, zSh - 0.32)
        : pt(shFwd + 0.58, lat * 0.36, zSh - 0.48);
      seg(shP, elbowP, 0.56, col);
      seg(elbowP, gripP, 0.50, col);
      dot(gripP, 0.26, skin);
      return gripP;
    }
    if (opts.isWaving && lat > 0) {
      const wave = Math.sin(phase * 2.4);
      const elbowP = pt(shFwd + 0.15, lat * 1.18, zSh + 0.35);
      const handP = pt(shFwd + 0.12, lat * 1.25 + wave * 0.30, zHead + 0.65 + wave * 0.15);
      seg(shP, elbowP, 0.56, col);
      seg(elbowP, handP, 0.48, col);
      dot(handP, 0.24, skin);
      return handP;
    }
    if (opts.isChatting && lat > 0) {
      const gest = Math.sin(phase * 1.8) * 0.20;
      const elbowP = pt(shFwd + 0.26, lat * 0.95, zSh - 0.88);
      const handP = pt(shFwd + 0.68, lat * 0.55, zSh - 0.32 + gest);
      seg(shP, elbowP, 0.56, col);
      seg(elbowP, handP, 0.48, col);
      dot(handP, 0.24, skin);
      return handP;
    }
    if (seated) {
      const elbowP = pt(shFwd + 0.12, lat * 0.98, zHip + 0.65);
      const handP = pt(shFwd + 0.62, lat * 0.62, zHip + 0.28);
      seg(shP, elbowP, 0.54, col);
      seg(elbowP, handP, 0.46, col);
      dot(handP, 0.22, skin);
      return handP;
    }
    // Natural counter-phase arm swing with bent elbow
    const armSw = walking ? -Math.sin(ph) * (jogging ? 0.85 : 0.52) : 0;
    const elbowZ = zHip + 0.72 + (jogging ? 0.26 : 0) + Math.abs(armSw) * 0.12;
    const handZ = jogging ? zHip + 0.85 + armSw * 0.28 : zHip + 0.08 + Math.max(0, armSw) * 0.34;
    const elbowP = pt(shFwd + armSw * 0.48 - 0.05, lat * 1.04, elbowZ);
    const handP = pt(shFwd + armSw * 0.96 + (jogging ? 0.42 : 0.14), lat * 1.02, handZ);
    seg(shP, elbowP, 0.56, col);
    seg(elbowP, handP, 0.48, col);
    dot(handP, 0.22, skin);
    return handP;
  };

  const drawBag = () => {
    if (!bag) return;
    const isPack = !!(opts.isJogger || (opts.bagCol && (opts.seed || 0) % 2 === 0 && !umbrella));
    if (isPack) {
      // Structured backpack resting against the back (-fwd)
      const b0 = pt(shFwd - 0.44, -0.44, zSh - 0.28);
      const b1 = pt(shFwd - 0.44, 0.44, zSh - 0.28);
      const b2 = pt(shFwd - 0.52, 0.44, zHip + 0.12);
      const b3 = pt(shFwd - 0.52, -0.44, zHip + 0.12);
      poly([b0, b1, b2, b3], darker(bag, 0.92));
      seg(pt(shFwd - 0.48, -0.28, zSh - 0.65), pt(shFwd - 0.48, 0.28, zSh - 0.65), 0.18, darker(bag, 0.68));
    } else {
      // Structured tote / shoulder bag on the free hip side (opposite umbrella if holding one!)
      const bLat = umbrella ? -0.82 : (fSign >= 0 ? -0.78 : 0.78);
      const shPt = pt(shFwd, bLat * 0.78, zSh - 0.12);
      const topB = pt(0.06, bLat * 1.08, zHip + 0.10);
      const botB = pt(0.06, bLat * 1.08, zHip - 0.95);
      seg(shPt, topB, 0.18, darker(bag, 0.66));
      seg(pt(-0.26, bLat * 1.08, zHip - 0.42), pt(0.38, bLat * 1.08, zHip - 0.42), 0.88, bag);
      void botB;
    }
  };

  // Helper to paint umbrella shaft + J-handle passing directly through `gripP`, and ribbed dome canopy
  const drawUmbrellaAssembly = (gripP) => {
    const tiltX = gx * 0.16;
    const tipTop = [gripP[0] + tiltX * p, gripP[1] - 3.45 * p];
    const stemBot = [gripP[0] - tiltX * 0.14 * p, gripP[1] + 0.56 * p];
    const shaftCol = isNight ? '#64748b' : '#2e3440';
    // Shaft from lower J-handle through the gripping hand up to canopy top
    seg(stemBot, tipTop, 0.24, shaftCol);
    // Small curved J-handle hook below the gripping hand
    ctx.strokeStyle = isNight ? '#475569' : '#3a2a20';
    ctx.lineWidth = Math.max(0.45, 0.25 * p);
    ctx.beginPath();
    ctx.arc(stemBot[0] - 0.18 * p, stemBot[1], 0.18 * p, 0, Math.PI);
    ctx.stroke();
    // Re-dot fingers wrapping over the shaft so the grip looks unmistakable!
    dot(gripP, 0.26, skin);
    // Canopy centered slightly closer to head center when viewed from behind
    const cx = facingAway ? gripP[0] - gx * 0.22 * p : gripP[0] + tiltX * 0.85 * p;
    const cy = gripP[1] - (facingAway ? 2.65 : 2.38) * p;
    seg([cx, cy - 1.64 * p], [cx, cy - 2.02 * p], 0.20, isNight ? '#94a3b8' : '#475569');

    // Multi-panel ribbed dome canopy (rx=2.80, ry=1.66) with subtle scalloped rim
    const rx = 2.80 * p;
    const ry = 1.66 * p;
    // Soft underside dark inside of dome visible near rim
    ctx.fillStyle = darker(umbrella, 0.52);
    ctx.beginPath();
    ctx.ellipse(cx, cy + 0.06 * p, rx * 0.96, ry * 0.24, 0, 0, 6.2832);
    ctx.fill();
    // Base right/back shadow hemisphere
    ctx.fillStyle = darker(umbrella, 0.82);
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, Math.PI, 6.2832);
    ctx.quadraticCurveTo(cx + rx * 0.45, cy - ry * 0.14, cx, cy + 0.08 * p);
    ctx.quadraticCurveTo(cx - rx * 0.45, cy - ry * 0.14, cx - rx, cy);
    ctx.closePath();
    ctx.fill();
    // Mid-tone gore panels
    ctx.fillStyle = darker(umbrella, 0.96);
    ctx.beginPath();
    ctx.moveTo(cx, cy - ry);
    ctx.quadraticCurveTo(cx + rx * 0.58, cy - ry * 0.55, cx + rx * 0.36, cy + 0.05 * p);
    ctx.lineTo(cx - rx * 0.38, cy + 0.05 * p);
    ctx.quadraticCurveTo(cx - rx * 0.55, cy - ry * 0.55, cx, cy - ry);
    ctx.closePath();
    ctx.fill();
    // Sunlit left gore panel (strictly elliptical arc matching ry, zero tall fin!)
    ctx.fillStyle = umbrella;
    ctx.beginPath();
    ctx.moveTo(cx, cy - ry);
    ctx.ellipse(cx, cy, rx, ry, 0, Math.PI * 1.48, Math.PI * 1.0, true);
    ctx.quadraticCurveTo(cx - rx * 0.66, cy - ry * 0.14, cx - rx * 0.36, cy + 0.04 * p);
    ctx.quadraticCurveTo(cx - rx * 0.36, cy - ry * 0.44, cx, cy - ry);
    ctx.closePath();
    ctx.fill();
    // Subtle curved specular highlight streak on sunlit gore
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = Math.max(0.5, 0.18 * p);
    ctx.beginPath();
    ctx.moveTo(cx - rx * 0.12, cy - ry * 0.84);
    ctx.quadraticCurveTo(cx - rx * 0.46, cy - ry * 0.56, cx - rx * 0.64, cy - ry * 0.16);
    ctx.stroke();
    // Subtle stitched rib seams converging to apex
    ctx.strokeStyle = darker(umbrella, 0.62);
    ctx.lineWidth = Math.max(0.4, 0.14 * p);
    for (const ribX of [-0.52, 0.0, 0.52]) {
      ctx.beginPath();
      ctx.moveTo(cx, cy - ry);
      ctx.quadraticCurveTo(cx + ribX * rx * 0.72, cy - ry * 0.46, cx + ribX * rx, cy + 0.03 * p);
      ctx.stroke();
    }
    // Small top button cap
    dot([cx, cy - ry], 0.18, darker(umbrella, 0.58));
  };

  // Determine back-to-front depth sorting of legs, arms, bag, and torso
  const backLegLat = dep(0, -0.34) <= dep(0, 0.34) ? -0.34 : 0.34;
  const frontLegLat = -backLegLat;
  const backArmLat = dep(shFwd, -0.72) <= dep(shFwd, 0.72) ? -0.72 : 0.72;
  const frontArmLat = -backArmLat;
  const facingAway = gy < -0.18;

  // 1. Legs sorted back-to-front
  drawLeg(backLegLat, backLegLat < 0 ? phase : phase + Math.PI);
  drawLeg(frontLegLat, frontLegLat < 0 ? phase : phase + Math.PI);

  // 2. Back arm (and umbrella arm behind torso if facing away!)
  let umbrellaGrip = null;
  if (backArmLat === holdLat && umbrella) {
    umbrellaGrip = drawArm(backArmLat, backArmLat < 0 ? phase + Math.PI : phase, true);
  } else {
    drawArm(backArmLat, backArmLat < 0 ? phase + Math.PI : phase, false);
  }

  // Bag behind torso when facing toward viewer (or tote at hip)
  if (!facingAway && bag) drawBag();

  // 3. Sculpted 3D torso / coat (shoulder width perpendicular to walk, slight waist taper)
  const hipL = pt(-0.08, -0.50, zHip - 0.12);
  const hipR = pt(-0.08, 0.50, zHip - 0.12);
  const shL = pt(shFwd, -0.66, zSh);
  const shR = pt(shFwd, 0.66, zSh);
  const midBase = pt(shFwd * 0.5, 0, (zHip + zSh) * 0.5);
  const torsoMain = shadeLat(0) < 1 ? darker(coat, 0.90) : coat;
  poly([hipL, hipR, shR, shL], darker(coat, 0.80));
  // Sunlit left-side half of coat torso for clean cel-shaded volume
  poly([
    pt(shFwd * 0.0 - 0.06, -0.50, zHip - 0.12),
    pt(shFwd * 0.0 - 0.06, 0.06, zHip - 0.12),
    pt(shFwd, 0.08, zSh + 0.04),
    shL,
  ], torsoMain);
  // Crisp rounded shoulder yoke
  seg(shL, shR, 0.62, coat);
  // Coat hem highlight/shadow band & collar/scarf
  seg(hipL, hipR, 0.24, darker(coat, 0.72));
  void midBase;
  if (scarfCol) {
    seg(pt(shFwd + 0.08, -0.44, zNeck - 0.05), pt(shFwd + 0.08, 0.44, zNeck - 0.05), 0.54, scarfCol);
    // Short scarf tail on front
    if (!facingAway) seg(pt(shFwd + 0.24, 0.18, zNeck - 0.12), pt(shFwd + 0.28, 0.26, zNeck - 0.92), 0.34, darker(scarfCol, 0.92));
  } else {
    // Subtle collar V / shirt edge
    seg(pt(shFwd + 0.04, -0.34, zNeck - 0.02), pt(shFwd + 0.04, 0.34, zNeck - 0.02), 0.30, darker(coat, 1.15));
  }

  // Bag on back drawn on top when facing away!
  if (facingAway && bag) drawBag();

  // 4. Head + angle-aware hair / hat / sweatband
  const headPos = pt(shFwd + (opts.isChatting ? Math.sin(phase * 1.4) * 0.16 : 0.04), 0, zHead);
  const hx = headPos[0]; const hy = headPos[1];
  // Base head sphere
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.arc(hx, hy, 0.76 * p, 0, 6.2832);
  ctx.fill();
  // Subtle chin/shadow arc
  ctx.fillStyle = skinShade;
  ctx.beginPath();
  ctx.arc(hx, hy, 0.76 * p, 0.25, 1.35);
  ctx.fill();

  const crownCol = hatCol || hair;
  if (facingAway) {
    // Walking away from viewer: full crown + back of hair/nape covering the head cleanly
    ctx.fillStyle = crownCol;
    ctx.beginPath();
    ctx.arc(hx, hy - 0.04 * p, 0.80 * p, 0, 6.2832);
    ctx.fill();
  } else {
    // Walking toward or across viewer: hairline shifted toward back of head leaving face cleanly open
    const hOffX = -gx * 0.18 * p;
    ctx.fillStyle = crownCol;
    ctx.beginPath();
    ctx.arc(hx + hOffX, hy - 0.14 * p, 0.80 * p, Math.PI * 0.92, Math.PI * 2.08);
    ctx.quadraticCurveTo(hx + hOffX + 0.65 * p, hy + 0.18 * p, hx - gx * 0.42 * p, hy + 0.22 * p);
    ctx.closePath();
    ctx.fill();
  }
  if (hatCol) {
    // Clean 3D brimmed hat / beanie crown band
    const brL = pt(shFwd + 0.04 - 0.10, -0.92, zHead + 0.16);
    const brR = pt(shFwd + 0.04 + 0.10, 0.92, zHead + 0.16);
    seg(brL, brR, 0.36, darker(hatCol, 0.82));
    // Crown top highlight
    ctx.fillStyle = hatCol;
    ctx.beginPath();
    ctx.ellipse(hx, hy - 0.44 * p, 0.68 * p, 0.36 * p, 0, Math.PI, 6.2832);
    ctx.fill();
  } else if (sweatbandCol) {
    seg([hx - 0.68 * p, hy - 0.28 * p], [hx + 0.68 * p, hy - 0.28 * p], 0.28, sweatbandCol);
  }

  // 5. Front arm (and umbrella grip in front of chest when facing toward/across!)
  if (frontArmLat === holdLat && umbrella) {
    umbrellaGrip = drawArm(frontArmLat, frontArmLat < 0 ? phase + Math.PI : phase, true);
  } else {
    drawArm(frontArmLat, frontArmLat < 0 ? phase + Math.PI : phase, false);
  }

  // 6. Umbrella shaft + J-handle + multi-panel ribbed canopy overhead (connected directly to the single holding hand!)
  if (umbrella && umbrellaGrip) {
    drawUmbrellaAssembly(umbrellaGrip);
  }
  ctx.lineCap = cap;
  ctx.lineJoin = join;
}

/**
 * Backwards-compatible alias matching legacy drawMiniPerson(...) parameter list.
 */
export function drawMiniPerson(
  targetCtx,
  sx,
  sy,
  s,
  coatCol,
  pantsCol,
  hairCol,
  isNight,
  stridePhase,
  bagCol = null,
  canvasW = 4096,
  canvasH = 4096,
) {
  drawMiniPersonV2(targetCtx, sx, sy, s, {
    coatCol,
    pantsCol,
    hairCol,
    isNight,
    phase: stridePhase,
    bagCol,
    canvasW,
    canvasH,
  });
}

function pad2Clock(n) {
  return n < 10 ? `0${n}` : `${n}`;
}

function wrapIntClock(val, mod) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 0;
  return ((Math.floor(val) % mod) + mod) % mod;
}

export function getZurichClockTime(tSec, mode = 'day', clockSnapshot = null) {
  const snap = (clockSnapshot && typeof clockSnapshot === 'object' && Number.isFinite(clockSnapshot.hours))
    ? clockSnapshot
    : ((mode && typeof mode === 'object' && Number.isFinite(mode.hours)) ? mode : null);

  if (snap) {
    const hr = wrapIntClock(snap.hours, 24);
    const min = wrapIntClock(snap.minutes, 60);
    const sec = wrapIntClock(snap.seconds, 60);
    const validFmt = typeof snap.formattedHHMM === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(snap.formattedHHMM);
    const formattedHHMM = validFmt
      ? snap.formattedHHMM
      : `${pad2Clock(hr)}:${pad2Clock(min)}`;
    const tzLabel = typeof snap.tzLabel === 'string' ? snap.tzLabel : 'CET';
    return { hr, min, sec, hours: hr, minutes: min, seconds: sec, formattedHHMM, tzLabel };
  }

  const safeT = Number.isFinite(tSec) ? tSec : 0;
  const baseSec = mode === 'night'
    ? (22 * 3600 + 15 * 60)
    : (mode === 'sunset' ? (19 * 3600 + 42 * 60) : (14 * 3600 + 22 * 60));
  const totalSec = (((baseSec + safeT) % 86400) + 86400) % 86400;
  const hr = Math.floor(totalSec / 3600) % 24;
  const min = Math.floor((totalSec % 3600) / 60);
  const sec = totalSec % 60;
  const formattedHHMM = `${pad2Clock(hr)}:${pad2Clock(min)}`;
  return { hr, min, sec, hours: hr, minutes: min, seconds: sec, formattedHHMM, tzLabel: 'CEST' };
}

/**
 * Authentic Swiss clock dial (SBB Mondaine red-lollipop, church, or civic).
 * Pure vector hands and baton ticks (no text rendering).
 */
export function drawSwissClockDial(ctx, cx, cy, r, tSec, opts = {}) {
  if (r < 1.6) return;
  const mode = opts.mode || 'day';
  const style = opts.style || 'sbb';
  const s = opts.s != null ? opts.s : (r / 2.6);
  const detailAlpha = opts.detailAlpha != null ? opts.detailAlpha : 1.0;
  const isNight = mode === 'night';
  const isSunset = mode === 'sunset';
  const { hr, min, sec } = getZurichClockTime(tSec, mode, opts.clockSnapshot || opts.clock || null);
  const minAng = ((min + sec / 60) / 60) * Math.PI * 2 - Math.PI * 0.5;
  const hrAng = (((hr % 12) + min / 60) / 12) * Math.PI * 2 - Math.PI * 0.5;

  ctx.save();
  if (style === 'sbb') {
    const sbbSec = sec < 58.5 ? (sec / 58.5) * 60 : 0;
    const sAng = (sbbSec / 60) * Math.PI * 2 - Math.PI * 0.5;
    if (isNight || isSunset) {
      blitGlow(ctx, cx, cy, r * 2.1, 'white', isNight ? 0.34 : 0.18);
    }
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = Math.max(0.75, 0.65 * s);
    ctx.stroke();

    if (detailAlpha > 0.05 && r >= 3.0) {
      ctx.strokeStyle = '#0f172a';
      ctx.lineCap = 'butt';
      for (let ti = 0; ti < 12; ti++) {
        const ta = (ti / 12) * Math.PI * 2 - Math.PI * 0.5;
        const major = (ti % 3) === 0;
        ctx.lineWidth = Math.max(0.65, (major ? 0.65 : 0.35) * s);
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ta) * r * (major ? 0.66 : 0.76), cy + Math.sin(ta) * r * (major ? 0.66 : 0.76));
        ctx.lineTo(cx + Math.cos(ta) * r * 0.90, cy + Math.sin(ta) * r * 0.90);
        ctx.stroke();
      }
    }
    ctx.strokeStyle = '#0f172a';
    ctx.lineCap = 'butt';
    ctx.lineWidth = Math.max(1.0, 0.95 * s);
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(hrAng) * r * 0.14, cy - Math.sin(hrAng) * r * 0.14);
    ctx.lineTo(cx + Math.cos(hrAng) * r * 0.54, cy + Math.sin(hrAng) * r * 0.54);
    ctx.stroke();
    ctx.lineWidth = Math.max(0.85, 0.72 * s);
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(minAng) * r * 0.16, cy - Math.sin(minAng) * r * 0.16);
    ctx.lineTo(cx + Math.cos(minAng) * r * 0.80, cy + Math.sin(minAng) * r * 0.80);
    ctx.stroke();

    const lx = cx + Math.cos(sAng) * r * 0.68;
    const ly = cy + Math.sin(sAng) * r * 0.68;
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = Math.max(0.6, 0.45 * s);
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(sAng) * r * 0.20, cy - Math.sin(sAng) * r * 0.20);
    ctx.lineTo(lx, ly);
    ctx.stroke();
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.arc(lx, ly, Math.max(0.95, r * 0.14), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  const isChurch = style === 'church';
  ctx.fillStyle = isChurch ? (isNight ? '#262b34' : '#2a2e34') : (isNight ? '#1d273b' : '#1a202e');
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = isChurch ? '#8a7846' : (isNight ? '#ffe38a' : '#eec44c');
  ctx.lineWidth = Math.max(0.75, (isChurch ? 0.65 : 0.75) * s);
  ctx.stroke();

  if (detailAlpha > 0.05 && r >= 3.0) {
    ctx.strokeStyle = isNight ? 'rgba(255, 227, 138, 0.88)' : 'rgba(238, 196, 68, 0.90)';
    ctx.lineWidth = Math.max(0.6, 0.42 * s);
    for (let ti = 0; ti < 12; ti++) {
      const ta = (ti / 12) * Math.PI * 2 - Math.PI * 0.5;
      const inner = (ti % 3) === 0 ? 0.68 : 0.76;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ta) * r * inner, cy + Math.sin(ta) * r * inner);
      ctx.lineTo(cx + Math.cos(ta) * r * 0.90, cy + Math.sin(ta) * r * 0.90);
      ctx.stroke();
    }
  }
  ctx.strokeStyle = isNight ? '#ffe38a' : '#f6ce4c';
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(1.1, (isChurch ? 1.35 : 0.95) * s);
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(hrAng) * r * 0.56, cy + Math.sin(hrAng) * r * 0.56);
  ctx.stroke();
  ctx.lineWidth = Math.max(0.9, (isChurch ? 1.05 : 0.75) * s);
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(minAng) * r * 0.84, cy + Math.sin(minAng) * r * 0.84);
  ctx.stroke();
  ctx.fillStyle = '#fff5cc';
  const hSz = Math.max(1.4, Math.round(r * 0.22));
  ctx.fillRect(Math.round(cx - hSz * 0.5), Math.round(cy - hSz * 0.5), hSz, hSz);
  ctx.restore();
}

const RK_NUMERALS = ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];

/** Draw a crisp radial stroke-based Roman numeral glyph centered at (0, 0), height `h`, compact enough for VIII & IIII. */
function strokeRoman(ctx, text, h, strokeW) {
  const gap = h * 0.17;
  const charW = (ch) => (ch === 'I' ? h * 0.11 : h * 0.34);
  let total = 0;
  for (let i = 0; i < text.length; i++) total += charW(text[i]) + (i > 0 ? gap : 0);
  // Gently narrow extra-wide numerals (VIII, IIII, VII) so neighbors and diamonds breathe evenly
  const scaleX = total > h * 0.96 ? (h * 0.96) / total : 1.0;
  let x = -total * 0.5;
  ctx.save();
  if (scaleX < 0.99) ctx.scale(scaleX, 1);
  ctx.lineWidth = strokeW / Math.sqrt(scaleX);
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';
  ctx.beginPath();
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const w = charW(ch);
    const x0 = x;
    const x1 = x + w;
    const xm = x + w * 0.5;
    const yt = -h * 0.5;
    const yb = h * 0.5;
    if (ch === 'I') {
      ctx.moveTo(xm, yt); ctx.lineTo(xm, yb);
    } else if (ch === 'V') {
      ctx.moveTo(x0, yt); ctx.lineTo(xm, yb); ctx.lineTo(x1, yt);
    } else if (ch === 'X') {
      ctx.moveTo(x0, yt); ctx.lineTo(x1, yb);
      ctx.moveTo(x1, yt); ctx.lineTo(x0, yb);
    }
    x += w + gap;
  }
  ctx.stroke();
  ctx.restore();
}

/**
 * Authentic Reformierte Kirche Kilchberg tower clock (open-center dark slate chapter ring revealing the
 * Romanesque stonework & pointed-arch Schalloeffnung, watchmaker's IIII Roman numerals, 12 gilded half-hour
 * lozenge diamonds, and ornate baroque gilded spade hands driven live by Zurich time).
 */
export function drawReformierteClock(ctx, cx, cy, rx, ry, tSec, opts = {}) {
  if (rx < 2.2) return;
  const mode = opts.mode || 'day';
  const isNight = mode === 'night';
  const isSunset = mode === 'sunset';
  const { hr, min, sec } = getZurichClockTime(tSec, mode, opts.clockSnapshot || opts.clock || null);
  const minAng = ((min + sec / 60) / 60) * Math.PI * 2 - Math.PI * 0.5;
  const hrAng = (((hr % 12) + min / 60) / 12) * Math.PI * 2 - Math.PI * 0.5;

  const rIn = 0.61;
  const ringCol = isNight ? '#1f232c' : (isSunset ? '#2c2930' : '#31353b');
  const ringEdgeHi = isNight ? 'rgba(92, 98, 114, 0.55)' : 'rgba(104, 106, 112, 0.65)';
  const ringEdgeLo = isNight ? 'rgba(8, 10, 16, 0.68)' : 'rgba(20, 22, 26, 0.58)';
  const goldCol = isNight ? '#ebd178' : (isSunset ? '#f7cf5a' : '#ecc13e');
  const goldHi = isNight ? '#fff0a8' : '#ffe47c';
  const goldEdge = isNight ? '#8a6c28' : '#8c6918';

  ctx.save();
  ctx.translate(cx, cy);
  if (Math.abs(rx - ry) > 0.05) ctx.scale(1, ry / rx);
  const r = rx;

  // 1. Subtle architectural drop shadow behind the wrought-iron chapter ring on the stonework
  ctx.save();
  ctx.fillStyle = isNight ? 'rgba(6, 8, 14, 0.42)' : 'rgba(22, 22, 26, 0.28)';
  ctx.beginPath();
  ctx.arc(r * 0.025, r * 0.035, r * 1.015, 0, Math.PI * 2);
  ctx.arc(r * 0.025, r * 0.035, r * rIn, 0, Math.PI * 2, true);
  ctx.fill('evenodd');
  ctx.restore();

  // 2. Open-center dark slate-charcoal iron chapter ring (transparent middle shows stone & belfry arch!)
  ctx.fillStyle = ringCol;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.arc(0, 0, r * rIn, 0, Math.PI * 2, true);
  ctx.fill('evenodd');

  // Fine outer & inner wrought-iron bevel rims (NO fat outer yellow ring — matching real photo!)
  ctx.lineWidth = Math.max(0.6, r * 0.032);
  ctx.strokeStyle = ringEdgeLo;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = ringEdgeHi;
  ctx.beginPath();
  ctx.arc(0, 0, r * rIn, 0, Math.PI * 2);
  ctx.stroke();

  // 3. Twelve gilded Roman numerals (XII, I, II, III, IIII, V..XI) & 12 half-hour diamond markers
  if (r >= 9.5) {
    const rNum = r * 0.805;
    const numH = r * 0.225;
    const numW = Math.max(0.85, r * 0.036);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.save();
      ctx.rotate(a);
      ctx.translate(0, -rNum);
      // Slight shadow under gold leaf numerals
      ctx.save();
      ctx.translate(0, r * 0.015);
      ctx.strokeStyle = goldEdge;
      strokeRoman(ctx, RK_NUMERALS[i], numH, numW * 1.18);
      ctx.restore();
      ctx.strokeStyle = goldCol;
      strokeRoman(ctx, RK_NUMERALS[i], numH, numW);
      ctx.restore();

      // Half-hour 4-point gilded diamond/star marker at (i + 0.5) * 30°
      const ad = ((i + 0.5) / 12) * Math.PI * 2;
      ctx.save();
      ctx.rotate(ad);
      ctx.translate(0, -rNum);
      const dm = r * 0.044;
      const ds = r * 0.018;
      ctx.fillStyle = goldCol;
      ctx.beginPath();
      ctx.moveTo(0, -dm);
      ctx.lineTo(ds, -ds);
      ctx.lineTo(dm, 0);
      ctx.lineTo(ds, ds);
      ctx.lineTo(0, dm);
      ctx.lineTo(-ds, ds);
      ctx.lineTo(-dm, 0);
      ctx.lineTo(-ds, -ds);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  } else {
    // Small-zoom graceful fallback: crisp gilded radial hour batons
    ctx.strokeStyle = goldCol;
    ctx.lineCap = 'butt';
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 - Math.PI * 0.5;
      ctx.lineWidth = Math.max(0.75, r * (i % 3 === 0 ? 0.11 : 0.075));
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.67, Math.sin(a) * r * 0.67);
      ctx.lineTo(Math.cos(a) * r * 0.93, Math.sin(a) * r * 0.93);
      ctx.stroke();
    }
  }

  // 4. Ornate gilded baroque hands (matched to Reformierte Kirche Kilchberg photos!)
  const paintHourHand = (ang, fill, stroke, eyelet) => {
    ctx.save();
    ctx.rotate(ang + Math.PI * 0.5);
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = Math.max(0.4, r * 0.014);
    ctx.beginPath();
    // Counterweight tail -> hub collar -> waist -> bulbous spade/lozenge tip -> point
    ctx.moveTo(0, r * 0.24);
    ctx.quadraticCurveTo(r * 0.068, r * 0.22, r * 0.044, r * 0.09);
    ctx.lineTo(r * 0.068, 0);
    ctx.lineTo(r * 0.048, -r * 0.20);
    ctx.quadraticCurveTo(r * 0.118, -r * 0.30, r * 0.078, -r * 0.42);
    ctx.quadraticCurveTo(r * 0.056, -r * 0.53, 0, -r * 0.66);
    ctx.quadraticCurveTo(-r * 0.056, -r * 0.53, -r * 0.078, -r * 0.42);
    ctx.quadraticCurveTo(-r * 0.118, -r * 0.30, -r * 0.048, -r * 0.20);
    ctx.lineTo(-r * 0.068, 0);
    ctx.lineTo(-r * 0.044, r * 0.09);
    ctx.quadraticCurveTo(-r * 0.068, r * 0.22, 0, r * 0.24);
    ctx.closePath();
    ctx.fill();
    if (r >= 10 && stroke) ctx.stroke();
    // Distinctive small dark decorative hole inside the baroque spade swell
    if (r >= 12 && eyelet) {
      ctx.fillStyle = ringCol;
      ctx.beginPath();
      ctx.arc(0, -r * 0.36, r * 0.022, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  const paintMinuteHand = (ang, fill, stroke, eyelet) => {
    ctx.save();
    ctx.rotate(ang + Math.PI * 0.5);
    ctx.fillStyle = fill;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = Math.max(0.4, r * 0.013);
    ctx.beginPath();
    // Counterweight tail -> hub collar -> slim tapered shaft -> mid baroque boss -> sharp pointer reaching rim
    ctx.moveTo(0, r * 0.23);
    ctx.quadraticCurveTo(r * 0.056, r * 0.20, r * 0.036, r * 0.08);
    ctx.lineTo(r * 0.058, 0);
    ctx.lineTo(r * 0.044, -r * 0.36);
    ctx.quadraticCurveTo(r * 0.088, -r * 0.44, r * 0.042, -r * 0.54);
    ctx.lineTo(r * 0.028, -r * 0.78);
    ctx.lineTo(0, -r * 0.94);
    ctx.lineTo(-r * 0.028, -r * 0.78);
    ctx.lineTo(-r * 0.042, -r * 0.54);
    ctx.quadraticCurveTo(-r * 0.088, -r * 0.44, -r * 0.044, -r * 0.36);
    ctx.lineTo(-r * 0.058, 0);
    ctx.lineTo(-r * 0.036, r * 0.08);
    ctx.quadraticCurveTo(-r * 0.056, r * 0.20, 0, r * 0.23);
    ctx.closePath();
    ctx.fill();
    if (r >= 10 && stroke) ctx.stroke();
    if (r >= 12 && eyelet) {
      ctx.fillStyle = ringCol;
      ctx.beginPath();
      ctx.arc(0, -r * 0.46, r * 0.017, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  };

  // Subtle cast shadow of hands onto stone & louvers
  ctx.save();
  ctx.translate(Math.max(0.7, r * 0.032), Math.max(0.9, r * 0.044));
  paintHourHand(hrAng, 'rgba(12, 14, 18, 0.42)', null, false);
  paintMinuteHand(minAng, 'rgba(12, 14, 18, 0.42)', null, false);
  ctx.restore();

  // Golden hands + raised central hub boss
  paintHourHand(hrAng, goldCol, goldEdge, true);
  paintMinuteHand(minAng, goldHi, goldEdge, true);

  ctx.fillStyle = goldEdge;
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(1.2, r * 0.068), 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = goldHi;
  ctx.beginPath();
  ctx.arc(-r * 0.01, -r * 0.01, Math.max(0.8, r * 0.048), 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/**
 * Authentic Swiss white cross on red OR Kilchberg (ZH) municipal Wappen
 * (4-petal white flower with golden center kGold on azure), wind-synced ripple.
 */
export function drawSwissOrMuniFlag(ctx, x, y, s, tSec, wind, kind = 'swiss', opts = {}) {
  const isNight = !!opts.isNight;
  const phaseIdx = opts.phaseIdx || 0;
  const wavePhase = (wind && Number.isFinite(wind.wavePhase)) ? wind.wavePhase : (tSec * 5.0);
  const strength = (wind && Number.isFinite(wind.strength)) ? wind.strength : 0.72;
  const dir = (wind && wind.wx < 0) ? -1 : 1;
  const ph = wavePhase * 1.15 + phaseIdx * 1.37;
  const billow = Math.min(1.05, Math.max(0.45, strength));

  const rgb = (base, f) => `rgb(${Math.min(255, Math.max(0, Math.round(base[0] * f)))},${Math.min(255, Math.max(0, Math.round(base[1] * f)))},${Math.min(255, Math.max(0, Math.round(base[2] * f)))})`;
  const poleH = (kind === 'kilchberg' ? 15.8 : 16.2) * s;
  const mastX = x + 0.6 * s;
  const topY = y - poleH + 0.6 * s;

  ctx.save();
  // Ground/wall cast shadow in day/sunset
  if (!isNight && !opts.overcast) {
    ctx.strokeStyle = 'rgba(18, 24, 42, 0.24)';
    ctx.lineWidth = Math.max(0.8, 1.0 * s);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(mastX, y);
    ctx.lineTo(mastX + 4.8 * s, y - 5.2 * s);
    ctx.stroke();
  }

  // Base collar plinth
  ctx.fillStyle = isNight ? '#586478' : '#7b8594';
  ctx.fillRect(Math.round(x - 1.0 * s), Math.round(y - 0.8 * s), Math.max(2, Math.round(2.6 * s)), Math.max(1, Math.round(1.3 * s)));

  // Tapered brushed-aluminium mast (shaded body + lit highlight)
  const poleW = Math.max(1.1, 1.25 * s);
  ctx.fillStyle = isNight ? '#64728a' : '#9aa4b4';
  ctx.fillRect(mastX - poleW * 0.5, y - poleH, poleW, poleH + 0.4 * s);
  ctx.fillStyle = isNight ? '#9aa8c0' : '#eef2f7';
  ctx.fillRect(mastX - poleW * 0.5, y - poleH, Math.max(0.6, poleW * 0.44), poleH + 0.2 * s);

  // Halyard cord & cleat
  if (s >= 0.7) {
    ctx.strokeStyle = isNight ? 'rgba(170,180,196,0.65)' : 'rgba(226,222,210,0.85)';
    ctx.lineWidth = Math.max(0.45, 0.22 * s);
    ctx.beginPath();
    ctx.moveTo(mastX + dir * poleW * 0.55, topY + 0.3 * s);
    ctx.lineTo(mastX + dir * (poleW * 0.65 + 0.18 * s), y - 4.5 * s);
    ctx.stroke();
    ctx.fillStyle = isNight ? '#7a889e' : '#64748b';
    ctx.fillRect(mastX + dir * poleW * 0.4, y - 4.7 * s, Math.max(1, 0.7 * s), Math.max(1, 0.45 * s));
  }

  // Round 3D golden finial sphere
  const finR = Math.max(1.0, 1.05 * s);
  ctx.fillStyle = isNight ? '#b59238' : '#c49228';
  ctx.beginPath();
  ctx.arc(mastX, y - poleH - 0.3 * s, finR, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = isNight ? '#e8cc78' : '#fff0a6';
  ctx.beginPath();
  ctx.arc(mastX - finR * 0.30, y - poleH - 0.3 * s - finR * 0.28, finR * 0.46, 0, Math.PI * 2);
  ctx.fill();

  // 12-strip continuous wave cloth geometry
  const N = 12;
  const W = 7.8 * s;
  const H = 7.4 * s;
  const x0 = x + (dir > 0 ? 1.35 : -0.15) * s;
  const yOff = (u) => (Math.sin(u * 5.4 - ph) * 0.82 + Math.sin(u * 10.2 - ph * 1.65) * 0.22) * billow * u * s + (1.15 - 0.65 * billow) * u * u * 1.1 * s;
  const xPos = (u) => x0 + dir * W * (u * (0.96 - 0.06 * (1 - billow)) - 0.03 * u * Math.sin(u * 5.4 - ph));
  const shadeAt = (u) => Math.max(0.80, Math.min(1.14, 0.96 + 0.16 * Math.cos(u * 5.4 - ph) * (0.35 + 0.65 * u)));

  const stripQuad = (u0, u1, v0, v1, col) => {
    const px0 = xPos(u0);
    const px1 = xPos(u1) + dir * 0.35;
    const py0 = topY + yOff(u0);
    const py1 = topY + yOff(u1);
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(px0, py0 + H * v0);
    ctx.lineTo(px1, py1 + H * v0);
    ctx.lineTo(px1, py1 + H * v1);
    ctx.lineTo(px0, py0 + H * v1);
    ctx.closePath();
    ctx.fill();
  };

  if (kind === 'kilchberg') {
    const kAzureBase = isNight ? [18, 66, 126] : [26, 95, 182];
    const kPetal = isNight ? '#cfd6e2' : '#f8fafc';
    const kPetalShade = isNight ? '#7a8ca6' : '#b8c8dc';
    const kGold = isNight ? '#c49d28' : '#f2c430';
    const kGoldEdge = isNight ? '#854d0e' : '#b45309';

    for (let i = 0; i < N; i++) {
      const u0 = i / N;
      const u1 = (i + 1) / N;
      stripQuad(u0, u1, 0, 1, rgb(kAzureBase, shadeAt((u0 + u1) * 0.5)));
    }

    // 4-petal white Blume + bevelled golden Butzen sheared to the cloth ripple
    const cx = xPos(0.50);
    const cy = topY + yOff(0.50) + H * 0.50;
    const denom = 0.16 * W * dir;
    const rawSlope = Math.abs(denom) > 1e-4 ? (yOff(0.58) - yOff(0.42)) / denom : 0;
    const slope = Number.isFinite(rawSlope) ? Math.max(-0.35, Math.min(0.35, rawSlope)) : 0;
    const petalDist = 1.72 * s;
    const petalR = 1.32 * s;
    const dirs = [[0, -1], [1, 0], [0, 1], [-1, 0]];

    ctx.save();
    ctx.translate(cx, cy);
    ctx.transform(1, slope, 0, 1, 0, 0);
    // Subtle slate-blue petal rim shadow
    ctx.fillStyle = kPetalShade;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.arc(dirs[i][0] * petalDist + 0.08 * s, dirs[i][1] * petalDist + 0.10 * s, petalR, 0, Math.PI * 2);
      ctx.fill();
    }
    // Crisp white inner petal lobes
    ctx.fillStyle = kPetal;
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.arc(dirs[i][0] * petalDist, dirs[i][1] * petalDist, petalR * 0.94, 0, Math.PI * 2);
      ctx.fill();
    }
    // Delicate diagonal inner petal cleft accents
    if (s >= 0.9) {
      ctx.strokeStyle = kPetalShade;
      ctx.lineWidth = Math.max(0.45, 0.24 * s);
      const cOff = 1.15 * s;
      const cOut = 1.75 * s;
      for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        ctx.beginPath();
        ctx.moveTo(sx * cOff * 0.72, sy * cOff * 0.72);
        ctx.lineTo(sx * cOut * 0.72, sy * cOut * 0.72);
        ctx.stroke();
      }
    }
    // Bevelled golden Butzen center
    const gR = Math.max(1.0, 0.96 * s);
    ctx.fillStyle = kGoldEdge;
    ctx.beginPath();
    ctx.arc(0, 0, gR, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = kGold;
    ctx.beginPath();
    ctx.arc(-0.04 * gR, -0.05 * gR, gR * 0.84, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = isNight ? '#ead58c' : '#fff3a8';
    ctx.beginPath();
    ctx.arc(-0.28 * gR, -0.28 * gR, gR * 0.30, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Translucent fold lighting pass over middle strips so emblem catches the ripple
    for (let i = 2; i < N - 2; i++) {
      const u0 = i / N;
      const u1 = (i + 1) / N;
      const f = shadeAt((u0 + u1) * 0.5) - 0.96;
      if (Math.abs(f) > 0.03) {
        stripQuad(u0, u1, 0.08, 0.92, f > 0 ? `rgba(255,255,255,${(f * 0.95).toFixed(3)})` : `rgba(10,20,42,${(-f * 1.15).toFixed(3)})`);
      }
    }
    ctx.restore();
    return;
  }

  // Swiss flag: 12-strip crimson + warped white cross following cloth ripple
  const redBase = isNight ? [156, 38, 40] : [216, 38, 34];
  const whiteBase = isNight ? [208, 215, 228] : [250, 248, 244];
  for (let i = 0; i < N; i++) {
    const u0 = i / N;
    const u1 = (i + 1) / N;
    const sh = shadeAt((u0 + u1) * 0.5);
    stripQuad(u0, u1, 0, 1, rgb(redBase, sh));
    const wCol = rgb(whiteBase, sh);
    // Horizontal cross arm: u in [0.19, 0.81], v in [0.405, 0.595]
    const h0 = Math.max(u0, 0.19);
    const h1 = Math.min(u1, 0.81);
    if (h1 > h0) stripQuad(h0, h1, 0.405, 0.595, wCol);
    // Vertical cross arm: u in [0.405, 0.595], v in [0.19, 0.81]
    const v0 = Math.max(u0, 0.405);
    const v1 = Math.min(u1, 0.595);
    if (v1 > v0) stripQuad(v0, v1, 0.19, 0.81, wCol);
  }
  ctx.restore();
}

/**
 * Reusable expanding concentric isometric water-lap ripples.
 */
export function drawWaterRipples(ctx, x, y, s, tSec, opts = {}) {
  const count = opts.count != null ? opts.count : 2;
  const speed = opts.speed != null ? opts.speed : 0.42;
  const phaseOff = opts.phaseOff || 0;
  const minR = (opts.minR != null ? opts.minR : 1.8) * s;
  const maxR = (opts.maxR != null ? opts.maxR : 6.5) * s;
  const isNight = !!opts.isNight;
  const isSunset = !!opts.isSunset;
  const colRgb = opts.colRgb || (isNight ? '156, 206, 238' : (isSunset ? '255, 224, 182' : '232, 248, 255'));
  const baseAlpha = opts.alpha != null ? opts.alpha : (isNight ? 0.34 : 0.46);

  ctx.save();
  ctx.lineWidth = Math.max(0.75, 0.85 * s);
  for (let i = 0; i < count; i++) {
    const prog = (((tSec * speed + phaseOff + i / count) % 1) + 1) % 1;
    const rx = minR + prog * maxR;
    const ry = rx * 0.52;
    const a = (1.0 - prog) * baseAlpha;
    if (a <= 0.03) continue;
    ctx.strokeStyle = `rgba(${colRgb}, ${a.toFixed(2)})`;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Reusable pixel-art water splash plume (diving, duck dip, paddle impact).
 */
export function drawSplashPlume(ctx, x, y, s, progress, opts = {}) {
  if (progress <= 0 || progress >= 1) return;
  const isNight = !!opts.isNight;
  const isSunset = !!opts.isSunset;
  const scaleMul = opts.scaleMul != null ? opts.scaleMul : 1.0;
  const p = Math.max(0.85, s * scaleMul);
  const fade = 1.0 - progress;
  const colRgb = isNight ? '186, 220, 255' : (isSunset ? '255, 236, 208' : '244, 253, 255');

  ctx.save();
  // Expanding impact ring
  const rx = (1.6 + progress * 6.8) * p;
  ctx.strokeStyle = `rgba(${colRgb}, ${(fade * 0.72).toFixed(2)})`;
  ctx.lineWidth = Math.max(0.8, 1.0 * p);
  ctx.beginPath();
  ctx.ellipse(x, y, rx, rx * 0.52, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Rising/falling pixel droplets
  const drops = opts.drops || 5;
  ctx.fillStyle = `rgba(${colRgb}, ${(fade * 0.88).toFixed(2)})`;
  for (let i = 0; i < drops; i++) {
    const spread = (i - (drops - 1) * 0.5) / Math.max(1, (drops - 1) * 0.5);
    const dx = spread * (1.2 + progress * 4.2) * p;
    const arcH = Math.sin(progress * Math.PI) * (3.8 + (1 - Math.abs(spread)) * 2.6) * p;
    const dSz = Math.max(1, Math.round((1.4 - progress * 0.6) * p));
    ctx.fillRect(Math.round(x + dx - dSz * 0.5), Math.round(y - arcH - dSz * 0.5), dSz, dSz);
  }
  ctx.restore();
}

const PUFFS = new Map();

/** A round puff in three tones: shaded below, lit from the upper left, thinner towards its edge. */
function puff(rgb) {
  let c = PUFFS.get(rgb);
  if (c) return c;
  const n = 20;
  c = document.createElement('canvas');
  c.width = n;
  c.height = n;
  const g = c.getContext('2d');
  const img = g.createImageData(n, n);
  const [r0, g0, b0] = rgb.split(',').map(Number);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const dx = (x + 0.5) / n * 2 - 1;
      const dy = (y + 0.5) / n * 2 - 1;
      const d = Math.hypot(dx, dy);
      if (d > 0.96) continue;
      const lit = -0.5 * dx - 0.85 * dy;
      const tone = lit > 0.28 ? 1.04 : (lit > -0.32 ? 0.95 : 0.84);
      const i = (y * n + x) * 4;
      img.data[i] = Math.min(255, r0 * tone);
      img.data[i + 1] = Math.min(255, g0 * tone);
      img.data[i + 2] = Math.min(255, b0 * (tone * 0.7 + 0.3));
      img.data[i + 3] = d < 0.55 ? 255 : (d < 0.78 ? 190 : 100);
    }
  }
  g.putImageData(img, 0, 0);
  PUFFS.set(rgb, c);
  return c;
}

/** Smoke or steam from (x, y): round puffs that rise, grow, lean with the wind and thin out. */
export function drawSmokePuffs(ctx, x, y, s, tSec, wind, opts = {}) {
  const { count = 5, rate = 0.28, phaseOff = 0, drift = 18, rise = 22, baseSz = 1.8, growSz = 3.6, isNight = false, isSunset = false } = opts;
  const alphaMul = opts.alpha != null ? opts.alpha : (isNight ? 0.44 : 0.62);
  const wx = wind ? wind.wx : 0.96;
  const wy = wind ? wind.wy : -0.28;
  const sprite = puff(opts.colRgb || (isNight ? '150,166,196' : (isSunset ? '250,216,192' : '240,243,246')));
  const was = ctx.globalAlpha;
  for (let p = 0; p < count; p++) {
    const age = (((tSec * rate + phaseOff + p / count) % 1) + 1) % 1;
    const a = Math.min(1, age / 0.1) * Math.pow(1 - age, 1.3) * alphaMul;
    if (a <= 0.02) continue;
    const up = 1 - (1 - age) * (1 - age) * 0.6 - 0.4 * (1 - age);       // quick at the mouth, slower above
    const sz = Math.max(1.5, (baseSz + Math.sqrt(age) * growSz) * s);
    const px = x + (age * age * 0.6 + age * 0.4) * drift * s * wx + Math.sin(age * 5.8 + p * 1.7) * 0.5 * s;
    const py = y - sz * 0.3 - up * rise * s + age * rise * s * 0.22 * wy;
    ctx.globalAlpha = was * a;
    ctx.drawImage(sprite, px - sz * 0.5, py - sz * 0.5, sz, sz);
  }
  ctx.globalAlpha = was;
}

/** A round spot; `flat` squeezes it, for shadows and dust on the ground. */
export function drawSpot(g, x, y, r, colour, flat = 1) {
  g.fillStyle = colour;
  g.beginPath();
  g.ellipse(x, y, r, r * flat, 0, 0, 6.2832);
  g.fill();
}

/** A ball `lift` canvas points above the ground: its shadow, itself, and the light on it. */
export function drawBall(g, x, y, lift, r, colour) {
  r = Math.max(r, 1.05);
  drawSpot(g, x, y, r * 0.95, 'rgba(14, 22, 26, 0.34)', 0.5);
  drawSpot(g, x, y - lift - r * 0.8, r, colour);
  if (r > 1.6) drawSpot(g, x - r * 0.3, y - lift - r * 1.15, r * 0.4, 'rgba(255, 255, 255, 0.55)');
}
