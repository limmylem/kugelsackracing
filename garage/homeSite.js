// Where one of your own garages may be built (docs/HOMES.md): the place you've driven to, checked the way the game's own
// garages were placed (tools/place-garages.mjs) so it never gets in the way of playing — beside an ordinary road on the
// ground (no motorway, slip road, bridge or tunnel), not by a junction or on a bend, its building and driveways clear of
// other roads, buildings, trees and water, the ground level enough to fit it (play/garageFit.js), and well away from the
// game's garages, your others, quests and race venues and the region's start. The road itself stays clear: like every
// garage it stands beside it, the drive-through off the road. Pure: the map comes in as functions.
//
//   siteCheck({ x, z, side, N, ground, occupied, avoid, cfg, fit }) → { ok, code, reason, site }
//     x, z: where the car is (the region's frame: x east, z south)    side: 1 (the road's right as you face along it), −1
//     (its left) or 0 (the side of the road the car's on)    N: the region's road network (route/network.js)
//     ground: { ready(x, z, r), road(x, z), terrain(x, z), water(x, z) } (play/garageBuilding.js groundOf)
//     occupied(x, z) → a building or tree there (tileObstacles)    avoid: [{ x, z, kind: 'garage' | 'home' | 'marker' |
//     'spawn', name }]    cfg: data/homes.json placement    fit: { fitGarage, dims } (play/garageFit.js, the building's)
//   site: { x, z, h (on the road's middle), bearing (the way through: the garage on its right), fx, fz, oneway, centre: { x, z } }
//   tileObstacles(data, i, j, tileSize) → a Set of 2 m cells ('gx,gz', the region's frame) under roofs or by trees

import { FOOTPRINT, SIDE } from '../play/garageBuilding.js';

const CELL = 2;
export const OBSTACLE_CELL = CELL;
const FOOT = FOOTPRINT;
const KIND_WORDS = { garage: 'the garage', home: 'your garage', marker: 'a quest or race', spawn: 'the start of the map' };
const no = (code, reason) => ({ ok: false, code, reason, site: null });

// the buildings' roofs (rasterised) and trees (3 m round) of a decoded tile, as 2 m cells
export function tileObstacles(t, i, j, T) {
  const cells = new Set(), cx = (i + 0.5) * T, cz = (j + 0.5) * T, mark = (x, z) => cells.add(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
  const roofs = t?.meshes?.roofs;
  if (roofs) {
    const P = roofs.positions, I = roofs.indices;
    for (let n = 0; n + 2 < I.length; n += 3) {
      const a = I[n] * 3, b = I[n + 1] * 3, c = I[n + 2] * 3;
      const ax = P[a] + cx, az = P[a + 2] + cz, bx = P[b] + cx, bz = P[b + 2] + cz, qx = P[c] + cx, qz = P[c + 2] + cz;
      const area = (bx - ax) * (qz - az) - (qx - ax) * (bz - az);
      if (Math.abs(area) < 1e-6) continue;
      for (let gx = Math.floor(Math.min(ax, bx, qx) / CELL); gx <= Math.floor(Math.max(ax, bx, qx) / CELL); gx++) for (let gz = Math.floor(Math.min(az, bz, qz) / CELL); gz <= Math.floor(Math.max(az, bz, qz) / CELL); gz++) {
        for (const [ox, oz] of [[0.5, 0.5], [0, 0], [1, 0], [0, 1], [1, 1]]) {
          const px = (gx + ox) * CELL, pz = (gz + oz) * CELL;
          const w1 = ((bx - px) * (qz - pz) - (qx - px) * (bz - pz)) / area, w2 = ((qx - px) * (az - pz) - (ax - px) * (qz - pz)) / area, w3 = 1 - w1 - w2;
          if (w1 >= 0 && w2 >= 0 && w3 >= 0) { cells.add(`${gx},${gz}`); break; }
        }
      }
    }
  }
  const trees = t?.lists?.trees;
  if (trees) for (let n = 0; n + 2 < trees.data.length; n += trees.stride) { const x = trees.data[n] + cx, z = trees.data[n + 2] + cz; for (let a = -3; a <= 3; a += 1.5) for (let b = -3; b <= 3; b += 1.5) if (a * a + b * b <= 9) mark(x + a, z + b); }
  return cells;
}

// every road piece on a 60 m grid, once a network (for "is another road through it?")
const pieces = new WeakMap();
function piecesNear(N, x, z) {
  let g = pieces.get(N);
  if (!g) {
    g = new Map();
    N.segs.forEach((s, si) => { const p = s.points; for (let k = 0; k + 5 < p.length; k += 3) { const kk = `${Math.floor(p[k] / 60)},${Math.floor(p[k + 1] / 60)}`; (g.get(kk) ?? g.set(kk, []).get(kk)).push([si, k]); } });
    pieces.set(N, g);
  }
  const out = [], i = Math.floor(x / 60), j = Math.floor(z / 60);
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) out.push(...(g.get(`${i + a},${j + b}`) ?? []));
  return out;
}

