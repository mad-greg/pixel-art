/**
 * Paints the neighbouring towns off the main thread (see towns.js).
 *   in:  { load, version } once, then { id, mode, look, level, cx, cy }
 *   out: { info } or { info: null }, then { id, bmp, ms } with the ImageBitmap transferred (null: nothing to see there)
 */
import { createTownPainter } from './towns.js?v=33.13';

const painter = createTownPainter();

self.onmessage = async (ev) => {
  const m = ev.data;
  if (m.load) {
    await painter.load(m.load, m.version).catch(() => false);
    self.postMessage({ info: painter.info() });
    return;
  }
  const t0 = performance.now();
  const c = painter.paint(m.mode, m.look, m.level, m.cx, m.cy);
  const bmp = c ? c.transferToImageBitmap() : null;
  self.postMessage({ id: m.id, bmp, ms: performance.now() - t0 }, bmp ? [bmp] : []);
};
