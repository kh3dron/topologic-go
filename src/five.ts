// The live five-in-a-row game: two people, one person and the computer, or an
// online seat.

import { bestFive, canPlaceFive, fiveModule, initialFive, placeFive } from './engine/games/five';
import type { FiveState } from './engine/games/five';
import { playStoneSound } from './sound';
import { currentTopology } from './state';
import type { OnlineOpts } from './views/kit';

export type FiveMode = 'computer' | 'two';
export let fiveMode: FiveMode = 'computer';
export let fiveState: FiveState = initialFive(currentTopology);
let online: OnlineOpts | null = null;

export const setFiveMode = (m: FiveMode): void => { fiveMode = m; };
export const resetFive = (): void => { fiveState = initialFive(currentTopology); };
export const loadFive = (s: unknown): void => { fiveState = fiveModule.deserialize(s); };
export const serializeFive = (): unknown => fiveModule.serialize(fiveState);
export const setFiveOnline = (o: OnlineOpts): void => { online = o.engaged ? o : null; };

// The computer has white. After an undo it can be its turn with no reply due.
export const computerToMove = (): boolean =>
  !online && fiveMode === 'computer' && !fiveState.gameOver && fiveState.turn === 'white';

export function mayPlaceFive(cell: number): boolean {
  if (online ? online.lockColor !== fiveState.turn : computerToMove()) return false;
  return canPlaceFive(fiveState, cell);
}

export function placeFiveStone(cell: number): boolean {
  if (!mayPlaceFive(cell)) return false;
  fiveState = placeFive(fiveState, cell);
  playStoneSound();
  online?.onCommit({ cell });
  return true;
}

export function computerFive(): void {
  if (!computerToMove()) return;
  fiveState = placeFive(fiveState, bestFive(fiveState, Math.random));
  playStoneSound();
}
