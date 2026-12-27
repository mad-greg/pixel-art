/**
 * The resting part of the picture (backdrop, painted tiles, neighbouring towns), kept in one canvas somewhat larger than
 * the view. Laying it down takes a single copy per frame. Moving the view copies another part of it; only the strips that
 * come into view are painted, and only the places where a tile has arrived or fades in are painted again.
 *
 * Coordinates: the canvas shows the world at one scale, with the world's origin at (ox, oy), always whole pixels. During a
 * zoom it is laid down enlarged or reduced, while the ground for the scale the zoom is heading for is painted on a second
 * canvas, a slice with each picture; when that one is finished the two change places. The same happens once the zoom has
 * come to rest, now for exactly that scale. No picture ever has to paint the whole ground.
 */

const LEAD = 0.6;                    // when the canvas moves on, so much of the margin goes to the side the view is heading for
const STRIP = 48;                    // pixels painted ahead when a strip comes into view
const AHEAD = 1.4;                   // a zoom paints the ground for a scale it is about to reach, at most so far ahead
const SOON = 1.05;                   // a slow zoom begins with it once the present one is enlarged or reduced by so much
const STRETCH = 1.4;                 // it should be finished before it is by so much (a fast one, where no eye can follow, by more)
const FAST = 0.012;                  // a zoom is fast from so much growth with every picture (logarithm of the scale)
const SLICES = 6;                    // so many pictures share the work

const cut = (a, b) => {
  const r = { x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) };
  return r.x1 > r.x0 && r.y1 > r.y0 ? r : null;
};
const holds = (a, b) => a.x0 <= b.x0 && a.y0 <= b.y0 && a.x1 >= b.x1 && a.y1 >= b.y1;

/**
 * `paint(g, scale, ox, oy, rect, quick)` paints everything that rests inside `rect`, with the world's origin at (ox, oy) of `g`;
 * `quick`: it will soon be replaced, so the simplest scaling is good enough.
 * `changed(scale, ox, oy, rect, fresh)` gives the rectangles inside `rect` that look different since they were painted; `fresh`:
 * nothing is painted yet, just remember how things look now.
 */
