// Light cycles. Every rider moves one cell per tick and leaves a wall behind;
// entering a wall, a trail or another rider ends the ride. Pure: the random
// numbers the computer riders use come from the state's own seed.

import type { Topology } from '../../topology.ts';
import { boardOf } from '../arenas.ts';
import { Board, cross, DIRS, Frame, sideOf, UPRIGHT } from '../board.ts';
import type { GameModule, GameResult } from '../core.ts';

export const TRON_SIZE = 23;

export interface Rider {
  cell: number;
  frame: Frame;
  heading: number;          // as the rider sees it: 0 up, 1 right, 2 down, 3 left
  plane: [number, number];  // position with every seam unrolled
  from: number | null;      // the cell before this one
  queue: number[];
  human: boolean;
  alive: boolean;
}

export interface TronState {
  boardId: string;
  riders: Rider[];
  owner: number[];          // rider + 1, or 0
  links: number[];          // [cell * 4 + side]: rider + 1 when a trail passes through that side
  status: 'ready' | 'playing' | 'over';
  winner: number | null;    // the last one riding, if there is exactly one
  seed: number;
}

export type TronMove = { kind: 'tick' } | { kind: 'steer'; rider: number; heading: number };

const board = (s: { boardId: string }): Board => boardOf(s.boardId, TRON_SIZE);

function roll(seed: number): [number, number] {
  const next = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return [next / 4294967296, next];
}

function distances(b: Board, sources: number[], blocked?: number[]): Int32Array {
  const d = new Int32Array(b.cells).fill(-1);
  let edge = sources;
  for (const c of sources) d[c] = 0;
  for (let k = 1; edge.length; k++) {
    const out: number[] = [];
    for (const c of edge) for (let s = 0; s < 4; s++) {
      const to = b.next[c * 4 + s];
      if (to < 0 || d[to] >= 0 || blocked?.[to]) continue;
      d[to] = k; out.push(to);
    }
    edge = out;
  }
  return d;
}

// Square boards start the riders on a ring around the middle, all turning the
// same way. Other boards spread them as far apart as they go.
function starts(b: Board, count: number): [number, number][] {
  if (b.size) {
    const n = b.size, m = (n - 1) / 2, q = Math.floor(n / 4);
    const ring: [number, number, number][] = [[m, q, 0], [m, n - 1 - q, 2], [q, m, 1], [n - 1 - q, m, 3]];
    return ring.slice(0, count).map(([r, c, d]) => [r * n + c, d]);
  }
  if (b.id === 'hyper46') {       // two steps out from the middle, turning the same way round it
    return [0, 2, 1, 3].slice(0, count).map(d => {
      let at = { cell: 0, frame: UPRIGHT };
      for (let k = 0; k < 2; k++) at = cross(b, at.cell, at.frame, d)!;
      return [at.cell, sideOf(at.frame, d + 1)];
    });
  }
  const rim = distances(b, Array.from({ length: b.cells }, (_, c) => c).filter(c => [0, 1, 2, 3].some(s => b.next[c * 4 + s] < 0)));
  const farthest = (from: number[]): number => {
    const far = distances(b, from), room = (c: number) => (rim[c] < 0 ? far[c] : Math.min(far[c], 2 * rim[c]));
    let best = 0;
    for (let c = 1; c < b.cells; c++) if (room(c) > room(best)) best = c;
    return best;
  };
  const out = [farthest([0])];
  while (out.length < count) out.push(farthest(out));
  return out.map(cell => {
    const run = (side: number): number => {
      let at = { cell, frame: UPRIGHT }, k = 0;
      for (; k < 12; k++) { const to = cross(b, at.cell, at.frame, side); if (!to || out.includes(to.cell)) break; at = to; }
      return k;
    };
    return [cell, [0, 1, 2, 3].reduce((a, s) => (run(s) > run(a) ? s : a))];
  });
}

export function initialTron(boardId: string, humans: number, bots: number, seed: number): TronState {
  const b = boardOf(boardId, TRON_SIZE);
  const riders = starts(b, humans + bots).map(([cell, side], i): Rider => ({
    // riders on boards without a plane set off "up"
    cell, frame: b.size ? UPRIGHT : { rot: side, flip: false }, heading: b.size ? side : 0,
    plane: b.size ? [Math.floor(cell / b.size), cell % b.size] : [0, 0],
    from: null, queue: [], human: i < humans, alive: true,
  }));
  const owner = new Array<number>(b.cells).fill(0);
  riders.forEach((r, i) => { owner[r.cell] = i + 1; });
  return { boardId, riders, owner, links: new Array<number>(b.cells * 4).fill(0), status: 'ready', winner: null, seed: seed >>> 0 };
}

