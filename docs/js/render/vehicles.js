/**
 * Small drawing helpers shared by the living layer: crisp rectangles, colours per light, a simple projection.
 * The vehicles themselves: wheels.js (road), rail.js (trains), boats.js (lake).
 */

let _snapVehiclePixels = false;
export function setDeterministicVehicleSnap(snap) {
  _snapVehiclePixels = !!snap;
}

export function drawPixelRectWorld(targetCtx, cam, wx, wy, pw, ph, fillStyle, wScale) {
  const { scale, offsetX, offsetY, width: canvasW, height: canvasH } = cam;
  const rawSx = offsetX + wx * scale;
  const rawSy = offsetY + wy * scale;
  const sx = _snapVehiclePixels ? Math.round(rawSx) : rawSx;
  const sy = _snapVehiclePixels ? Math.round(rawSy) : rawSy;
  if (sx < -20 || sx > canvasW + 20 || sy < -20 || sy > canvasH + 20) return;
  const sw = Math.max(1, Math.round(pw * wScale * scale));
  const sh = Math.max(1, Math.round(ph * wScale * scale));
  targetCtx.fillStyle = fillStyle;
  targetCtx.fillRect(sx, sy, sw, sh);
}

const _shadeHexCache = new Map();

export function shadeHex(hex, factor, mode) {
  const key = `${hex}|${mode || 'day'}|${factor === 1 ? '1' : Number(factor).toFixed(4)}`;
  const hit = _shadeHexCache.get(key);
  if (hit !== undefined) return hit;
  let r = parseInt(hex.slice(1, 3), 16);
  let g = parseInt(hex.slice(3, 5), 16);
  let b = parseInt(hex.slice(5, 7), 16);
  if (mode === 'sunset') {
    r = Math.min(255, r * 1.12 + 10);
    g = Math.min(255, g * 0.94 + 4);
    b = Math.max(0, b * 0.80);
  } else if (mode === 'night') {
    r = r * 0.44 + 8;
    g = g * 0.50 + 12;
    b = Math.min(255, b * 0.72 + 24);
  }
  r = Math.max(0, Math.min(255, Math.round(r * factor)));
  g = Math.max(0, Math.min(255, Math.round(g * factor)));
  b = Math.max(0, Math.min(255, Math.round(b * factor)));
  const res = `rgb(${r},${g},${b})`;
  if (_shadeHexCache.size >= 4096) _shadeHexCache.clear();
  _shadeHexCache.set(key, res);
  return res;
}

export function makeScreenIsoBasis(cam, wx, wy, tx, ty, wScale) {
  const { scale, offsetX, offsetY } = cam;
  const s = scale * wScale;
  const cx = offsetX + wx * scale;
  const cy = offsetY + wy * scale;
  const isoScaleY = 0.55;
  const gx = tx;
  const gy = ty / isoScaleY;
  const gMag = Math.hypot(gx, gy) || 1;
  const rx = -gy / gMag;
  const ry = (gx / gMag) * isoScaleY;
  const proj = (l, w, z) => [
    cx + (l * tx + w * rx) * s,
    cy + (l * ty + w * ry - z * 0.84) * s,
  ];
  const dirShade = (nl, nw) => {
    const nx = nl * tx + nw * rx;
    const ny = nl * ty + nw * ry;
    const nm = Math.hypot(nx, ny) || 1;
    const dot = (nx / nm) * (-0.72) + (ny / nm) * (-0.69);
    return 0.78 + Math.max(-1, Math.min(1, dot)) * 0.26;
  };
  return { cx, cy, s, tx, ty, rx, ry, proj, dirShade };
}

export function fillPoly(targetCtx, pts, fill, stroke = null, lw = 1) {
  targetCtx.beginPath();
  targetCtx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) targetCtx.lineTo(pts[i][0], pts[i][1]);
  targetCtx.closePath();
  targetCtx.fillStyle = fill;
  targetCtx.fill();
  if (stroke) {
    targetCtx.strokeStyle = stroke;
    targetCtx.lineWidth = lw;
    targetCtx.stroke();
  }
}

