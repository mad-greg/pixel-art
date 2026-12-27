/** Computes sounds away from the picture, so that nothing stutters. */
import { render } from './make.js?v=22.4';

self.onmessage = ({ data }) => { const r = render(data); self.postMessage({ name: data, ...r }, r.parts.map((p) => p.buffer)); };
