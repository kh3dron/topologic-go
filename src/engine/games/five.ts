// Five in a row. A line is a line of the tiling: five stones of one colour in a
// straight run, read through every seam. Next to a mirror a stone lines up with
// its own reflection, so fewer than five stones can do it.

import { Topology, TOPOLOGY_MAP } from '../../topology.ts';
import { Color, GameModule, GameResult, opponentOf } from '../core.ts';

export const FIVE_SIZE = 13;
const AXES: [number, number][] = [[0, 1], [1, 0], [1, 1], [1, -1]];

export interface FiveState {
  topo: Topology;
  board: (Color | null)[];      // row * size + col
  turn: Color;
  lastMove: number | null;
  line: number[] | null;        // the winning cells
  gameOver: Color | 'draw' | null;
}
export interface FiveMove { cell: number; }

const at = (topo: Topology, r: number, c: number): number => {
  const p = topo.project(r, c, FIVE_SIZE);
  return p ? p[0] * FIVE_SIZE + p[1] : -1;
};

// The nine cells of each line through a cell, centred on it; -1 past a wall.
const lines = new Map<string, number[][][]>();
function linesOf(topo: Topology): number[][][] {
  let t = lines.get(topo.id);
  if (!t) {
    t = Array.from({ length: FIVE_SIZE ** 2 }, (_, cell) => {
      const r = Math.floor(cell / FIVE_SIZE), c = cell % FIVE_SIZE;
      return AXES.map(([dr, dc]) => Array.from({ length: 9 }, (_, i) => at(topo, r + dr * (i - 4), c + dc * (i - 4))));
    });
    lines.set(topo.id, t);
  }
  return t;
}

function winningLine(topo: Topology, board: FiveState['board'], cell: number): number[] | null {
  for (const line of linesOf(topo)[cell]) {
    let run: number[] = [];
    for (const c of line) {
      if (c >= 0 && board[c] === board[cell]) { run.push(c); if (run.length === 5) return [...new Set(run)]; } else run = [];
    }
  }
  return null;
}

export function initialFive(topo: Topology): FiveState {
  return { topo, board: new Array<Color | null>(FIVE_SIZE ** 2).fill(null), turn: 'black', lastMove: null, line: null, gameOver: null };
}

export const canPlaceFive = (s: FiveState, cell: number): boolean =>
  !s.gameOver && Number.isInteger(cell) && cell >= 0 && cell < s.board.length && s.board[cell] === null;

export function placeFive(s: FiveState, cell: number): FiveState {
  const board = s.board.slice();
  board[cell] = s.turn;
  const line = winningLine(s.topo, board, cell);
  return {
    ...s, board, lastMove: cell, line, turn: opponentOf(s.turn),
    gameOver: line ? s.turn : board.includes(null) ? null : 'draw',
  };
}

// How much a cell is worth to a colour: the runs of five it could still
// complete, and the ones it would stop.
const OWN = [1, 12, 90, 900, 100000], STOP = [0, 9, 70, 700, 20000];
export function worth(topo: Topology, board: FiveState['board'], me: Color, cell: number): number {
  let score = 0;
  for (const line of linesOf(topo)[cell]) for (let i = 0; i < 5; i++) {
    let mine = 0, theirs = 0, dead = false;
    for (let k = i; k < i + 5; k++) {
      const c = line[k];
      if (c < 0) { dead = true; break; }
      if (k === 4) continue;
      if (c === cell) { mine++; theirs++; continue; }     // the same cell, met again in a mirror
      const v = board[c];
      if (v === me) { mine++; theirs = -9; } else if (v) { theirs++; mine = -9; }
    }
    if (dead) continue;
    if (mine >= 0) score += OWN[Math.min(4, mine)];
    if (theirs >= 0) score += STOP[Math.min(4, theirs)];
  }
  return score;
}

const FOUR = OWN[4];
// Cells that finish a line for a colour right now.
const finishes = (topo: Topology, board: FiveState['board'], me: Color): number[] =>
  board.flatMap((v, cell) => (!v && linesOf(topo)[cell].some(line => {
    let run = 0;
    return line.some(c => (run = c >= 0 && (c === cell || board[c] === me) ? run + 1 : 0) === 5);
  }) ? [cell] : []));

// A first move that wins by fours alone, each forcing the reply, or -1.
function forced(topo: Topology, board: FiveState['board'], me: Color, depth: number, budget: { left: number }): number {
  if (depth === 0 || finishes(topo, board, opponentOf(me)).length) return -1;
  for (let cell = 0; cell < board.length; cell++) {
    if (board[cell] || worth(topo, board, me, cell) < OWN[3]) continue;
    if (budget.left-- <= 0) return -1;
    board[cell] = me;
    const ends = finishes(topo, board, me);
    let win = ends.length > 1;
    if (ends.length === 1) {
      board[ends[0]] = opponentOf(me);
      win = forced(topo, board, me, depth - 1, budget) >= 0;
      board[ends[0]] = null;
    }
    board[cell] = null;
    if (win) return cell;
  }
  return -1;
}

// The computer player: win, stop a win, force one, and otherwise the most
// useful cell that does not let the opponent force one.
export function bestFive(s: FiveState, rand: () => number): number {
  const { topo, turn } = s, foe = opponentOf(turn), board = s.board.slice();
  const now = finishes(topo, board, turn);
  if (now.length) return now[0];
  const must = finishes(topo, board, foe);
  const ranked = board.flatMap((v, cell) => (v ? [] : [{ cell, score: Math.min(FOUR, worth(topo, board, turn, cell)) + rand() * 6 }]))
    .sort((a, b) => b.score - a.score);
  if (must.length) return ranked.find(m => must.includes(m.cell))!.cell;
  const attack = forced(topo, board, turn, 6, { left: 160 });
  if (attack >= 0) return attack;
  for (const { cell } of ranked.slice(0, 12)) {
    board[cell] = turn;
    const lost = forced(topo, board, foe, 4, { left: 60 }) >= 0;
    board[cell] = null;
    if (!lost) return cell;
  }
  return ranked[0].cell;
}

const result = (s: FiveState): GameResult => (s.gameOver ? { status: 'done', winner: s.gameOver } : { status: 'active', turn: s.turn });

export const fiveModule: GameModule<FiveState, FiveMove, Topology> = {
  id: 'five',
  name: 'Five in a Row',
  boardFamily: 'square-grid',
  initialState: initialFive,
  isLegalMove: (s, m) => canPlaceFive(s, m?.cell),
  applyMove(s, m) {
    const state = placeFive(s, m.cell);
    return { state, result: result(state) };
  },
  serialize: ({ topo, ...rest }) => ({ ...rest, topo: topo.id }),
  deserialize(data) {
    const { topo, ...rest } = data as Omit<FiveState, 'topo'> & { topo: string };
    return { ...rest, topo: TOPOLOGY_MAP.get(topo)! };
  },
};
