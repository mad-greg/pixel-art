/**
 * Same-origin Web Worker for off-main-thread 16-bit Z-buffer depth map decoding.
 * Fetches kilchberg_depth.png, decodes via createImageBitmap + OffscreenCanvas,
 * unpacks depthU16 (Uint16Array) and occMask (Uint8Array), and transfers both
 * ArrayBuffers zero-copy back to the main thread.
 */
self.onmessage = async (ev) => {
  try {
    const res = await fetch(ev.data.url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const bmp = await createImageBitmap(blob);
    const w = bmp.width;
    const h = bmp.height;
    const oc = new OffscreenCanvas(w, h);
    const octx = oc.getContext('2d', { willReadFrequently: true });
    octx.drawImage(bmp, 0, 0);
    if (typeof bmp.close === 'function') bmp.close();
    const rgba = octx.getImageData(0, 0, w, h).data;
    oc.width = 0;
    oc.height = 0;
    const total = w * h;
    const u16 = new Uint16Array(total);
    const occ = new Uint8Array(total);
    for (let i = 0, p = 0; i < total; i++, p += 4) {
      u16[i] = (rgba[p] << 8) | rgba[p + 1];
      occ[i] = rgba[p + 2] > 128 ? 1 : 0;
    }
    self.postMessage({ ok: true, w, h, u16, occ }, [u16.buffer, occ.buffer]);
  } catch (err) {
    self.postMessage({ ok: false, error: String(err) });
  }
};
