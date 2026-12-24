// Boards that are not quotients of the plane, for the games that need only
// cells and sides (light cycles, minesweeper). Same role as TOPOLOGIES: one
// entry per board, addressed by `t=` in the URL.

import { Topology, TOPOLOGY_MAP } from '../topology.ts';
import { Board, looseBoard, patchBoard, solidBoard, Solid, topoBoard, V3 } from './board.ts';
import { HAT_CELLS, HAT_OUTLINE, hatPoint } from './games/hatpatch.ts';
import { allHexCells, hexKey } from './games/hexchess.ts';
import { HYPER_INRADIUS, MOB_ID, mobApply, mobDistRatio, mobMul, mobTranslation0 } from './games/hyperchess.ts';
import type { C, Mob } from './games/hyperchess.ts';

export interface Arena {
  id: string;
  name: string;
  kind: 'solid' | 'hyper' | 'hat' | 'hex';
  games: string[];
  joins?: string;           // game whose catalog entry already shows this board
  surface: string;
  about: string;
  article: string;
  spec: string[];
  links: { label: string; url: string }[];
}

// ---- solids ----
type Cubes = V3[];
const scale = (cubes: Cubes, k: number): Cubes => cubes.flatMap(([x, y, z]) => {
  const out: Cubes = [];
  for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) for (let c = 0; c < k; c++) out.push([x * k + a, y * k + b, z * k + c]);
  return out;
});

const cube = (): Cubes => scale([[0, 0, 0]], 9);

function twoHoles(): Cubes {
  const out: Cubes = [];
  for (let x = 0; x < 5; x++) for (let y = 0; y < 3; y++) if (!(y === 1 && x % 2)) out.push([x, y, 0]);
  return scale(out, 3);
}

// The trefoil as a grid diagram: five upright bars in front of five level ones,
// joined at their ends. Bars sit two units apart, so strands never touch.
function knot(): Cubes {
  const cells = new Map<string, V3>();
  const bar = (a: V3, b: V3) => {
    const n = Math.max(...a.map((v, i) => Math.abs(v - b[i])));
    for (let i = 0; i <= n; i++) {
      const p = a.map((v, k) => v + ((b[k] - v) * i) / n) as unknown as V3;
      cells.set(String(p), p);
    }
  };
  for (let i = 0; i < 5; i++) {
    const j = (i + 2) % 5;
    bar([2 * i, 2 * i, 2], [2 * i, 2 * j, 2]);
    bar([2 * i, 2 * j, 0], [2 * j, 2 * j, 0]);
    bar([2 * i, 2 * i, 0], [2 * i, 2 * i, 2]);
    bar([2 * i, 2 * j, 0], [2 * i, 2 * j, 2]);
  }
  return scale([...cells.values()], 2);
}

const SOLIDS: Record<string, () => Cubes> = { cube, twoholes: twoHoles, knot };
const solids = new Map<string, Solid>();
export function solidOf(id: string): Solid {
  let s = solids.get(id);
  if (!s) solids.set(id, s = solidBoard(id, SOLIDS[id]()));
  return s;
}

