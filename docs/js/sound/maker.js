/** Computes sounds away from the picture, so that nothing stutters. */
import { render } from './make.js?v=33.13';

self.onmessage = ({ data }) => { const r = render(data); self.postMessage({ name: data, ...r }, r.parts.map((p) => p.buffer)); };
