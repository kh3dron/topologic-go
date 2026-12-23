// Go on any board given as a list of cells and their neighbours. The rules are
// square Go's, unchanged: group capture, suicide ban, positional superko, two
// passes end the game, territory plus captures scoring. A board supplies only
// its adjacency, so a new Go board is one call to createCellGo.

import { Color, GameModule, opponentOf } from '../core.ts';

export type CellGoMove = { kind: 'place'; cell: number } | { kind: 'pass' };

export interface CellGoState {
  board: (Color | null)[];      // indexed by cell id
  turn: Color;
  gameOver: boolean;
  passes: number;
  captures: { black: number; white: number };
  lastMove: number | null;
  seen: Set<string>;
}

export interface CellGoScore { blackTotal: number; whiteTotal: number; winner: Color | 'draw'; }

export interface CellGoBoard {
  id: string;
  name: string;
  boardFamily: string;
  catalog: NonNullable<GameModule<unknown, unknown, null>['catalog']>;
  neighbors: readonly (readonly number[])[];
  komi: number;
}

export interface CellGo {
  module: GameModule<CellGoState, CellGoMove, null>;
  komi: number;
  isValid(state: CellGoState, cell: number, color: Color): boolean;
  score(state: CellGoState): CellGoScore;
}

const pack = (board: readonly (Color | null)[]): string => board.map(c => (c ? c[0] : '.')).join('');

export function createCellGo({ neighbors, komi, ...meta }: CellGoBoard): CellGo {
  const count = neighbors.length;

  // The group at `cell`, or the empty region if no stone is there, with what it touches.
  function flood(board: readonly (Color | null)[], cell: number): { cells: Set<number>; touches: Set<Color | null> } {
    const kind = board[cell], cells = new Set([cell]), touches = new Set<Color | null>(), stack = [cell];
    while (stack.length > 0) {
      for (const n of neighbors[stack.pop()!]) {
        if (board[n] !== kind) touches.add(board[n]);
        else if (!cells.has(n)) { cells.add(n); stack.push(n); }
      }
    }
    return { cells, touches };
  }

  function place(board: readonly (Color | null)[], cell: number, color: Color): { board: (Color | null)[]; captured: number } | null {
    const next = board.slice();
    next[cell] = color;
    let captured = 0;
    for (const n of neighbors[cell]) {
      if (next[n] !== opponentOf(color)) continue;
      const group = flood(next, n);
      if (group.touches.has(null)) continue;
      for (const c of group.cells) next[c] = null;
      captured += group.cells.size;
    }
    if (captured === 0 && !flood(next, cell).touches.has(null)) return null;   // suicide
    return { board: next, captured };
  }

  function isValid(state: CellGoState, cell: number, color: Color): boolean {
    if (state.board[cell] !== null) return false;
    const placed = place(state.board, cell, color);
    return placed !== null && !state.seen.has(pack(placed.board));             // positional superko
  }

  function score(state: CellGoState): CellGoScore {
    const total = { black: state.captures.black, white: state.captures.white + komi };
    const visited = new Set<number>();
    for (let cell = 0; cell < count; cell++) {
      if (state.board[cell] !== null || visited.has(cell)) continue;
      const region = flood(state.board, cell);
      for (const c of region.cells) visited.add(c);
      if (region.touches.size === 1) total[[...region.touches][0]!] += region.cells.size;
    }
    return {
      blackTotal: total.black, whiteTotal: total.white,
      winner: total.black > total.white ? 'black' : total.black < total.white ? 'white' : 'draw',
    };
  }

  const module: GameModule<CellGoState, CellGoMove, null> = {
    ...meta,
    initialState() {
      const board = new Array<Color | null>(count).fill(null);
      return {
        board, turn: 'black', gameOver: false, passes: 0, captures: { black: 0, white: 0 }, lastMove: null, seen: new Set([pack(board)]),
      };
    },
    isLegalMove(state, move) {
      if (state.gameOver) return false;
      if (move.kind === 'pass') return true;
      return Number.isInteger(move.cell) && move.cell >= 0 && move.cell < count && isValid(state, move.cell, state.turn);
    },
    applyMove(state, move) {
      const other = opponentOf(state.turn);
      let next: CellGoState;
      if (move.kind === 'pass') {
        const gameOver = state.passes + 1 >= 2;
        next = { ...state, turn: gameOver ? state.turn : other, gameOver, passes: state.passes + 1, lastMove: null };
      } else {
        const placed = place(state.board, move.cell, state.turn)!;
        next = {
          board: placed.board, turn: other, gameOver: false, passes: 0, lastMove: move.cell,
          captures: { ...state.captures, [state.turn]: state.captures[state.turn] + placed.captured },
          seen: new Set(state.seen).add(pack(placed.board)),
        };
      }
      return { state: next, result: next.gameOver ? { status: 'done', winner: score(next).winner } : { status: 'active', turn: next.turn } };
    },
    serialize: (state) => ({ ...state, board: pack(state.board), seen: [...state.seen] }),
    deserialize(data) {
      const d = data as Omit<CellGoState, 'board' | 'seen'> & { board: string; seen: string[] };
      return { ...d, board: [...d.board].map(c => (c === 'b' ? 'black' : c === 'w' ? 'white' : null)), seen: new Set(d.seen) };
    },
  };
  return { module, komi, isValid, score };
}
