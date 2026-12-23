// Checks the animated covering map (src/surface/cover.ts) on every topology:
//   t = 0         each tile sits exactly at its place in the plane
//   t = collapse  each tile coincides with the folded board, or with a tile
//                 that lands later (rows close onto a column tile first)
//   in between    no jumps (bounded speed), no NaN
//   glued edges   the folded board's identified edges coincide at t = 1
// Run: npx tsx scripts/cover.ts

import { TOPOLOGIES } from '../src/topology.ts';
import { planSurface, EDGES } from '../src/surface/plan.ts';
import type { EdgeName } from '../src/surface/plan.ts';
import { boardPoint, boardToPlane, buildTile, coverPoint } from '../src/surface/cover.ts';

const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const PTS = [[0.1, 0.2], [0.5, 0.5], [0.85, 0.3], [0.35, 0.95]];
const onEdge = (e: EdgeName, s: number): [number, number] =>
  e === 'left' ? [0, s] : e === 'right' ? [1, s] : e === 'top' ? [s, 0] : [s, 1];

let bad = 0;
for (const topo of TOPOLOGIES) {
  const plan = planSurface(topo);
  let tiles = 0, start = 0, land = 0, step = 0, seam = 0;
  const all = [];
  for (let r = -3; r <= 3; r++) for (let c = -3; c <= 3; c++) {
    const tile = buildTile(topo, plan, r, c);
    if (tile) all.push(tile);
  }
  for (const tile of all) {
    tiles++;
    const t1 = tile.collapse;
    const gap = (at: (u: number, v: number) => number[]) =>
      Math.max(...PTS.map(([u, v]) => dist(coverPoint(plan, tile, u, v, t1), at(u, v))));
    land = Math.max(land, Math.min(
      gap((u, v) => boardPoint(plan, u, v, t1)),
      ...all.filter(o => o.collapse > t1).map(o => gap((u, v) => coverPoint(plan, o, u, v, t1))),
    ));
    for (const [u, v] of PTS) {
      const [y, x] = boardToPlane(tile.map, v, u);
      start = Math.max(start, dist(coverPoint(plan, tile, u, v, 0), [(x - 0.5) * 2, 0, (y - 0.5) * 2]));
      let prev = coverPoint(plan, tile, u, v, 0);
      for (let k = 1; k <= 400; k++) {
        const p = coverPoint(plan, tile, u, v, (k / 400) * tile.collapse);
        const d = dist(p, prev);
        if (!(d < 1)) step = Infinity; else step = Math.max(step, d);
        prev = p;
      }
    }
  }
  for (const e of EDGES) {
    const info = plan.edges[e];
    if (!info.partner) continue;
    for (const s of [0.1, 0.3, 0.8]) {
      const a = onEdge(e, s), b = onEdge(info.partner, info.reversed ? 1 - s : s);
      seam = Math.max(seam, dist(boardPoint(plan, a[0], a[1], 1), boardPoint(plan, b[0], b[1], 1)));
    }
  }
  const ok = start < 1e-6 && land < 2e-2 && step < 0.5 && seam < 2e-2;
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${topo.id.padEnd(15)} ${plan.kind.padEnd(11)} tiles ${String(tiles).padStart(2)}  start ${start.toExponential(1)}  land ${land.toExponential(1)}  maxstep ${step.toFixed(3)}  seam ${seam.toExponential(1)}`);
}
console.log(bad ? `COVER: FAIL (${bad})` : 'COVER: PASS');
process.exit(bad ? 1 : 0);
