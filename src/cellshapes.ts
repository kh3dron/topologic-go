// Outlines of the flat cell boards, shared by the 2D boards, the 3D stage and
// the catalog. x right, y toward the bottom player.

import { HAT_CHESS_TILES } from './engine/games/hatchess';
import { HAT_CELLS, HAT_OUTLINE, hatPoint } from './engine/games/hatpatch';
import { allHexCells, hexColorIndex } from './engine/games/hexchess';

export type Point = [number, number];
export interface FlatCell { center: Point; ring: Point[]; tone: 0 | 1 | 2; }
export interface FlatBoard { cells: FlatCell[]; reach: number; }   // reach: centre to nearest edge

const plane = ([x, y]: readonly [number, number]): Point => [x + y / 2, (y * Math.sqrt(3)) / 2];
// centre of the largest circle inside the hat, radius HAT_REACH, in lattice coordinates
const HAT_CENTER: Point = [1.62 - 0.5 / Math.sqrt(3), 1 / Math.sqrt(3)];
const HAT_REACH = 1.37;

export const HAT_RING: Point[] = HAT_OUTLINE.map(plane);

export const hatBoard: FlatBoard = {
  reach: HAT_REACH,
  cells: HAT_CELLS.map(h => ({
    center: plane(hatPoint(h, HAT_CENTER)),
    ring: HAT_OUTLINE.map(p => plane(hatPoint(h, p))),
    tone: h[3] ? 0 : h[2] % 2 ? 1 : 2,
  })),
};

export const hatChessShape: FlatBoard = { reach: HAT_REACH, cells: HAT_CHESS_TILES.map(t => hatBoard.cells[t]) };

export const hexBoardShape: FlatBoard = {
  reach: Math.sqrt(3) / 2,
  cells: allHexCells().map(([q, r]) => {
    const x = 1.5 * q, y = Math.sqrt(3) * (r + q / 2);
    return {
      center: [x, y], tone: hexColorIndex(q, r) as 0 | 1 | 2,
      ring: Array.from({ length: 6 }, (_, i): Point => [x + Math.cos((i * Math.PI) / 3), y + Math.sin((i * Math.PI) / 3)]),
    };
  }),
};
