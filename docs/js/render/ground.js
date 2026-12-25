/**
 * The resting part of the picture (backdrop, painted tiles, neighbouring towns), kept in one canvas somewhat larger than
 * the view. Laying it down takes a single copy per frame. Moving the view copies another part of it; only the strips that
 * come into view are painted, and only the places where a tile has arrived or fades in are painted again.
 *
 * Coordinates: the canvas shows the world at one scale, with the world's origin at (ox, oy), always whole pixels. During a
 * zoom it is laid down a little enlarged or reduced and painted afresh only now and then; once the zoom has come to rest,
 * it is painted at exactly that scale.
 */

const LEAD = 0.6;                    // when the canvas moves on, so much of the margin goes to the side the view is heading for
const STRIP = 48;                    // pixels painted ahead when a strip comes into view
const AHEAD = 1.1;                   // a zoom paints the canvas for a scale it is about to reach ...
const STRETCH = 1.3;                 // ... and lays it down enlarged or reduced by up to this much

const cut = (a, b) => {
  const r = { x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) };
  return r.x1 > r.x0 && r.y1 > r.y0 ? r : null;
};
const holds = (a, b) => a.x0 <= b.x0 && a.y0 <= b.y0 && a.x1 >= b.x1 && a.y1 >= b.y1;

/**
 * `paint(g, scale, ox, oy, rect)` paints everything that rests inside `rect`, with the world's origin at (ox, oy) of `g`.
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
  let done = null;                   // the painted part of the canvas
  let lastX = 0;
  let lastY = 0;
  const stats = { full: 0, strips: 0, patches: 0, moves: 0, zooms: 0 };

  function part(rect) {
    const { g } = front;
    g.save();
    g.beginPath();
    g.rect(rect.x0, rect.y0, rect.x1 - rect.x0, rect.y1 - rect.y0);
    g.clip();
    paint(g, scale, ox, oy, rect);
    g.restore();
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
   * Lays the view, with the origin of the world at (x, y), onto `g`; fractions of a pixel are blended. `what`: everything
   * besides the scale that the whole canvas depends on.
   */
  function show(g, viewW, viewH, x, y, atScale, what) {
    fit(viewW, viewH);
    if (key !== what || scale !== atScale) { key = what; scale = atScale; done = null; }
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
  }

  /** The same while the scale changes; `grown`: by how much since the last picture. */
  function zoom(g, viewW, viewH, x, y, atScale, what, grown) {
    fit(viewW, viewH);
    lastX = Math.ceil(x);
    lastY = Math.ceil(y);
    let k = atScale / scale;
    // the part of the canvas the view shows, with a pixel to blend with
    const seen = () => ({ x0: Math.floor(ox - x / k) - 1, y0: Math.floor(oy - y / k) - 1, x1: Math.ceil(ox + (viewW - x) / k) + 1, y1: Math.ceil(oy + (viewH - y) / k) + 1 });
    let see = seen();
    const usable = done && key === what && k < STRETCH && k > 1 / STRETCH && holds({ x0: 0, y0: 0, x1: w, y1: h }, see) && cut(done, see);
    if (usable) {
      patch();
      if (!holds(done, see)) reach(see, margin / 2);
    } else {
      key = what;
      // at a slow pace of pictures each step is large, and painting ahead would hardly serve twice
      const room = Math.max(1, Math.min((w - 4) / viewW, (h - 4) / viewH));
      const ahead = Math.abs(Math.log(grown)) < 0.07 ? Math.min(AHEAD, room) : 1;
      scale = grown > 1 ? atScale * ahead : atScale / ahead;
      k = atScale / scale;
      ox = Math.round(w / 2 + (x - viewW / 2) / k);
      oy = Math.round(h / 2 + (y - viewH / 2) / k);
      see = seen();
      begin(see);
    }
    stats.zooms++;
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'low';
    g.drawImage(front.c, see.x0, see.y0, see.x1 - see.x0, see.y1 - see.y0, x + (see.x0 - ox) * k, y + (see.y0 - oy) * k, (see.x1 - see.x0) * k, (see.y1 - see.y0) * k);
  }

  return { show, zoom, forget: () => { done = null; }, getStats: () => ({ ...stats, margin, w, h }) };
}
