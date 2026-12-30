/**
 * The lens of the cinema mode (ui/cinema.js), painted over the finished picture:
 *
 *   between two shots   the picture is torn away along the map, the map itself rushes by, and the next picture comes to rest
 *   blur of movement    copies laid over each other, each shifted by half as much as the one before: six copies blur like sixty-four
 *   miniature           above and below the middle the picture gets soft, as in a photograph of a real model
 *
 * All soft pictures are painted small and enlarged. What rushes by is the overview of the whole map, which is always there: nothing has to load for it.
 */
const SMALL = 6, SOFT = 5, clamp01 = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x), smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const sheet = (alpha) => { const c = document.createElement('canvas'); return { c, g: c.getContext('2d', { alpha }) }; };

export function createLens() {
  let a = null, b = null, old = null, live = null, soft = null, mask = null, shown = false, before = null, mix = null, puffs = null;
  const top = sheet(true), small1 = sheet(false); top.c.className = 'lens-layer'; top.c.style.display = 'none'; top.c.setAttribute('aria-hidden', 'true');
  const size = (s, w, h) => { if (s.c.width !== w || s.c.height !== h) { s.c.width = w; s.c.height = h; } };

  /** Keeps the last picture of the old shot. `map`: { ov, W, H, backdrop } the overview it belonged to. */
  function keep(canvas, map, dpr) {
    if (!old) old = sheet(false); size(old, canvas.width, canvas.height); old.g.globalCompositeOperation = 'copy'; old.g.drawImage(canvas, 0, 0); before = { ...map, dpr };
  }

  /** Paints the map as seen by the camera at (x, y) with zoom z, and over it a finished picture that was taken at `at`. */
  function scene(g, w, h, per, map, x, y, z, pic, at, dpr) {
    const s = z * per, f = pic ? z / at.z : 1, pw = pic ? (pic.width / dpr) * per * f : 0, ph = pic ? (pic.height / dpr) * per * f : 0, dx = pic ? w / 2 + (at.x - x) * s - pw / 2 : 0, dy = pic ? h / 2 + (at.y - y) * s - ph / 2 : 0;
    const l0 = Math.max(0, Math.ceil(dx) + 2), t0 = Math.max(0, Math.ceil(dy) + 2), r0 = Math.min(w, Math.floor(dx + pw) - 2), b0 = Math.min(h, Math.floor(dy + ph) - 2), lies = r0 > l0 && b0 > t0;      // what the finished picture covers: no map is needed there
    g.globalAlpha = 1; g.imageSmoothingEnabled = true;
    if (!lies || l0 > 0 || t0 > 0 || r0 < w || b0 < h) {
      g.save(); if (lies) { g.beginPath(); g.rect(0, 0, w, t0); g.rect(0, b0, w, h - b0); g.rect(0, t0, l0, b0 - t0); g.rect(r0, t0, w - r0, b0 - t0); g.clip(); }
      g.fillStyle = map.backdrop; g.fillRect(0, 0, w, h);
      if (map.ov) {
        const l = w / 2 - x * s, t = h / 2 - y * s, mw = map.W * s, mh = map.H * s; if (l > 0 || t > 0 || l + mw < w || t + mh < h) g.drawImage(map.ov, l - mw * 0.35, t - mh * 0.35, mw * 1.7, mh * 1.7);      // the blur reaches out over the edge: more of the same there, nothing dark
        g.drawImage(map.ov, l, t, mw, mh);
      }
      g.restore();
    }
    if (lies) g.drawImage(pic, dx, dy, pw, ph);
  }

  /** Blurs `a` along (dx, dy), or outwards from the middle when `grow` is given; the result is in the returned sheet. */
  function smear(p, q, w, h, dx, dy, grow = 0) {
    for (let i = 1; i <= 6; i++) {
      const f = 1 / 2 ** i; q.g.globalAlpha = 1; q.g.drawImage(p.c, 0, 0); q.g.globalAlpha = 0.5;
      if (grow) { const k = Math.exp(grow * f); q.g.drawImage(p.c, (w - w * k) / 2, (h - h * k) / 2, w * k, h * k); } else q.g.drawImage(p.c, dx * f, dy * f);
      const s = p; p = q; q = s;
    }
    q.g.globalAlpha = 1; p.g.globalAlpha = 1; return p;
  }
  const small = (canvas, dpr, rim = 1) => { const w = Math.max(8, Math.ceil((canvas.width * rim) / dpr / SMALL)), h = Math.max(8, Math.ceil((canvas.height * rim) / dpr / SMALL)); if (!a) { a = sheet(false); b = sheet(false); } size(a, w, h); size(b, w, h); return [w, h, w / (canvas.width / dpr)]; };
  function lay(g, canvas, p, alpha, rim = 1) { g.globalAlpha = alpha; g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'medium'; g.drawImage(p.c, (canvas.width * (1 - rim)) / 2, (canvas.height * (1 - rim)) / 2, canvas.width * rim, canvas.height * rim); g.globalAlpha = 1; }

  /**
   * Between two shots. `cut` from cinema.between(), `now`: where the camera is, `map`: the overview of now. Lengths are in screens, so it looks the same everywhere.
   */
  function between(g, canvas, dpr, cut, now, map) {
    if (!before) return; const W = canvas.width / dpr, H = canvas.height / dpr, span = Math.max(W, H * 0.8), rim = cut.kind === 'whip' ? 1.8 : 1.3, [w, h] = small(canvas, dpr, rim), per = 1 / SMALL, { from } = cut;      // with a rim, so that the blur has something to draw in from the sides
    if (cut.kind === 'fade') { lay(g, canvas, old, 1 - smooth(0, cut.IN, cut.at)); return; }
    const zoom = cut.kind === 'zoom', into = cut.phase === 'in' ? clamp01(cut.at / cut.IN) : 0, rest = 1 - into;
    let passing, coming, turn, sx = 0, sy = 0, grow = 0, speed;      // where the map is seen from, before and after the turn from the old shot to the new; how far and which way it is blurred
    if (zoom) {                                                     // up over the village, across, and down again: one flight over the map
      const whole = Math.max(W / map.W, H / map.H) * 1.05, inside = (c, half, all) => (2 * half >= all ? all / 2 : Math.min(all - half, Math.max(half, c)));
      const at = (q) => { const e = smooth(0, 1, q), low = Math.min(from.z, now.z, Math.max(whole * 1.5, (0.9 * W) / Math.max(1, Math.hypot(now.x - from.x, now.y - from.y)))), lz = Math.log(from.z) + (Math.log(now.z) - Math.log(from.z)) * e, dip = Math.max(0, (Math.log(from.z) + Math.log(now.z)) / 2 - Math.log(low)); const z = Math.max(whole, Math.exp(lz - dip * Math.sin(Math.PI * q) ** 2)); return [inside(from.x + (now.x - from.x) * e, W / 2 / z, map.W), inside(from.y + (now.y - from.y) * e, H / 2 / z, map.H), z]; };
      const far = cut.phase === 'out' ? 0.46 * clamp01(cut.at / cut.OUT) ** 2.3 : 0.46 + 0.07 * (1 - Math.exp(-(cut.run - cut.OUT) * 1.4)), start = cut.phase === 'in' ? (cut.mark = cut.mark || far) : far, q = cut.phase === 'in' ? 1 - (1 - start) * rest ** 3 : far;
      if (cut.phase !== 'in') cut.mark = far;
      const gone = cut.run - (cut.lastRun ?? cut.run), was = cut.rate || 0, rate = gone > 1e-5 ? was + ((q - cut.last) / gone - was) * 0.5 : was; cut.rate = rate; cut.last = q; cut.lastRun = cut.run;
      const before1 = at(Math.max(0, q - Math.max(1e-5, rate * 0.02))), p = at(q);      // as if the shutter were open for a fiftieth of a second, however fast the pictures come
      passing = coming = p; if (!cut.low || cut.phase !== 'in') cut.low = at(0.5)[2]; turn = q > 0.5 ? 1 : 0;
      sx = ((p[0] - before1[0]) * p[2]) / W; sy = ((p[1] - before1[1]) * p[2]) / W; grow = Math.log(p[2] / before1[2]); speed = Math.max(Math.hypot(sx, sy), Math.abs(grow) * 0.5) * 1.4; grow *= 2.2; sx *= 1.6; sy *= 1.6;
    } else {
      // how far away: from the old picture ever faster, towards the new one ever slower, a touch too far and back
      const out = cut.phase === 'out' ? cut.at / cut.OUT : 1, over = into > 0.62 ? Math.sin((into - 0.62) / 0.38 * Math.PI) * 0.012 : 0, gone = out ** 3 * 1.7 + (cut.run > cut.OUT ? (cut.run - cut.OUT) * 9 : 0), left = cut.phase === 'in' ? rest ** 3.4 * 2 - over : 2 + (0.3 - Math.min(0.3, cut.at)) * 9;
      const back = (x, home, far, half) => { const lo = Math.min(home, half), hi = Math.max(home, far - half), l = hi - lo || 1, q = (((x - lo) % (2 * l)) + 2 * l) % (2 * l); return lo + (q > l ? 2 * l - q : q); };      // never out over the edge of the map
      speed = cut.phase === 'out' ? out * out * 0.5 : cut.phase === 'on' ? 0.5 : rest ** 2.4 * 0.5; turn = cut.phase === 'out' ? 0 : cut.phase === 'on' ? smooth(0, 0.14, cut.at) : 1; sx = cut.dir[0] * speed; sy = cut.dir[1] * speed;
      passing = [back(from.x + (cut.dir[0] * gone * span) / from.z, from.x, before.W, W / 2 / from.z), back(from.y + (cut.dir[1] * gone * span) / from.z, from.y, before.H, H / 2 / from.z), from.z]; coming = [back(now.x - (cut.dir[0] * left * span) / now.z, now.x, map.W, W / 2 / now.z), back(now.y - (cut.dir[1] * left * span) / now.z, now.y, map.H, H / 2 / now.z), now.z];
    }
    const blurred = smooth(0.012, 0.07, speed), fresh = cut.phase === 'in'; if (fresh && blurred < 1) {       // while it is all blur the canvas itself serves
      if (!live) live = sheet(false); size(live, canvas.width, canvas.height); live.g.globalCompositeOperation = 'copy'; live.g.drawImage(canvas, 0, 0); }
    // sharp, as long as it is slow enough to be seen
    const pic = fresh ? (blurred < 1 ? live.c : canvas) : null;
    if (blurred < 1) { if (turn < 1) scene(g, canvas.width, canvas.height, dpr, before, ...passing, old.c, from, before.dpr); else scene(g, canvas.width, canvas.height, dpr, map, ...coming, pic, now, dpr); g.globalAlpha = 1; }
    const sky = () => { if (zoom && map.sky) clouds(g, canvas, dpr, map.sky, [(from.x + now.x) / 2, (from.y + now.y) / 2], passing, Math.max(cut.low || 0, 0.02), smooth(1.7, 2.6, Math.min(from.z, now.z) / Math.max(cut.low || 0, 0.02)) * (cut.phase === 'out' ? smooth(0.05, 0.5, cut.at / cut.OUT) : cut.phase === 'in' ? 1 - smooth(0.35, 0.85, cut.at / cut.IN) : 1)); };
    if (blurred <= 0) { sky(); return; }
    if (turn < 1) scene(a.g, w, h, per, before, ...passing, old.c, from, before.dpr); else scene(a.g, w, h, per, map, ...coming, pic, now, dpr);
    if (turn > 0 && turn < 1) { scene(b.g, w, h, per, map, ...coming, null, now, dpr); a.g.globalAlpha = turn; a.g.drawImage(b.c, 0, 0); a.g.globalAlpha = 1; }
    let p = a, q = b; const wide = w / rim; if (Math.hypot(sx, sy) > 0.004) { p = smear(a, b, w, h, -sx * wide, -sy * wide); q = p === a ? b : a; } if (Math.abs(grow) > 0.004) p = smear(p, q, w, h, 0, 0, grow);
    lay(g, canvas, p, blurred, rim); sky();
  }

  /** Clouds that lie between the camera and the ground while it is high up: small below it, then they rush past. They are painted once and only laid down. */
  const SKY = { day: ['#ffffff', '#dfe8f2', 0.92], sunset: ['#ffe3cf', '#d9a9a6', 0.85], night: ['#8d9dc4', '#54638d', 0.6] };
  function paint(sky, tone = SKY[sky] || SKY.day) {
    if (!puffs || puffs.sky !== sky) {
      puffs = { sky, list: [0, 1, 2].map((n) => {
        const s = sheet(true); size(s, 512, 300); const at = (i, m) => { const q = Math.sin(i * 12.9898 + n * 78.233 + m * 37.719) * 43758.5453; return q - Math.floor(q); };
        const heaps = [0, 1, 2, 3, 4].map((i) => [120 + i * 68 + at(i, 9) * 26, 172 - at(i, 8) * 26, 62 + Math.sin(((i + 0.7) / 5.4) * Math.PI) * 44]);                 // a few heaps, each made of many soft wisps
        for (const [k, c, more] of [[20, tone[1], 1.08], [-6, tone[0], 0.9]]) for (let i = 0; i < 130; i++) {
          const [hx, hy, hr] = heaps[i % 5], a = at(i, 1) * 6.283, d = Math.sqrt(at(i, 2)) * hr * 0.86, r = (0.22 + at(i, 3) * 0.34) * hr * more, px = hx + Math.cos(a) * d, py = hy + Math.sin(a) * d * 0.52 + k, l = s.g.createRadialGradient(px, py, 0, px, py, r);
          l.addColorStop(0, `${c}5c`); l.addColorStop(0.5, `${c}30`); l.addColorStop(1, `${c}00`); s.g.fillStyle = l; s.g.fillRect(px - r, py - r, r * 2, r * 2);
        }
        return s;
      }) };
    }
  }
  function clouds(g, canvas, dpr, sky, mid, [x, y, z], deep, much) {
    const tone = SKY[sky] || SKY.day; paint(sky, tone);
    const W = canvas.width / dpr, H = canvas.height / dpr, high = deep * 2.1, near = z / high, grow = near ** 1.7, seen = smooth(0.2, 0.5, near) * (1 - smooth(2.2, 5.5, near)) * much; if (seen < 0.02) return; g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'low';
    for (let i = 0; i < 9; i++) {
      const a = i * 2.399 + 0.6, r = (0.3 + 0.15 * i) * Math.max(W, H), cx = W / 2 + (Math.cos(a) * r + (mid[0] - x) * high) * grow, cy = H / 2 + (Math.sin(a) * r * 0.8 + (mid[1] - y) * high) * grow, cw = (0.52 + 0.13 * (i % 4)) * Math.max(W, H) * grow, ch = cw * 0.586;
      if (cx + cw / 2 < 0 || cx - cw / 2 > W || cy + ch / 2 < 0 || cy - ch / 2 > H) continue; g.globalAlpha = tone[2] * seen; g.drawImage(puffs.list[i % 3].c, (cx - cw / 2) * dpr, (cy - ch / 2) * dpr, cw * dpr, ch * dpr);
    }
    g.globalAlpha = 1;
  }

  function masks(w, h) {
    const bands = sheet(true), ring = sheet(true); size(bands, w, h); size(ring, w, h); const l = bands.g.createLinearGradient(0, 0, 0, h); for (const [at, v] of [[0, 1], [0.1, 0.9], [0.32, 0], [0.7, 0], [0.92, 0.9], [1, 1]]) l.addColorStop(at, `rgba(0,0,0,${v})`); bands.g.fillStyle = l; bands.g.fillRect(0, 0, w, h);
    ring.g.scale(w / 2, h / 2); const r = ring.g.createRadialGradient(1, 1, 0.12, 1, 1, 1.1); r.addColorStop(0, 'rgba(0,0,0,0)'); r.addColorStop(1, 'rgba(0,0,0,1)'); ring.g.fillStyle = r; ring.g.fillRect(0, 0, 2, 2); 
    const spot = sheet(true); size(spot, w, h); spot.g.scale(w / 2, h / 2); const q = spot.g.createRadialGradient(1, 1, 0.3, 1, 1, 0.95); q.addColorStop(0, 'rgba(0,0,0,0)'); q.addColorStop(0.5, 'rgba(0,0,0,0.55)'); q.addColorStop(1, 'rgba(0,0,0,0.95)'); spot.g.fillStyle = q; spot.g.fillRect(0, 0, 2, 2); mask = { w, h, bands, ring, spot };
  }

  /**
   * What is soft within a shot, on a small canvas of its own that lies over the picture (`layer`) and is enlarged by the page: the picture itself is only read, once.
   * `rush`: growth per second (logarithm), a fast zoom is blurred outwards from the middle. `much` 0..1: soft above and below, as if one looked at a small model from
   * close by; with `eye` ({ x, y, much }) sharp around that point and soft elsewhere.
   */
  function soften(canvas, dpr, rush, much, eye = null) {
    const k = smooth(0.35, 1.5, Math.abs(rush)) * 0.8, zooms = k >= 0.02, edges = much >= 0.03; if (!zooms && !edges) { clear(); return; }
    const [w, h] = small(canvas, dpr), t = top.g; if (!mask || mask.w !== w || mask.h !== h) masks(w, h); size(top, w, h); size(small1, w, h); small1.g.globalCompositeOperation = 'copy'; small1.g.imageSmoothingEnabled = true; small1.g.drawImage(canvas, 0, 0, w, h);
    t.globalAlpha = 1; t.globalCompositeOperation = 'copy'; shown = true; top.c.style.display = '';
    const over = (p, m, alpha) => { if (!soft) soft = sheet(true); size(soft, w, h); const g = soft.g; g.globalCompositeOperation = 'copy'; g.drawImage(p.c, 0, 0); g.globalCompositeOperation = 'destination-in'; g.drawImage(m.c, 0, 0); t.globalAlpha = alpha; t.drawImage(soft.c, 0, 0); t.globalAlpha = 1; t.globalCompositeOperation = 'source-over'; };
    if (zooms) { a.g.globalAlpha = 1; a.g.drawImage(small1.c, 0, 0); over(smear(a, b, w, h, 0, 0, Math.min(0.3, Math.abs(rush) * 0.13)), mask.ring, k); }
    if (!edges) return;
    const x = 1.5 * (SOFT / SMALL) * 4; let p = a, q = b; a.g.globalAlpha = 1; a.g.drawImage(small1.c, 0, 0);
    for (const [dx, dy] of [[x / 4, 0], [0, x / 4], [-x / 2, 0], [0, -x / 2]]) { q.g.globalAlpha = 1; q.g.drawImage(p.c, 0, 0); q.g.globalAlpha = 0.5; q.g.drawImage(p.c, dx / 2, dy / 2); q.g.globalAlpha = 1; const s = p; p = q; q = s; }
    let m = mask.bands; if (eye && eye.much > 0.02) {
      if (!mix) mix = sheet(true); size(mix, w, h); const f = 1.7, x0 = eye.x * w - (w * f) / 2, y0 = eye.y * h - (h * f) / 2; mix.g.globalCompositeOperation = 'copy'; mix.g.globalAlpha = 1 - eye.much; mix.g.drawImage(m.c, 0, 0); mix.g.globalCompositeOperation = 'lighter'; mix.g.globalAlpha = eye.much; mix.g.drawImage(mask.spot.c, x0, y0, w * f, h * f); mix.g.globalAlpha = 1; m = mix;
    }
    over(p, m, much);
  }
  function clear() { if (shown) { shown = false; top.c.style.display = 'none'; } }
  return { paint, keep, between, soften, clear, layer: top.c, forget() { clear(); old = live = before = puffs = null; } };
}