// ---- hyperbolic patch ----
const TRON_BOARD = 20;     // sizes from here up get the wide patch
// A round patch of the {4,6} tiling: wide for riding, small for sweeping. Sides
// run clockwise from the top of a cell's own frame.
export interface PatchCell { transform: Mob; center: C; light: boolean; }
const REACH = { wide: 0.9992, small: 0.991 };
const STEPS: Mob[] = [Math.PI / 2, 0, -Math.PI / 2, Math.PI].map(a => {
  const k = Math.tanh(HYPER_INRADIUS);
  return mobTranslation0({ re: k * Math.cos(a), im: k * Math.sin(a) });
});
type Patch = { cells: PatchCell[]; board: Board };
const patches = new Map<string, Patch>();
export const patchOf = (board: Board): Patch => [...patches.values()].find(p => p.board === board)!;
export function hyperPatch(size: number): Patch {
  const wide = size >= TRON_BOARD, key = wide ? 'wide' : 'small';
  const made = patches.get(key);
  if (made) return made;
  const O: C = { re: 0, im: 0 };
  const cells: PatchCell[] = [{ transform: MOB_ID, center: O, light: true }];
  // centres filed by direction and distance, in bins no smaller than the search
  const bins = new Map<string, number[]>();
  const spot = (z: C): [number, number] => {
    const r = Math.hypot(z.re, z.im), k = 2 / (1 - r * r);
    return [z.re * k, z.im * k].map(v => Math.asinh(v) * 4) as [number, number];
  };
  const file = (i: number) => { const k = spot(cells[i].center).map(Math.round).join(); bins.set(k, [...bins.get(k) ?? [], i]); };
  const find = (z: C): number => {
    const [x, y] = spot(z);
    for (const a of new Set([Math.floor(x), Math.ceil(x)])) for (const b of new Set([Math.floor(y), Math.ceil(y)])) {
      const hit = (bins.get(`${a},${b}`) ?? []).find(i => mobDistRatio(cells[i].center, z) < 0.05);
      if (hit !== undefined) return hit;
    }
    return -1;
  };
  file(0);
  for (let i = 0; i < cells.length; i++) for (const t of STEPS) {
    const transform = mobMul(cells[i].transform, t), center = mobApply(transform, O);
    if (Math.hypot(center.re, center.im) < REACH[key] && find(center) < 0) { cells.push({ transform, center, light: !cells[i].light }); file(cells.length - 1); }
  }
  const neighbors = cells.map(c => STEPS.map(t => {
    const to = find(mobApply(mobMul(c.transform, t), O));
    return to < 0 ? null : to;
  }));
  const patch = { cells, board: patchBoard('hyper46', neighbors) };
  patches.set(key, patch);
  return patch;
}

// ---- polygons ----
function hatAround(): number[][] {
  const at = new Map<string, number[]>();
  HAT_CELLS.forEach((h, i) => HAT_OUTLINE.forEach(p => {
    const k = String(hatPoint(h, p));
    at.set(k, [...at.get(k) ?? [], i]);
  }));
  return HAT_CELLS.map((h, i) => [...new Set(HAT_OUTLINE.flatMap(p => at.get(String(hatPoint(h, p)))!))].filter(j => j !== i));
}

function hexAround(): number[][] {
  const cells = allHexCells(), index = new Map(cells.map(([q, r], i) => [hexKey(q, r), i]));
  return cells.map(([q, r]) => [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]]
    .map(([a, b]) => index.get(hexKey(q + a, r + b))).filter((i): i is number => i !== undefined));
}

