// Go on the hat, the aperiodic monotile: every cell is the same 13-sided tile,
// some of them mirrored, and no translation maps the board onto itself. Stones
// sit on tiles; tiles that share an edge are neighbours.

import { createCellGo } from './cellgo.ts';
import { HAT_CELLS, HAT_OUTLINE, hatPoint } from './hatpatch.ts';

export const hatNeighbors: readonly (readonly number[])[] = (() => {
  const owner = new Map<string, number>(), out = HAT_CELLS.map(() => new Set<number>());
  HAT_CELLS.forEach((h, cell) => {
    const ring = HAT_OUTLINE.map(p => hatPoint(h, p).join());
    ring.forEach((p, i) => {
      const edge = [p, ring[(i + 1) % ring.length]].sort().join('|');
      const other = owner.get(edge);
      if (other === undefined) owner.set(edge, cell);
      else { out[other].add(cell); out[cell].add(other); }
    });
  });
  return out.map(s => [...s].sort((a, b) => a - b));
})();

export const hatGo = createCellGo({
  id: 'hatgo',
  name: 'Monotile Go',
  boardFamily: 'hat',
  neighbors: hatNeighbors,
  komi: 6.5,                   // the 19x19 value; unmeasured here
  catalog: {
    group: 'Aperiodic',
    board: 'Hat monotile',
    surface: 'one tile that never repeats',
    spec: [
      `${HAT_CELLS.length} HATS, ${HAT_CELLS.filter(h => h[3]).length} MIRRORED`,
      'STONES ON TILES, UP TO 6 NEIGHBORS',
      'NO TRANSLATION SYMMETRY',
    ],
    badge: 'APERIODIC BOARD',
    preview: 'hat',
  },
});
export const hatGoModule = hatGo.module;
