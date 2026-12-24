// The live light-cycle round and the tally across rounds.

import { boardOf } from './engine/arenas';
import type { Board } from './engine/board';
import { initialTron, steerTron, stepTron, TRON_SIZE } from './engine/games/tron';
import type { TronState } from './engine/games/tron';
import { currentBoardId } from './state';

export type TronMode = '1' | '3' | 'two';
// cells are far bigger on the hyperbolic board
export const tickLength = (): number => (tronState.boardId === 'hyper46' ? 0.21 : 0.092);

export let tronMode: TronMode = '1';
export let tronState: TronState = initialTron('classic', 1, 1, 1);
export let tronClock = 0;           // seconds into the current tick
export let tally = [0, 0];          // you : them, or left : right
export let tronVersion = 0;         // counts ticks, for views that redraw on change

export const tronBoard = (): Board => boardOf(tronState.boardId, TRON_SIZE);

export function resetTron(keepTally = false): void {
  const seed = Math.floor(Math.random() * 2 ** 32);
  tronState = tronMode === 'two' ? initialTron(currentBoardId, 2, 0, seed) : initialTron(currentBoardId, 1, Number(tronMode), seed);
  tronClock = 0;
  tronVersion++;
  if (!keepTally) tally = [0, 0];
}

export function setTronMode(mode: TronMode): void { tronMode = mode; }

export function steer(rider: number, heading: number): void {
  if (tronState.status === 'over') return;
  tronState = steerTron(tronState, rider, heading);
}

// Returns true when a tick happened.
export function runTron(dt: number): boolean {
  if (tronState.status !== 'playing') return false;
  tronClock += dt;
  const tick = tickLength();
  if (tronClock < tick) return false;
  tronClock = Math.min(tronClock - tick, tick);
  tronState = stepTron(tronState);
  tronVersion++;
  if (tronState.status === 'over') {
    if (tronMode === 'two') { if (tronState.winner !== null) tally[tronState.winner]++; }
    else if (tronState.riders[0].alive) tally[0]++;
    else if (tronState.riders.some(r => r.alive)) tally[1]++;
  }
  return true;
}
