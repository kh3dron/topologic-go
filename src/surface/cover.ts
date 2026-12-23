// The covering map, animated. The tiling is the universal (orbifold) cover of
// the surface: every tile is a copy of the board, and the projection sends each
// copy onto the one glued surface. coverPoint() gives the position of a board
// point inside tile (tr, tc) at fold progress t, such that
//   t = 0          the tile lies in its place in the flat tiling
//   t = collapse   the tile coincides with the folded board
// and the motion between is the gluing itself:
//   wrap / flip    the sheet keeps winding round the surface, layer on layer
//   mirror         the tile hinges over the mirror line, an accordion fold
//   half turn,     the tile swings about the edge midpoint / shared corner
//   quarter turn
// Mirrors and turns resolve first, over flat ground (stage A, t < plan's
// foldStart), then the board itself folds (stage B). DOM-free, three-free.

import { Topology } from '../topology';
import { embedRaw, flat, lerp3, seg, shearAt, shearFlat, V3 } from './embed';
import { EdgeName, SurfacePlan } from './plan';

const N = 8;   // probe size

// Board <-> plane map of one tile, in board-lengths. board = b0 + L (plane - p0),
// rows first; L is one of the eight symmetries of the square.
export interface TileMap {
  b0: [number, number];
  p0: [number, number];
  L: [number, number, number, number];
}

export function tileMapAt(topo: Topology, tr: number, tc: number): TileMap | null {
  const R = tr * N, C = tc * N;
  const a = topo.project(R, C, N), b = topo.project(R + 1, C, N), c = topo.project(R, C + 1, N);
  if (!a || !b || !c) return null;
  return {
    b0: [(a[0] + 0.5) / N, (a[1] + 0.5) / N],
    p0: [(R + 0.5) / N, (C + 0.5) / N],
    L: [b[0] - a[0], c[0] - a[0], b[1] - a[1], c[1] - a[1]],
  };
}

export function planeToBoard(m: TileMap, y: number, x: number): [number, number] {
  const dy = y - m.p0[0], dx = x - m.p0[1];
  return [m.b0[0] + m.L[0] * dy + m.L[1] * dx, m.b0[1] + m.L[2] * dy + m.L[3] * dx];
}

export function boardToPlane(m: TileMap, row: number, col: number): [number, number] {
  const dr = row - m.b0[0], dc = col - m.b0[1];    // L is orthogonal: inverse = transpose
  return [m.p0[0] + m.L[0] * dr + m.L[2] * dc, m.p0[1] + m.L[1] * dr + m.L[3] * dc];
}

// One hinge of a tile's path back to the board, in the parent tile's frame.
type Hinge =
  | { kind: 'mirror'; edge: EdgeName }
  | { kind: 'spin'; angle: number; cx: number; cz: number };

export interface Tile {
  tr: number; tc: number; ring: number;
  map: TileMap;
  det: number;            // -1: a mirror image of the board, seen from behind
  rest: TileMap;          // the tile left once every hinge has closed
  hinges: Hinge[];
  collapse: number;       // t at which the tile coincides with the board
  fade: [number, number]; // stretch of t over which it dissolves
  lift: number;
}

// Fold progress at which the board itself starts to bend.
export function foldStart(plan: SurfacePlan): number {
  const hinged = Object.values(plan.edges).some(e => e.kind === 'mirror' || e.kind === 'fold' || e.kind === 'turn');
  return !hinged ? 0 : plan.kind === 'flat' ? 1 : 0.45;
}

export function boardFold(plan: SurfacePlan, t: number): number {
  const a = foldStart(plan);
  return a >= 1 ? 0 : Math.max(0, (t - a) / (1 - a));
}

// Where in stage B a family's second axis has finished closing.
const ROW_CLOSE: Partial<Record<SurfacePlan['kind'], number>> = { torus: 0.5, klein: 0.45, purse: 0.5 };

const STEP: Record<EdgeName, [number, number]> = { top: [-1, 0], bottom: [1, 0], left: [0, -1], right: [0, 1] };

function edgeToward(dr: number, dc: number): EdgeName {
  return dr < 0 ? 'top' : dr > 0 ? 'bottom' : dc < 0 ? 'left' : 'right';
}

function hingeFor(topo: Topology, plan: SurfacePlan, edge: EdgeName): Hinge | null {
  const kind = plan.edges[edge].kind;
  if (kind === 'mirror') return { kind, edge };
  if (kind !== 'fold' && kind !== 'turn') return null;
  const [dr, dc] = STEP[edge];
  const m = tileMapAt(topo, dr, dc)!;
  // the neighbour's placement x -> R x + b is a rotation; its fixed point is the pivot
  const at = (u: number, v: number): [number, number] => {
    const [y, x] = boardToPlane(m, v, u);
    return [(x - 0.5) * 2, (y - 0.5) * 2];
  };
  const o = at(0.5, 0.5), ex = at(1, 0.5);
  const c = ex[0] - o[0], s = ex[1] - o[1];           // image of the unit x axis
  const det = (1 - c) * (1 - c) + s * s;
  return {
    kind: 'spin', angle: Math.atan2(s, c),
    cx: ((1 - c) * o[0] - s * o[1]) / det, cz: (s * o[0] + (1 - c) * o[1]) / det,
  };
}

