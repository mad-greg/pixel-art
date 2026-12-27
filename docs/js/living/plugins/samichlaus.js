/**
 * Samichlaus: on 6 December, from dusk until midnight, he comes out of the Breitloo woods with Schmutzli, the donkey and two helpers with a lantern and a
 * torch, and walks through the whole of Kilchberg: over the hill to the church, down to the school (and its Chlausmarkt), Bendlikon, the harbour, the shore,
 * the Schooren and up again, on the pavements and paths that everybody uses. At some sixty places people come out and stand round him: a verse, the big
 * book, a finger that is raised, a laugh; then the sack is opened and mandarins and nuts roll out. Now and then the donkey does not want to go on.
 *
 * Where everybody is follows from the second of the day alone. The figures: ../../render/samichlaus.js.
 */
import { mulberry32 } from '../../sim/rng.js?v=22.8';
import { Line, WAY, project } from '../../town/net.js?v=22.8';
import { townOf } from '../../town/town.js?v=22.8';
import { HALTER, HOLD, STEPS, dog, donkey, person, place, rgb, samichlaus, schmutzli, startPicture } from '../../render/samichlaus.js?v=22.8';
import { blitGlow } from '../draw.js?v=22.8';

// the way: points that it passes, metres east and north of the middle; with a height: open ground without a path (the edge of the wood, the school yard)
const VIA = [[-735.3,761.3,103.1],[-724.7,752.7,103.8],[-713.6,743.1,103.4],[-703.6,735,102.4],[-666.7,726.3],[-663,726.6],[-670.2,654.6],[-721.1,553],[-727.8,359.1],[-556,376.3],[-492.5,123.2],[-495.5,-18],[-405.7,-7.7],[-445.5,-152.1],[-440.7,-297.8],[-399.9,-441.5],[-386,-571.8],[-294.8,-559.5],[-242.4,-537.7],[-315.5,-449],[-384.2,-234.7],[-334.9,-228.9],[-263.8,-208.9],[-173.3,-161.6],[-122.3,-130.9],[-122.4,-57.7],[-112.4,72.9],[-118.3,82.8,79.7],[-124.7,83.5,80.2],[-131.2,86.8,80.6],[-125.5,88.4,80.2],[-118.3,82.8,79.7],[-115.1,189.9],[-139.1,296.9],[-134.4,403.3],[-166.3,520.6],[-175.7,731.7],[-164.7,802],[-225.8,950.5],[-276.6,1043.4],[-287,1133.7],[-382,1265.4],[-370.8,1316.2],[-226,1178.8],[-169.4,1151.3],[-166.9,1050.8],[-17.1,762.4],[45.3,620],[82.4,461.4],[129.9,315],[82.3,195.7],[114.4,151.3],[142.1,43],[183.6,-23.6],[249.6,-24],[365.4,2.7],[347.4,-8.8],[373.2,-202],[387.6,-270.5],[376.1,-352.1],[408.3,-443.2],[519.6,-567.4],[600.1,-684.2],[618.7,-764.5],[538.8,-800],[491.3,-677.3],[462.5,-618.4],[519.6,-567.4],[408.3,-443.2],[346.3,-371],[299.1,-394.9],[228.3,-359.7],[235.1,-487.6],[165.4,-503.5],[188.1,-592.5],[211.1,-725.1],[80.6,-737.6],[-72.3,-406.5],[-49.1,-347.5],[-26.5,-120.8],[-1.3,16.3],[-34.5,85.4],[-78.8,272.5],[-134.4,403.3],[-267.2,683.3],[-307.9,891],[-406,1062.6],[-584.5,1120.6],[-626,1037.3],[-711.3,974.2],[-663,726.6],[-666.7,726.3],[-703.6,735,102.4],[-713.6,743.1,103.4],[-724.7,752.7,103.8],[-735.3,761.3,103.1]];
const PLACES = [[210,-662.7,607.2,-2.85,0.07,0,0,[-674.7,608.3,103.6,-669.4,610,103.3,-664,611.7,102.9]],[338,-769.4,573.5,2.94,-0.01,-0.04,0,[-767.4,562.7,102.9,-768.3,566.6,102.9]],[548,-728.3,374.7,-3.1,-0.09,0.03,0,[-739.7,376.3,110.2,-735.3,377.1,110.5,-730.7,377,110.7,-728.5,376.9,110.8]],[680,-614.7,374.4,-1.44,0.02,-0.12,0,[-649.2,368.7,104.5,-641.4,370.3,103.7,-633.5,371.7,102.9,-625.6,372.9,102.1,-621.6,373.5,101.7]],[800,-538,318.7,-2.9,0.16,0.06,0,[-540.5,329.4,99.5,-539.6,325.5,99.8]],[1014,-483,115.7,3.05,0.02,0.01,0,[-477.7,109.8,104.3,-483.2,110,104.4]],[1158,-481.5,-15.5,1.39,-0.03,0.02,0,[-459.6,-16.1,108.1,-467.6,-16.4,108.1,-475.6,-16.3,108.1]],[1326,-425.7,-97,2.89,0.04,0.02,0,[-445.7,-91.7,111,-441.1,-92.6,111.2,-436.2,-92.5,111.3,-431.7,-93.3,110.9,-428.1,-96.5,110.1,-425.6,-96.6,109.9]],[1566,-439.1,-328.3,0.43,0,0,0,[-433.1,-340.9,112.8,-436.5,-333.7,112.8]],[1678,-401.2,-433.2,0.17,-0.01,-0.03,0,[-401.6,-453,111.3,-398.6,-446.9,111.4,-400.3,-439.1,111.6]],[1790,-389.9,-539.6,-2.98,0.01,0.02,1,[-388.1,-551.5,110.6,-389,-545.5,110.6]],[2002,-245.6,-533.6,0.64,0,0.01,0,[-256.7,-531.7,100.9,-252.1,-530,100.3]],[2248,-379,-333.3,0.26,-0.23,-0.12,0,[-389.7,-341.2,103.3,-385.4,-341.4,101.2,-381,-340.3,100.5]],[2416,-316.5,-222.3,1.74,0.04,-0.04,0,[-301.7,-231.2,87.8,-301.8,-226.2,87.7,-301.9,-223.7,87.6]],[2618,-136,-140.3,2.13,0,-0.02,0,[-123.6,-132,82.3,-129.9,-136.9,82.5]],[2866,-125.2,84,1.12,-0.03,0.06,1,[-130.7,72.3,81.7,-131.1,75.8,80.8]],[3030,-122.6,230.3,-2.96,0.07,-0.01,0,[-89.7,224.8,66.5,-94.8,224.8,67.9,-99.9,224.8,69.4,-105,224.8,71.3,-110.1,224.8,74.3,-115.2,224.8,74.7,-117.7,224.9,74.8]],[3324,-164.2,504.8,-3.02,0.1,-0.09,0,[-158.3,487.7,63.5,-158.6,495.7,62.8,-163.2,498.9,62.5]],[3440,-179.8,619.3,2.98,0.03,-0.12,0,[-195.7,615.8,55.6,-191.2,618.3,53.9,-186.7,620.9,52,-181.8,622.3,49.8,-179.2,622.3,49.5]],[3570,-164.4,744.3,2.08,0.04,-0.14,0,[-157.2,734.8,38,-157.1,740.1,37,-157.1,742.8,37]],[3740,-200,893.6,-2.76,0.3,0.08,0,[-216.7,906.8,37.5,-211.2,907,34.8,-205.6,907.3,33.8]],[3914,-271.9,1043.7,2.01,0.01,-0.12,0,[-280.7,1026.3,34.3,-279.8,1030.8,33.3,-277.9,1034.9,31.6,-277.4,1039.4,31]],[4056,-296.2,1164.7,-2.7,0.32,-0.06,0,[-308.2,1146.8,26.9,-306.4,1150.9,26,-303.1,1153.8,24.5]],[4304,-327.8,1284.8,0.74,-0.04,-0.06,0,[-349.7,1275.3,12.8,-346.2,1279.3,11.9,-342.6,1283.4,10.4,-340.9,1285.4,10.2]],[4430,-245.3,1190.4,-2.39,0.03,-0.01,0,[-230.9,1176.8,8.4,-237.2,1180.6,8.4,-240,1187.8,8.4]],[4558,-187.2,1136.8,-0.93,-0.03,0.05,0,[-190.2,1129.3,7.9,-190.2,1134.4,7.9]],[4686,-154.9,1027.8,-2.66,0.11,0,0,[-170.2,1016.3,11.3,-166.8,1019.7,10.6,-163.3,1023.2,9.9,-159.8,1026.7,8.9,-155.6,1029.2,8.4]],[4826,-89.9,903.8,-2.66,0.12,0,0,[-90.7,895.8,8.4,-87.2,898.5,8.3]],[5062,13.2,709.1,0.33,-0.01,0,0,[27.8,705.8,7.8,23.4,709,8.1,18.5,709.9,8.3,13.1,709.3,8.3]],[5246,61,540.1,-2.87,-0.01,0,0,[50.8,541.3,9.3,55.6,541.6,8.9,60.5,542,8.5]],[5422,109.4,371,-2.77,0,-0.01,0,[93.8,354.8,12.7,97.2,358.2,12,100.7,361.7,11.8,104.1,365.4,10.1,108.1,367.8,9.4,110.5,368.3,9.2]],[5564,102.3,251.4,3.05,0.26,0.15,0,[103.2,266.4,17.4,102.8,258.4,18.6]],[5692,112.3,154.4,0.39,-0.23,0.06,0,[115.1,142,23,114.9,149,23.1]],[5878,178.2,-16.8,0.6,-0.13,-0.09,0,[172.8,-7.2,16.6,174.6,-10.8,16.3]],[6062,342.1,-3.1,1.91,-0.04,-0.02,1,[340.3,-21.2,7.9,340.3,-16.3,7.9,340.4,-11.3,7.8]],[6268,362.2,-114,-0.05,-0.08,0,0,[365.2,-135.8,7.1,363.7,-127.9,7.1,362.6,-120,7.1]],[6496,386.6,-278.3,0.79,0,0,0,[400.8,-280.7,7.4,397,-277.6,7.4]],[6682,371.2,-406,0.89,-0.03,-0.04,0,[392.6,-408.9,9.5,385.8,-406.3,10,379.2,-409.6,10.5,376.3,-408.8,10.6]],[6928,519.9,-567.9,-2.49,0.02,0.01,0,[527.3,-562.2,10.6,526.9,-563,10.6]],[7194,508.2,-712.1,-2.73,-0.04,0.04,0,[498.8,-707.7,17,504.1,-706.7,15.9,507,-707.2,15.6]],[7314,484.6,-615.6,2.15,-0.05,-0.03,0,[471.6,-635.8,15.3,468,-628.7,15.1,468.1,-621.9,15,475.9,-620.4,14.8,479.4,-618.6,14.6]],[7434,489.4,-534,-2.44,0.02,0,0,[481.9,-524.7,10.1,485.7,-529.3,10.2]],[7580,408.1,-434.4,-2.42,0.04,0,0,[448.8,-416.7,7.7,445.1,-420,7.7,441.5,-423.3,7.7,437.9,-426.6,7.8,434.3,-429.9,8.1,430.5,-432.9,8.9,426.3,-435.5,9.2,422.2,-438,9.3]],[7758,277.1,-403.3,-1.58,0.15,0.08,0,[298.4,-395.3,14.6,291.3,-398.9,15.4,284,-402.3,16.1]],[7926,236.9,-432,0.48,0.02,0.05,0,[214.8,-441.2,30.2,219.3,-439,29,224.3,-437.7,28.6,229.3,-436.4,26.9,234.3,-435.1,26.2]],[8140,188.1,-577.9,1.48,-0.08,-0.06,0,[203.3,-580.6,43,200.9,-577.3,43.2,194,-578.4,43.9]],[8392,135,-722.9,-1.25,0,0.22,0,[143.3,-748.2,61.3,142,-743.5,61.2,140.8,-738.7,61,139.6,-734,60.6,138.6,-729.2,59.8,138.3,-724.3,59.1,138.1,-721.8,59.5]],[8634,-5.5,-615.8,-2.89,0.07,0.03,0,[-16.8,-570.2,87.1,-14.5,-577.8,86.9,-12.7,-585.6,86.7,-11,-593.4,86.6,-9.1,-601.2,86.4,-7.3,-609,86.2]],[8754,-41.1,-501.5,-2.85,0.03,-0.02,0,[-29.5,-535.5,87.8,-32.1,-528,87.9,-34.9,-520.5,88.1,-37.5,-512.9,88.2,-39.4,-507.2,88.3]],[8874,-66.1,-402,2.28,0,0,0,[-68.2,-387.2,89.7,-65,-390.9,89.7,-61.8,-394.6,89.6,-60.2,-396.4,89.6]],[9294,-16.8,-45.5,-0.23,-0.23,0.04,0,[-12.9,-33.2,56.2,-15.1,-39.8,56.9]],[9576,-60.4,210.5,0.27,-0.31,0.08,0,[-63.3,221.1,61,-62.2,217.3,60.9]],[9798,-144.1,414,1.21,-0.21,-0.03,0,[-156.2,416.8,67.8,-156.1,417.5,67.8]],[9990,-221.7,582.1,-2.82,0.31,0.01,0,[-228.7,603,70.6,-226.1,595.4,70.5,-223.6,587.8,70.3]],[10174,-290.2,740.2,-2.84,0.02,-0.01,0,[-286,727.9,69.4,-288.3,734.5,69.3]],[10392,-331.8,942.9,-2.67,0.18,-0.09,0,[-337.2,928.3,63.5,-336.1,932.9,62.8,-334.1,937.2,61.4,-332.2,938.8,60.5]],[10544,-399.7,1071.1,0.37,0.02,-0.02,0,[-393.2,1075.8,50.1,-397.2,1072.4,50.1,-399.1,1070.8,50.2]],[10746,-588.6,1116.9,2.37,0.05,0.05,0,[-588.2,1128.8,65.8,-585.7,1125,65.2]],[10922,-696.4,997.4,2.29,-0.06,0.1,0,[-710.8,985.1,79.1,-704.7,990.2,78.2,-701.7,992.9,77.8]],[11108,-690.4,831.9,-3.02,0.08,0.07,0,[-692,842.8,89.8,-691.1,838.9,89.9]]];
const BALKS = [726,1380,2358,3082,3958,4728,5474,6150,6970,7804,8452,9372,10216], MEETS = [[254,1],[588,1],[1056,1],[1600,-1],[1748,1],[1836,-1],[2450,-1],[3604,-1],[4354,-1],[4602,1],[4866,1],[5204,1],[5296,1],[5914,1],[6310,1],[6878,1],[7372,-1],[7492,-1],[7962,-1],[8816,-1],[10496,-1]];

