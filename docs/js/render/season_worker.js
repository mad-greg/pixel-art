/**
 * Off-main-thread 1:1 continuous phenology / snow / wetness tile shader (ES module worker).
 *
 * Runs the exact same pure `shadeSeasonalPixels()` kernel as the main thread
 * (imported verbatim from seasons.js), accepting both legacy season strings
 * ('spring'|'summer'|'autumn'|'winter') and continuous phase keys ('p<doy>w<wet>'),
 * so shaded tiles are bit-identical while the ~20-60 ms per-tile pixel pass never
 * blocks pan/zoom frames.
 *
 * Protocol:
 *   { type: 'env', version, surf, surfW, surfH, masks }   -> stores shared classification + masks
 *   { type: 'job', id, version, bmp, w, h, season, cov, mode, u0, v0, u1, v1 }
 *        -> replies { type: 'done', id, version, bmp } (ImageBitmap transferred) or { type: 'fail', id }
 */
import { shadeSeasonalPixels, resolveMaskAccessors } from './seasons.js?v=16.10';

let env = null;
let canvas = null;
let ctx = null;

function ensureCanvas(w, h) {
  if (!canvas) {
    canvas = new OffscreenCanvas(w, h);
    ctx = canvas.getContext('2d', { willReadFrequently: true });
  }
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  return ctx;
}

self.onmessage = (ev) => {
  const msg = ev.data;
  if (!msg) return;
  if (msg.type === 'env') {
    env = {
      version: msg.version,
      surf: msg.surf || null,
      surfW: msg.surfW || 0,
      surfH: msg.surfH || 0,
      m: resolveMaskAccessors(msg.masks || null),
    };
    return;
  }
  if (msg.type !== 'job') return;
  const { id, version, bmp, rgba, w, h } = msg;
  try {
    if (!env || env.version !== version) throw new Error('stale env');
    const g = ensureCanvas(w, h);
    let imgData;
    if (rgba) {
      imgData = new ImageData(new Uint8ClampedArray(rgba), w, h);
    } else {
      g.clearRect(0, 0, w, h);
      g.drawImage(bmp, 0, 0, w, h);
      if (bmp && typeof bmp.close === 'function') bmp.close();
      imgData = g.getImageData(0, 0, w, h);
    }
    shadeSeasonalPixels(
      imgData.data, w, h, msg.season, msg.cov, msg.mode,
      msg.u0, msg.v0, msg.u1, msg.v1, env.m, env.surf, env.surfW, env.surfH,
    );
    g.putImageData(imgData, 0, 0);
    const out = canvas.transferToImageBitmap();
    self.postMessage({ type: 'done', id, version, bmp: out }, [out]);
  } catch (err) {
    if (bmp && typeof bmp.close === 'function') {
      try { bmp.close(); } catch (_) { /* ignore */ }
    }
    self.postMessage({ type: 'fail', id, error: String(err && err.message ? err.message : err) });
  }
};