export const ARENAS: Arena[] = [
  {
    id: 'cube', name: 'Cube', kind: 'solid', games: ['tron', 'mines'],
    surface: 'sphere, eight corners of 270\u00b0',
    about: 'The skin of a cube. There is no edge to fall off, and three squares meet at each corner instead of four.',
    article: 'A cube is a sphere with all of its curvature pushed into eight corners. Everywhere else the surface is flat, including across the twelve edges: an ant would not notice them. The corners are where it shows. Walk around one and you are home after three right angles, so two parallel lines that pass on either side of a corner come out at a right angle to each other.',
    spec: ['6 FACES OF 9X9', '8 CORNERS: 3 SQUARES MEET', 'NO WALLS'],
    links: [{ label: 'Angular defect (Wikipedia)', url: 'https://en.wikipedia.org/wiki/Angular_defect' }],
  },
  {
    id: 'twoholes', name: 'Two-holed block', kind: 'solid', games: ['tron', 'mines'],
    surface: 'genus 2, the double torus',
    about: 'The skin of a block with two holes through it: a double torus. The surface runs through both holes and around the back.',
    article: 'A torus has one hole and can be made flat everywhere. With two holes that is impossible: the total curvature has to be negative. On this block the outer corners still have three squares each, but around the mouths of the holes there are sixteen corners where five squares meet, and there parallel lines spread apart. No gluing of a single square makes this surface, which is why it needs its own board.',
    spec: ['5X3 BLOCK, TWO HOLES THROUGH', '8 CORNERS: 3 SQUARES MEET', '16 CORNERS: 5 SQUARES MEET', 'NO WALLS'],
    links: [{ label: 'Genus-two surface (Wikipedia)', url: 'https://en.wikipedia.org/wiki/Genus_g_surface' }],
  },
  {
    id: 'knot', name: 'Trefoil knot', kind: 'solid', games: ['tron', 'mines'],
    surface: 'torus, knotted in space',
    about: 'The skin of a tube tied in a trefoil knot. From the inside it is only a torus; the knot is in how it sits in space.',
    article: 'Nothing that lives on this surface could discover that it is knotted. Cells, neighbours and closed loops are those of a torus, long one way and eight cells around the other. The knot exists only for someone looking from outside. The bends do count: each one has corners where three squares meet and corners where five do, and they cancel out.',
    spec: ['TUBE 2X2, TIED IN A TREFOIL', '8 CELLS AROUND', 'NO WALLS'],
    links: [{ label: 'Trefoil knot (Wikipedia)', url: 'https://en.wikipedia.org/wiki/Trefoil_knot' }],
  },
  {
    id: 'hyper46', name: 'Hyperbolic plane', kind: 'hyper', games: ['tron', 'mines'], joins: 'hyperchess',
    surface: 'patch of the hyperbolic plane',
    about: 'Six squares meet at every corner. Every cell is the same size; the ones near the rim only look small.',
    article: 'Too much room. The number of cells within reach grows exponentially with distance, so a wall that would cut a flat board in two barely fences off a corner here, and turning right four times does not bring you back.',
    spec: ['PATCH OF THE {4,6} TILING', '6 SQUARES AT EVERY CORNER', 'RIM: WALL'],
    links: [{ label: 'Hyperbolic geometry (Wikipedia)', url: 'https://en.wikipedia.org/wiki/Hyperbolic_geometry' }],
  },
  {
    id: 'hat', name: 'Hat monotile', kind: 'hat', games: ['mines'], joins: 'hatchess',
    surface: 'patch of the hat tiling',
    about: 'One tile that covers the plane and never repeats. The pale tiles are mirror images.',
    article: 'Tiles count as neighbours when they touch anywhere, corners included. How many that is changes from tile to tile and never settles into a pattern, so the numbers have to be read against the tile they sit on.',
    spec: ['175 HATS', 'NEIGHBORS: TILES THAT TOUCH', 'RIM: WALL'],
    links: [{ label: 'An aperiodic monotile (arXiv)', url: 'https://arxiv.org/abs/2303.10798' }],
  },
  {
    id: 'hexagon', name: 'Hexagon', kind: 'hex', games: ['mines'], joins: 'hexchess',
    surface: 'hexagon with boundary',
    about: 'The 91 cells of the hexagonal chess board.',
    article: 'Hexagons that touch at a corner always share an edge, so a cell has six neighbours and no diagonal ones.',
    spec: ['91 HEXAGONS', '6 NEIGHBORS', 'RIM: WALL'],
    links: [],
  },
];
export const ARENA_MAP = new Map(ARENAS.map(a => [a.id, a]));

const loose: Record<string, () => number[][]> = { hat: hatAround, hexagon: hexAround };
const boards = new Map<string, Board>();

// Any board by id; `size` applies to the square ones.
export function boardOf(id: string, size: number): Board {
  const topo: Topology | undefined = TOPOLOGY_MAP.get(id);
  const key = topo ? `${id}:${size}` : id === 'hyper46' ? `${id}:${size >= TRON_BOARD}` : id;
  let b = boards.get(key);
  if (!b) {
    if (topo) b = topoBoard(topo, size);
    else if (SOLIDS[id]) b = solidOf(id).board;
    else if (id === 'hyper46') b = hyperPatch(size).board;
    else if (loose[id]) b = looseBoard(id, loose[id]());
    else throw new Error(`unknown board: ${id}`);
    boards.set(key, b);
  }
  return b;
}