export function buildTile(topo: Topology, plan: SurfacePlan, tr: number, tc: number): Tile | null {
  const map = tileMapAt(topo, tr, tc);
  if (!map) return null;
  const glides = (e: EdgeName) => plan.edges[e].kind === 'wrap' || plan.edges[e].kind === 'flip';
  // walk out from the board along the wrapped axis first, then the hinged one
  const colsFirst = glides('left') || !glides('top');
  const legs: [number, number][] = [];
  const pushCols = () => { for (let i = 0; i < Math.abs(tc); i++) legs.push([0, Math.sign(tc)]); };
  const pushRows = () => { for (let i = 0; i < Math.abs(tr); i++) legs.push([Math.sign(tr), 0]); };
  if (colsFirst) { pushCols(); pushRows(); } else { pushRows(); pushCols(); }

  const hinges: Hinge[] = [];
  let r = 0, c = 0, rr = 0, rc = 0;
  for (const [dr, dc] of legs) {
    const here = tileMapAt(topo, r, c);
    if (!here) return null;
    const edge = edgeToward(here.L[0] * dr + here.L[1] * dc, here.L[2] * dr + here.L[3] * dc);
    const h = hingeFor(topo, plan, edge);
    r += dr; c += dc;
    if (h) hinges.push(h);
    else { rr = r; rc = c; }
  }
  const a = foldStart(plan);
  let collapse = 1;
  if (hinges.length) collapse = a;
  else {
    const second = plan.rot === 0 ? tr : tc;
    const close = ROW_CLOSE[plan.kind];
    if (close && second !== 0) collapse = a + (1 - a) * close;
    else if (plan.kind === 'projective') collapse = 0.85;
  }
  return {
    tr, tc, ring: Math.max(Math.abs(tr), Math.abs(tc)), map,
    det: map.L[0] * map.L[3] - map.L[1] * map.L[2],
    rest: tileMapAt(topo, rr, rc)!, hinges, collapse,
    fade: plan.kind === 'projective' ? [0.16, 0.46]
      : plan.kind === 'klein' && collapse === 1 ? [0.5, 0.72]
        : [collapse * (Math.max(Math.abs(tr), Math.abs(tc)) > 2 ? 0.45 : 0.86), collapse * 0.985],
    lift: 0.05 + 0.035 * (((tr * 5 + tc * 3) % 7 + 7) % 7),
  };
}

function applyHinge(h: Hinge, p: V3, f: number): V3 {
  if (h.kind === 'spin') {
    const a = h.angle * (1 - f), c = Math.cos(a), s = Math.sin(a);
    const x = p[0] - h.cx, z = p[2] - h.cz;
    return [h.cx + c * x - s * z, p[1], h.cz + s * x + c * z];
  }
  const a = Math.PI * (1 - f), c = Math.cos(a), s = Math.sin(a);
  const axis = h.edge === 'left' || h.edge === 'right' ? 0 : 2;
  const out = h.edge === 'right' || h.edge === 'bottom' ? 1 : -1;
  const d = p[axis] * out - 1;
  const q: V3 = [p[0], p[1], p[2]];
  q[axis] = (1 + d * c + p[1] * s) * out;
  q[1] = -d * s + p[1] * c;
  return q;
}

// Stage B: board point (u, v) of a resting tile while the sheet winds on.
function windPoint(plan: SurfacePlan, rest: TileMap, u: number, v: number, t: number): V3 {
  const [V, U] = boardToPlane(rest, v, u);
  if (plan.kind === 'projective') return lerp3(flat(U, V), embedRaw(plan, u, v, t), seg(t, 0.05, 0.85));
  return embedRaw(plan, U, V, t);
}

export function coverPoint(plan: SurfacePlan, tile: Tile, u: number, v: number, t: number): V3 {
  const a = foldStart(plan);
  let p: V3;
  if (tile.hinges.length && t < a) {
    const f = seg(t, 0, a);
    p = flat(u, v);
    for (let i = tile.hinges.length - 1; i >= 0; i--) p = applyHinge(tile.hinges[i], p, f);
    // carry the closed chain out to the resting tile
    const [y, x] = boardToPlane(tile.rest, p[2] / 2 + 0.5, p[0] / 2 + 0.5);
    p = [(x - 0.5) * 2, p[1], (y - 0.5) * 2];
    if (tile.hinges[0].kind === 'spin') p[1] += tile.lift * Math.sin(Math.PI * f);
  } else {
    p = windPoint(plan, tile.rest, u, v, boardFold(plan, t));
  }
  const k = shearAt(plan, t);
  return k > 0 ? shearFlat(p, k) : p;
}

// The board itself on the same timeline.
export function boardPoint(plan: SurfacePlan, u: number, v: number, t: number): V3 {
  const p = embedRaw(plan, u, v, boardFold(plan, t));
  const k = shearAt(plan, t);
  return k > 0 ? shearFlat(p, k) : p;
}

// How solid a tile is: it dissolves over the last stretch before it lands.
export function tileSolidity(tile: Tile, t: number): number {
  return 1 - seg(t, tile.fade[0], tile.fade[1]);
}
