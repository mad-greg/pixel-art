/** The store of sounds: small files that are fetched when something near the view needs them, and forgotten when nobody has for a while. */
import { build, canMake, render } from './make.js?v=33.10';

const RATE = 32000;                                                    // none of the recordings holds more; decoded at this rate they take less memory

export function createBank(ctx, { base = 'assets/sound/', ver = '', room = 48e6 } = {}) {
  const items = new Map(), queue = [];
  let index = null, busy = 0, asked = null, loaded = 0, bytes = 0, decoder;

  function decode(data) {
    if (decoder === undefined) { try { decoder = new OfflineAudioContext(1, 1, RATE); } catch { decoder = null; } }      // a very old Safari wants 44100
    return (decoder || ctx).decodeAudioData(data.slice(0)).catch(() => ctx.decodeAudioData(data));
  }
  let maker = null;
  const made = (name, r) => { const it = items.get(name); if (it) Object.assign(it, build(ctx, r), { state: 'here', made: true }); };
  function compute(name) {
    if (maker === null) {
      try { maker = new Worker(new URL('./maker.js?v=33.10', import.meta.url), { type: 'module' }); maker.onmessage = ({ data }) => made(data.name, data); maker.onerror = () => { maker = false; for (const i of items.values()) if (i.state === 'asked' && canMake(i.name)) made(i.name, render(i.name)); }; } catch { maker = false; }
    }
    if (maker) maker.postMessage(name); else made(name, render(name));
  }
  function start() {
    if (!asked) asked = fetch(`${base}index.json?v=${ver}`).then((r) => (r.ok ? r.json() : null)).then((d) => { index = d ? d.sounds || d : {}; next(); }).catch(() => { asked = null; });
    return asked;
  }
  function next() {
    while (index && busy < 4 && queue.length) {
      const it = queue.shift();
      if (!index[it.name]) { it.state = 'none'; continue; }
      busy++;
      fetch(`${base}${it.name}.mp3?v=${ver}`).then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
        .then((d) => { bytes += d.byteLength; return decode(d); })
        .then((b) => { it.buffer = b; it.at = index[it.name].at; it.db = index[it.name].db; it.loop = index[it.name].loop || 0; it.state = 'here'; loaded++; })
        .catch(() => { it.state = 'failed'; it.again = ctx.currentTime + 20; })
        .finally(() => { busy--; next(); });
    }
  }
  /** The sound if it is here; otherwise it is sent for and null comes back. */
  function get(name) {
    let it = items.get(name);
    if (!it) {
      items.set(name, it = { name, state: 'asked', used: 0 });
      if (canMake(name)) compute(name); else { start(); queue.push(it); next(); }
    } else if (it.state === 'failed' && ctx.currentTime > it.again) { it.state = 'asked'; queue.push(it); next(); }
    it.used = ctx.currentTime;
    return it.state === 'here' ? it : null;
  }
  /** Lets go of what has not been used for longest when all of it together takes too much memory. */
  function tidy() {
    const here = [...items.values()].filter((i) => i.state === 'here' && !i.made);
    let sum = here.reduce((n, i) => n + i.buffer.length * 4, 0);
    for (const i of here.sort((a, b) => a.used - b.used)) { if (sum < room || ctx.currentTime - i.used < 45) break; sum -= i.buffer.length * 4; items.delete(i.name); loaded--; }
  }
  return { get, start, tidy, get loaded() { return loaded; }, get bytes() { return bytes; }, get idle() { return !!index && !busy && !queue.length; }, items };
}
