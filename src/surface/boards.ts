// Boards for the stage. The catalog versions show a starting position plus one
// piece in motion; live.ts reuses the geometry with the position being played.

import { Topology, TOPOLOGY_MAP } from '../topology';
import type { GameType } from '../state';
import { createInitialChessBoard } from '../engine/games/chess';
import type { ChessBoard, PieceType } from '../engine/games/chess';
import type { GoBoard } from '../engine/games/go';
import { allHexCells, hexKey, hexLegalDestinations, initialHexState, parseHexKey, ROOK_DIRS } from '../engine/games/hexchess';
import type { HexBoard } from '../engine/games/hexchess';
import { HEXT_N, HEXT_RADIUS, initialHexTorusState } from '../engine/games/hextorus';
import {
  HYPER_BASE_BOUNDARY, HYPER_INRADIUS, hyperCells, hyperLegalDestinations, hyperNeighbors, initialHyperState, mobApply,
} from '../engine/games/hyperchess';
import type { C, HyperBoard, Mob } from '../engine/games/hyperchess';
import {
  initialPentaState, PENTA_BASE_BOUNDARY, PENTA_INRADIUS, pentaCells, pentaLegalDestinations,
} from '../engine/games/pentachess';
import { hatBoard, hatChessShape, hexBoardShape } from '../cellshapes';
import type { FlatBoard } from '../cellshapes';
import { hatLegalDestinations, initialHatState } from '../engine/games/hatchess';
import type { Ink } from './chalk';
import type { CellBoard, CellGeometry, CellPiece, MoverSpec, PieceSpec, QuotientBoard, StageBoard } from './model';
import { planSurface } from './plan';
import { paintChess, paintGo, paintHexRhombus, paintSnake } from './texture';

// ==================== SQUARE BOARDS ====================
// A 9x9 position whose groups straddle the board edges, so the fold visibly
// reunites them.
const GO_DEMO: [number, number, 'black' | 'white'][] = [
  [0, 3, 'black'], [0, 4, 'black'], [8, 4, 'black'], [8, 5, 'white'], [0, 5, 'white'],
  [4, 0, 'white'], [4, 8, 'white'], [3, 0, 'white'], [5, 8, 'black'], [5, 0, 'black'],
  [2, 2, 'black'], [6, 6, 'white'], [2, 6, 'black'], [6, 2, 'white'], [4, 4, 'black'],
  [3, 4, 'white'], [4, 3, 'white'], [8, 8, 'black'], [0, 0, 'black'], [0, 8, 'white'],
];

function goDemo(): GoBoard {
  const b: GoBoard = Array.from({ length: 9 }, () => Array(9).fill(null));
  for (const [r, c, s] of GO_DEMO) b[r][c] = s;
  return b;
}

const SQUARE_DIRS: [number, number][] = [[0, 1], [0, -1], [1, 0], [-1, 0]];
const CATALOG_SNAKE = 9;
const APPLE: [number, number] = [1, 7];

export function chessPieces(board: ChessBoard): PieceSpec[] {
  const out: PieceSpec[] = [];
  board.forEach((row, r) => row.forEach((p, c) => {
    if (p) out.push({ row: r + 0.5, col: c + 0.5, type: p.type, ink: p.color });
  }));
  return out;
}

export function goStones(board: GoBoard): PieceSpec[] {
  const out: PieceSpec[] = [];
  board.forEach((row, r) => row.forEach((s, c) => {
    if (s) out.push({ row: r + 0.5, col: c + 0.5, type: 'stone', ink: s });
  }));
  return out;
}

function squareBoard(topo: Topology, game: GameType): QuotientBoard {
  const plan = planSurface(topo);
  const base = { kind: 'quotient' as const, name: `${plan.name}:${topo.id}`, plan, topo };
  if (game === 'go') {
    const go = goDemo();
    return { ...base, size: 9, paint: (ctx, px) => paintGo(ctx, px, { board: go }), pieces: () => goStones(go) };
  }
  if (game === 'snake') {
    const mover: MoverSpec = {
      type: 'head', ink: 'green', tail: { type: 'segment', length: 6 }, step: 0.24, pause: 0, dirs: SQUARE_DIRS,
      free: (r, c) => !(r === APPLE[0] && c === APPLE[1]),
    };
    return {
      ...base, size: CATALOG_SNAKE, mover, paint: (ctx, px) => paintSnake(ctx, px, CATALOG_SNAKE),
      pieces: () => [{ row: APPLE[0] + 0.5, col: APPLE[1] + 0.5, type: 'apple', ink: 'red' }],
    };
  }
  const chess = createInitialChessBoard();
  return {
    ...base, size: 8, paint: (ctx, px) => paintChess(ctx, px, { board: chess }), pieces: () => chessPieces(chess),
    mover: { type: 'rook', ink: 'white', step: 0.36, pause: 0.7, dirs: SQUARE_DIRS, free: r => r >= 2 && r <= 5 },
  };
}

