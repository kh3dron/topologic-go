// Minesweeper on any board. A number counts the mines among the cells around
// it as the tiling shows them: at a mirror or a cone point the same cell can be
// drawn twice there, and then its mine counts twice.

import type { Topology } from '../../topology.ts';
import { boardOf } from '../arenas.ts';
import type { Board } from '../board.ts';
import type { GameModule, GameResult } from '../core.ts';

export const MINES_SIZE = 14;
export const MINES_LEVELS = { easy: 0.11, medium: 0.15, hard: 0.2 } as const;
export type MinesLevel = keyof typeof MINES_LEVELS;

export interface MinesState {
  boardId: string;
  mineCount: number;
  mines: boolean[] | null;   // laid on the first dig, never next to it
  open: boolean[];
  flags: boolean[];
  hit: number | null;
  status: 'ready' | 'playing' | 'lost' | 'won';
}

export type MinesMove = { kind: 'open'; cell: number; seed: number } | { kind: 'flag'; cell: number };

const board = (s: { boardId: string }): Board => boardOf(s.boardId, MINES_SIZE);

export function initialMines(boardId: string, level: MinesLevel): MinesState {
  const n = boardOf(boardId, MINES_SIZE).cells;
  const none = () => new Array<boolean>(n).fill(false);
  return { boardId, mineCount: Math.round(n * MINES_LEVELS[level]), mines: null, open: none(), flags: none(), hit: null, status: 'ready' };
}

export const minesNear = (s: MinesState, cell: number): number =>
  s.mines ? board(s).around[cell].reduce((k, c) => k + (s.mines![c] ? 1 : 0), 0) : 0;
const flagsNear = (s: MinesState, cell: number): number =>
  board(s).around[cell].reduce((k, c) => k + (s.flags[c] ? 1 : 0), 0);

function lay(s: MinesState, first: number, seed: number): boolean[] {
  const b = board(s), clear = new Set([first, ...b.around[first]]);
  const pool = s.open.map((_, c) => c).filter(c => !clear.has(c));
  const mines = new Array<boolean>(b.cells).fill(false);
  let x = seed >>> 0;
  for (let k = 0; k < s.mineCount && pool.length; k++) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    const i = Math.floor((x / 4294967296) * pool.length);
    mines[pool[i]] = true;
    pool[i] = pool[pool.length - 1];
    pool.pop();
  }
  return mines;
}

// Digging an open number whose mines are all flagged digs the rest around it.
export function canOpen(s: MinesState, cell: number): boolean {
  if (s.status === 'lost' || s.status === 'won' || s.flags[cell]) return false;
  if (!s.open[cell]) return true;
  const near = minesNear(s, cell);
  return near > 0 && near === flagsNear(s, cell) && board(s).around[cell].some(c => !s.open[c] && !s.flags[c]);
}

export function openCell(s: MinesState, cell: number, seed: number): MinesState {
  if (!canOpen(s, cell)) return s;
  const b = board(s), mines = s.mines ?? lay(s, cell, seed);
  const next: MinesState = { ...s, mines, open: s.open.slice(), status: 'playing' };
  const todo = s.open[cell] ? b.around[cell].filter(c => !s.open[c] && !s.flags[c]) : [cell];
  while (todo.length) {
    const c = todo.pop()!;
    if (next.open[c] || next.flags[c]) continue;
    next.open[c] = true;
    if (mines[c]) return { ...next, hit: c, status: 'lost' };
    if (minesNear(next, c) === 0) todo.push(...b.around[c]);
  }
  if (next.open.every((o, c) => o || mines[c])) next.status = 'won';
  return next;
}

export function flagCell(s: MinesState, cell: number): MinesState {
  if (s.status !== 'playing' && s.status !== 'ready') return s;
  if (s.open[cell]) return s;
  const flags = s.flags.slice();
  flags[cell] = !flags[cell];
  return { ...s, flags };
}

const result = (s: MinesState): GameResult =>
  s.status === 'lost' || s.status === 'won' ? { status: 'done', winner: 'draw' } : { status: 'active', turn: 'white' };

export const minesModule: GameModule<MinesState, MinesMove, Topology> = {
  id: 'mines',
  name: 'Minesweeper',
  boardFamily: 'square-grid',
  soloOnly: true,
  initialState: topo => initialMines(topo.id, 'medium'),
  isLegalMove: (s, m) => (m.kind === 'open' ? canOpen(s, m.cell) : !s.open[m.cell]),
  applyMove(s, m) {
    const state = m.kind === 'open' ? openCell(s, m.cell, m.seed) : flagCell(s, m.cell);
    return { state, result: result(state) };
  },
  serialize: s => s,
  deserialize: d => d as MinesState,
};
