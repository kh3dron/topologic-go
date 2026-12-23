// Go on the 91-cell Glinski hexagon: hexagonal adjacency with a rim, so unlike
// the hex torus it has corners (3 neighbours) and sides (4).

import { createCellGo } from './cellgo.ts';
import { allHexCells, hexKey, hexModule, ROOK_DIRS } from './hexchess.ts';

const cells = allHexCells();
const index = new Map(cells.map(([q, r], i) => [hexKey(q, r), i]));

export const hexGo = createCellGo({
  id: 'hexgo',
  name: 'Hexagonal Go',
  boardFamily: hexModule.boardFamily,
  neighbors: cells.map(([q, r]) => ROOK_DIRS.map(([a, b]) => index.get(hexKey(q + a, r + b))).filter((c): c is number => c !== undefined)),
  komi: 6.5,                   // the 19x19 value; unmeasured here
  catalog: {
    ...hexModule.catalog!,
    spec: [`${cells.length} CELLS`, 'STONES ON CELLS, 6 NEIGHBORS INSIDE', 'CORNERS HAVE 3, SIDES 4'],
  },
});
export const hexGoModule = hexGo.module;
