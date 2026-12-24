/**
 * Reads the depth map and the surface map off the main thread and hands the arrays over without copying.
 *   in: { url, kind: 'depth' | 'surface' }   out: { ok, result } (see unpackPicture in depth.js)
 */
import { unpackPicture } from './depth.js?v=20.0';

self.onmessage = async (ev) => {
  try {
    const res = await fetch(ev.data.url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const bmp = await createImageBitmap(await res.blob(), { colorSpaceConversion: 'none' });
    const { width: w, height: h } = bmp;
    const g = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
    g.drawImage(bmp, 0, 0);
    bmp.close();
    const result = unpackPicture(g.getImageData(0, 0, w, h).data, w, h, ev.data.kind);
    self.postMessage({ ok: true, result }, ev.data.kind === 'depth' ? [result.u16.buffer, result.occ.buffer] : [result.codes.buffer]);
  } catch (err) {
    self.postMessage({ ok: false, error: String(err) });
  }
};