// ==================== HEX TORUS ====================
// The 11x11 axial rhombus with opposite edges glued: the square torus up to an
// affine map, so it is a quotient board with sheared flat sheets.
export function hexTorusFrame(): Pick<QuotientBoard, 'kind' | 'name' | 'plan' | 'topo' | 'size'> {
  const topo = TOPOLOGY_MAP.get('torus')!;
  return { kind: 'quotient', name: 'Hex torus', plan: { ...planSurface(topo), shear: true, name: 'Torus' }, topo, size: HEXT_N };
}

export function hexTorusPieces(board: HexBoard): PieceSpec[] {
  return [...board].map(([key, p]) => {
    const [q, r] = parseHexKey(key);
    return { row: r + HEXT_RADIUS + 0.5, col: q + HEXT_RADIUS + 0.5, type: p.type, ink: p.color };
  });
}

function hexTorus(game: GameType): QuotientBoard {
  if (game === 'hextorusgo') {
    const stones: PieceSpec[] = [[0, 4, 1], [0, 5, 1], [10, 5, 1], [10, 6, 0], [1, 5, 0], [5, 0, 0], [5, 10, 0], [6, 10, 1], [4, 0, 1],
      [5, 5, 1], [4, 6, 0], [6, 5, 0], [5, 4, 0], [0, 0, 1], [10, 10, 1], [0, 10, 0], [8, 3, 1], [2, 8, 0]]
      .map(([r, c, k]) => ({ row: r + 0.5, col: c + 0.5, type: 'stone', ink: k ? 'black' : 'white' }));
    return { ...hexTorusFrame(), paint: (ctx, px) => paintHexRhombus(ctx, px, { go: true }), pieces: () => stones };
  }
  const start = initialHexTorusState().board;
  return {
    ...hexTorusFrame(), paint: (ctx, px) => paintHexRhombus(ctx, px), pieces: () => hexTorusPieces(start),
    mover: {
      type: 'rook', ink: 'white', step: 0.34, pause: 0.7, dirs: ROOK_DIRS.map(([q, r]) => [r, q]),
      free: (r, c) => !start.has(hexKey(c - HEXT_RADIUS, r - HEXT_RADIUS)),
    },
  };
}

// ==================== CELL BOARDS ====================
const cache = new Map<string, unknown>();
export function once<T>(key: string, make: () => T): T {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key) as T;
}

export const hexCellIndex = (): Map<string, number> =>
  once('hexIndex', () => new Map(allHexCells().map(([q, r], i) => [hexKey(q, r), i])));

export const hexGeometry = (): CellGeometry => once('hex', () => ({ hyperbolic: false, cell: 2 * hexBoardShape.reach, shapes: hexBoardShape.cells }));
const flat = ({ cells, reach }: FlatBoard): CellGeometry => ({ hyperbolic: false, cell: 2 * reach, shapes: cells.map(c => ({ ...c, reach })) });
export const hatGeometry = (): CellGeometry => once('hat', () => flat(hatBoard));
export const hatChessGeometry = (): CellGeometry => once('hatchess', () => flat(hatChessShape));

export function tilingGeometry(cells: readonly { transform: Mob; center: C; light: boolean }[], boundary: readonly C[], inradius: number): CellGeometry {
  return {
    hyperbolic: true,
    cell: 2 * inradius,
    shapes: cells.map(c => ({
      center: [c.center.re, c.center.im], tone: c.light ? 0 : 2,
      ring: boundary.map(p => { const z = mobApply(c.transform, p); return [z.re, z.im] as [number, number]; }),
    })),
  };
}
export const hyperGeometry = (): CellGeometry => once('hyper', () => tilingGeometry(hyperCells(), HYPER_BASE_BOUNDARY, HYPER_INRADIUS));
export const pentaGeometry = (): CellGeometry => once('penta', () => tilingGeometry(pentaCells(), PENTA_BASE_BOUNDARY, PENTA_INRADIUS));

export function mapPieces(board: Map<number, { type: PieceType; color: Ink }>): CellPiece[] {
  return [...board].map(([cell, p]) => ({ cell, type: p.type, ink: p.color }));
}
export function hexPieces(board: HexBoard): CellPiece[] {
  const index = hexCellIndex();
  return [...board].map(([key, p]) => ({ cell: index.get(key)!, type: p.type, ink: p.color }));
}

// Cell nearest the middle of a hyperbolic patch that no piece stands on.
function middle(cells: readonly { id: number; center: C }[], board: Map<number, unknown>): number {
  const free = cells.filter(c => !board.has(c.id));
  return free.reduce((a, c) => (Math.hypot(c.center.re, c.center.im) < Math.hypot(a.center.re, a.center.im) ? c : a)).id;
}

