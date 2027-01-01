/**
 * Puts seasonal tiles together off the main thread (see seasons.js).
 *   in:  { id, look, mode, blobs, x0, y0, step, size? }
 *   out: { id, bmp } with the ImageBitmap transferred, or { id, error }
 */
import { runComposeJob } from './seasons.js?v=33.14';

let last = Promise.resolve();

self.onmessage = (ev) => {
  const job = ev.data;
  last = last.then(async () => {
    try {
      const bmp = await runComposeJob(job);
      self.postMessage({ id: job.id, bmp }, [bmp]);
    } catch (err) {
      self.postMessage({ id: job.id, error: String(err && err.message ? err.message : err) });
    }
  });
};