export function siteCheck({ x, z, side = 0, N, ground, occupied, avoid = [], cfg, fit }) {
  if (!N) return no('loading', 'The map\'s roads are still loading.');
  const C = { reach: 14, minWidth: 3, junction: 18, bend: 2.5, roadClear: 5, classes: null, fit: { cut: 3, fill: 4, grade: 0.15, pitch: 0.16 }, ...cfg };
  // the road you're on
  const near = N.nearest(x, z, { reverseOneway: true, motorways: true, unpaved: true, tunnels: true }, C.reach);
  if (!near) return no('road', 'Drive onto a road: your garage goes beside the road you\'re on.');
  const sg = near.seg;
  if (/motorway|trunk/.test(sg.class) || sg.link) return no('class', 'Not beside a motorway or a slip road: find a quieter road.');
  if (C.classes && !C.classes.includes(sg.class)) return no('class', 'Not on this kind of road: find an ordinary street.');
  if ((sg.structure && sg.structure !== 'ground') || (sg.layer ?? 0) !== 0) return no('structure', 'Not on a bridge or in a tunnel.');
  if ((sg.width ?? 6) < C.minWidth) return no('narrow', 'This road is too narrow for a garage\'s driveways.');
  // its way here, and the side: the one the car's on (or asked for); a one-way street's way only, the garage on its right
  const P0 = N.pointOn(sg, near.s);
  let fx = P0.dx, fz = P0.dz;
  const lateral = (x - near.x) * -fz + (z - near.z) * fx;
  let s = side || (lateral < 0 ? -1 : 1);
  const oneway = sg.oneway === 1 || sg.oneway === -1;
  if (oneway) s = sg.oneway;
  if (s < 0) { fx = -fx; fz = -fz; }
  const rx = -fz, rz = fx, bearing = ((Math.atan2(fx, -fz) * 180 / Math.PI) + 360) % 360;
  // (the building's middle, for distances and the preview)
  const centre = { x: near.x + rx * (SIDE + 6), z: near.z + rz * (SIDE + 6) };
  // out of the way of everything else there is to do
  const apart = { garage: C.fromGarage ?? 250, home: C.fromOwn ?? 300, marker: C.fromMarker ?? 70, spawn: C.fromSpawn ?? 150 };
  for (const a of avoid) {
    const d = Math.min(Math.hypot(a.x - near.x, a.z - near.z), Math.hypot(a.x - centre.x, a.z - centre.z)), need = apart[a.kind] ?? 70;
    if (d < need) return no(`near-${a.kind}`, `Too near ${a.name ?? KIND_WORDS[a.kind]} (${Math.round(d)} m): keep ${need} m away so nothing's in anyone's way.`);
  }
  // not by a junction (a road ending here, where it meets others), not on a bend
  const deg = N.degree, J = C.junction;
  // (a junction: three or more roads meeting — a dead end or a road going on under another name isn't one)
  if ((near.s < J && deg[sg.from] > 2) || (sg.length - near.s < J && deg[sg.to] > 2)) return no('junction', 'Too near a junction: move along the road a little.');
  for (let t = -22; t <= 22; t += 4) {
    const q = near.s + t;
    if (q < 0 || q > sg.length) continue;
    const p = N.pointOn(sg, q), off = (p.x - near.x) * rx + (p.z - near.z) * rz;
    if (Math.abs(off) > C.bend) return no('bend', 'The road bends here: find a straighter stretch.');
  }
  // nothing else in its footprint: no other road (this one's own pieces only if they bend into it), building or tree
  const cx = near.x, cz = near.z, fxs = fx, fzs = fz;
  const local = (px, pz) => { const dx = px - cx, dz = pz - cz; return [dx * rx + dz * rz, -(dx * fxs + dz * fzs)]; };
  for (const [sj, k] of piecesNear(N, cx, cz)) {
    const o = N.segs[sj], q = o.points, clear = o === sg || (o.way != null && o.way === sg.way) ? 0 : C.roadClear;
    for (let t = 0; t <= 1; t += 0.125) {
      const [lx, lz] = local(q[k] + (q[k + 3] - q[k]) * t, q[k + 1] + (q[k + 4] - q[k + 1]) * t);
      if (lx > FOOT.x0 - clear && lx < FOOT.x1 + clear && lz > FOOT.z0 - clear && lz < FOOT.z1 + clear) return no('roads', 'Another road runs where the garage would stand.');
    }
  }
  if (ground && !ground.ready(cx, cz, 90)) return no('loading', 'The map round here is still loading.');
  const at = (lx, lz) => [cx + rx * lx - fxs * lz, cz + rz * lx - fzs * lz];
  if (occupied) for (let lx = FOOT.x0; lx <= FOOT.x1; lx += 1.5) for (let lz = FOOT.z0; lz <= FOOT.z1; lz += 1.5) {
    const [wx, wz] = at(lx, lz);
    if (occupied(wx, wz)) return no('buildings', 'Buildings or trees are in the way: find an open stretch beside the road.');
  }
  if (ground?.water) for (let lx = FOOT.x0 + 2; lx <= FOOT.x1; lx += 6) for (let lz = FOOT.z0; lz <= FOOT.z1; lz += 6) { const [wx, wz] = at(lx, lz); if (ground.water(wx, wz) != null) return no('water', 'There\'s water where it would stand.'); }
  // the ground: level enough to fit it, as the game will (its driveways gentle, little cut away or filled)
  if (ground && fit) {
    const y0 = ground.road(cx, cz) ?? near.h, rel = f => (lx, lz) => { const [wx, wz] = at(lx, lz), y = f(wx, wz); return y == null ? null : y - y0; };
    const q = fit.fitGarage({ road: rel(ground.road), terrain: rel(ground.terrain), carve: true, dims: fit.dims }).quality;
    if (!q.found) return no('edge', 'The road\'s edge can\'t be found here: try a little further along.');
    if (q.cut > C.fit.cut || q.fill > C.fit.fill) return no('steep', 'The ground beside the road is too steep here.');
    if (q.grade > C.fit.grade || Math.abs(q.pitch) > C.fit.pitch) return no('slope', 'The road is too steep here: find a flatter stretch.');
  }
  return { ok: true, code: 'ok', reason: oneway ? 'A one-way street: the garage goes on its right.' : null, site: { x: cx, z: cz, h: near.h, bearing, fx, fz, oneway, side: s, centre } };
}