export const HAT_ABOUT = 'One tile, repeated without a repeating pattern: slide the whole tiling any distance and it never matches itself. The pale tiles are mirror images.';

// A made-up middlegame: black mostly on one side, white on the other.
function goScatter(board: FlatBoard, name: string, geometry: CellGeometry, about?: string): CellBoard {
  const stones = board.cells.flatMap((c, cell): CellPiece[] => {
    const h = Math.abs(Math.sin(c.center[0] * 12.9898 + c.center[1] * 78.233) * 43758.5453) % 1;
    const side = c.center[0] + 1.6 * Math.sin(c.center[1] * 0.55);
    return h < 0.42 ? [{ cell, type: 'stone', ink: (side > 0) !== (h < 0.05) ? 'black' : 'white' }] : [];
  });
  return { kind: 'cells', name, title: name, about, geometry, pieces: () => stones };
}

const TOUR: PieceType[] = ['rook', 'bishop', 'knight', 'queen'];

function hexagon(): CellBoard {
  const state = initialHexState();
  const index = hexCellIndex(), cells = allHexCells();
  return {
    kind: 'cells', name: 'Hexagon', geometry: hexGeometry(), pieces: () => hexPieces(state.board),
    demo: {
      types: TOUR, start: index.get('0,0')!,
      dests(type, from) {
        const key = hexKey(...cells[from]);
        const board: HexBoard = new Map(state.board).set(key, { type: type as PieceType, color: 'white' });
        return [...hexLegalDestinations({ ...state, board }, key)].filter(k => !state.board.has(k)).map(k => index.get(k)!);
      },
    },
  };
}

function hatChess(): CellBoard {
  const state = initialHatState(), { cells } = hatChessShape;
  const far = (c: number): number => Math.hypot(...cells[c].center);
  return {
    kind: 'cells', name: 'Hat monotile', title: 'Hat monotile', about: HAT_ABOUT, geometry: hatChessGeometry(), pieces: () => mapPieces(state.board),
    demo: {
      types: TOUR, start: cells.map((_, c) => c).filter(c => !state.board.has(c)).reduce((a, c) => (far(c) < far(a) ? c : a)),
      dests(type, from) {
        const board = new Map(state.board).set(from, { type: type as PieceType, color: 'white' });
        return [...hatLegalDestinations({ ...state, board }, from)].filter(c => !state.board.has(c));
      },
    },
  };
}

function hyperbolic(game: GameType): CellBoard {
  if (game === 'pentachess') {
    const state = initialPentaState();
    return {
      kind: 'cells', name: '{5,4}', geometry: pentaGeometry(), pieces: () => mapPieces(state.board),
      demo: {
        types: TOUR, start: middle(pentaCells(), state.board),
        dests(type, from) {
          const board = new Map(state.board).set(from, { type: type as PieceType, color: 'white', heading: null });
          return [...pentaLegalDestinations({ ...state, board }, from)].filter(c => !state.board.has(c));
        },
      },
    };
  }
  const start = initialHyperState();
  if (game === 'hypergo') {
    const mid = middle(hyperCells(), new Map());
    const near = [mid, ...hyperNeighbors(mid).filter((c): c is number => c !== null)];
    const wide = [...new Set(near.flatMap(c => hyperNeighbors(c)).filter((c): c is number => c !== null))];
    const wider = [...new Set(wide.flatMap(c => hyperNeighbors(c)).filter((c): c is number => c !== null))];
    const stones = [...new Set([...near.slice(0, 4), ...wide.filter((_, i) => i % 2 === 0), ...wider.filter((_, i) => i % 4 === 1)])]
      .map((cell, i): CellPiece => ({ cell, type: 'stone', ink: i < 4 || i % 3 === 0 ? 'black' : 'white' }));
    return { kind: 'cells', name: '{4,6}', geometry: hyperGeometry(), pieces: () => stones };
  }
  return {
    kind: 'cells', name: '{4,6}', geometry: hyperGeometry(), pieces: () => mapPieces(start.board),
    demo: {
      types: TOUR, start: middle(hyperCells(), start.board),
      dests(type, from) {
        const board: HyperBoard = new Map(start.board).set(from, { type: type as PieceType, color: 'white', heading: null });
        return [...hyperLegalDestinations({ ...start, board }, from)].filter(c => !start.board.has(c));
      },
    },
  };
}

export function catalogBoard(game: GameType, topo: Topology | null): StageBoard {
  if (topo) return squareBoard(topo, game);
  if (game === 'hextorus' || game === 'hextorusgo') return hexTorus(game);
  if (game === 'hexchess') return hexagon();
  if (game === 'hexgo') return goScatter(hexBoardShape, 'Hexagon', hexGeometry());
  if (game === 'hatchess') return hatChess();
  if (game === 'hatgo') return goScatter(hatBoard, 'Hat monotile', hatGeometry(), HAT_ABOUT);
  return hyperbolic(game);
}
