/** Computes sounds away from the picture, so that nothing stutters. */
import { render } from './make.js?v=27.2';

self.onmessage = ({ data }) => { const r = render(data); self.postMessage({ name: data, ...r }, r.parts.map((p) => p.buffer)); };
