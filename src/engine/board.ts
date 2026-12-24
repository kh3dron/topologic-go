// Boards as cells with four sides: a step leaves a cell through one side and
// arrives in another cell with a heading. Quotients of the plane fit this, and
// so do boards that are not one: the skin of a solid, a patch of the {4,6}
// tiling. Boards made of other polygons carry only `around`.

import type { Topology } from '../topology.ts';

// Sides and headings run clockwise: 0 up, 1 right, 2 down, 3 left.
export const DIRS: readonly [number, number][] = [[-1, 0], [0, 1], [1, 0], [0, -1]];

export interface Board {
  id: string;
  cells: number;
  size: number | null;      // side length of a square board; cell = row * size + col
  next: Int32Array;         // [cell * 4 + side] -> cell, or -1 at a wall
  turn: Uint8Array;         // heading after that step, in the new cell's sides
  flip: Uint8Array;         // 1 when the step reverses orientation
  around: number[][];       // cells touching a cell, repeated where the tiling shows one twice
}

// Which side of a cell is "up" for someone: heading s means side rot + s, or
// rot - s once they have been turned over.
export interface Frame { rot: number; flip: boolean; }
export const UPRIGHT: Frame = { rot: 0, flip: false };
export const sideOf = (f: Frame, s: number): number => (f.flip ? f.rot - s + 4 : f.rot + s) & 3;
export const headingOf = (f: Frame, side: number): number => (f.flip ? f.rot - side + 4 : side - f.rot + 4) & 3;

export function cross(b: Board, cell: number, f: Frame, s: number): { cell: number; frame: Frame } | null {
  const k = cell * 4 + sideOf(f, s), to = b.next[k];
  if (to < 0) return null;
  const flip = f.flip !== (b.flip[k] === 1);
  return { cell: to, frame: { flip, rot: (flip ? b.turn[k] + s : b.turn[k] - s + 4) & 3 } };
}

function empty(id: string, cells: number, size: number | null): Board {
  return {
    id, cells, size, next: new Int32Array(cells * 4).fill(-1), turn: new Uint8Array(cells * 4), flip: new Uint8Array(cells * 4), around: [],
  };
}

// ==================== QUOTIENTS OF THE PLANE ====================
const dirIndex = (dr: number, dc: number): number => DIRS.findIndex(d => d[0] === dr && d[1] === dc);

// How the copy of the board in plane tile (tr, tc) sits: plane heading s is
// side sideOf(frame, s) of the cells there. null past a wall.
export function tileFrame(topo: Topology, tr: number, tc: number, n: number): Frame | null {
  const r = tr * n + 1, c = tc * n + 1;
  const o = topo.project(r, c, n), e = topo.project(r, c + 1, n), s = topo.project(r + 1, c, n);
  if (!o || !e || !s) return null;
  const right = dirIndex(e[0] - o[0], e[1] - o[1]), down = dirIndex(s[0] - o[0], s[1] - o[1]);
  const flip = ((right + 1) & 3) !== down;
  return { flip, rot: (flip ? right + 1 : right + 3) & 3 };
}

export function topoBoard(topo: Topology, n: number): Board {
  const b = empty(topo.id, n * n, n);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const cell = r * n + c;
    DIRS.forEach(([dr, dc], d) => {
      const R = r + dr, C = c + dc, p = topo.project(R, C, n);
      if (!p) return;
      const f = tileFrame(topo, Math.floor(R / n), Math.floor(C / n), n)!;
      b.next[cell * 4 + d] = p[0] * n + p[1];
      b.turn[cell * 4 + d] = sideOf(f, d);
      b.flip[cell * 4 + d] = f.flip ? 1 : 0;
    });
    const near: number[] = [];
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const p = dr || dc ? topo.project(r + dr, c + dc, n) : null;
      if (p) near.push(p[0] * n + p[1]);
    }
    b.around.push(near);
  }
  return b;
}

// Cells met by walking round each corner of a cell, both ways where a wall cuts
// the walk short.
function fillAround(b: Board): void {
  for (let cell = 0; cell < b.cells; cell++) {
    const seen = new Set<number>();
    for (let d = 0; d < 4; d++) for (const spin of [1, 3]) {
      let at = cell, side = d;
      for (let i = 0; i < 12; i++) {
        const k = at * 4 + side;
        if (b.next[k] < 0) break;
        at = b.next[k];
        side = (b.turn[k] + (b.flip[k] ? 4 - spin : spin)) & 3;
        if (at === cell) break;
        seen.add(at);
      }
    }
    b.around.push([...seen]);
  }
}

// ==================== THE SKIN OF A SOLID ====================
export type V3 = readonly [number, number, number];
export interface Face { center: V3; normal: V3; up: V3; right: V3; }
export interface Solid { board: Board; faces: Face[]; }

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const neg = (a: V3): V3 => [-a[0] || 0, -a[1] || 0, -a[2] || 0];
const crossV = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1] || 0, a[2] * b[0] - a[0] * b[2] || 0, a[0] * b[1] - a[1] * b[0] || 0];
const NORMALS: V3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

export const faceSides = (f: Face): V3[] => [f.up, f.right, neg(f.up), neg(f.right)];

// Unit cubes -> the squares between solid and air. A step stays level, climbs
// the cube in front, or goes over the edge.
export function solidBoard(id: string, cubes: V3[]): Solid {
  const solid = new Set(cubes.map(String));
  const at = new Map<string, number>(), faces: Face[] = [], owner: V3[] = [];
  for (const q of cubes) for (const n of NORMALS) {
    if (solid.has(String(add(q, n)))) continue;
    const up: V3 = n[1] === 0 ? [0, 1, 0] : [0, 0, -n[1]];
    at.set(`${q}|${n}`, faces.length);
    faces.push({ normal: n, up, right: crossV(up, n), center: [q[0] + n[0] / 2, q[1] + n[1] / 2, q[2] + n[2] / 2] });
    owner.push(q);
  }
  const b = empty(id, faces.length, null);
  faces.forEach((f, cell) => faceSides(f).forEach((v, d) => {
    const q = owner[cell], ahead = add(q, v), above = add(ahead, f.normal);
    const [cube, normal, heading] = solid.has(String(above)) ? [above, neg(v), f.normal]
      : solid.has(String(ahead)) ? [ahead, f.normal, v] : [q, v, neg(f.normal)];
    const to = at.get(`${cube}|${normal}`)!;
    b.next[cell * 4 + d] = to;
    b.turn[cell * 4 + d] = faceSides(faces[to]).findIndex(w => String(w) === String(heading));
  }));
  fillAround(b);
  return { board: b, faces };
}

// ==================== TABLES FROM ELSEWHERE ====================
// A patch of squares given by neighbour lists whose sides run clockwise.
export function patchBoard(id: string, neighbors: (number | null)[][]): Board {
  const b = empty(id, neighbors.length, null);
  neighbors.forEach((ns, cell) => ns.forEach((to, d) => {
    if (to === null) return;
    b.next[cell * 4 + d] = to;
    b.turn[cell * 4 + d] = (neighbors[to].indexOf(cell) + 2) & 3;
  }));
  fillAround(b);
  return b;
}

export function looseBoard(id: string, around: number[][]): Board {
  return { ...empty(id, around.length, null), around };
}