export const STARTS = 60300, ENDS = 86400;                              // 16:45, midnight
const START = 20, STOP = 6, RAMP = 1.6, SHIFT = 5, BALK = 48;            // seconds: before the first step, before midnight, to get going, to take one's place, the donkey stands still
const TALL = 1.16 * 0.8660254;                                          // metres up in the picture for a metre of height
const HEAD = 2;                                                         // the first of the column stops so far beyond the place where Samichlaus stands
export const isChlausDay = (c) => !!c && c.month === 12 && c.dayOfMonth === 6;
const clamp = (x) => (x < 0 ? 0 : x > 1 ? 1 : x), smooth = (x) => { const t = clamp(x); return t * t * (3 - 2 * t); };
/** The angle of a direction as one sees it: 0 to the right, a quarter turn towards the viewer. */
const angle = (tx, ty) => Math.atan2(0.9781 * tx - 0.2079 * ty, 0.2079 * tx + 0.9781 * ty);
const turn = (a, b, f) => { let d = (b - a) % 6.283185307; if (d > Math.PI) d -= 6.283185307; else if (d < -Math.PI) d += 6.283185307; return a + d * f; };
const chance = (i, k) => { let h = (Math.imul(i + 11, 374761393) + Math.imul(k + 5, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

// ---- the way -------------------------------------------------------------------------------------------------------------------------------------------------
/** Lays the way piece by piece (looking for all of it takes a while); gives null until it is done. */
export function wayLayer(town) {
  const N = town.net, parts = []; let i = 0, last = -1;
  return (ms) => {
    const t = performance.now();
    while (i < VIA.length) {
      const p = VIA[i++];
      if (p.length > 2) { parts.push({ free: p }); last = -1; } else {
        let n = N.nearPoint(p[0], p[1], 3); if (n < 0) n = N.nearPoint(p[0], p[1], 20);
        if (last < 0) parts.push({ free: [N.points.x[n], N.points.y[n], N.points.z[n]] });
        else for (const w of town.walkers.route(last, n) || []) { const l = parts[parts.length - 1]; if (l && l.way === w.way && l.rev !== w.rev) parts.pop(); else parts.push(w); }
        last = n;
      }
      if (performance.now() - t > ms) return null;
    }
    const pts = [], ways = [], o = {}, add = (x, y, z, way) => { const l = pts[pts.length - 1]; if (l && Math.hypot(x - l[0], y - l[1]) < 0.5) { if (way && way.cross) ways[ways.length - 1] = way; return; } pts.push([x, y, z]); ways.push(way); };
    for (const p of parts) {
      if (p.free) { const l = pts[pts.length - 1], f = p.free, m = l ? Math.ceil(Math.hypot(f[0] - l[0], f[1] - l[1]) / 2) : 1; for (let j = 1; j <= m; j++) add(...(l ? [0, 1, 2].map((c) => l[c] + ((f[c] - l[c]) * j) / m) : f), null); } else for (let s = 0; s < p.way.len; s += 2) { p.way.line.at(p.rev ? p.way.len - s : s, 0, o); add(o.x, o.y, o.z, p.way); }
    }
    let q = pts; for (let n = 0; n < 3; n++) q = q.map((p, j) => (j && j < q.length - 1 ? p.map((v, c) => (q[j - 1][c] + 2 * v + q[j + 1][c]) / 4) : p));
    const line = new Line(...[0, 1, 2].map((c) => Float32Array.from(q, (p) => p[c]))), streets = [];
    ways.forEach((w, j) => { const c = w && w.cross; if (!c) return; const l = streets[streets.length - 1], s = line.s[j]; if (l && l.cross === c && s - l.to < 6) l.to = s; else streets.push({ cross: c, from: s, to: s }); });
    return { line, len: line.len, streets, road: ways.map((w) => !!w && [WAY.ZEBRA, WAY.CROSS, WAY.MOUTH].includes(w.kind)) };
  };
}

// ---- the evening ----------------------------------------------------------------------------------------------------------------------------------------------
const COATS = ['#c2413a', '#2f6fb5', '#e0a130', '#3d8f63', '#8a4f9e', '#d9608b', '#2f8f9b', '#e07a34'].map(rgb), GROWN = ['#46566e', '#6e5240', '#3d6458', '#7c4048', '#5a5f78', '#8a7656'].map(rgb), CAPS = ['#e8483f', '#f4c542', '#4aa3df', '#f2f0e8', '#7bbf5a', '#c05fb0'].map(rgb), TROUSERS = ['#34405a', '#4a4038', '#3d4c70', '#574a5e'].map(rgb), HAIR = ['#5a3c28', '#8c6238', '#3a2c26', '#b08a4c'].map(rgb);
/** Clothes that come again: ten children, eight grown-ups, two dogs. */
const KIDS = Array.from({ length: 10 }, (_, i) => ({ name: `k${i}`, tall: 1.0 + ((i * 7) % 10) * 0.042, coat: COATS[i % 8], pants: TROUSERS[i % 4], hat: i % 5 === 4 ? null : CAPS[(i * 5) % 6], bobble: i % 3 !== 1, hair: HAIR[i % 4], lady: i % 5 === 4, scarf: i % 2 ? CAPS[(i * 5 + 2) % 6] : null }));
const ADULTS = Array.from({ length: 8 }, (_, i) => ({ name: `a${i}`, tall: 1.62 + ((i * 5) % 8) * 0.028, coat: GROWN[i % 6], pants: TROUSERS[(i + 1) % 4], hat: i % 3 === 1 ? GROWN[(i + 3) % 6] : null, bobble: false, hair: HAIR[(i + 1) % 4], lady: i % 2 === 0, long: i % 4 < 2, scarf: i % 4 !== 3 ? CAPS[(i * 5 + 1) % 6].map((v) => v * 0.85) : null }));
const DOGS = [{ name: 'd0', coat: rgb('#b9874f') }, { name: 'd1', coat: rgb('#5c4a40') }];
const LAMPMAN = { name: 'lamp', tall: 1.7, coat: rgb('#5d6b52'), pants: rgb('#4a4038'), hat: rgb('#6a4f3c'), bobble: false, hair: HAIR[0], scarf: rgb('#b0483c'), long: true }, TORCHMAN = { ...LAMPMAN, name: 'torch', tall: 1.62, coat: rgb('#4f5a72'), hat: rgb('#7a3338'), hair: HAIR[1], scarf: rgb('#c9a24a') };
/** The column: metres behind the first, metres to the right, metres for a double step. */
export const COLUMN = [{ id: 'lamp', back: 0, side: -0.25, step: 0.98 }, { id: 'samichlaus', back: HEAD, side: 0.1, step: 1.06 }, { id: 'schmutzli', back: 3.35, side: -0.45, step: 0.98 }, { id: 'donkey', back: 4.95, side: 0.32, step: 0.8 }, { id: 'torch', back: 7.2, side: -0.1, step: 0.95 }];
const LAST = 8.5;

/** What happens in which second: { list: [{ kind, t0, t1, s0, s1 }], stops, meets, pace }. */
export function planEvening(way) {
  const rnd = mulberry32(0x5a6d1c), list = [], o = {};
  const stops = PLACES.map(([s0, x, y, a, gn, gt, many, come], i) => {
    let s = s0, best = 1e9; for (let q = s0 - 25; q <= s0 + 25; q += 0.5) { way.line.at(q, 0, o); const d = Math.hypot(o.x - x, o.y - y); if (d < best) { best = d; s = q; } }
    way.line.at(s, 0, o);
    const nx = Math.cos(a), ny = Math.sin(a), sg = o.tx * ny - o.ty * nx > 0 ? 1 : -1, front = 0.9781 * nx - 0.2079 * ny > -0.2 ? 1 : -1;      // they look at the open side, or, if that is behind them, back to the viewer
    const what = many ? 'many' : rnd() < 0.13 ? 'grown' : 'family', kids = what === 'many' ? 6 + Math.floor(rnd() * 3) : what === 'grown' ? 0 : 2 + Math.floor(rnd() * 2.6), big = what === 'many' ? 4 + Math.floor(rnd() * 2) : what === 'grown' ? 3 + Math.floor(rnd() * 2) : 1 + Math.floor(rnd() * 2);
    const path = []; for (let j = 0; j < come.length; j += 3) path.push([come[j], come[j + 1], come[j + 2]]);
    return { i, s, x: o.x, y: o.y, z: o.z, nx, ny, tx: o.tx, ty: o.ty, sg, gn, gt, front, N: front > 0 ? 0.9 : 3.4, what, kids, big, hound: rnd() < 0.3, path, long: Math.round(many ? 190 + rnd() * 50 : what === 'grown' ? 62 + rnd() * 30 : 96 + rnd() * 110) };
  });
  const halts = [...stops.map((p) => ({ kind: 'stop', s: p.s + HEAD, long: p.long, i: p.i })), ...BALKS.map((s, i) => ({ kind: 'balk', s, long: BALK, i }))].sort((a, b) => a.s - b.s);
  const s0 = LAST, s1 = way.len - 1, still = halts.reduce((n, h) => n + h.long + RAMP, RAMP), pace = (s1 - s0) / (ENDS - STARTS - START - STOP - still);
  let t = STARTS + START, s = s0;
  const walk = (to) => { const d = (to - s) / pace + RAMP; list.push({ kind: 'walk', t0: t, t1: t + d, s0: s, s1: to }); t += d; s = to; };
  list.push({ kind: 'stand', t0: STARTS, t1: t, s0, s1: s0 });
  for (const h of halts) { walk(h.s); const q = { kind: h.kind, i: h.i, t0: t, t1: t + h.long, s0: s, s1: s }; list.push(q); t = q.t1; if (h.kind === 'stop') Object.assign(stops[h.i], { t0: q.t0, t1: q.t1 }); }
  walk(s1); list.push({ kind: 'stand', t0: t, t1: ENDS, s0: s, s1: s });
  const plan = { list, stops, pace, way };
  stops.forEach(programme);
  plan.meets = MEETS.map(([at, side], i) => ({ i, s: at, side: side * 1.25, n: 2 + (chance(i, 3) > 0.55 ? 1 : 0), hound: chance(i, 4) < 0.35, t: timeAt(plan, at + HEAD) }));
  return plan;
}
const segment = (plan, sec) => { const l = plan.list; let a = 0, b = l.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (l[m].t0 <= sec) a = m; else b = m - 1; } return l[a]; };
/** Metres along the way of the first of the column. */
function reached(plan, q, sec) {
  if (q.kind !== 'walk') return q.s0;
  const T = q.t1 - q.t0, t = sec - q.t0, D = q.s1 - q.s0, v = D / (T - RAMP);
  return t < RAMP ? q.s0 + (v * t * t) / (2 * RAMP) : t > T - RAMP ? q.s1 - (v * (T - t) ** 2) / (2 * RAMP) : q.s0 + v * (t - RAMP / 2);
}
function timeAt(plan, s) { for (const q of plan.list) if (q.kind === 'walk' && s <= q.s1) return q.t0 + RAMP / 2 + ((s - q.s0) / (q.s1 - q.s0)) * (q.t1 - q.t0 - RAMP); return ENDS; }

/** What is done at a stop, in seconds after they have arrived. */
function programme(p) {
  const D = p.long, grown = p.what === 'grown', n = grown ? 1 : Math.max(1, Math.min(4, Math.floor((D - 56) / 30))), sack = 13 + 30 * n - (grown ? 6 : 0);
  p.rounds = Array.from({ length: n }, (_, r) => ({ at: 13 + 30 * r, child: p.kids ? (r + Math.floor(chance(p.i, 8) * 9)) % p.kids : -1, then: ['nod', 'wag', 'laugh', 'wag', 'nod'][Math.floor(chance(p.i, 20 + r) * 5)] }));
  p.sack = sack; p.bye = D - 13;
  // the crowd: [ahead of Samichlaus, to the side], those who come first stand first
  const cast = [], arc = (j, m, lo, hi) => (m < 2 ? (lo + hi) / 2 + 0.15 : lo + ((hi - lo) * j) / (m - 1));
  for (let j = 0; j < p.kids; j++) { const row = p.kids > 5 ? j % 2 : 0, m = p.kids > 5 ? Math.ceil((p.kids - row) / 2) : p.kids, a = arc(p.kids > 5 ? j >> 1 : j, m, -0.75, 1.0) + row * 0.12, r = 1.75 + row * 0.6; cast.push({ child: j, look: KIDS[Math.floor(chance(p.i, 40) * 10 + j * 3) % 10], a, r }); }
  for (let j = 0; j < p.big; j++) { const a = arc(j, p.big, p.big > 2 ? -0.8 : -0.35, p.big > 2 ? 0.95 : 0.6) + (chance(p.i, 60 + j) - 0.5) * 0.2, r = grown ? 1.6 : p.kids > 5 ? 3.05 : 2.55; cast.push({ child: -1, look: ADULTS[Math.floor(chance(p.i, 41) * 8 + j * 3) % 8], a, r }); }
  if (p.hound) cast.push({ child: -1, dog: true, look: DOGS[p.i % 2], a: 1.25, r: grown ? 1.7 : 2.3 });
  // mandarins and nuts that roll out of the sack; each child fetches the ones that lie near
  p.goods = [];
  if (p.kids) for (let j = 0, m = Math.min(15, p.kids * 3); j < m; j++) p.goods.push({ child: j % p.kids, at: sack + 9 + j * 1.15, n: 0.95 + chance(p.i * 31 + j, 1) * 0.75, q: -0.95 + chance(p.i * 31 + j, 2) * 1.75, nut: chance(p.i * 31 + j, 3) < 0.4, gone: 1e9 });
  for (const c of cast) {
    if (c.child < 0) continue;
    let free = 0; c.fetch = p.goods.filter((g) => g.child === c.child); for (const g of c.fetch) { g.gone = Math.max(g.at + 2.4, free + 2.8); free = g.gone; }
    if (free > p.bye) for (const g of c.fetch) g.gone = Math.min(g.gone, p.bye - 1 + 0.2 * g.child);
  }
  const at = (n1, q) => { const n0 = p.N + p.front * n1; return [p.x + p.nx * n0 + p.tx * q, p.y + p.ny * n0 + p.ty * q, p.z + p.gn * n0 + p.gt * q]; };
  p.at = at; p.face = angle(p.nx * p.front, p.ny * p.front);
  cast.forEach((c, j) => {
    c.no = j; c.n = Math.cos(c.a) * c.r; c.q = Math.sin(c.a) * c.r; c.spot = at(c.n, c.q);
    const shift = ((j % 3) - 1) * 0.4, l = p.path.map(([x, y, z], m) => { const e = p.path[Math.min(m + 1, p.path.length - 1)], b = p.path[Math.max(0, m - 1)], d = Math.hypot(e[0] - b[0], e[1] - b[1]) || 1; return m ? [x + ((e[1] - b[1]) / d) * shift, y - ((e[0] - b[0]) / d) * shift, z] : [x, y, z]; });
    l.push(c.spot); c.s = [0]; for (let m = 1; m < l.length; m++) c.s.push(c.s[m - 1] + Math.hypot(l[m][0] - l[m - 1][0], l[m][1] - l[m - 1][1]));
    c.path = l; c.len = c.s[c.s.length - 1]; c.v = c.dog ? 1.7 : c.child >= 0 ? 1.75 : 1.25; c.there = 5 + j * 0.9 + chance(p.i, 80 + j) * 1.5; c.from = c.there - c.len / c.v; c.go = D - 5 + ((j * 5) % 7) * 0.7; c.v2 = c.child >= 0 ? 1.3 : 1.15; c.till = c.go + c.len / c.v2;
  });
  p.cast = cast; p.first = Math.min(0, ...cast.map((c) => c.from)); p.over = Math.max(D, ...cast.map((c) => c.till));
}
const TALK = 14;
/** The moment of a stop: { name, r: round, f: seconds of it }. */
function momentOf(p, f) {
  if (f < 13) return { name: 'greet', f };
  if (f >= p.bye) return { name: 'bye', f: f - p.bye };
  if (f >= p.sack) return { name: 'sack', f: f - p.sack };
  const r = p.rounds[Math.min(p.rounds.length - 1, Math.floor((f - 13) / 30))], q = f - r.at;
  return q < TALK ? { name: p.kids ? 'verse' : 'talk', r, f: q } : { name: 'answer', r, f: q - TALK };
}
const step = (d, one) => ((Math.floor((d / one) * STEPS) % STEPS) + STEPS) % STEPS;
const slow = (sec, k, n, every = 2.8) => { const w = Math.floor(sec / every + k * 0.37), f = sec / every + k * 0.37 - w; return chance(w, k) < 0.5 ? Math.min(n - 1, Math.floor(f * n)) : 0; };      // now and then a small movement

// ---- where everybody is ---------------------------------------------------------------------------------------------------------------------------------------
const A = {}, B = {};
/** The five of the column at a second of the day. Fills `out`: [{ id, x, y, z, a, v, pose, on }]; gives { q: part of the evening, s, stop, now }. */
export function columnAt(plan, sec, out) {
  const q = segment(plan, sec), s = reached(plan, q, sec), L = plan.way.line, f = sec - q.t0, left = q.t1 - sec, v = q.kind === 'walk' ? plan.pace * Math.min(1, f / RAMP, left / RAMP) : 0;
  const stop = q.kind === 'stop' ? plan.stops[q.i] : null, now = stop ? momentOf(stop, f) : null, e = smooth(Math.min(f, left) / SHIFT), going = f < left;
  COLUMN.forEach((c, i) => {
    const o = out[i], d = s - c.back; L.at(d - 0.7, c.side, A); L.at(d + 0.7, c.side, B); const wayA = angle(B.x - A.x, B.y - A.y); L.at(d, c.side, o);
    o.id = c.id; o.on = plan.way.road[L.find(d)]; o.v = v; o.a = wayA; o.d = d; o.alpha = 1; let moved = 0, aim = null, face = wayA;
    if (stop && i < 3) { aim = stop.at(i === 0 ? -0.1 : i === 2 ? 0.05 : 0, i === 0 ? 1.15 : i === 2 ? -1.2 : 0); face = stop.face + (i === 0 ? -0.35 : i === 2 ? 0.2 : 0) * (stop.sg * stop.front); } else if (q.kind === 'balk' && i < 3) { L.at(s - [-0.3, 1.35, 2.85][i], [-0.3, -0.35, 0.3][i], A); aim = [A.x, A.y, A.z]; face = i ? wayA + Math.PI : wayA + 2.3; }
    if (aim) {
      const dx = aim[0] - o.x, dy = aim[1] - o.y, l = Math.hypot(dx, dy), m = l > 0.25 ? angle(going ? dx : -dx, going ? dy : -dy) : face;
      o.a = going ? turn(turn(wayA, m, clamp(f / 0.6)), face, smooth((f - SHIFT + 1.1) / 1.1)) : turn(turn(face, m, clamp((SHIFT - left) / 0.6)), wayA, smooth((0.8 - left) / 0.8));
      if (Math.min(f, left) < SHIFT && l > 0.25) { moved = l * (going ? e : 2 - e); o.v = (l / SHIFT) * 1.4; }
      o.x += dx * e; o.y += dy * e; o.z += (aim[2] - o.z) * e; if (e > 0.3) o.on = false;
    }
    const n = step(d + moved, c.step); o.walks = o.v > 0.04; let pose = `w${n}`;
    if (!o.walks) {
      const t = sec + i * 1.7, wave = Math.floor(t * 3.4) & 3;
      if (i === 0 || i === 4) pose = `stand${slow(sec, i, 4)}`;
      else if (i === 3) { pose = `idle${slow(sec, 3, 8, 3.1)}`; if (q.kind === 'balk') pose = f > 0.8 && f < 25 ? `balk${Math.floor(f * 0.7) % 3}` : f < 38 ? `eat${Math.floor(f * 4) & 3}` : pose; } else if (q.kind === 'balk') {
        if (i === 1) pose = f > 20 && f < 25 ? `laugh${Math.floor(f * 7) & 3}` : f > 27 && f < 32 ? `wag${Math.floor(f * 3) & 3}` : `stand${slow(sec, 1, 3)}`;
        else pose = f < 15 ? `pull${[0, 1, 2, 1][Math.floor(f * 1.6) & 3]}` : f < 18 ? 'stand0' : f < 40 ? `coax${Math.floor(f * 1.5) & 3}` : 'stand1';
      } else if (!stop) pose = 'stand0';
      else if (i === 1) {
        pose = `stand${slow(sec, 1, 3)}`;
        if (now.name === 'greet' && now.f > 5.5 && now.f < 10.5) pose = `wave${wave}`; else if (now.name === 'bye' && now.f < 7) pose = `wave${wave}`; else if (now.name === 'talk') pose = now.f < 8 ? `read${Math.floor(t * 0.8) & 3}` : `wag${Math.floor(t * 3) & 3}`;
        else if (now.name === 'answer') pose = now.f < 7 ? `read${Math.floor(t * 0.8) & 3}` : now.f > 13.5 ? 'stand0' : now.r.then === 'nod' ? `stand${[0, 1, 2, 1][Math.floor(t * 2.6) & 3]}` : now.r.then === 'wag' ? `wag${Math.floor(t * 3) & 3}` : `laugh${Math.floor(t * 7) & 3}`;
        else if (now.name === 'sack' && now.f < 6) pose = `laugh${Math.floor(t * 7) & 3}`; else if (now.name === 'sack' && Math.floor(now.f / 9) % 3 === 2) pose = `laugh${Math.floor(t * 7) & 3}`;
      } else { pose = `stand${slow(sec, 2, 3)}`; if (now.name === 'sack' && now.f > 5 && stop.kids) pose = `open${Math.floor(t * 2.2) & 3}`; else if (now.name === 'bye' && now.f < 7) pose = `wave${wave}`; }
    }
    o.pose = pose;
  });
  if (stop && f > 6 && left > 9) out[0].raised = true; else out[0].raised = false;
  return { q, s, stop, now, f };
}

const along = (c, d, o) => { let m = 1; while (m < c.s.length - 1 && c.s[m] < d) m++; const a = c.path[m - 1], b = c.path[m], w = clamp((d - c.s[m - 1]) / (c.s[m] - c.s[m - 1] || 1)); o.x = a[0] + (b[0] - a[0]) * w; o.y = a[1] + (b[1] - a[1]) * w; o.z = a[2] + (b[2] - a[2]) * w; o.a = angle(b[0] - a[0], b[1] - a[1]); return o; };
/** Those who come out at a stop: calls `give()` for an empty entry each and fills it. */
function crowdAt(p, sec, give) {
  const f = sec - p.t0; if (f < p.first || f > p.over) return;
  const now = momentOf(p, f);
  for (const c of p.cast) {
    if (f < c.from || f > c.till) continue;
    const o = give(`c${p.i}:${c.no}`), t = sec + c.no * 0.83; o.look = c.look; o.dog = !!c.dog; o.child = c.child >= 0; o.alpha = Math.min(1, (f - c.from) / 0.7, (c.till - f) / 0.7); o.v = 0; o.verse = false; const [x, y, z] = c.spot, sit = o.dog ? 'sit' : 'stand';
    if (f < c.there) { along(c, (f - c.from) * c.v, o); o.v = c.v; if (c.there - f < 0.5) o.a = turn(p.face + Math.PI, o.a, (c.there - f) * 2); o.pose = `${o.child ? 'run' : 'w'}${step((f - c.from) * c.v, o.dog ? 0.7 : (o.child ? 0.78 : 0.56) * c.look.tall) & 14}`; continue; }
    if (f > c.go) { const d = (f - c.go) * c.v2; along(c, c.len - d, o); o.a += Math.PI; o.v = c.v2; if (f - c.go < 0.5) o.a = turn(p.face + Math.PI, o.a, (f - c.go) * 2); o.pose = `w${step(d, o.dog ? 0.7 : 0.56 * c.look.tall) & 14}`; continue; }
    o.x = x; o.y = y; o.z = z; { const s = p.at(0, 0); o.a = angle(s[0] - x, s[1] - y); }
    o.pose = `${sit}${o.dog ? Math.floor(t * 5) & 3 : slow(sec, c.no + p.i * 9, 4)}`;
    if (o.dog) continue;
    if ((now.name === 'greet' && now.f > 7 && now.f < 11) || (now.name === 'bye' && now.f < 8)) o.pose = `wave${Math.floor(t * 3.6) & 3}`;
    if (!o.child) { if (now.name === 'verse' && slow(sec, c.no + 3, 4) === 3) o.pose = 'show'; continue; }
    if (now.r && now.r.child === c.child && (now.name === 'verse' || now.f < 13)) {      // steps forward, says the verse, hears what the book has to tell
      const e = now.name === 'verse' ? smooth(now.f / 1.4) : 1 - smooth((now.f - 11.4) / 1.4), g = p.at(1.0, 0.1); o.x += (g[0] - x) * e; o.y += (g[1] - y) * e; o.z += (g[2] - z) * e; const s = p.at(0, 0); o.a = angle(s[0] - o.x, s[1] - o.y); if (e > 0 && e < 1) { o.pose = `w${step(e * 0.9, 0.6) & 14}`; o.v = 0.6; } else if (now.name === 'verse') { o.pose = now.f < 13 ? `say${Math.floor(sec * 2.2) & 3}` : 'stand0'; o.verse = now.f < 12.6; } else o.pose = 'stand0';
      continue;
    }
    if (now.name === 'answer' && now.r.then === 'laugh' && now.f > 8 && now.f < 13) { o.pose = (Math.floor(t * 2.4) & 1) ? 'hop' : 'stand0'; continue; }
    if (now.name === 'sack') {                                         // off to the next mandarin, down, and on
      let from = c.spot, t0 = p.sack + 6, next = null; for (const g of c.fetch) { if (f < g.gone + 0.5) { next = g; break; } from = near(p, g); t0 = g.gone + 0.5; }
      const to = next ? near(p, next) : c.spot, d = Math.hypot(to[0] - from[0], to[1] - from[1]), dt = Math.max(0.5, d / 1.3), end = next ? next.gone - 0.7 : t0 + dt + 0.2, e = clamp((f - (end - dt)) / dt);
      o.x = from[0] + (to[0] - from[0]) * e; o.y = from[1] + (to[1] - from[1]) * e; o.z = from[2] + (to[2] - from[2]) * e;
      if (e > 0 && e < 1 && d > 0.2) { o.a = angle(to[0] - from[0], to[1] - from[1]); o.pose = `w${step(e * d, 0.56 * c.look.tall) & 14}`; o.v = 1; } else if (next && e >= 1) o.pose = `pick${Math.floor(f * 4) & 1}`; else if (now.f < 6 && Math.floor(t * 2.4) & 1) o.pose = 'hop';
    }
  }
}
/** Beside a mandarin, on the side from which the child comes. */
const near = (p, g) => p.at(g.n + 0.34, g.q);
/** What lies on the ground at a stop: calls `give(x, y, z, up, nut)`. */
function goodsAt(p, sec, give) {
  const f = sec - p.t0; if (f < p.sack || f > p.long) return;
  for (const g of p.goods) { if (f < g.at || f > g.gone) continue; const e = clamp((f - g.at) / 1.3), r = 1 - (1 - e) ** 2, o = p.at(0.72 + (g.n - 0.72) * r, -1.2 + (g.q + 1.2) * r); give(o[0], o[1], o[2], e < 0.35 ? 0.42 * (1 - (e / 0.35) ** 2) : Math.abs(Math.sin((e - 0.35) * 7)) * 0.07 * (1 - e), g.nut); }
}
/** Children (and a dog) who wait at the side of the way, wave and run along for a few metres. */
function meetAt(plan, m, sec, give) {
  const f = sec - m.t; if (f < -34 || f > 58) return;
  const L = plan.way.line, head = reached(plan, segment(plan, sec), sec) - HEAD;
  for (let j = 0; j < m.n + (m.hound ? 1 : 0); j++) {
    const o = give(`m${m.i}:${j}`), dg = j === m.n, look = dg ? DOGS[m.i % 2] : KIDS[(m.i * 3 + j * 4) % 10], wait = m.s - 0.85 * j, end = m.s + 15 - 0.95 * j, t = sec + j * 0.7, tall = look.tall || 1; let s = wait, dir = -1, pose = null, stride = 0;
    if (f < -25 + j) { s = wait + 9 * clamp((-25 + j - f) / 7); stride = s === wait + 9 ? 0 : 1; if (stride) pose = 'w'; } else if (f < 1) pose = dg ? null : f > -9 ? (Math.floor(t * 0.7) % 3 === 0 && f < -4 ? ((Math.floor(t * 2.4) & 1) ? 'hop' : 'stand0') : `wave${Math.floor(t * 3.6) & 3}`) : `stand${slow(sec, m.i * 5 + j, 4)}`;
    else { const e = smooth((f - 1) / 2.6), run = wait + (head - 0.95 * j + 0.3 - wait) * e; s = Math.min(end, run); dir = 1; if (s < end) { pose = 'run'; stride = 1; } else { const g = f - 38 - j; if (g > 0) { s = end - g * 1.1; dir = -1; pose = 'w'; stride = 1; } else pose = dg ? null : `wave${Math.floor(t * 3.6) & 3}`; } }
    L.at(s - 0.4, m.side, A); L.at(s + 0.4, m.side, B); L.at(s, m.side, o); const a = angle(B.x - A.x, B.y - A.y);
    o.a = stride || s < end ? (dir < 0 ? a + Math.PI : a) : a; if (!stride && f > -9 && f < 1) o.a = a + Math.PI - Math.sign(m.side) * 0.5; o.look = look; o.dog = dg; o.child = !dg; o.verse = false; o.v = stride ? 0.9 : 0; o.alpha = Math.min(1, (f + 34) / 1, (52 + j - f) / 2);
    o.pose = stride ? `${dg ? 'w' : pose}${step(Math.abs(s) + 40, dg ? 0.7 : (pose === 'run' ? 0.78 : 0.56) * tall) & 14}` : pose || `sit${Math.floor(t * 5) & 3}`;
    if (o.alpha <= 0) o.alpha = 0;
  }
}

const WARM = '255,176,92', FIRE = '255,140,60', DARK = '12,12,24', MIST = '226,234,246';
const TELL = {
  samichlaus: { title: 'Samichlaus', specs: (p) => [['Day', '6 December, St Nicholas'], ['Time', '16:45 until midnight'], ['Way', `${(p.way.len / 1000).toFixed(1)} km through Kilchberg`], ['Stops', `${p.stops.length}`]], story: 'Samichlaus, Schmutzli and their donkey visit the children of Kilchberg on 6 December. They bring peanuts, mandarins and gingerbread.' },
  schmutzli: { title: 'Schmutzli', specs: () => [['Carries', 'The sack with nuts and mandarins']], story: 'Schmutzli helps Samichlaus and looks after the donkey.' },
  donkey: { title: 'Donkey', specs: () => [['Carries', 'Mandarins, peanuts and gingerbread']], story: 'The donkey walks with Samichlaus and Schmutzli. Sometimes it stops and wants a carrot.' },
  lamp: { title: 'Helper with the lantern', specs: () => [['Walks', 'In front']] },
  torch: { title: 'Helper with the torch', specs: () => [['Walks', 'At the back']] },
};
const LIGHTER = { night: 1, sunset: 0.62, day: 0.25 };

export function createSamichlausPlugin() {
  let town = null, lay = null, plan = null, on = false, sec = 0, sec0 = 0, t0 = 0, pace = 1, pace0 = 1, told = false, cards = [], st = null, light = 0, people = [], used = 0, near0 = null, heard = 0, deck = [], last = -1, marks = new Map(), fresh = 0;
  const five = COLUMN.map(() => ({ x: 0, y: 0, z: 0, tx: 1, ty: 0, v: 0, on: false, gone: false, car: -9, tight: -9, aside: -9, look: {} })), P = {}, Q = {}, rnd = mulberry32(0x5a11);
  const give = (id) => { let o = people[used]; if (!o || o.id !== id) { const at = people.findIndex((p, i) => i > used && p.id === id); o = at > 0 ? people.splice(at, 1)[0] : { id, x: 0, y: 0, z: 0, tx: 1, ty: 0, v: 0, on: false, gone: false, car: -9, tight: -9, aside: -9 }; people.splice(used, 0, o); } used++; return o; };

  function update(_dt, ctx) {
    const c = ctx.clock || {};
    on = c.clockMode !== 'deterministic' && isChlausDay(c) && c.zurichSecOfDay >= STARTS;
    if (!on) { if (told) { if (town) town.setExtras([]); told = false; people = []; marks.clear(); } return; }
    const now = townOf(ctx); if (now !== town) { town = now; plan = lay = null; }
    if (!town) { on = false; return; }
    if (!plan) { lay = lay || wayLayer(town); const way = lay(6); if (!way) { on = false; return; } plan = planEvening(way); lay = null; }
    pace = Number.isFinite(c.speedMultiplier) ? c.speedMultiplier : 1;
    if (pace !== pace0 || Math.abs(c.zurichSecOfDay - sec0 - (ctx.tSec - t0) * pace) > 1.2 * Math.max(1, Math.abs(pace))) { pace0 = pace; sec0 = c.zurichSecOfDay; t0 = ctx.tSec; }      // between two seconds of the clock they keep walking
    sec = Math.min(ENDS - 0.01, sec0 + (ctx.tSec - t0) * pace);
    light = smooth((sec - STARTS) / 45) * smooth((ENDS - 3 - sec) / 42);
    st = columnAt(plan, sec, five); used = 0;
    for (const p of plan.stops) if (p.t0 !== undefined && Math.abs(sec - (p.t0 + p.t1) / 2) < 240) crowdAt(p, sec, give);
    for (const m of plan.meets) if (Math.abs(sec - m.t) < 60) meetAt(plan, m, sec, give);
    people.length = used;
    for (const q of people) { q.tx = Math.cos(q.a) * 0.2079 + Math.sin(q.a) * 0.9781; q.ty = Math.cos(q.a) * 0.9781 - Math.sin(q.a) * 0.2079; }
    town.setExtras([...five, ...people]); told = true;
    for (const q of plan.way.streets) if (st.s > q.from - 5 && st.s - LAST < q.to + 1.5) q.cross.wants = town.time;      // drivers wait for all of them
  }

  function getDrawables(cam, ctx) {
    cards = [];
    if (!on || !st) return [];
    const { depthMgr, worldW, worldH, wScale, mode, tSec } = ctx, k = 4 * wScale * cam.scale, m = 4 * wScale, list = [], w = ctx.weather || {}, dark = LIGHTER[mode] || 0.6, look = !!(depthMgr && depthMgr.isOccludedAt), hid = () => look && depthMgr.isOccludedAt(P.u * worldW, P.v * worldH, P.d16, worldW, worldH);
    startPicture(k > 14 ? 5 : 4);
    const flick = 1 + 0.05 * Math.sin(tSec * 9.1) + 0.04 * Math.sin(tSec * 5.3 + 1), lamp = five[0], torch = five[4], raised = lamp.raised, snow = Number(w.snowCover) > 0.35 || w.condition === 'snow', cold = !Number.isFinite(w.temperatureC) || w.temperatureC < 7;
    const tip = (q, h) => { const c = Math.cos(q.a), s = Math.sin(q.a), g = HOLD[h]; return [c * g[0] - s * g[1], s * g[0] + c * g[1], g[2] - (h === 'torch' ? 0 : 0.24)]; };      // in the picture: right, towards the viewer, up
    const spot = (q) => { project(q.x, q.y, q.z, P); return P; }, vis = (id) => { const c = marks.get(id); return c; };
    const each = [];
    // cards first: they also hold for whoever is followed and out of sight
    for (const q of five) {
      spot(q); const t = TELL[q.id], tallM = q.id === 'donkey' ? 0.8 : 1; q.u0 = P.u; q.v0 = P.v; q.d16 = P.d16;
      cards.push({ kind: 'municipal_event', id: `samichlaus:${q.id}`, wx: P.u * worldW, wy: P.v * worldH - tallM * m, radiusCss: q.id === 'samichlaus' ? 20 : 14, moves: true, egg: 'samichlaus', title: t.title, sub: says(q.id), specs: t.specs(plan), ...(t.story ? { story: t.story } : null) });
      each.push(q);
    }
    if (light <= 0.004) return list;
    for (const q of people) { spot(q); q.u0 = P.u; q.v0 = P.v; q.d16 = P.d16; if (q.verse) cards.push({ kind: 'municipal_event', id: 'samichlaus:verse', wx: P.u * worldW, wy: P.v * worldH - 0.6 * m, radiusCss: 12, moves: true, egg: 'samichlaus', title: 'Child with a verse', sub: 'A child says a verse to Samichlaus', specs: [['Gets', 'Mandarins and peanuts']] }); each.push(q); }
    const cx = ctx.toX(five[1].u0), cy = ctx.toY(five[1].v0);
    if (!ctx.inView(cx, cy, 90 * k)) return list;
    // the ground: warm light of the lantern and the torch, shadows that point away from it
    const L = tip(lamp, raised ? 'raised' : 'lantern'), T = tip(torch, 'torch'), lx = ctx.toX(lamp.u0) + L[0] * k, ly = ctx.toY(lamp.v0) + L[1] * 0.5 * k, qx = ctx.toX(torch.u0) + T[0] * k, qy = ctx.toY(torch.v0) + T[1] * 0.5 * k;
    P.u = lamp.u0; P.v = lamp.v0; P.d16 = lamp.d16; const lampSeen = !hid(); P.u = torch.u0; P.v = torch.v0; P.d16 = torch.d16; const torchSeen = !hid();
    let top = 1e9; for (const q of each) if (q.v0 < top) top = q.v0;
    const wide = raised ? 1.18 : 1, glow = light * dark * flick;
    list.push({ layer: 'ground_y', sortY: top * worldH - 6, draw(g) {
      if (lampSeen) { blitGlow(g, lx, ly, 6.2 * wide * k, WARM, 0.34 * glow, 3.1 * wide * k); blitGlow(g, lx, ly, 2.6 * wide * k, '255,206,130', 0.42 * glow, 1.3 * wide * k); }
      if (torchSeen) blitGlow(g, qx, qy, 4.2 * k, FIRE, 0.34 * glow * (1 + 0.1 * Math.sin(tSec * 13)), 2.1 * k);
    } });
    if (k > 4) prints(list, ctx, k, m, snow, top, hid);
    const lit = (q) => {                                               // from which side the light comes, and how much of it
      const x = ctx.toX(q.u0), y = ctx.toY(q.v0), dx = (lx - x) / k, dy = ((ly - y) / k) * 2, d = Math.hypot(dx, dy), ex = (qx - x) / k, ey = ((qy - y) / k) * 2, e = Math.hypot(ex, ey), a = 1 / (1 + (d / 2.6) ** 2), b = 0.8 / (1 + (e / 2) ** 2);
      return a >= b ? [Math.atan2(dy, dx), a * light * dark * (raised ? 1.15 : 1), d] : [Math.atan2(ey, ex), b * light * dark, e];
    };
    const ink = Math.min(1, light * 1.6), shade = [];
    for (const q of each) {
      const x = ctx.toX(q.u0), y = ctx.toY(q.v0); if (!ctx.inView(x, y, 3.2 * k)) continue;
      const beast = q.id === 'donkey', alpha = Math.min(1, ink) * (q.alpha === undefined ? 1 : q.alpha); if (alpha <= 0.01) continue;
      let mask = look;
      if (look) {                                                       // a look at feet, side and head tells nearly always whether one sees all or nothing
        const wx = q.u0 * worldW, wy = q.v0 * worldH, no = (dx, up) => (depthMgr.isOccludedAt(wx + dx * m, wy - up * m, q.d16, worldW, worldH) ? 1 : 0), e = beast ? 1 : 0.3, n = no(0, 0.15) + no(-e, 0.5) + no(e, 0.5) + no(0, 1.1) + (beast ? 0 : no(0, 1.6));
        if (n === (beast ? 4 : 5)) continue; mask = n > 0; if (!no(0, 0.15)) shade.push([x, y, q, alpha]);
      } else shade.push([x, y, q, alpha]);
      const [la, li] = lit(q), r = beast ? 1.7 : q === lamp || q === torch ? 1.1 : 0.95, tallest = q === lamp ? 3 : 2.75, [name, make] = figure(q, raised);
      list.push({
        layer: 'ground_y', sortY: q.v0 * worldH, depthMasked: mask, wx: q.u0 * worldW, wy: q.v0 * worldH, d16: q.d16, extraVertPx: 2,
        bounds: { ex: r * m, eyUp: tallest * m, eyDn: (beast ? 0.8 : 0.45) * m, part: k < 11 && ((g, x0, y0, pw, ph) => show(g, x0, y0, pw, ph)) }, draw: (g) => show(g),
      });
      const show = (g, ...part) => { const was = g.globalAlpha; g.globalAlpha = was * alpha; place(g, q, name, make, x, y, q.a, k, mode, la, li, ...part); g.globalAlpha = was; };
    }
    if (shade.length && k > 3) list.push({ layer: 'ground_y', sortY: top * worldH - 4, draw(g) {
      for (const [x, y, q, a] of shade) {
        const [la, li, d] = lit(q), beast = q.id === 'donkey', wd = beast ? 0.5 : q.child ? 0.24 : q.dog ? 0.2 : 0.36; blitGlow(g, x, y, (beast ? 1.15 : wd * 1.5) * k, DARK, 0.42 * a, (beast ? 0.5 : wd * 0.75) * k);
        if (li < 0.1 || d < 0.7) continue;
        const long = Math.min(1.7, 0.45 + d * 0.32) * (q.child ? 0.65 : 1), ca = Math.cos(la), sa = Math.sin(la) * 0.5; blitGlow(g, x - ca * long * 0.8 * k, y - sa * long * 0.8 * k, long * 1.1 * k, DARK, Math.min(0.5, 0.8 * li) * a, wd * 0.62 * k, Math.atan2(sa, ca));
      }
    } });
    if (st.stop && k > 3) goodsAt(st.stop, sec, (x, y, z, up, nut) => { project(x, y, z, P); if (hid()) return; const X = ctx.toX(P.u), Y = ctx.toY(P.v) - up * TALL * k; list.push({ layer: 'ground_y', sortY: P.v * worldH, draw: (g) => piece(g, X, Y, k, nut, dark, 1) }); });
    if (k > 5) rope(list, ctx, k, worldH);
    list.push({ layer: 'overlay', sortY: 2, draw(g) {                   // flames, breath, what is said; from far away the two lights
      const s = 0.5 + 0.5 * light, far = k < 5 ? 1 + (5 - k) * 0.35 : 1;
      if (lampSeen) { const y = ly - L[2] * TALL * k; blitGlow(g, lx, y, 1.15 * k * far * s, WARM, 0.75 * light * flick * (0.45 + 0.55 * dark)); blitGlow(g, lx, y, 0.36 * k * far * s, '255,240,196', 0.9 * light); if (k < 4) { g.fillStyle = `rgba(255,226,160,${light.toFixed(2)})`; const d = Math.max(1.6, 0.3 * k); g.fillRect(lx - d / 2, y - d / 2, d, d); } }
      if (torchSeen) { const y = qy - (T[2] + 0.14) * TALL * k; blitGlow(g, qx, y, 0.95 * k * far * s, FIRE, 0.7 * light * flick * (0.45 + 0.55 * dark)); if (k > 5) flame(g, qx, y + 0.12 * k, k, tSec, torch.v > 0.04 ? -Math.cos(torch.a) * 0.1 : 0.02); }
      if (k < 7) return;
      if (cold) for (let i = 0; i < shade.length; i++) {
        const [x, y, q, a] = shade[i]; if (q.dog) continue; const beast = q.id === 'donkey', f = (tSec / 3.4 + i * 0.37) % 1; if (f > 0.42) continue;
        const h = beast ? 1.05 : (q.look && q.look.tall ? q.look.tall : 1.75) * 0.83, r = (0.09 + f * 0.5) * k, out = (beast ? 1.25 : 0.22) + f * 0.7; blitGlow(g, x + Math.cos(q.a) * out * k, y + Math.sin(q.a) * 0.5 * out * k - (h + f * 0.25) * TALL * k, r, MIST, 0.3 * a * (1 - f / 0.42) * Math.min(1, f * 14));
      }
      for (const [x, y, q] of shade) if (q.verse) bubble(g, x, y - (q.look.tall + 0.3) * TALL * k, k, sec, false);
      const b = five[1], ha = /^laugh/.test(b.pose) && shade.find((e) => e[2] === b); if (ha) bubble(g, ha[0], ha[1] - 2.4 * TALL * k, k, sec, true);
    } });
    return list;
  }

  /** The picture of somebody: its name, and how its shapes are made. */
  function figure(q, raised) {
    if (q.look && q.look.name) return [q.look.name + q.pose, () => (q.dog ? dog(q.look, q.pose) : person(q.look, q.pose))];
    if (q.id === 'samichlaus') { const a = (Math.round((q.a / 6.283185307) * 24) / 24) * 6.283185307; return [`S${q.pose}`, () => samichlaus(q.pose, [Math.cos(a), -Math.sin(a)])]; }
    if (q.id === 'schmutzli') return [`Z${q.pose}`, () => schmutzli(q.pose)];
    if (q.id === 'donkey') return [`E${q.pose}`, () => donkey(q.pose)];
    const h = q.id === 'torch' ? 'torch' : raised ? 'raised' : 'lantern'; return [h + q.pose, () => person(q.id === 'torch' ? TORCHMAN : LAMPMAN, q.pose, h)];
  }

  /** The rope from the halter to the hand of Schmutzli, or back over the saddle when he is busy. */
  function rope(list, ctx, k, worldH) {
    const d = five[3], z = five[2], h = HALTER[/^[a-z]+/.exec(d.pose)[0]] || HALTER.idle, X = (q) => ctx.toX(q.u0), Y = (q) => ctx.toY(q.v0), c = Math.cos(d.a), s = Math.sin(d.a);
    const x0 = X(d) + c * h[0] * k, y0 = Y(d) + s * h[0] * 0.5 * k - h[1] * TALL * k, zc = Math.cos(z.a), zs = Math.sin(z.a), hand = z.walks ? [-0.08, 0.38, 0.86] : /^pull/.test(z.pose) ? [0.56, 0.12, 1.1] : [0.14, 0.34, 0.88];
    let x1 = X(z) + (zc * hand[0] - zs * hand[1]) * k, y1 = Y(z) + (zs * hand[0] + zc * hand[1]) * 0.5 * k - hand[2] * TALL * k, sag = /^pull/.test(z.pose) ? 0.03 : 0.22;
    if (Math.hypot(x1 - x0, y1 - y0) > 1.75 * k || /^(open|coax)/.test(z.pose)) { x1 = X(d) + c * 0.3 * k; y1 = Y(d) + s * 0.15 * k - 1.15 * TALL * k; sag = 0.3; }
    P.u = d.u0; P.v = d.v0; P.d16 = d.d16; if (ctx.depthMgr && ctx.depthMgr.isOccludedAt && ctx.depthMgr.isOccludedAt(P.u * ctx.worldW, P.v * ctx.worldH, P.d16, ctx.worldW, ctx.worldH)) return;
    list.push({ layer: 'ground_y', sortY: Math.max(d.v0, z.v0) * worldH + 0.01, draw(g) { g.strokeStyle = '#b08d5c'; g.lineWidth = Math.max(0.7, 0.03 * k); g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo((x0 + x1) / 2, Math.max(y0, y1) + sag * k, x1, y1); g.stroke(); } });
  }

  /** What they leave behind: in the snow the prints of feet and hooves, which fill up again; and everywhere a mandarin or some peanuts, for a while. */
  function prints(list, ctx, k, m, snow, top, hid) {
    const { worldW, worldH } = ctx, L = plan.way.line, end = st.s - LAST + 1.5, seen = []; let work = 90;
    if (ctx.tSec - fresh > 20 || ctx.tSec < fresh) { fresh = ctx.tSec; marks.clear(); }
    const mark = (id, s, side) => { let c = marks.get(id); if (!c) { if (work-- <= 0) return null; L.at(s, side, Q); project(Q.x, Q.y, Q.z, P); c = { u: P.u, v: P.v, a: angle(Q.tx, Q.ty), ok: !hid() }; marks.set(id, c); } return c.ok ? c : null; };
    if (snow && k > 6) for (let i = Math.floor(end / 0.3), n = 0; n < 190 && i > 20; i--, n++) {
      const old = 1 - n / 190, who = i % 4, l = (i >> 2) & 1 ? 1 : -1, side = who === 0 ? -0.35 + l * 0.12 : who === 2 ? 0.1 + l * 0.14 : 0.32 + l * 0.13, c = mark(`p${i}`, i * 0.3, side + (chance(i, 1) - 0.5) * 0.06);
      if (c) { const x = ctx.toX(c.u), y = ctx.toY(c.v); if (ctx.inView(x, y, 4)) seen.push(x, y, c.a, old, who & 1 ? 1 : 0); }
    }
    if (seen.length) list.push({ layer: 'ground_y', sortY: top * worldH - 5, draw(g) {
      const was = g.globalAlpha; g.fillStyle = '#42506e';
      for (let i = 0; i < seen.length; i += 5) { const hoof = seen[i + 4], r = (hoof ? 0.075 : 0.15) * k, a = seen[i + 2]; g.globalAlpha = was * 0.55 * Math.min(1, seen[i + 3] * 1.7); g.beginPath(); g.ellipse(seen[i], seen[i + 1], Math.max(0.6, hoof ? r : r * Math.max(0.55, Math.abs(Math.cos(a)))), Math.max(0.45, hoof ? r * 0.6 : 0.055 * k + r * 0.4 * Math.abs(Math.sin(a))), 0, 0, 6.2832); g.fill(); }
      g.globalAlpha = was;
    } });
    if (k < 6) return;
    const dim = LIGHTER[ctx.mode] > 0.9 ? 1 : 0.6; let one = null;
    for (let i = Math.floor(end / 23), n = 0; n < 34 && i > 3; i--, n++) {
      if (chance(i, 7) < 0.35) continue;
      const s = i * 23 + chance(i, 8) * 15; if (s > end) continue; const c = mark(`f${i}`, s, (chance(i, 9) - 0.5) * 1.1); if (!c) continue;
      const x = ctx.toX(c.u), y = ctx.toY(c.v); if (!ctx.inView(x, y, k)) continue;
      const left = clamp((1300 - (sec - timeAt(plan, s))) / 120), nuts = chance(i, 10) < 0.6; if (left <= 0) continue;
      list.push({ layer: 'ground_y', sortY: c.v * worldH - 0.5, draw: (g) => { if (nuts) for (let j = 0; j < 4; j++) piece(g, x + (chance(i, 20 + j) - 0.5) * 0.7 * k, y + (chance(i, 30 + j) - 0.5) * 0.35 * k, k, true, dim, left); else piece(g, x, y, k, false, dim, left); } });
      if (k > 9 && !one) { one = c; cards.push({ kind: 'municipal_event', id: `samichlaus:trail:${i}`, wx: c.u * worldW, wy: c.v * worldH, radiusCss: 9, egg: 'samichlaus', title: nuts ? 'Peanuts on the ground' : 'Mandarin on the ground', sub: 'Samichlaus walked past here', specs: [['Fell out of', 'The sack']] }); }
    }
  }

  const says = (id) => {
    if (sec < STARTS + 60) return 'Coming out of the woods'; if (sec > ENDS - 60) return 'Going back into the woods';
    const { q, now, stop } = st;
    if (q.kind === 'balk') return { donkey: st.f < 25 ? 'Does not want to walk on' : 'Eating a carrot', schmutzli: st.f < 15 ? 'Pulling the donkey' : 'Giving the donkey a carrot' }[id] || 'Waiting for the donkey';
    if (!stop) return 'Walking through Kilchberg';
    if (id === 'donkey') return 'Having a rest'; if (id === 'lamp' || id === 'torch') return 'Holding the light';
    if (id === 'schmutzli') return now.name === 'sack' && stop.kids ? 'Giving out mandarins and nuts' : now.name === 'bye' ? 'Waving goodbye' : 'Listening';
    return { greet: 'Saying hello', verse: 'Listening to a verse', talk: 'Reading from his book', answer: now.r && now.f < 7 ? 'Reading from his book' : now.r && now.r.then === 'laugh' ? 'Laughing' : 'Talking to a child', sack: stop.kids ? 'Giving out mandarins and nuts' : 'Talking to the people here', bye: 'Saying goodbye' }[now.name];
  };

  function getAudioSignals() {
    if (!on || !st || light < 0.05 || pace <= 0 || pace > 12) return [];
    const out = [], gone = Math.min(1, Math.max(0, sec - heard)), jump = Math.abs(sec - heard) > 4; heard = sec;
    const put = (q, o) => { project(q.x, q.y, q.z, Q); out.push({ u: Q.u, v: Q.v, x: q.x, y: q.y, z: q.z + 1, ...o }); }, d = five[3];
    if (d.v > 0.2) put(d, { id: 'samichlaus:hoofs', sound: 'hoofs', level: 0.8, rate: 1 });
    if (jump) return out;
    if (rnd() < gone * (d.v > 0.2 ? 0.75 : 0.07)) put(d, { id: 'samichlaus:bell', sound: 'cowbell', shot: true, level: 0.07 + 0.06 * rnd(), rate: 2.05 + 0.12 * rnd() });
    const s = st.stop, often = !s || !s.kids ? 0 : { greet: 0.1, verse: 0.02, answer: st.now.r && st.now.r.then === 'laugh' && st.now.f > 7 ? 0.14 : 0.02, sack: 0.13, bye: 0.12 }[st.now.name] || 0, kids = people.filter((q) => q.child && (q.v > 0 || s)), runs = !s && kids.some((q) => /^(run|wave)/.test(q.pose));
    if (kids.length && rnd() < gone * (runs ? 0.13 : often)) {          // never the same voice twice in a row
      if (!deck.length) deck = Array.from({ length: 26 }, (_, i) => [rnd() + (i === last ? 1 : 0), i]).sort((a, b) => b[0] - a[0]).map((e) => e[1]);
      const q = kids[Math.floor(rnd() * kids.length)]; put(q, { id: `samichlaus:${q.id}`, sound: 'kids', shot: true, exact: true, variant: (last = deck.pop()), rate: 0.94 + 0.18 * rnd(), level: 0.18 + 0.4 * rnd() * rnd() });
    }
    return out;
  }

  return {
    id: 'samichlaus', name: 'Samichlaus', category: 'events', layers: ['ground_y', 'overlay'], priority: 38, enabledByDefault: true,
    init() { town = null; plan = lay = null; cards = []; }, update, getDrawables, getInspectables: () => cards, getAudioSignals,
    getLivingCounts: () => ({ samichlaus: on && st ? 1 : 0 }),
    getFollowTarget: (kind) => { if (kind !== 'samichlaus' || !on || !st) return null; project(five[1].x, five[1].y, five[1].z, Q); return { wx: Q.u * 27971, wy: Q.v * 12293 }; },
  };
}

// ---- small things ---------------------------------------------------------------------------------------------------------------------------------------------
function piece(g, x, y, k, nut, light, alpha) {
  const was = g.globalAlpha, r = Math.max(0.8, 0.065 * k); g.globalAlpha = was * alpha;
  if (nut) { g.fillStyle = light > 0.9 ? '#b08a54' : '#c29c62'; g.beginPath(); g.ellipse(x, y - r * 0.4, r * 0.95, r * 0.5, 0.5, 0, 6.2832); g.fill(); } else { g.fillStyle = light > 0.9 ? '#e07a22' : '#ee8a2c'; g.beginPath(); g.arc(x, y - r * 0.8, r, 0, 6.2832); g.fill(); if (k > 9) { g.fillStyle = 'rgba(255,226,150,.8)'; g.fillRect(x - r * 0.5, y - r * 1.5, r * 0.55, r * 0.5); g.fillStyle = '#4f7a35'; g.fillRect(x - r * 0.1, y - r * 1.95, r * 0.35, r * 0.35); } }
  g.globalAlpha = was;
}
function flame(g, x, y, k, t, blow) {
  const h = (0.34 + 0.05 * Math.sin(t * 17) + 0.04 * Math.sin(t * 11.3)) * k, w = 0.1 * k, bx = x + (blow + 0.03 * Math.sin(t * 7)) * k * 2;
  for (const [c, f] of [['#ff8a2a', 1], ['#ffc84a', 0.68], ['#fff2c0', 0.36]]) { g.fillStyle = c; g.beginPath(); g.moveTo(x - w * f, y - 0.05 * k); g.quadraticCurveTo(x - w * 1.3 * f, y - h * 0.45 * f, x + (bx - x) * f, y - h * f); g.quadraticCurveTo(x + w * 1.3 * f, y - h * 0.4 * f, x + w * f, y - 0.05 * k); g.quadraticCurveTo(x, y + 0.05 * k, x - w * f, y - 0.05 * k); g.fill(); }
}
/** A small sign over somebody who says something: lines of a verse that grow, or a laugh. */
function bubble(g, x, y, k, sec, laugh) {
  const u = Math.max(1.15, 0.062 * k), w = (laugh ? 21 : 17) * u, h = (laugh ? 9.5 : 12) * u, l = x - w * 0.35, t = y - h - 3 * u;
  g.fillStyle = 'rgba(255,250,236,.93)'; g.beginPath(); g.roundRect(l, t, w, h, 3 * u); g.fill(); g.beginPath(); g.moveTo(x - 1.6 * u, t + h - 0.3 * u); g.lineTo(x + 0.2 * u, t + h + 3 * u); g.lineTo(x + 2.4 * u, t + h - 0.3 * u); g.fill();
  if (laugh) { g.fillStyle = '#a3242a'; g.font = `700 ${(6 * u).toFixed(1)}px Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ho ho', l + w / 2, t + h * 0.5 + 0.3 * u); return; }
  const f = (sec * 0.32) % 1.25; g.fillStyle = '#6d5a4a';
  [11, 9, 10.5].forEach((n, i) => { const e = clamp(f * 3 - i); if (e > 0) g.fillRect(l + 3 * u, t + (2.9 + i * 2.7) * u, n * e * u, 1.15 * u); });
}