export function createGround({ paint, changed }) {
  const sheet = () => {
    const c = document.createElement('canvas');
    return { c, g: c.getContext('2d', { alpha: false }) };
  };
  let front = null;
  let back = null;
  let margin = 0;
  let w = 0;
  let h = 0;
  let key = '';
  let scale = 0;
  let ox = 0;
  let oy = 0;
  let place = '';                    // light, season and size of the world: ground painted for others is of no use
  let rough = false;                 // painted quickly, during a zoom
  let next = null;                   // the ground being painted on the other canvas: { key, scale, ox, oy, see, at, quick }
  let done = null;                   // the painted part of the canvas
  let lastX = 0;
  let lastY = 0;
  const stats = { full: 0, strips: 0, patches: 0, moves: 0, zooms: 0, slices: 0 };

  function part(rect) {
    const { g } = front;
    g.save();
    g.beginPath();
    g.rect(rect.x0, rect.y0, rect.x1 - rect.x0, rect.y1 - rect.y0);
    g.clip();
    paint(g, scale, ox, oy, rect, rough);
    g.restore();
  }

  /** Starts the ground for another scale on the other canvas, as large as it can be around the view. */
  function start(viewW, viewH, x, y, atScale, toScale, what, quick) {
    const k = atScale / toScale;
    const mx = Math.round(w / 2 + (x - viewW / 2) / k);
    const my = Math.round(h / 2 + (y - viewH / 2) / k);
    const see = quick ? { x0: 0, y0: 0, x1: w, y1: h } : { x0: Math.max(0, mx - Math.ceil(x) - STRIP), y0: Math.max(0, my - Math.ceil(y) - STRIP), x1: Math.min(w, mx - Math.floor(x) + viewW + STRIP), y1: Math.min(h, my - Math.floor(y) + viewH + STRIP) };
    next = { key: what, scale: toScale, ox: mx, oy: my, see, at: see.y0, quick };
    changed(toScale, mx, my, { x0: 0, y0: 0, x1: w, y1: h }, true);
  }

  /** Paints the next slices of it; the two canvases change places when it is finished. */
  function goOn(slices) {
    const { see } = next;
    const y1 = Math.min(see.y1, next.at + Math.ceil(((see.y1 - see.y0) / SLICES) * slices));
    const { g } = back;
    const rect = { x0: see.x0, y0: next.at, x1: see.x1, y1 };
    g.save();
    g.beginPath();
    g.rect(rect.x0, rect.y0, rect.x1 - rect.x0, rect.y1 - rect.y0);
    g.clip();
    paint(g, next.scale, next.ox, next.oy, rect, next.quick);
    g.restore();
    stats.slices++;
    next.at = y1;
    if (y1 < see.y1) return false;
    [front, back] = [back, front];
    ({ key, scale, ox, oy } = next);
    rough = next.quick;
    done = see;
    next = null;
    return true;
  }

  /** Lays the ground down enlarged or reduced. What the view shows beyond its rim is painted at once, quickly. */
  function stretch(g, viewW, viewH, x, y, atScale) {
    const k = atScale / scale;
    const r = { x0: x + (done.x0 - ox) * k, y0: y + (done.y0 - oy) * k, x1: x + (done.x1 - ox) * k, y1: y + (done.y1 - oy) * k };
    const view = { x0: 0, y0: 0, x1: viewW, y1: viewH };
    const fill = (x0, y0, x1, y1) => {
      const q = cut({ x0: Math.floor(x0), y0: Math.floor(y0), x1: Math.ceil(x1), y1: Math.ceil(y1) }, view);
      if (!q) return;
      g.save();
      g.beginPath();
      g.rect(q.x0, q.y0, q.x1 - q.x0, q.y1 - q.y0);
      g.clip();
      paint(g, atScale, x, y, q, true);
      g.restore();
    };
    if (r.y0 > 0) fill(0, 0, viewW, r.y0 + 1);
    if (r.y1 < viewH) fill(0, r.y1 - 1, viewW, viewH);
    if (r.x0 > 0) fill(0, r.y0, r.x0 + 1, r.y1);
    if (r.x1 < viewW) fill(r.x1 - 1, r.y0, viewW, r.y1);
    const see = cut({ x0: Math.floor(ox - x / k) - 1, y0: Math.floor(oy - y / k) - 1, x1: Math.ceil(ox + (viewW - x) / k) + 1, y1: Math.ceil(oy + (viewH - y) / k) + 1 }, done);
    if (!see) return;
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'low';
    g.drawImage(front.c, see.x0, see.y0, see.x1 - see.x0, see.y1 - see.y0, x + (see.x0 - ox) * k, y + (see.y0 - oy) * k, (see.x1 - see.x0) * k, (see.y1 - see.y0) * k);
  }

  /** Paints what is missing so that the painted part reaches from its present sides to those of `want`. */
  function grow(want) {
    const add = (x0, y0, x1, y1) => { if (x1 > x0 && y1 > y0) { part({ x0, y0, x1, y1 }); stats.strips++; } };
    add(want.x0, done.y0, done.x0, done.y1);
    add(done.x1, done.y0, want.x1, done.y1);
    done.x0 = Math.min(done.x0, want.x0);
    done.x1 = Math.max(done.x1, want.x1);
    add(done.x0, want.y0, done.x1, done.y0);
    add(done.x0, done.y1, done.x1, want.y1);
    done.y0 = Math.min(done.y0, want.y0);
    done.y1 = Math.max(done.y1, want.y1);
  }

  /** Makes the canvases fit the view; whatever was painted is lost if they change. */
  function fit(viewW, viewH) {
    const m = Math.round(Math.min(320, Math.max(128, Math.max(viewW, viewH) * 0.14)) / 32) * 32;
    if (front && margin === m && w === viewW + 2 * m && h === viewH + 2 * m) return;
    front = front || sheet();
    back = back || sheet();
    margin = m;
    w = viewW + 2 * m;
    h = viewH + 2 * m;
    for (const s of [front, back]) { s.c.width = w; s.c.height = h; }
    done = null;
    next = null;
  }

  function begin(see) {
    changed(scale, ox, oy, { x0: 0, y0: 0, x1: w, y1: h }, true);
    part(see);
    done = see;
    stats.full++;
  }

  /** Paints again what looks different by now; gives back how many places that were. */
  function patch() {
    let n = 0;
    for (const r of changed(scale, ox, oy, { x0: 0, y0: 0, x1: w, y1: h }, false)) {
      const p = cut(r, done);
      if (p) { part(p); n++; }
    }
    stats.patches += n;
    return n;
  }

  /** Paints what `see` lacks, and `more` pixels beyond, so that a moving view does not ask for a narrow strip every time. */
  function reach(see, more) {
    grow({
      x0: done.x0 > see.x0 ? Math.max(0, see.x0 - more) : done.x0,
      y0: done.y0 > see.y0 ? Math.max(0, see.y0 - more) : done.y0,
      x1: done.x1 < see.x1 ? Math.min(w, see.x1 + more) : done.x1,
      y1: done.y1 < see.y1 ? Math.min(h, see.y1 + more) : done.y1,
    });
  }

  /**
   * Lays the view, with the origin of the world at (x, y), onto `g`; fractions of a pixel are blended. `what`: which
   * pictures it is made of (others may take their place slice by slice); `where`: what must not be mixed, such as the light.
   * True while a finer ground is still to come.
   */
  function show(g, viewW, viewH, x, y, atScale, what, where) {
    fit(viewW, viewH);
    if (place !== where) { place = where; done = null; next = null; }
    if (done && (key !== what || scale !== atScale || rough)) {        // the zoom is over: exactly this scale, slice by slice
      if (!next || next.key !== what || next.scale !== atScale || next.quick) start(viewW, viewH, x, y, atScale, atScale, what, false);
      if (!goOn(1)) {
        stretch(g, viewW, viewH, x, y, atScale);
        lastX = Math.ceil(x);
        lastY = Math.ceil(y);
        return true;
      }
    } else next = null;
    if (!done) { key = what; scale = atScale; rough = false; }
    const viewX = Math.ceil(x - 1e-6);
    const viewY = Math.ceil(y - 1e-6);
    const partX = Math.max(0, viewX - x);
    const partY = Math.max(0, viewY - y);
    const seeW = viewW + (partX > 0 ? 1 : 0);
    const seeH = viewH + (partY > 0 ? 1 : 0);
    const dirX = viewX - lastX;
    const dirY = viewY - lastY;
    lastX = viewX;
    lastY = viewY;

    const seen = () => ({ x0: ox - viewX, y0: oy - viewY, x1: ox - viewX + seeW, y1: oy - viewY + seeH });
    const sheetRect = { x0: 0, y0: 0, x1: w, y1: h };
    let see = seen();
    if (done && !holds(sheetRect, see)) {
      // the view has reached the rim: carry over what is still of use and go on with the view in the middle
      const nx = viewX + margin + Math.round(Math.sign(dirX) * margin * LEAD);
      const ny = viewY + margin + Math.round(Math.sign(dirY) * margin * LEAD);
      const dx = nx - ox;
      const dy = ny - oy;
      const keep = cut({ x0: done.x0 + dx, y0: done.y0 + dy, x1: done.x1 + dx, y1: done.y1 + dy }, sheetRect);
      if (keep) {
        back.g.drawImage(front.c, keep.x0 - dx, keep.y0 - dy, keep.x1 - keep.x0, keep.y1 - keep.y0, keep.x0, keep.y0, keep.x1 - keep.x0, keep.y1 - keep.y0);
        [front, back] = [back, front];
        stats.moves++;
      }
      done = keep;
      ox = nx;
      oy = ny;
      see = seen();
    }
    if (done && !cut(done, see)) done = null;
    if (!done) {
      ox = viewX + margin;
      oy = viewY + margin;
      see = seen();
      begin(see);
    } else {
      const patched = patch();
      if (!holds(done, see)) reach(see, STRIP);
      else if (!patched && !holds(done, sheetRect)) {
        // one strip ahead per frame, first on the side the view is heading for
        const s = Math.ceil(margin / 2);
        const sides = [
          [done.x0 > 0, dirX, () => ({ ...done, x0: Math.max(0, done.x0 - s) })],
          [done.x1 < w, -dirX, () => ({ ...done, x1: Math.min(w, done.x1 + s) })],
          [done.y0 > 0, dirY, () => ({ ...done, y0: Math.max(0, done.y0 - s) })],
          [done.y1 < h, -dirY, () => ({ ...done, y1: Math.min(h, done.y1 + s) })],
        ].filter((side) => side[0]).sort((a, b) => b[1] - a[1]);
        grow(sides[0][2]());
      }
    }
    g.imageSmoothingEnabled = partX > 0 || partY > 0;
    g.imageSmoothingQuality = 'low';
    g.drawImage(front.c, see.x0, see.y0, seeW, seeH, -partX, -partY, seeW, seeH);
    return false;
  }

  /** The same while the scale changes; `grown`: by how much since the last picture. */
  function zoom(g, viewW, viewH, x, y, atScale, what, where, grown) {
    fit(viewW, viewH);
    if (place !== where) { place = where; done = null; next = null; }
    lastX = Math.ceil(x);
    lastY = Math.ceil(y);
    stats.zooms++;
    if (!done) {                                                       // nothing to stretch: this once all of it
      key = what; scale = atScale; rough = true;
      ox = Math.round(w / 2 + x - viewW / 2);
      oy = Math.round(h / 2 + y - viewH / 2);
      begin({ x0: 0, y0: 0, x1: w, y1: h });
    }
    const off = (s0) => Math.abs(Math.log(atScale / s0));
    const pace = Math.max(0.004, Math.min(0.25, Math.abs(Math.log(grown || 1))));
    const most = Math.log(STRETCH) + (grown > 1 ? Math.min(0.25, pace * 5) : 0);
    if (next && (next.key !== what || !next.quick || off(next.scale) > Math.log(AHEAD) + 0.1)) next = null;      // it has turned round, or needs other pictures
    // a slow zoom stays sharp; a fast one begins only just in time, so that it does not paint ground nobody gets to see
    if (!next && (key !== what || (off(scale) > Math.log(SOON) && (pace < FAST || most - off(scale) < pace * (SLICES + 2))))) {
      const ahead = Math.min(AHEAD, Math.exp(pace * (SLICES + 1)));
      start(viewW, viewH, x, y, atScale, grown > 1 ? atScale * ahead : atScale / ahead, what, true);
    }
    if (next) {
      const pictures = Math.max(1, (most - off(scale)) / pace);        // left until the present ground is stretched too far
      const left = ((next.see.y1 - next.at) / (next.see.y1 - next.see.y0)) * SLICES;
      goOn(Math.max(1, Math.min(2, Math.ceil(left / pictures))));
    } else patch();
    stretch(g, viewW, viewH, x, y, atScale);
  }

  return { show, zoom, forget: () => { done = null; next = null; }, getStats: () => ({ ...stats, margin, w, h, exact: !!done && !rough && !next }) };
}