export function steerTron(s: TronState, rider: number, heading: number): TronState {
  const r = s.riders[rider];
  if (!r?.alive || s.status === 'over') return s;
  const last = r.queue.length ? r.queue[r.queue.length - 1] : r.heading;
  const turns = ((heading - last) & 1) === 1 && r.queue.length < 2;
  if (!turns && s.status === 'playing') return s;
  return { ...s, status: 'playing', riders: s.riders.map((q, i) => (i === rider && turns ? { ...q, queue: [...q.queue, heading] } : q)) };
}

// A computer rider takes the turn that leaves it the most cells it can reach
// before anyone else.
function choose(b: Board, s: TronState, me: number, noise: () => number): number {
  const r = s.riders[me];
  const rivals = s.riders.filter((q, i) => i !== me && q.alive).map(q => q.cell);
  const theirs = distances(b, rivals, s.owner);
  let best = r.heading, top = -Infinity;
  for (const turn of [0, 1, 3]) {
    const heading = (r.heading + turn) & 3;
    const to = cross(b, r.cell, r.frame, heading);
    if (!to || s.owner[to.cell]) continue;
    const mine = distances(b, [to.cell], s.owner);
    let score = noise() * 3 + (turn ? 0 : 1.5);
    for (let c = 0; c < b.cells; c++) if (mine[c] >= 0) score += theirs[c] < 0 || mine[c] < theirs[c] ? 1 : 0.02;
    if (rivals.some(q => [0, 1, 2, 3].some(d => b.next[q * 4 + d] === to.cell))) score *= 0.25;   // a rival could take it too
    if (score > top) { top = score; best = heading; }
  }
  return best;
}

export function stepTron(s: TronState): TronState {
  if (s.status !== 'playing') return s;
  const b = board(s);
  let seed = s.seed;
  const noise = () => { const [v, n] = roll(seed); seed = n; return v; };
  const owner = s.owner.slice(), links = s.links.slice();
  const plans = s.riders.map((r, i) => {
    if (!r.alive) return null;
    const heading = r.human ? r.queue[0] ?? r.heading : choose(b, s, i, noise);
    return { heading, to: cross(b, r.cell, r.frame, heading) };
  });
  const riders = s.riders.map((r, i): Rider => {
    const p = plans[i];
    if (!p) return r;
    const { heading, to } = p, queue = r.queue.slice(1);
    const hit = !to || s.owner[to.cell] !== 0 || plans.some((q, j) => j !== i && q?.to?.cell === to.cell);
    if (hit) return { ...r, heading, queue, alive: false };
    const side = sideOf(r.frame, heading), back = (sideOf(to.frame, heading) + 2) & 3;
    owner[to.cell] = i + 1;
    links[r.cell * 4 + side] = i + 1;
    links[to.cell * 4 + back] = i + 1;
    return {
      ...r, heading, queue, cell: to.cell, frame: to.frame, from: r.cell,
      plane: [r.plane[0] + DIRS[heading][0], r.plane[1] + DIRS[heading][1]],
    };
  });
  const left = riders.flatMap((r, i) => (r.alive ? [i] : []));
  const people = s.riders.some(r => r.human);
  const over = left.length < 2 || (people && !riders.some(r => r.human && r.alive));
  return { ...s, riders, owner, links, seed, status: over ? 'over' : 'playing', winner: left.length === 1 ? left[0] : null };
}

const result = (s: TronState): GameResult => (s.status === 'over' ? { status: 'done', winner: 'draw' } : { status: 'active', turn: 'white' });

export const tronModule: GameModule<TronState, TronMove, Topology> = {
  id: 'tron',
  name: 'Light Cycles',
  boardFamily: 'square-grid',
  soloOnly: true,
  initialState: topo => initialTron(topo.id, 1, 1, 1),
  isLegalMove: (s, m) => (m.kind === 'tick' ? s.status === 'playing' : s.status !== 'over'),
  applyMove(s, m) {
    const state = m.kind === 'tick' ? stepTron(s) : steerTron(s, m.rider, m.heading);
    return { state, result: result(state) };
  },
  serialize: s => s,
  deserialize: d => d as TronState,
};
